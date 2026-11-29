import type { BPlaces } from '@travel/shared';
import { formatDistanceMeters } from './trip-map-routes';
import './trip-transit.css';

/** 步行/自驾的逐段路线指引（数据来自服务端 /routes/preview 的 steps 字段）。 */
export default function TripRouteSteps({ steps }: { steps?: BPlaces.RouteStep[] }) {
  if (!steps?.length)
    return <p className="trip-route-loading">暂无分段路线信息，可打开高德查看导航。</p>;
  return (
    <ol className="trip-route-instructions" aria-label="详细路线指引">
      {steps.map((step, index) => (
        <li key={index}>
          <span className="trip-route-step-number">{index + 1}</span>
          <div>
            <strong>{step.instruction}</strong>
            {step.road && <span>{step.road}</span>}
            <small>
              {[
                step.distanceMeters !== undefined ? formatDistanceMeters(step.distanceMeters) : '',
                step.durationMinutes !== undefined
                  ? `约 ${Math.max(1, step.durationMinutes)} 分钟`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
        </li>
      ))}
    </ol>
  );
}
