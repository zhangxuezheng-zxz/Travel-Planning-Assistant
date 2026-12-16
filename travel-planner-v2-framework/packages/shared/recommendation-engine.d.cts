import type {
  PlanningInput,
  RecommendationPlace,
  RankedPlace,
  RecommendationPlan,
  PlaceRecommendationInput,
} from './src/recommendations.js' with { 'resolution-mode': 'import' };
import type { ScheduleDay } from './src/trips.js' with { 'resolution-mode': 'import' };
export const paceSettings: Record<
  'relaxed' | 'standard' | 'intensive',
  { start: number; budget: number; count: number; rest: number }
>;
export function rankPlaces(
  places: RecommendationPlace[],
  input: PlaceRecommendationInput,
): RankedPlace[];
export function generatePlan(
  places: RecommendationPlace[],
  input: PlanningInput,
): RecommendationPlan;
export function scheduleGroups(
  places: RecommendationPlace[],
  input: PlanningInput,
  groups: { date: string; placeIds: string[] }[],
  /** 按景点覆盖建议游览时长（分钟）；未提供的景点沿用建议时长。 */
  durations?: Record<string, number>,
): RecommendationPlan;
export function validateSchedule(
  places: RecommendationPlace[],
  input: PlanningInput,
  days: ScheduleDay[],
): void;
/** 固定交通预留，非高德实时路线。 */
export function estimateTransferMinutes(
  from: RecommendationPlace | null,
  to: RecommendationPlace,
  mode: PlanningInput['transportMode'],
): number;
