import { createContext } from 'react';
import type { Stage } from './tour';

export const TourContext = createContext<{
  tripPending: boolean;
  finishTrip: () => void;
  replay: (stage: Stage) => void;
} | null>(null);
