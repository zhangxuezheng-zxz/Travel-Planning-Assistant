export type * as BPlaces from './b-places.js';
export type {
  TransportTicket,
  TransportTicketInput,
  TripLogistics,
  LogisticsDay,
  TripReplanJob,
  VerifiedTripPlan,
} from './transport.js';
export type * as BRecommendations from './b-recommendations.js';
export type { TripChatPlace, TripChatContext, TripChatContextPage } from './trip-chat-context.js';
export type {
  PackingSuggestion,
  PackingWeatherDay,
  PackingWeather,
  PackingSuggestions,
  PackingList,
  PackingReminder,
  AddPackingItems,
} from './packing.js';

export interface ApiHealth {
  status: 'ok';
  service: 'travel-planner-api';
}
export type { Coordinates, Destination, Place, PageResult } from './places.js';

export interface ApiReady {
  status: 'ready';
  database: 'ok';
}

export interface ApiNotReady {
  status: 'unavailable';
  database: 'not-ready';
}

export type {
  ApiErrorResponse,
  LoginRequest,
  LoginResponse,
  PublicUser,
  RegisterRequest,
  RegisterResponse,
  TravelPreferences,
  UpdateProfileRequest,
  ContactChannel,
  VerificationPurpose,
  VerificationResponse,
} from './auth.js';

export type {
  Theme,
  TripPace,
  TransportMode,
  DraftPlanningInput,
  ScheduleItem,
  ScheduleDay,
  Trip,
  TripActivity,
  TripActivityInput,
  CreateTripRequest,
  UpdateTripRequest,
  UpdateTripSelectionsRequest,
  TripList,
  TripBookingStatus,
  TripPackingItem,
  StayLocation,
  ReminderSettings,
  TripStateDocument,
  TripStay,
  TripStayInput,
  TripStayList,
  TripFootprintStop,
  TripFootprintStopKind,
  TripFootprintStopState,
  TripFootprintsOverview,
  TripFootprintsSyncResult,
} from './trips.js';

export type {
  PlanningInput,
  RecommendationWarning,
  RecommendationPlace,
  RankedPlace,
  PlaceRecommendationInput,
  RecommendationPlan,
  Proposal,
} from './recommendations.js';

export type {
  CoordinateSystem,
  CreateFootprintInput,
  FootprintEntry,
  FootprintListPage,
  FootprintMapCity,
  FootprintMapData,
  FootprintMapLocation,
  FootprintMapProvince,
  FootprintMedia,
  FootprintMediaKind,
  FootprintPlaceSearchResult,
  MediaAsset,
} from './footprints.js';

export type { CreateJournalInput, Journal, JournalListPage } from './journals.js';

export type {
  ChatContext,
  ChatMessage,
  ChatNotice,
  ChatReply,
  ChatRequest,
  ChatRole,
} from './chat.js';
