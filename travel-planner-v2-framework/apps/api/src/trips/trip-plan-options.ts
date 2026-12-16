export interface TripPlanProgress {
  checkedRoutes: number;
  fetchedRoutes: number;
  phase: 'routing' | 'validating' | 'saving';
}
export interface TripPlanOptions {
  requireVerified?: boolean;
  /** 单日编辑只校验变更日期，避免其他日期已有冲突阻止分天修正。 */
  editedDates?: ReadonlySet<string>;
  context?: TripRoutingContext;
  onRouteValidity?: (validUntil: number) => void;
  signal?: AbortSignal;
  refine?: boolean;
  onProgress?: (value: TripPlanProgress) => void;
  onCommitting?: () => void;
}
import type { TransportTicket, TripStay } from '@travel/shared' with {
  'resolution-mode': 'import',
};
export interface TripRoutingContext {
  tickets: TransportTicket[];
  stays: TripStay[];
}
