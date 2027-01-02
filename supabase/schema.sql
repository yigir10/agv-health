-- AGV HEALTH — полная схема базы данных (идемпотентная)
-- Выполните целиком в Supabase: SQL Editor -> New query -> Run

create extension if not exists pgcrypto;

-- 1. Профиль и настройки пользователя
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kcal_goal integer not null default 2200 check (kcal_goal between 500 and 10000),
  protein_goal integer not null default 150 check (protein_goal between 0 and 600),
  fat_goal integer not null default 70 check (fat_goal between 0 and 400),
  carbs_goal integer not null default 240 check (carbs_goal between 0 and 1200),
  protein_per_kg numeric(4,1) not null default 2.0 check (protein_per_kg between 0 and 10),
  carbs_per_kg numeric(4,1) not null default 3.0 check (carbs_per_kg between 0 and 20),
  rest_seconds integer not null default 90 check (rest_seconds between 15 and 600),
  theme text not null default 'mono' check (theme in ('mono', 'blue', 'lime', 'orange', 'violet')),
  updated_at timestamptz not null default now()
);

-- 2. Справочник упражнений
create table if not exists public.exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  muscle_group text not null default 'Общее',
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_exercises_user on public.exercises(user_id);

-- 3. Шаблоны тренировок
create table if not exists public.workout_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_templates_user on public.workout_templates(user_id);

-- 4. Упражнения внутри шаблона
create table if not exists public.workout_template_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  template_id uuid not null references public.workout_templates(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  sort_order integer not null default 0,
  target_sets integer not null default 3 check (target_sets between 1 and 20),
  target_reps integer not null default 10 check (target_reps between 1 and 100)
);
create index if not exists idx_template_items_tpl on public.workout_template_items(template_id);

-- 5. Выполненные тренировки
create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  template_id uuid references public.workout_templates(id) on delete set null,
  name text not null,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists idx_workouts_user_date on public.workouts(user_id, finished_at desc);

-- 6. Выполненные подходы
create table if not exists public.workout_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_id uuid not null references public.workouts(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  set_number integer not null check (set_number >= 1),
  weight numeric(7,2) not null default 0 check (weight >= 0),
  reps integer not null default 0 check (reps >= 0),
  completed boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists idx_sets_user_exercise on public.workout_sets(user_id, exercise_id, created_at desc);
create index if not exists idx_sets_workout on public.workout_sets(workout_id);

-- 7. Личная база продуктов и блюд
create table if not exists public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  barcode text,
  kcal_per_100 numeric(7,2) not null default 0 check (kcal_per_100 >= 0),
  protein_per_100 numeric(6,2) not null default 0 check (protein_per_100 >= 0),
  fat_per_100 numeric(6,2) not null default 0 check (fat_per_100 >= 0),
  carbs_per_100 numeric(6,2) not null default 0 check (carbs_per_100 >= 0),
  source text not null default 'user' check (source in ('user', 'open_food_facts', 'ai_label', 'ai_meal')),
  is_favorite boolean not null default false,
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists idx_foods_user_barcode
  on public.foods(user_id, barcode) where barcode is not null;
create index if not exists idx_foods_user_recent on public.foods(user_id, last_used_at desc);

-- 8. Дневник питания (хранит снимок КБЖУ на момент записи)
create table if not exists public.food_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  meal_type text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  food_id uuid references public.foods(id) on delete set null,
  name text not null,
  grams numeric(7,1) not null default 100 check (grams > 0),
  kcal numeric(7,1) not null default 0 check (kcal >= 0),
  protein numeric(6,1) not null default 0 check (protein >= 0),
  fat numeric(6,1) not null default 0 check (fat >= 0),
  carbs numeric(6,1) not null default 0 check (carbs >= 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_food_logs_user_date on public.food_logs(user_id, log_date);

-- 9. Журнал веса тела
create table if not exists public.weight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  weight_kg numeric(5,2) not null check (weight_kg between 20 and 350),
  created_at timestamptz not null default now(),
  unique (user_id, log_date)
);
create index if not exists idx_weight_logs_user_date on public.weight_logs(user_id, log_date desc);

-- RLS для всех таблиц (доступ строго к своим записям)
alter table public.profiles enable row level security;
alter table public.exercises enable row level security;
alter table public.workout_templates enable row level security;
alter table public.workout_template_items enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_sets enable row level security;
alter table public.foods enable row level security;
alter table public.food_logs enable row level security;
alter table public.weight_logs enable row level security;

drop policy if exists "profiles_own" on public.profiles;
create policy "profiles_own" on public.profiles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "exercises_own" on public.exercises;
create policy "exercises_own" on public.exercises
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "templates_own" on public.workout_templates;
create policy "templates_own" on public.workout_templates
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "template_items_own" on public.workout_template_items;
create policy "template_items_own" on public.workout_template_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "workouts_own" on public.workouts;
create policy "workouts_own" on public.workouts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "sets_own" on public.workout_sets;
create policy "sets_own" on public.workout_sets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "foods_own" on public.foods;
create policy "foods_own" on public.foods
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "food_logs_own" on public.food_logs;
create policy "food_logs_own" on public.food_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "weight_logs_own" on public.weight_logs;
create policy "weight_logs_own" on public.weight_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Автосоздание профиля и базовых упражнений при регистрации нового пользователя
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  insert into public.exercises (user_id, name, muscle_group, is_default) values
    (new.id, 'Жим штанги лёжа', 'Грудь', true),
    (new.id, 'Жим гантелей на наклонной', 'Грудь', true),
    (new.id, 'Сведение рук в кроссовере', 'Грудь', true),
    (new.id, 'Подтягивания', 'Спина', true),
    (new.id, 'Тяга верхнего блока', 'Спина', true),
    (new.id, 'Тяга штанги в наклоне', 'Спина', true),
    (new.id, 'Тяга горизонтального блока', 'Спина', true),
    (new.id, 'Приседания со штангой', 'Ноги', true),
    (new.id, 'Жим ногами', 'Ноги', true),
    (new.id, 'Румынская тяга', 'Ноги', true),
    (new.id, 'Разгибания ног в тренажёре', 'Ноги', true),
    (new.id, 'Сгибания ног в тренажёре', 'Ноги', true),
    (new.id, 'Подъём на носки стоя', 'Ноги', true),
    (new.id, 'Жим гантелей сидя', 'Плечи', true),
    (new.id, 'Махи гантелями в стороны', 'Плечи', true),
    (new.id, 'Подъём штанги на бицепс', 'Руки', true),
    (new.id, 'Разгибания рук на блоке', 'Руки', true),
    (new.id, 'Скручивания на пресс', 'Пресс', true);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles
  add column if not exists protein_per_kg numeric(4,1) not null default 2.0 check (protein_per_kg between 0 and 10),
  add column if not exists carbs_per_kg numeric(4,1) not null default 3.0 check (carbs_per_kg between 0 and 20);

-- Автоматический пересчёт нормы белков и углеводов от последнего веса:
-- белки = вес * protein_per_kg, углеводы = вес * carbs_per_kg.
create or replace function public.recalc_macro_goals_from_weight()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_user uuid;
  latest_weight numeric;
begin
  if tg_op = 'DELETE' then
    target_user := old.user_id;
  else
    target_user := new.user_id;
  end if;

  select weight_kg
    into latest_weight
    from public.weight_logs
   where user_id = target_user
   order by log_date desc
   limit 1;

  if latest_weight is not null then
    update public.profiles
       set protein_goal = least(600, greatest(0, round(latest_weight * protein_per_kg)))::integer,
           carbs_goal = least(1200, greatest(0, round(latest_weight * carbs_per_kg)))::integer,
           updated_at = now()
     where user_id = target_user;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function public.apply_macro_rates_to_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  latest_weight numeric;
begin
  if new.protein_per_kg is distinct from old.protein_per_kg
     or new.carbs_per_kg is distinct from old.carbs_per_kg then
    select weight_kg
      into latest_weight
      from public.weight_logs
     where user_id = new.user_id
     order by log_date desc
     limit 1;

    if latest_weight is not null then
      new.protein_goal := least(600, greatest(0, round(latest_weight * new.protein_per_kg)))::integer;
      new.carbs_goal := least(1200, greatest(0, round(latest_weight * new.carbs_per_kg)))::integer;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_weight_logs_recalc_macros on public.weight_logs;
create trigger on_weight_logs_recalc_macros
  after insert or update or delete on public.weight_logs
  for each row execute function public.recalc_macro_goals_from_weight();

drop trigger if exists on_profiles_apply_macro_rates on public.profiles;
create trigger on_profiles_apply_macro_rates
  before update of protein_per_kg, carbs_per_kg on public.profiles
  for each row execute function public.apply_macro_rates_to_profile();

-- Пересчитать цели для уже сохранённых записей веса.
update public.profiles p
   set protein_goal = least(600, greatest(0, round(w.weight_kg * p.protein_per_kg)))::integer,
       carbs_goal = least(1200, greatest(0, round(w.weight_kg * p.carbs_per_kg)))::integer,
       updated_at = now()
  from (
    select distinct on (user_id) user_id, weight_kg
      from public.weight_logs
     order by user_id, log_date desc
  ) w
 where p.user_id = w.user_id;

-- Настройки ИИ: выбранный сервис и модель.
create table if not exists public.ai_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'gemini' check (provider in ('gemini', 'openai', 'anthropic')),
  model text check (model is null or char_length(model) <= 120),
  updated_at timestamptz not null default now()
);

-- API-ключи пользователя: хранятся по сервисам; ключ можно заменить новым.
create table if not exists public.ai_keys (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gemini', 'openai', 'anthropic')),
  api_key text not null check (char_length(api_key) between 8 and 500),
  created_at timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table public.ai_settings
  add column if not exists model text check (model is null or char_length(model) <= 120);

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'ai_settings'
      and column_name = 'api_key'
  ) then
    insert into public.ai_keys (user_id, provider, api_key, created_at)
    select user_id, provider, api_key, updated_at
    from public.ai_settings
    where api_key is not null
    on conflict (user_id, provider) do nothing;

    alter table public.ai_settings drop column api_key;
  end if;
end;
$$;

alter table public.ai_settings enable row level security;
revoke all on table public.ai_settings from public, anon, authenticated;
grant select, insert, update, delete on table public.ai_settings to service_role;

alter table public.ai_keys enable row level security;
revoke all on table public.ai_keys from public, anon, authenticated, service_role;
grant select on table public.ai_keys to service_role;

drop function if exists public.save_ai_settings(text, text);
drop function if exists public.save_ai_key(text, text);
drop function if exists public.delete_ai_key(text);
drop function if exists public.get_ai_settings_status();
drop function if exists public.delete_ai_settings();

create or replace function public.save_ai_settings(
  p_provider text,
  p_model text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_provider text := lower(trim(coalesce(p_provider, 'gemini')));
  v_model text := nullif(trim(coalesce(p_model, '')), '');
begin
  if v_user is null then
    raise exception 'Требуется авторизация.' using errcode = '28000';
  end if;
  if v_provider not in ('gemini', 'openai', 'anthropic') then
    raise exception 'Неизвестный ИИ-сервис.' using errcode = '22023';
  end if;
  if v_model is not null and char_length(v_model) > 120 then
    raise exception 'Слишком длинное название модели.' using errcode = '22023';
  end if;

  insert into public.ai_settings (user_id, provider, model, updated_at)
  values (v_user, v_provider, v_model, now())
  on conflict (user_id) do update
    set provider = excluded.provider,
        model = excluded.model,
        updated_at = now();
end;
$$;

create or replace function public.save_ai_key(
  p_provider text,
  p_api_key text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_provider text := lower(trim(coalesce(p_provider, 'gemini')));
  v_key text := trim(coalesce(p_api_key, ''));
begin
  if v_user is null then
    raise exception 'Требуется авторизация.' using errcode = '28000';
  end if;
  if v_provider not in ('gemini', 'openai', 'anthropic') then
    raise exception 'Неизвестный ИИ-сервис.' using errcode = '22023';
  end if;
  if char_length(v_key) < 8 or char_length(v_key) > 500 then
    raise exception 'Некорректная длина API-ключа.' using errcode = '22023';
  end if;

  insert into public.ai_keys (user_id, provider, api_key)
  values (v_user, v_provider, v_key)
  on conflict (user_id, provider) do update
    set api_key = excluded.api_key;
end;
$$;

create or replace function public.delete_ai_key(
  p_provider text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_provider text := lower(trim(coalesce(p_provider, 'gemini')));
begin
  if v_user is null then
    raise exception 'Требуется авторизация.' using errcode = '28000';
  end if;
  if v_provider not in ('gemini', 'openai', 'anthropic') then
    raise exception 'Неизвестный ИИ-сервис.' using errcode = '22023';
  end if;

  delete from public.ai_keys
   where user_id = v_user
     and provider = v_provider;
end;
$$;

create or replace function public.get_ai_settings_status()
returns table (
  provider text,
  model text,
  has_key boolean,
  saved_providers text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(s.provider, 'gemini') as provider,
    s.model,
    exists (
      select 1
      from public.ai_keys k
      where k.user_id = u.uid
        and k.provider = coalesce(s.provider, 'gemini')
    ) as has_key,
    coalesce(
      (
        select array_agg(k.provider order by k.provider)
        from public.ai_keys k
        where k.user_id = u.uid
      ),
      array[]::text[]
    ) as saved_providers
  from (select auth.uid() as uid) u
  left join public.ai_settings s on s.user_id = u.uid;
$$;

revoke all on function public.save_ai_settings(text, text) from public, anon;
revoke all on function public.save_ai_key(text, text) from public, anon;
revoke all on function public.delete_ai_key(text) from public, anon;
revoke all on function public.get_ai_settings_status() from public, anon;
grant execute on function public.save_ai_settings(text, text) to authenticated;
grant execute on function public.save_ai_key(text, text) to authenticated;
grant execute on function public.delete_ai_key(text) to authenticated;
grant execute on function public.get_ai_settings_status() to authenticated;

-- Расписание тренировок по дням недели (1 = понедельник ... 7 = воскресенье).
create table if not exists public.workout_schedule (
  user_id uuid not null references auth.users(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  template_id uuid not null references public.workout_templates(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (user_id, weekday)
);
create index if not exists idx_workout_schedule_user on public.workout_schedule(user_id);
alter table public.workout_schedule enable row level security;
revoke all on table public.workout_schedule from public, anon;
grant select, insert, update, delete on table public.workout_schedule to authenticated;
drop policy if exists "workout_schedule_own" on public.workout_schedule;
create policy "workout_schedule_own" on public.workout_schedule
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Чат с ИИ-коучем (история сохраняется).
create table if not exists public.coach_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 8000),
  created_at timestamptz not null default now()
);
create index if not exists idx_coach_messages_user_created on public.coach_messages(user_id, created_at);
alter table public.coach_messages enable row level security;
revoke all on table public.coach_messages from public, anon;
grant select, insert, delete on table public.coach_messages to authenticated;
grant select, insert, delete on table public.coach_messages to service_role;
drop policy if exists "coach_messages_own" on public.coach_messages;
create policy "coach_messages_own" on public.coach_messages
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Память коуча (факты о пользователе) и токены сообщений.
create table if not exists public.coach_memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 300),
  created_at timestamptz not null default now()
);
create index if not exists idx_coach_memories_user on public.coach_memories(user_id, created_at);
alter table public.coach_memories enable row level security;
revoke all on table public.coach_memories from public, anon;
grant select, insert, delete on table public.coach_memories to authenticated;
grant select, insert, delete on table public.coach_memories to service_role;
drop policy if exists "coach_memories_own" on public.coach_memories;
create policy "coach_memories_own" on public.coach_memories
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
alter table public.coach_messages add column if not exists tokens integer not null default 0;

-- 10. Личные данные профиля (миграция, идемпотентно)
alter table public.profiles add column if not exists display_name text;
alter table public.profiles add column if not exists sex text;
alter table public.profiles add column if not exists age integer;
alter table public.profiles add column if not exists height_cm numeric(5,1);
alter table public.profiles add column if not exists goal text;
alter table public.profiles add column if not exists target_weight_kg numeric(5,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_sex_check') then
    alter table public.profiles
      add constraint profiles_sex_check check (sex is null or sex in ('male', 'female'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_age_check') then
    alter table public.profiles
      add constraint profiles_age_check check (age is null or age between 10 and 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_height_cm_check') then
    alter table public.profiles
      add constraint profiles_height_cm_check check (height_cm is null or height_cm between 80 and 250);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_goal_check') then
    alter table public.profiles
      add constraint profiles_goal_check check (goal is null or goal in ('lose', 'maintain', 'gain'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_target_weight_kg_check') then
    alter table public.profiles
      add constraint profiles_target_weight_kg_check check (target_weight_kg is null or target_weight_kg between 20 and 350);
  end if;
end;
$$;

-- 11. Оффлайн и напоминания (этап 10, идемпотентно)
-- Время напоминаний в часовом поясе пользователя (profiles.timezone, IANA-зона).
alter table public.profiles add column if not exists reminder_workout_time time;
alter table public.profiles add column if not exists reminder_weigh_time time;
alter table public.profiles add column if not exists timezone text;
alter table public.profiles add column if not exists reminder_workout_last_sent date;
alter table public.profiles add column if not exists reminder_weigh_last_sent date;

-- Ключи VAPID и секрет для cron (одна строка id = 1). Доступ только у service_role.
create table if not exists public.push_config (
  id integer primary key default 1 check (id = 1),
  vapid_public_key text,
  vapid_private_key text,
  cron_secret text,
  updated_at timestamptz not null default now()
);
alter table public.push_config enable row level security;
revoke all on table public.push_config from public, anon, authenticated;
grant select, insert, update, delete on table public.push_config to service_role;

-- Подписки устройств на push. Доступ только у service_role.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_push_subscriptions_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on table public.push_subscriptions to service_role;

-- 12. Вода и замеры тела (этап 21, идемпотентно)
alter table public.profiles add column if not exists water_goal_ml integer not null default 2000;
alter table public.profiles add column if not exists reminder_water_time time;
alter table public.profiles add column if not exists reminder_water_last_sent date;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_water_goal_ml_check') then
    alter table public.profiles
      add constraint profiles_water_goal_ml_check check (water_goal_ml between 0 and 10000);
  end if;
end;
$$;

create table if not exists public.water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  amount_ml integer not null check (amount_ml between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists idx_water_logs_user_date on public.water_logs(user_id, log_date desc);
alter table public.water_logs enable row level security;
revoke all on table public.water_logs from public, anon;
grant select, insert, update, delete on table public.water_logs to authenticated;
grant select on table public.water_logs to service_role;
drop policy if exists "water_logs_own" on public.water_logs;
create policy "water_logs_own" on public.water_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.body_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  log_date date not null,
  waist_cm numeric(5,1) check (waist_cm is null or waist_cm between 20 and 250),
  chest_cm numeric(5,1) check (chest_cm is null or chest_cm between 20 and 250),
  hips_cm numeric(5,1) check (hips_cm is null or hips_cm between 20 and 250),
  arm_cm numeric(5,1) check (arm_cm is null or arm_cm between 10 and 100),
  thigh_cm numeric(5,1) check (thigh_cm is null or thigh_cm between 15 and 150),
  created_at timestamptz not null default now(),
  unique (user_id, log_date)
);
create index if not exists idx_body_measurements_user_date on public.body_measurements(user_id, log_date desc);
alter table public.body_measurements enable row level security;
revoke all on table public.body_measurements from public, anon;
grant select, insert, update, delete on table public.body_measurements to authenticated;
grant select on table public.body_measurements to service_role;
drop policy if exists "body_measurements_own" on public.body_measurements;
create policy "body_measurements_own" on public.body_measurements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Проверка напоминаний каждые 15 минут через pg_cron + pg_net.
-- Если расширения недоступны — включи их в Supabase: Database -> Extensions (pg_cron, pg_net)
-- и выполни этот блок ещё раз.
do $do$
declare
  has_cron boolean;
  has_net boolean;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      execute 'create extension pg_cron';
    exception when others then
      begin
        execute 'create extension pg_cron with schema extensions';
      exception when others then
        raise notice 'pg_cron не установлен: %', sqlerrm;
      end;
    end;
  end if;

  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    begin
      execute 'create extension pg_net';
    exception when others then
      begin
        execute 'create extension pg_net with schema extensions';
      exception when others then
        raise notice 'pg_net не установлен: %', sqlerrm;
      end;
    end;
  end if;

  select exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'cron' and p.proname = 'schedule'
  ) into has_cron;
  select exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'net' and p.proname = 'http_post'
  ) into has_net;

  if has_cron and has_net then
    begin
      perform cron.unschedule('agv-push-reminders');
    exception when others then
      null;
    end;

    perform cron.schedule(
      'agv-push-reminders',
      '*/15 * * * *',
      $cmd$
        select net.http_post(
          url := 'https://odunpanrxkmczeeugkpb.supabase.co/functions/v1/push',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-cron-secret', (select cron_secret from public.push_config where id = 1)
          ),
          body := '{"action":"send"}'::jsonb,
          timeout_milliseconds := 20000
        )
        where exists (
          select 1 from public.push_config
          where id = 1 and cron_secret is not null and cron_secret <> ''
        );
      $cmd$
    );
  else
    raise notice 'Задача напоминаний не создана: включи расширения pg_cron и pg_net и повтори блок.';
  end if;
end $do$;
