import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import type { TransportTicket } from '@travel/shared' with { 'resolution-mode': 'import' };
import { buildReminders, ticketReminders, type TripReminder } from '@travel/shared/trip-logistics';
import { ConfigService } from '../config/config.service';
import { DatabaseService } from '../database/database.service';
import { ApiError } from '../common/api-error';
import { rejectUnknownFields } from '../common/json-body.pipe';
import { sendPlainEmail } from '../auth/verification-delivery.service';
import { normalize } from '../trips/trip-state.service';
import { ticketColumns } from '../trips/transport-tickets.service';

const defaults = {
  save: false,
  timed: true,
  email: false,
  location: false,
  media: null as boolean | null,
};
type Preferences = typeof defaults;
type Journey = {
  id: string;
  destination: string;
  startDate: string;
  endDate: string;
  transport_mode: string;
  state: unknown;
  tickets: TransportTicket[] | null;
};

export function collectReminders(rows: Journey[], now: number, timed: boolean) {
  const packing: Record<string, number> = {};
  const due: TripReminder[] = [];
  for (const trip of rows) {
    const state = normalize(trip.state);
    const count = state.packing.filter((item) => !item.packed).length;
    if (count) packing[trip.id] = count;
    if (!timed) continue;
    const reminders: TripReminder[] = ticketReminders(trip.id, trip.tickets ?? []);
    const settings = state.reminders ?? {
      enabled: true,
      train: trip.transport_mode === 'transit',
      flight: false,
      saleTime: '08:00',
      departureTime: '09:00',
      departureLeadHours: 2,
      flightTicketLeadDays: 30,
      checkInLeadMinutes: 120,
      completed: [],
    };
    reminders.push(
      ...buildReminders(trip, settings).filter((r) => !settings.completed.includes(r.id)),
    );
    for (const r of reminders) {
      const age = now - Date.parse(r.due);
      if (age >= 0 && age < 3600000) due.push(r);
    }
  }
  return { packing, due: due.sort((a, b) => a.due.localeCompare(b.due)) };
}

@Injectable()
export class ReminderService implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
  ) {}
  private readonly logger = new Logger(ReminderService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private get configured() {
    const v = this.config.values.verification;
    return Boolean(v.mode === 'provider' && v.smtpHost && v.smtpFrom);
  }
  async settings(userId: string) {
    const {
      rows: [row],
    } = await this.db.query<{ settings: Partial<Preferences> | null; verified: boolean }>(
      `SELECT s.settings, (u.email IS NOT NULL AND u.email_verified_at IS NOT NULL) AS verified
     FROM users u LEFT JOIN user_settings s ON s.user_id=u.id WHERE u.id=$1`,
      [userId],
    );
    if (!row) throw new ApiError('NOT_FOUND', '用户不存在', 404);
    return {
      ...defaults,
      ...row.settings,
      configured: !!row.settings,
      emailReady: this.configured && row.verified,
      emailConfigured: this.configured,
    };
  }
  async update(userId: string, patch: Record<string, unknown>) {
    rejectUnknownFields(patch, Object.keys(defaults));
    if (!Object.keys(patch).length || Object.values(patch).some((v) => typeof v !== 'boolean'))
      throw new ApiError('VALIDATION_ERROR', '请提供有效的设置开关', 400);
    if (patch.email === true && !(await this.settings(userId)).emailReady)
      throw new ApiError(
        'DELIVERY_NOT_CONFIGURED',
        '请先绑定已验证邮箱，并确认邮件服务已启用',
        400,
      );
    await this.db.query(
      `INSERT INTO user_settings(user_id,settings) VALUES($1,$2)
    ON CONFLICT(user_id) DO UPDATE SET settings=user_settings.settings||excluded.settings,updated_at=now()`,
      [userId, patch],
    );
    return this.settings(userId);
  }
  async feed(userId: string) {
    const settings = await this.settings(userId);
    const { rows } = await this.db.query<Journey>(
      `
   SELECT t.id,t.title AS destination,t.start_date::text AS "startDate",t.end_date::text AS "endDate",
   t.transport_mode,jsonb_build_object('packing',s.state->'packing','reminders',s.state->'reminders') AS state,
   (SELECT jsonb_agg(x) FROM (SELECT ${ticketColumns} FROM transport_tickets
    WHERE trip_id=t.id AND reminder_enabled AND NOT reminder_completed AND NOT completed) x) AS tickets
   FROM trips t LEFT JOIN trip_state s ON s.trip_id=t.id AND s.owner_id=t.owner_id
   WHERE t.owner_id=$1 AND t.status='planned' AND t.start_date IS NOT NULL AND t.city_id IS NOT NULL
   AND t.end_date>=(now() AT TIME ZONE 'Asia/Shanghai')::date`,
      [userId],
    );
    return { ...collectReminders(rows, Date.now(), settings.timed), settings };
  }
  onModuleInit() {
    if (!this.configured) return;
    this.timer = setInterval(() => void this.deliver(), 60000);
    this.timer.unref();
    void this.deliver();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async deliver() {
    if (!this.configured || this.running) return;
    this.running = true;
    try {
      const { rows } = await this.db.query<{ user_id: string }>(`SELECT user_id FROM user_settings
    WHERE settings->>'email'='true' AND settings->>'timed' IS DISTINCT FROM 'false'`);
      for (const { user_id } of rows) {
        try {
          await this.sendDue(user_id);
        } catch {
          this.logger.warn('出行提醒发送失败，将在有效期内重试');
        }
      }
    } catch {
      this.logger.warn('出行提醒检查失败，将在下一轮重试');
    } finally {
      this.running = false;
    }
  }
  private async sendDue(userId: string) {
    const { due, settings } = await this.feed(userId);
    if (!settings.email || !settings.emailReady || !due.length) return;
    // 领取时再次校验开关和收件人。多实例共享唯一键，失败的租约五分钟后可重试。
    const { rows } = await this.db.query<{ reminder_id: string; email: string }>(
      `
    WITH claimed AS (
     INSERT INTO reminder_deliveries(user_id,trip_id,reminder_id)
     SELECT s.user_id,r.trip_id,r.id FROM user_settings s
      CROSS JOIN unnest($2::uuid[],$3::text[]) AS r(trip_id,id)
      WHERE s.user_id=$1 AND s.settings->>'email'='true' AND s.settings->>'timed' IS DISTINCT FROM 'false'
     ON CONFLICT(user_id,trip_id,reminder_id) DO UPDATE SET claimed_at=now()
     WHERE reminder_deliveries.delivered_at IS NULL AND reminder_deliveries.claimed_at<now()-interval '5 minutes'
     RETURNING user_id,reminder_id
    ) SELECT c.reminder_id,u.email FROM claimed c JOIN users u ON u.id=c.user_id
      WHERE u.email_verified_at IS NOT NULL AND u.email IS NOT NULL`,
      [userId, due.map((r) => r.tripId), due.map((r) => r.id)],
    );
    if (!rows.length) return;
    const ids = rows.map((r) => r.reminder_id);
    const summary = due
      .filter((r) => ids.includes(r.id))
      .map((r) => r.title)
      .join('\n');
    await sendPlainEmail(
      this.config.values.verification,
      rows[0].email,
      '随心行 · 出行提醒',
      summary + '\n\n打开随心行，在「行程」中查看并处理。可在「我的 → 消息通知」关闭邮件提醒。',
    );
    await this.db.query(
      'UPDATE reminder_deliveries SET delivered_at=now() WHERE user_id=$1 AND reminder_id=ANY($2::text[])',
      [userId, ids],
    );
  }
}
