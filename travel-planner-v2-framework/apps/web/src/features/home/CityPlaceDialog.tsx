import { useEffect, useRef } from 'react';
import type { Place } from '@travel/shared';
import TripPlaceCard from '../trip-create/TripPlaceCard';
import { navigationUrl } from '../trip-create/trip-map-routes';
import '../trip-create/trip-detail.css';

export default function CityPlaceDialog({ place, onClose }: { place: Place; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      className="city-place-dialog trip-detail"
      ref={dialog}
      aria-label={place.name}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <TripPlaceCard place={place} directions={navigationUrl(place, 'walking')} onClose={onClose} />
    </dialog>
  );
}
