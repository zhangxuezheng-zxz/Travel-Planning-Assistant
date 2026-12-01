import { useEffect, useState } from 'react';
import type { BPlaces } from '@travel/shared';
import { searchAmapRouteInstructions, type AmapRouteInstruction } from '../footprints/map-adapter';
import TripTransitSteps from './TripTransitSteps';

export default function TripRouteInstructions({
  mode,
  origin,
  destination,
  transitSteps,
}: {
  mode: BPlaces.RouteMode;
  origin: BPlaces.Coordinates;
  destination: BPlaces.Coordinates;
  transitSteps?: BPlaces.TransitStep[];
}) {
  const [steps, setSteps] = useState<AmapRouteInstruction[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (mode === 'transit') return;
    let current = true;
    void searchAmapRouteInstructions(mode, origin, destination)
      .then((result) => {
        if (current) setSteps(result);
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [destination, mode, origin]);

  if (mode === 'transit') return <TripTransitSteps steps={transitSteps} />;
  if (error) return <p className="trip-route-loading">详细路线暂不可用，可打开高德查看导航。</p>;
  if (!steps)
    return (
      <p className="trip-route-loading" role="status">
        正在查询详细路线…
      </p>
    );
  if (!steps.length)
    return <p className="trip-route-loading">暂无分段路线信息，可打开高德继续导航。</p>;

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
                step.distanceMeters !== null
                  ? step.distanceMeters >= 1000
                    ? (step.distanceMeters / 1000).toFixed(1) + ' 公里'
                    : step.distanceMeters + ' 米'
                  : '',
                step.durationSeconds !== null
                  ? '约 ' + Math.max(1, Math.round(step.durationSeconds / 60)) + ' 分钟'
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
