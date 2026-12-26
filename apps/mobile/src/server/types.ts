/**
 * What the dish routes of the server send and take (services/api, all under /v1).
 * Written by hand from its schemas; when they change, change these with them.
 */

import type { MealPlan, MealPlanInput } from '../api/types';

export type FoodLimit = 'meat_and_fish' | 'pork' | 'beef' | 'fish' | 'shellfish' | 'dairy' | 'spicy';

export interface DishSummary {
  /** The catalog number, the same as in the bundled data. */
  id: number;
  name: string;
  home_country: string;
  region: string;
  description: string;
  /** 1 (most US diners know it) to 4 (few do). */
  us_familiarity: number;
}

export interface Onboarding {
  state: 'pending' | 'complete';
  food_limits: FoodLimit[];
  loved_dishes: DishSummary[];
}

/** Replaces all answers.  `completed: false` never undoes a finished onboarding. */
export interface OnboardingUpdate {
  food_limits: FoodLimit[];
  loved_dish_ids: number[];
  completed: boolean;
}

/** `price_limit_cents`: null is any price.  Left out of a PUT, the server sets $25. */
export type PlanInput = MealPlanInput & { price_limit_cents: number | null };
export type Plan = MealPlan & { price_limit_cents: number | null };

export interface Schedule {
  meals: Plan[];
}

export interface ScheduleUpdate {
  time_zone: string;
  meals: PlanInput[];
}

export interface ServerArea {
  id: string;
  name: string;
  group: string;
  dish_count: number;
  place_count: number;
  /** Enough places and dishes for a real choice. */
  ready: boolean;
}

export type PickKind = 'familiar' | 'adjacent' | 'broader' | 'well_known';

export interface PickOption {
  offering_id: string;
  place_id: string;
  place_name: string;
  area: string;
  dish_id: number;
  dish_name: string;
  pick_kind: PickKind;
  score: number;
  /** [latitude, longitude] of the restaurant; null when only roughly known. */
  place_point: [number, number] | null;
}

export interface OptionsRequest {
  meal_window_key: string;
  area: string;
  /** Also places in neighboring areas. */
  nearby: boolean;
  /** What could follow an Another on the open pick; without it an open pick has no options. */
  after_another?: boolean;
  /** What could take the place of a pick opened before the day of its lunch.  Not together with `after_another`. */
  repick?: boolean;
  /** What a price raise to this amount would give. */
  price_limit_cents?: number;
}

export interface PickOptions {
  session_id: string | null;
  picks_left: number;
  /** Best first.  Empty when none are left. */
  options: PickOption[];
}

export interface DishCard {
  id: number;
  name: string;
  home_country: string;
  region: string;
  description: string;
  /** The menu's own words.  Empty once the restaurant's offering is withdrawn. */
  menu_names: string[];
  price_cents: number | null;
  /** "15:00". */
  open_until: string | null;
  pick_kind: PickKind;
  is_new: boolean;
  /** Set only when it is true. */
  like_dish: { id: number; name: string } | null;
  shared_ingredients: string[];
}

export interface ServerProposal {
  id: string;
  place_id: string;
  place_name: string;
  kind_of_proposal: 'restaurant' | 'dish';
  dish: DishCard | null;
  address: string | null;
  sequence_number: number;
}

export type Blocker = 'food_limits' | 'price' | 'hours' | 'holiday' | 'already_seen' | 'none_published' | 'unsuitable';

export interface NothingFits {
  /** The most common first. */
  blocked_by: Blocker[];
  price_raise: { price_limit_cents: number; dish_count: number } | null;
}

export type SessionState = 'active' | 'accepted' | 'skipped' | 'exhausted' | 'no_candidates';

export interface ServerSession {
  id: string;
  meal_window_key: string;
  state: SessionState;
  current_proposal: ServerProposal | null;
  area: string | null;
  /** Picks that can still be answered, the open one included. */
  picks_left: number | null;
  nothing_fits: NothingFits | null;
}

export interface SessionRequest {
  meal_window_key: string;
  area: string;
  offering_id?: string;
  /** On the day of the lunch, `offering_id` may take the place of a pick opened before that day. */
  repick?: boolean;
}

export type DishResponse = 'go' | 'another' | 'not_today';

export interface DishResponseResult {
  response: DishResponse;
  session_state: SessionState;
  next_proposal: ServerProposal | null;
  no_candidates: boolean;
}

/** `ate_other` takes a dish number or the user's own words; the others take neither. */
export type MealAnswer =
  | { outcome: 'ate_pick' | 'didnt_go' }
  | { outcome: 'ate_other'; dish_id: number }
  | { outcome: 'ate_other'; dish_name: string };

export interface ServerMeal {
  id: string;
  proposal_id: string;
  session_id: string;
  meal_window_key: string;
  place_id: string;
  place_name: string;
  outcome: 'ate_pick' | 'ate_other' | 'didnt_go';
  /** What was eaten; null for a dish that is not in the catalog. */
  dish: DishSummary | null;
  /** The words to show; null for didnt_go. */
  dish_name: string | null;
  enjoyment_answered: boolean;
  enjoyed: boolean | null;
  is_new: boolean;
  is_first_pick: boolean;
  corrected: boolean;
  confirmed_at: string;
}

export interface PendingMeal {
  session_id: string;
  proposal_id: string;
  meal_window_key: string;
  place_id: string;
  place_name: string;
  address: string | null;
  dish: DishSummary;
}
