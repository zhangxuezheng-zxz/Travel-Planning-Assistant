import type { Destination, Trip } from '@travel/shared';
import { cityPhoto } from './city-photo';
import './trip-cover.css';

export default function TripCover({
  cover,
  trip,
  city,
  onBack,
}: {
  cover?: import('./trip-photos').Cover;
  trip?: Trip;
  city?: Destination;
  onBack: () => void;
}) {
  const photo = cover ?? cityPhoto(city?.adcode);
  const { startDate, endDate } = trip?.planningInput ?? {};
  const shortDate = (value: string) =>
    `${Number(value.slice(5, 7))}月${Number(value.slice(8, 10))}日`;
  const dateSummary = startDate
    ? `${shortDate(startDate)}${endDate && endDate !== startDate ? `–${shortDate(endDate)}` : ''}`
    : '';
  const tripContext = [city?.name, dateSummary].filter(Boolean).join(' · ');

  return (
    <>
      <header className="trip-cover" data-city={city?.adcode}>
        {photo && <img className="trip-cover-photo" src={photo.src} alt="" fetchPriority="high" />}
        <div className="trip-cover-toolbar">
          <button
            className="trip-detail-back"
            type="button"
            aria-label="返回我的行程"
            onClick={onBack}
          >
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
        </div>
        <div className="trip-cover-body">
          <div>
            {city && <p className="trip-cover-city">{city.name}</p>}
            <h1>{trip?.title ?? '行程详情'}</h1>
            {tripContext && <p className="trip-cover-context">{tripContext}</p>}
            {startDate && (
              <p className="trip-cover-dates">
                <time dateTime={startDate}>{startDate}</time>
                {endDate && endDate !== startDate && (
                  <>
                    {' '}
                    — <time dateTime={endDate}>{endDate}</time>
                  </>
                )}
              </p>
            )}
            {trip?.status === 'planned' && (
              <p className="trip-cover-summary">
                {trip.days.length} 天 · {trip.planningInput.selectedPlaceIds.length} 个地点
              </p>
            )}
          </div>
          {photo && (
            <small className="trip-cover-credit" title={`来源 ${photo.source}`}>
              {photo.credit}
            </small>
          )}
        </div>
      </header>
      {trip?.status === 'planned' && (
        <dl className="trip-cover-overview" aria-label="行程概览">
          <div>
            <dt>行程天数</dt>
            <dd>
              {trip.days.length}
              <span> 天</span>
            </dd>
          </div>
          <div>
            <dt>已选景点</dt>
            <dd>
              {trip.planningInput.selectedPlaceIds.length}
              <span> 处</span>
              {Boolean(trip.activities?.length) && (
                <small className="trip-cover-activities">
                  另有 {trip.activities?.length} 项活动
                </small>
              )}
            </dd>
          </div>
          <div>
            <dt>路线方式</dt>
            <dd>查看路线时选择</dd>
          </div>
        </dl>
      )}
    </>
  );
}
