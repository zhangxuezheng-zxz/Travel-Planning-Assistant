import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TransportTicket, TransportTicketInput } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import { DatabaseService } from '../database/database.service';
import { ApiError } from '../common/api-error';

// 数据归属由关联行程决定，不接受客户端提交 ownerId。
export const ticketColumns = `id,revision,type,role,number,
  departure_station AS "departureStation",arrival_station AS "arrivalStation",
  to_char(departure_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI:SS') || '+08:00' AS "departureAt",
  to_char(arrival_at AT TIME ZONE 'Asia/Shanghai','YYYY-MM-DD"T"HH24:MI:SS') || '+08:00' AS "arrivalAt",
  buffer_minutes AS "bufferMinutes",reminder_enabled AS "reminderEnabled",
  reminder_lead_minutes AS "reminderLeadMinutes",reminder_completed AS "reminderCompleted",completed`;
@Injectable()
export class TransportTicketsService {
  constructor(private readonly db: DatabaseService) {}
  async list(owner: string, trip: string): Promise<{ items: TransportTicket[] }> {
    const owned = await this.db.query('SELECT id FROM trips WHERE id=$1 AND owner_id=$2', [
      trip,
      owner,
    ]);
    if (!owned.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
    return {
      items: (
        await this.db.query<TransportTicket>(
          `SELECT ${ticketColumns} FROM transport_tickets WHERE trip_id=$1 ORDER BY departure_at,id`,
          [trip],
        )
      ).rows,
    };
  }
  async save(owner: string, trip: string, input: TransportTicketInput, ticketId?: string) {
    return this.db.transaction(async (client) => {
      const owned = (
        await client.query<{ start_date: string | null; end_date: string | null }>(
          'SELECT start_date::text,end_date::text FROM trips WHERE id=$1 AND owner_id=$2 FOR UPDATE',
          [trip, owner],
        )
      ).rows[0];
      if (!owned) throw new ApiError('NOT_FOUND', '行程不存在', 404);
      if (!owned.start_date || !owned.end_date)
        throw new ApiError('VALIDATION_ERROR', '请先设置行程日期', 400);
      const start = Date.parse(owned.start_date + 'T00:00:00+08:00');
      const end = Date.parse(owned.end_date + 'T00:00:00+08:00') + 86400000;
      const dep = Date.parse(input.departureAt),
        arr = Date.parse(input.arrivalAt);
      if (
        (input.role === 'arrival' && (arr < start || arr >= end)) ||
        (input.role === 'departure' && (dep < start || dep >= end)) ||
        (input.role === 'transfer' && (arr < start || dep >= end))
      )
        throw new ApiError(
          'INVALID_DATE_RANGE',
          '交通票须与行程日期对应；过夜车次可从行程开始前一天出发',
          400,
        );
      const values = [
        trip,
        input.type,
        input.role,
        input.number,
        input.departureStation,
        input.arrivalStation,
        input.departureAt,
        input.arrivalAt,
        input.bufferMinutes,
        input.reminderEnabled,
        input.reminderLeadMinutes,
        input.reminderCompleted,
        input.completed,
      ];
      if (!ticketId) {
        if (input.expectedRevision !== 0)
          throw new ApiError('REVISION_CONFLICT', '新增交通票版本应为0', 409);
        const count = await client.query<{ total: string }>(
          'SELECT count(*) AS total FROM transport_tickets WHERE trip_id=$1',
          [trip],
        );
        if (Number(count.rows[0].total) >= 50)
          throw new ApiError('VALIDATION_ERROR', '每个行程最多50张交通票', 400);
        await client.query(
          `INSERT INTO transport_tickets(trip_id,type,role,number,departure_station,arrival_station,
          departure_at,arrival_at,buffer_minutes,reminder_enabled,reminder_lead_minutes,reminder_completed,completed,id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [...values, randomUUID()],
        );
      } else {
        const updated = await client.query(
          `UPDATE transport_tickets SET type=$2,role=$3,number=$4,departure_station=$5,
          arrival_station=$6,departure_at=$7,arrival_at=$8,buffer_minutes=$9,reminder_enabled=$10,
          reminder_lead_minutes=$11,reminder_completed=$12,completed=$13,revision=revision+1,updated_at=NOW()
          WHERE trip_id=$1 AND id=$14 AND revision=$15 RETURNING id`,
          [...values, ticketId, input.expectedRevision],
        );
        if (!updated.rows[0])
          throw new ApiError('REVISION_CONFLICT', '交通票已更新或删除，请重新读取', 409);
      }
      return {
        items: (
          await client.query<TransportTicket>(
            `SELECT ${ticketColumns} FROM transport_tickets WHERE trip_id=$1 ORDER BY departure_at,id`,
            [trip],
          )
        ).rows,
      };
    });
  }
  async remove(owner: string, trip: string, ticketId: string, version: number) {
    return this.db.transaction(async (client) => {
      const owned = await client.query(
        'SELECT id FROM trips WHERE id=$1 AND owner_id=$2 FOR UPDATE',
        [trip, owner],
      );
      if (!owned.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
      const deleted = await client.query(
        'DELETE FROM transport_tickets WHERE trip_id=$1 AND id=$2 AND revision=$3 RETURNING id',
        [trip, ticketId, version],
      );
      if (!deleted.rows[0])
        throw new ApiError('REVISION_CONFLICT', '交通票已更新或删除，请重新读取', 409);
      return {
        items: (
          await client.query<TransportTicket>(
            `SELECT ${ticketColumns} FROM transport_tickets WHERE trip_id=$1 ORDER BY departure_at,id`,
            [trip],
          )
        ).rows,
      };
    });
  }
}
