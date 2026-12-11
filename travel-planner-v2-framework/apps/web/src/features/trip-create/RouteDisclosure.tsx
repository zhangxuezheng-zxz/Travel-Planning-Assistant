import { useState } from 'react';
import type { BPlaces } from '@travel/shared';
import type { RouteResult } from './trip-map-routes';
import TripRouteInstructions from './TripRouteInstructions';
import TripRouteSteps from './TripRouteSteps';
import TripTransitSteps from './TripTransitSteps';

interface RouteDetailsProps {
  mode: BPlaces.RouteMode;
  origin: BPlaces.Coordinates;
  destination: BPlaces.Coordinates;
  route?: RouteResult;
}

export function RouteDetails({ mode, origin, destination, route }: RouteDetailsProps) {
  const preview = route === 'unavailable' ? undefined : route;
  if (mode === 'transit') return <TripTransitSteps steps={preview?.transitSteps} />;
  if (preview?.steps?.length) return <TripRouteSteps steps={preview.steps} />;
  return (
    <TripRouteInstructions
      key={`${mode}:${origin.longitude},${origin.latitude}:${destination.longitude},${destination.latitude}`}
      mode={mode}
      origin={origin}
      destination={destination}
    />
  );
}

export default function RouteDisclosure(props: RouteDetailsProps) {
  const [open, setOpen] = useState(false);
  return (
    <details className="trip-route-details" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{props.mode === 'transit' ? '乘车详情' : '路线详情'}</summary>
      {open && <RouteDetails {...props} />}
    </details>
  );
}
