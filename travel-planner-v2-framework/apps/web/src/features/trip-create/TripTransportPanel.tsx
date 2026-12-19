import { useTripAlerts, useAccount } from '../shell/account-settings';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { Trip, TransportTicket, TransportTicketInput } from '@travel/shared';
import type { TripDraftApi } from './trip-draft-client';
import { tripErrorMessage } from './trip-errors';
import './trip-transport.css';

const roles = { arrival: '抵达目的地', departure: '离开目的地', transfer: '途中接驳' };
export function transportTime(value: string) {
  return value.slice(5, 10).replace('-', '/') + ' ' + value.slice(11, 16);
}
function fresh(trip: Trip): TransportTicketInput {
  const date = trip.planningInput.startDate ?? '';
  return {
    expectedRevision: 0,
    type: 'train',
    role: 'arrival',
    number: '',
    departureStation: '',
    arrivalStation: '',
    departureAt: date + 'T08:00:00+08:00',
    arrivalAt: date + 'T10:00:00+08:00',
    bufferMinutes: 60,
    reminderEnabled: true,
    reminderLeadMinutes: 60,
    reminderCompleted: false,
    completed: false,
  };
}
function inputFor(ticket: TransportTicket): TransportTicketInput {
  const { id, revision, ...value } = ticket;
  void id;
  return { ...value, expectedRevision: revision };
}
export default function TripTransportPanel({
  trip,
  api,
  tickets,
  onChange,
  onReload,
  loadError,
}: {
  trip: Trip;
  api: TripDraftApi;
  tickets: TransportTicket[];
  onChange: (items: TransportTicket[]) => void;
  onReload: () => void;
  loadError: string;
}) {
  const alerts = useTripAlerts(trip.id);
  const account = useAccount();
  const [editor, setEditor] = useState<TransportTicketInput | null>(null);
  const [editing, setEditing] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const heading = useRef<HTMLElement>(null);
  const editingTicket = editor !== null;
  useLayoutEffect(() => {
    heading.current?.scrollIntoView({ block: 'nearest' });
  }, [editingTicket]);

  function change(patch: Partial<TransportTicketInput>) {
    setEditor((value) => (value ? { ...value, ...patch } : value));
  }
  async function perform(work: () => Promise<{ items: TransportTicket[] }>, success: string) {
    setBusy(true);
    setMessage('');
    try {
      onChange((await work()).items);
      window.dispatchEvent(new Event('travel-reminders-changed'));
      setMessage(success);
      return true;
    } catch (error) {
      setMessage(tripErrorMessage(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    if (await perform(() => api.saveTransportTicket(trip.id, editor, editing), '交通票已保存。')) {
      setEditor(null);
      setEditing(undefined);
    }
  }
  return (
    <section className="trip-transport" aria-label="我的交通票">
      <header ref={heading} className="trip-transport-header">
        <h3>车票与航班</h3>
        {!editor && (
          <button
            type="button"
            disabled={busy || !!loadError}
            onClick={() => {
              setEditor(fresh(trip));
              setEditing(undefined);
              setMessage('');
            }}
          >
            ＋ 添加交通票
          </button>
        )}
      </header>
      {loadError && (
        <p role="alert">
          {loadError}{' '}
          <button type="button" onClick={onReload}>
            重新读取
          </button>
        </p>
      )}
      {account?.settings?.timed === false && (
        <p className="reminder-paused">定时提醒已暂停，请在「我的 → 消息通知」开启。</p>
      )}
      {!editor && tickets.length > 0 && (
        <div className="trip-transport-list">
          {tickets.map((ticket) => (
            <article className="trip-ticket" key={ticket.id} data-completed={ticket.completed}>
              <header>
                <span>
                  {ticket.type === 'train' ? '火车' : '航班'} · {roles[ticket.role]}
                </span>
                <strong>
                  {ticket.number}
                  {alerts.due.some((r) =>
                    r.id.startsWith(`${trip.id}:transport:${ticket.id}:`),
                  ) && <i className="trip-alert-dot" aria-hidden="true" />}
                </strong>
              </header>
              <div className="trip-ticket-route">
                <div>
                  <time>{transportTime(ticket.departureAt)}</time>
                  <b>{ticket.departureStation}</b>
                </div>
                <span aria-hidden="true">→</span>
                <div>
                  <time>{transportTime(ticket.arrivalAt)}</time>
                  <b>{ticket.arrivalStation}</b>
                </div>
              </div>
              <p>
                接驳预留 {ticket.bufferMinutes} 分钟 ·{' '}
                {ticket.completed
                  ? '已完成行程'
                  : ticket.reminderCompleted
                    ? '提醒已完成'
                    : ticket.reminderEnabled
                      ? account?.settings?.timed === false
                        ? '提醒已暂停'
                        : '出发前 ' + ticket.reminderLeadMinutes + ' 分钟提醒'
                      : '提醒已关闭'}
              </p>
              <div className="trip-ticket-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditor(inputFor(ticket));
                    setEditing(ticket.id);
                    setMessage('');
                  }}
                >
                  编辑
                </button>
                {ticket.reminderEnabled && !ticket.reminderCompleted && !ticket.completed && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void perform(
                        () =>
                          api.saveTransportTicket(
                            trip.id,
                            { ...inputFor(ticket), reminderCompleted: true },
                            ticket.id,
                          ),
                        '提醒已完成，不再触发。',
                      )
                    }
                  >
                    完成提醒
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void perform(
                      () =>
                        api.saveTransportTicket(
                          trip.id,
                          { ...inputFor(ticket), completed: !ticket.completed },
                          ticket.id,
                        ),
                      ticket.completed ? '已恢复待出发状态。' : '已完成，不再触发出发提醒。',
                    )
                  }
                >
                  {ticket.completed ? '恢复待出发' : '标记已出行'}
                </button>
                <button type="button" disabled={busy} onClick={() => setDeleting(ticket.id)}>
                  删除
                </button>
              </div>
              {deleting === ticket.id && (
                <div className="trip-ticket-delete">
                  <p>删除这张票及其出发提醒？已有景点安排会保留。</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void perform(
                        () => api.removeTransportTicket(trip.id, ticket.id, ticket.revision),
                        '交通票与提醒已删除。',
                      ).then((ok) => {
                        if (ok) setDeleting(null);
                      })
                    }
                  >
                    确认删除
                  </button>
                  <button type="button" disabled={busy} onClick={() => setDeleting(null)}>
                    取消
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {editor && (
        <form className="trip-tools-form trip-ticket-editor" onSubmit={(event) => void save(event)}>
          <h4>{editing ? '编辑交通票' : '添加交通票'}</h4>
          <div className="trip-ticket-fields">
            <label>
              交通类型
              <select
                value={editor.type}
                disabled={busy}
                onChange={(e) =>
                  change({
                    type: e.target.value as TransportTicketInput['type'],
                    bufferMinutes: e.target.value === 'flight' ? 120 : 60,
                    reminderLeadMinutes: e.target.value === 'flight' ? 120 : 60,
                  })
                }
              >
                <option value="train">火车</option>
                <option value="flight">航班</option>
              </select>
            </label>
            <label>
              与行程的关系
              <select
                value={editor.role}
                disabled={busy}
                onChange={(e) => change({ role: e.target.value as TransportTicketInput['role'] })}
              >
                {Object.entries(roles).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="trip-tool-note">
            {editor.role === 'arrival'
              ? '抵达后加上接驳预留，才开始当天游览。'
              : editor.role === 'departure'
                ? '出发前扣除接驳预留，提前结束当天游览。'
                : '乘车及前后接驳期间不安排景点或活动。'}
          </p>
          <label>
            车次／航班号
            <input
              required
              maxLength={40}
              value={editor.number}
              disabled={busy}
              placeholder="例如 G102 / CA1234"
              onChange={(e) => change({ number: e.target.value })}
            />
          </label>
          <div className="trip-ticket-fields">
            <label>
              出发站／机场
              <input
                required
                maxLength={120}
                value={editor.departureStation}
                disabled={busy}
                onChange={(e) => change({ departureStation: e.target.value })}
              />
            </label>
            <label>
              到达站／机场
              <input
                required
                maxLength={120}
                value={editor.arrivalStation}
                disabled={busy}
                onChange={(e) => change({ arrivalStation: e.target.value })}
              />
            </label>
          </div>
          <label>
            出发日期与时间
            <input
              type="datetime-local"
              required
              value={editor.departureAt.slice(0, 16)}
              disabled={busy}
              onChange={(e) => change({ departureAt: e.target.value + ':00+08:00' })}
            />
          </label>
          <label>
            到达日期与时间
            <input
              type="datetime-local"
              required
              value={editor.arrivalAt.slice(0, 16)}
              disabled={busy}
              onChange={(e) => change({ arrivalAt: e.target.value + ':00+08:00' })}
            />
          </label>
          <small>请按北京时间填写，跨日行程请核对到达日期。</small>
          <label>
            进出站与接驳预留（分钟）
            <input
              type="number"
              min={0}
              max={360}
              required
              value={editor.bufferMinutes}
              disabled={busy}
              onChange={(e) => change({ bufferMinutes: Number(e.target.value) })}
            />
          </label>
          <label className="trip-ticket-check">
            <input
              type="checkbox"
              checked={editor.reminderEnabled}
              disabled={busy}
              onChange={(e) => change({ reminderEnabled: e.target.checked })}
            />
            开启出发提醒
          </label>
          {editor.reminderEnabled && (
            <label>
              出发前多少分钟提醒
              <input
                type="number"
                min={0}
                max={1440}
                required
                value={editor.reminderLeadMinutes}
                disabled={busy}
                onChange={(e) => change({ reminderLeadMinutes: Number(e.target.value) })}
              />
            </label>
          )}
          {editor.reminderCompleted && (
            <label className="trip-ticket-check">
              <input
                type="checkbox"
                checked={!editor.reminderCompleted}
                disabled={busy}
                onChange={(e) => change({ reminderCompleted: !e.target.checked })}
              />
              重新开启这张票的提醒
            </label>
          )}
          <div className="trip-ticket-actions">
            <button className="workspace-primary" disabled={busy} type="submit">
              {busy ? '正在保存…' : '保存交通票'}
            </button>
            <button type="button" disabled={busy} onClick={() => setEditor(null)}>
              取消
            </button>
          </div>
        </form>
      )}
      {message && (
        <p className="trip-ticket-feedback" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
