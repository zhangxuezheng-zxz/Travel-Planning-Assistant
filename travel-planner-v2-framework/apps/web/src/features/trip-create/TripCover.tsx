import type { Destination, Trip } from '@travel/shared';
import './trip-cover.css';

export default function TripCover({
  trip,
  city,
  onBack,
}: {
  trip?: Trip;
  city?: Destination;
  onBack: () => void;
}) {
  const { startDate, endDate } = trip?.planningInput ?? {};
  const shortDate = (value: string) =>
    `${Number(value.slice(5, 7))}月${Number(value.slice(8, 10))}日`;
  const dateSummary = startDate
    ? `${shortDate(startDate)}${endDate && endDate !== startDate ? `–${shortDate(endDate)}` : ''}`
    : '';
  const tripContext = [city?.name, dateSummary].filter(Boolean).join(' · ');

  return (
    <header className="trip-cover">
      <button className="trip-detail-back" type="button" aria-label="返回我的行程" onClick={onBack}>
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m14 5-7 7 7 7" />
        </svg>
      </button>
      <div className="trip-cover-body">
        <h1 title={trip?.title}>{trip?.title ?? '行程详情'}</h1>
        {tripContext && <p className="trip-cover-context">{tripContext}</p>}
      </div>
    </header>
  );
}
