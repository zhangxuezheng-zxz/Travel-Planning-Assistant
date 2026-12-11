import { useId, useState, type ReactNode } from 'react';
import type { ScheduleItem } from '@travel/shared';
import { buildDayTimeline, formatScheduleMinutes } from './trip-day';

const labels = { visit: '游览', travel: '交通预留', buffer: '缓冲' } as const;

export default function TripDayTimeline({
  heading,
  dayExpanded,
  contentId,
  onExpand,
  children,
  addAction,
  dateLabel,
  items,
  names,
}: {
  heading: ReactNode;
  dayExpanded: boolean;
  contentId: string;
  onExpand(): void;
  children: ReactNode;
  addAction: ReactNode;
  dateLabel: ReactNode;
  items: ScheduleItem[];
  names: ReadonlyMap<string, string>;
}) {
  const [expanded, setExpanded] = useState(false);
  const timelineId = useId();
  const { segments, totals } = buildDayTimeline(items);
  const first = segments[0];
  const last = segments.at(-1);
  const available = Boolean(first && last);

  return (
    <>
      <div className="trip-day-heading">
        <h3>{heading}</h3>
        {addAction}
        {dateLabel}
        {available && (
          <button
            type="button"
            className="trip-timeline-toggle"
            aria-expanded={dayExpanded && expanded}
            aria-controls={timelineId}
            onClick={() => {
              if (!dayExpanded) {
                onExpand();
                setExpanded(true);
              } else setExpanded(!expanded);
            }}
          >
            查看时间轴
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </button>
        )}
      </div>
      <div className="trip-day-content" id={contentId} hidden={!dayExpanded}>
        {first && last && (
          <div className="trip-day-timeline" id={timelineId} hidden={!expanded}>
            <div className="trip-timeline-range">
              <span>{formatScheduleMinutes(first.start)}</span>
              <span>{formatScheduleMinutes(last.end)}</span>
            </div>
            <div className="trip-timeline-bar" aria-hidden="true">
              {segments.map((segment) => (
                <span
                  key={`${segment.placeId}:${segment.kind}`}
                  data-kind={segment.kind}
                  style={{ flexGrow: segment.end - segment.start }}
                />
              ))}
            </div>
            <ul className="trip-timeline-totals" aria-label="时间分布">
              {Object.entries(totals).map(([kind, total]) => (
                <li key={kind} data-kind={kind}>
                  {labels[kind as keyof typeof labels]} {total} 分钟
                </li>
              ))}
            </ul>
            <ol className="trip-timeline-times">
              {segments.map(({ kind, placeId, start, end, estimated }) => {
                const name = names.get(placeId);
                return (
                  <li key={`${placeId}:${kind}`}>
                    <span>
                      {formatScheduleMinutes(start)}–{formatScheduleMinutes(end)}
                    </span>
                    <span>
                      {kind === 'visit' ? (name ?? '游览景点') : labels[kind]}
                      {kind === 'travel' && name && ` · 前往${name}`}
                      {estimated && '（估算）'}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
        {children}
      </div>
    </>
  );
}
