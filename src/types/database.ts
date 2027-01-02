export type AccentTheme = 'mono' | 'blue' | 'lime' | 'orange' | 'violet';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type FoodSource = 'user' | 'open_food_facts' | 'ai_label' | 'ai_meal';

export type AppTab = 'today' | 'gym' | 'food' | 'progress' | 'coach';

export interface Profile {
  user_id: string;
  kcal_goal: number;
  protein_goal: number;
  fat_goal: number;
  carbs_goal: number;
  protein_per_kg: number;
  carbs_per_kg: number;
  rest_seconds: number;
  theme: AccentTheme;
  display_name: string | null;
  sex: 'male' | 'female' | null;
  age: number | null;
  height_cm: number | null;
  goal: 'lose' | 'maintain' | 'gain' | null;
  target_weight_kg: number | null;
  reminder_workout_time: string | null;
  reminder_weigh_time: string | null;
  reminder_water_time?: string | null;
  water_goal_ml?: number;
  timezone: string | null;
  reminder_workout_last_sent: string | null;
  reminder_weigh_last_sent: string | null;
  reminder_water_last_sent?: string | null;
  updated_at: string;
}

export interface WaterLog {
  id: string;
  user_id: string;
  log_date: string;
  amount_ml: number;
  created_at: string;
}

export interface BodyMeasurement {
  id: string;
  user_id: string;
  log_date: string;
  waist_cm: number | null;
  chest_cm: number | null;
  hips_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
  created_at: string;
}

export interface Exercise {
  id: string;
  user_id: string;
  name: string;
  muscle_group: string;
  is_default: boolean;
  created_at: string;
}

export interface WorkoutTemplate {
  id: string;
  user_id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface WorkoutTemplateItem {
  id: string;
  user_id: string;
  template_id: string;
  exercise_id: string;
  sort_order: number;
  target_sets: number;
  target_reps: number;
}

export interface WorkoutSchedule {
  user_id: string;
  weekday: number;
  template_id: string;
  updated_at: string;
}

export interface Workout {
  id: string;
  user_id: string;
  template_id: string | null;
  name: string;
  started_at: string;
  finished_at: string;
  created_at: string;
}

export interface WorkoutSet {
  id: string;
  user_id: string;
  workout_id: string;
  exercise_id: string;
  set_number: number;
  weight: number;
  reps: number;
  completed: boolean;
  created_at: string;
}

export interface FoodItem {
  id: string;
  user_id: string;
  name: string;
  barcode: string | null;
  kcal_per_100: number;
  protein_per_100: number;
  fat_per_100: number;
  carbs_per_100: number;
  source: FoodSource;
  is_favorite: boolean;
  last_used_at: string;
  created_at: string;
}

export interface FoodLog {
  id: string;
  user_id: string;
  log_date: string;
  meal_type: MealType;
  food_id: string | null;
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  created_at: string;
}

export interface WeightLog {
  id: string;
  user_id: string;
  log_date: string;
  weight_kg: number;
  created_at: string;
}

export interface ActiveSetDraft {
  id: string;
  weight: string;
  reps: string;
  completed: boolean;
  completedAt?: string;
}

export interface ActiveExerciseDraft {
  exerciseId: string;
  name: string;
  sets: ActiveSetDraft[];
}

export interface ActiveWorkoutDraft {
  id: string;
  user_id: string;
  templateId: string | null;
  name: string;
  startedAt: string;
  exercises: ActiveExerciseDraft[];
}

export interface AiFoodParsedItem {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  confidence?: 'high' | 'medium' | 'low';
  note?: string;
}
