import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { BPlaces } from '@travel/shared';
import { RouteDetails } from './RouteDisclosure';
import { transportNames, type RouteResult } from './trip-map-routes';

const transportIcons: Record<BPlaces.RouteMode, string> = {
  walking:
    'M14 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM7 21l4-7m3 3 3 4M7 12l4-4 4 1 2 4h3m-9-5-1 6 4 3',
  driving: 'm5 11 2-5h10l2 5M4 18v2m16-2v2M4 11h16v7H4zM7 14h1m8 0h1',
  transit: 'M6 7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v11H6zM6 12h12M8 18l-2 3m10-3 2 3M9 15h.01m6 0h.01',
  cycling:
    'M9 17a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm14 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5 17l4-8h7l-3 8H5m14 0-4-12h3M7 9h4',
};

function TransportIcon({ mode }: { mode: BPlaces.RouteMode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={transportIcons[mode]} />
    </svg>
  );
}

function DropArrow() {
  return (
    <svg
      className="trip-leg-chevron"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

export default function TripLegControls({
  children,
  endpoints,
  mode,
  onModeChange,
  origin,
  destination,
  route,
}: {
  children: ReactNode;
  endpoints?: string;
  mode: BPlaces.RouteMode;
  onModeChange: (mode: BPlaces.RouteMode) => void;
  origin?: BPlaces.Coordinates | null;
  destination?: BPlaces.Coordinates | null;
  route?: RouteResult;
}) {
  const [panel, setPanel] = useState<'modes' | 'details' | null>(null);
  const id = useId();
  const modeTrigger = useRef<HTMLButtonElement>(null);
  const detailsTrigger = useRef<HTMLButtonElement>(null);
  const selectedOption = useRef<HTMLButtonElement>(null);
  const available = Boolean(origin && destination);
  const showModes = available && panel === 'modes';
  const showDetails = available && panel === 'details';

  useEffect(() => {
    if (showModes) selectedOption.current?.focus();
  }, [showModes]);

  return (
    <div
      className="trip-leg-row"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !panel) return;
        event.stopPropagation();
        setPanel(null);
        (panel === 'modes' ? modeTrigger : detailsTrigger).current?.focus();
      }}
    >
      {endpoints && <span className="trip-leg-lines trip-leg-endpoints">{endpoints}</span>}
      {children}
      <button
        className="trip-leg-mode"
        type="button"
        ref={modeTrigger}
        disabled={!available}
        aria-label={`交通方式：${transportNames[mode]}`}
        aria-expanded={showModes}
        aria-controls={`${id}-modes`}
        onClick={() => setPanel(showModes ? null : 'modes')}
      >
        <TransportIcon mode={mode} />
        <DropArrow />
      </button>
      <button
        className="trip-leg-details-toggle"
        type="button"
        ref={detailsTrigger}
        disabled={!available}
        aria-expanded={showDetails}
        aria-controls={`${id}-details`}
        onClick={() => setPanel(showDetails ? null : 'details')}
      >
        乘车详情 <DropArrow />
      </button>
      <div
        className="trip-leg-mode-options"
        id={`${id}-modes`}
        hidden={!showModes}
        role="group"
        aria-label="选择交通方式"
      >
        {(Object.keys(transportNames) as BPlaces.RouteMode[]).map((option) => (
          <button
            type="button"
            key={option}
            aria-pressed={mode === option}
            ref={mode === option ? selectedOption : null}
            onClick={() => {
              if (mode !== option) onModeChange(option);
              setPanel(null);
              modeTrigger.current?.focus();
            }}
          >
            <TransportIcon mode={option} />
            {transportNames[option]}
          </button>
        ))}
      </div>
      <div className="trip-leg-details-panel" id={`${id}-details`} hidden={!showDetails}>
        {showDetails && origin && destination && (
          <RouteDetails mode={mode} route={route} origin={origin} destination={destination} />
        )}
      </div>
    </div>
  );
}
