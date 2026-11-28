import { useState } from 'react';
import type { BPlaces } from '@travel/shared';
import type { RouteResult } from './trip-map-routes';
import TripRouteInstructions from './TripRouteInstructions';
import TripRouteSteps from './TripRouteSteps';
import TripTransitSteps from './TripTransitSteps';

export default function RouteDisclosure({
  mode,
  origin,
  destination,
  route,
}: {
  mode: BPlaces.RouteMode;
  origin: BPlaces.Coordinates;
  destination: BPlaces.Coordinates;
  route?: RouteResult;
}) {
  const [open, setOpen] = useState(false);
  const preview = route === 'unavailable' ? undefined : route;
  return (
    <details className="trip-route-details" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{mode === 'transit' ? '乘车详情' : '路线详情'}</summary>
      {open &&
        (mode === 'transit' ? (
          <TripTransitSteps steps={preview?.transitSteps} />
        ) : preview?.steps?.length ? (
          <TripRouteSteps steps={preview.steps} />
        ) : (
          <TripRouteInstructions
            key={`${mode}:${origin.longitude},${origin.latitude}:${destination.longitude},${destination.latitude}`}
            mode={mode}
            origin={origin}
            destination={destination}
          />
        ))}
    </details>
  );
}
