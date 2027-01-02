-- AGV HEALTH — проверка, что все SQL-миграции применены (ТОЛЬКО ЧТЕНИЕ)
-- Supabase -> SQL Editor -> New query -> вставить целиком -> Run.
-- Ожидаемый результат: во всех строках статус «OK». Если где-то «НЕ НАЙДЕНО» —
-- значит соответствующий кусок SQL из supabase/schema.sql не применялся.

with checks(ord, obj, ok) as (
  select * from (values
    -- Таблицы
    (1,  'Таблица profiles',                  to_regclass('public.profiles') is not null),
    (2,  'Таблица exercises',                 to_regclass('public.exercises') is not null),
    (3,  'Таблица workout_templates',         to_regclass('public.workout_templates') is not null),
    (4,  'Таблица workout_template_items',    to_regclass('public.workout_template_items') is not null),
    (5,  'Таблица workouts',                  to_regclass('public.workouts') is not null),
    (6,  'Таблица workout_sets',              to_regclass('public.workout_sets') is not null),
    (7,  'Таблица foods',                     to_regclass('public.foods') is not null),
    (8,  'Таблица food_logs',                 to_regclass('public.food_logs') is not null),
    (9,  'Таблица weight_logs',               to_regclass('public.weight_logs') is not null),
    (10, 'Таблица ai_settings',               to_regclass('public.ai_settings') is not null),
    (11, 'Таблица ai_keys',                   to_regclass('public.ai_keys') is not null),
    (12, 'Таблица workout_schedule',          to_regclass('public.workout_schedule') is not null),
    (13, 'Таблица coach_messages',            to_regclass('public.coach_messages') is not null),
    (14, 'Таблица coach_memories',            to_regclass('public.coach_memories') is not null),
    (15, 'Таблица push_config',               to_regclass('public.push_config') is not null),
    (16, 'Таблица push_subscriptions',        to_regclass('public.push_subscriptions') is not null),
    (17, 'Таблица water_logs',                to_regclass('public.water_logs') is not null),
    (18, 'Таблица body_measurements',         to_regclass('public.body_measurements') is not null),

    -- Колонки profiles
    (20, 'profiles.protein_per_kg', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'protein_per_kg')),
    (21, 'profiles.carbs_per_kg',   exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'carbs_per_kg')),
    (22, 'profiles.display_name',   exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'display_name')),
    (23, 'profiles.sex',            exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'sex')),
    (24, 'profiles.age',            exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'age')),
    (25, 'profiles.height_cm',      exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'height_cm')),
    (26, 'profiles.goal',           exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'goal')),
    (27, 'profiles.target_weight_kg', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'target_weight_kg')),
    (28, 'profiles.reminder_workout_time', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'reminder_workout_time')),
    (29, 'profiles.reminder_weigh_time', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'reminder_weigh_time')),
    (30, 'profiles.timezone', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'timezone')),
    (31, 'profiles.reminder_workout_last_sent', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'reminder_workout_last_sent')),
    (32, 'profiles.reminder_weigh_last_sent', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'reminder_weigh_last_sent')),
    (33, 'profiles.water_goal_ml', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'water_goal_ml')),
    (38, 'profiles.reminder_water_time', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'reminder_water_time')),
    (39, 'profiles.reminder_water_last_sent', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name = 'reminder_water_last_sent')),

    -- Колонки ai_settings / coach_messages / workout_schedule
    (34, 'ai_settings.model',            exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'ai_settings' and c.column_name = 'model')),
    (35, 'coach_messages.tokens',        exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'coach_messages' and c.column_name = 'tokens')),
    (36, 'workout_schedule.template_id', exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'workout_schedule' and c.column_name = 'template_id')),
    (37, 'workout_schedule.weekday',     exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'workout_schedule' and c.column_name = 'weekday')),

    -- Функции
    (40, 'Функция handle_new_user',               exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'handle_new_user')),
    (41, 'Функция recalc_macro_goals_from_weight', exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'recalc_macro_goals_from_weight')),
    (42, 'Функция apply_macro_rates_to_profile',  exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'apply_macro_rates_to_profile')),
    (43, 'Функция save_ai_settings',              exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_ai_settings')),
    (44, 'Функция save_ai_key',                   exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'save_ai_key')),
    (45, 'Функция get_ai_settings_status',        exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'get_ai_settings_status')),
    (46, 'Функция delete_ai_key',                 exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'delete_ai_key')),

    -- Триггеры
    (50, 'Триггер on_auth_user_created',               exists (select 1 from pg_trigger t where not t.tgisinternal and t.tgname = 'on_auth_user_created')),
    (51, 'Триггер on_weight_logs_recalc_macros',       exists (select 1 from pg_trigger t where not t.tgisinternal and t.tgname = 'on_weight_logs_recalc_macros')),
    (52, 'Триггер on_profiles_apply_macro_rates',      exists (select 1 from pg_trigger t where not t.tgisinternal and t.tgname = 'on_profiles_apply_macro_rates')),

    -- RLS-политики
    (60, 'Политика profiles_own',          exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'profiles' and p.policyname = 'profiles_own')),
    (61, 'Политика exercises_own',         exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'exercises' and p.policyname = 'exercises_own')),
    (62, 'Политика templates_own',         exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'workout_templates' and p.policyname = 'templates_own')),
    (63, 'Политика template_items_own',    exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'workout_template_items' and p.policyname = 'template_items_own')),
    (64, 'Политика workouts_own',          exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'workouts' and p.policyname = 'workouts_own')),
    (65, 'Политика sets_own',              exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'workout_sets' and p.policyname = 'sets_own')),
    (66, 'Политика foods_own',             exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'foods' and p.policyname = 'foods_own')),
    (67, 'Политика food_logs_own',         exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'food_logs' and p.policyname = 'food_logs_own')),
    (68, 'Политика weight_logs_own',       exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'weight_logs' and p.policyname = 'weight_logs_own')),
    (69, 'Политика workout_schedule_own',  exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'workout_schedule' and p.policyname = 'workout_schedule_own')),
    (70, 'Политика coach_messages_own',    exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'coach_messages' and p.policyname = 'coach_messages_own')),
    (71, 'Политика coach_memories_own',    exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'coach_memories' and p.policyname = 'coach_memories_own')),
    (72, 'Политика water_logs_own',        exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'water_logs' and p.policyname = 'water_logs_own')),
    (73, 'Политика body_measurements_own', exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'body_measurements' and p.policyname = 'body_measurements_own')),

    -- Включённая RLS
    (80, 'RLS profiles',         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'profiles' and c.relrowsecurity)),
    (81, 'RLS ai_settings',      exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'ai_settings' and c.relrowsecurity)),
    (82, 'RLS ai_keys',          exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'ai_keys' and c.relrowsecurity)),
    (83, 'RLS workout_schedule', exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'workout_schedule' and c.relrowsecurity)),
    (84, 'RLS coach_messages',   exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'coach_messages' and c.relrowsecurity)),
    (85, 'RLS coach_memories',   exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'coach_memories' and c.relrowsecurity)),
    (86, 'RLS push_config',      exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'push_config' and c.relrowsecurity)),
    (87, 'RLS push_subscriptions', exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'push_subscriptions' and c.relrowsecurity)),
    (88, 'RLS water_logs',         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'water_logs' and c.relrowsecurity)),
    (89, 'RLS body_measurements',  exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname = 'body_measurements' and c.relrowsecurity)),

    -- Права доступа (клиент authenticated не должен читать ai_keys/ai_settings)
    (90, 'Права authenticated: читать coach_messages',    has_table_privilege('authenticated', 'public.coach_messages', 'select')),
    (91, 'Права authenticated: читать coach_memories',    has_table_privilege('authenticated', 'public.coach_memories', 'select')),
    (92, 'Права authenticated: писать workout_schedule',  has_table_privilege('authenticated', 'public.workout_schedule', 'insert') and has_table_privilege('authenticated', 'public.workout_schedule', 'update')),
    (93, 'Запрет authenticated на ai_keys',               not has_table_privilege('authenticated', 'public.ai_keys', 'select')),
    (94, 'Запрет authenticated на ai_settings',           not has_table_privilege('authenticated', 'public.ai_settings', 'select') and not has_table_privilege('anon', 'public.ai_settings', 'select')),
    (95, 'Права authenticated: выполнить delete_ai_key',  has_function_privilege('authenticated', 'public.delete_ai_key(text)', 'execute') and not has_function_privilege('anon', 'public.delete_ai_key(text)', 'execute')),
    (96, 'Запрет authenticated/anon на push_config',       not has_table_privilege('authenticated', 'public.push_config', 'select') and not has_table_privilege('anon', 'public.push_config', 'select')),
    (97, 'Запрет authenticated/anon на push_subscriptions', not has_table_privilege('authenticated', 'public.push_subscriptions', 'select') and not has_table_privilege('anon', 'public.push_subscriptions', 'select')),
    (98, 'Права service_role на push_config',              has_table_privilege('service_role', 'public.push_config', 'select') and has_table_privilege('service_role', 'public.push_config', 'insert') and has_table_privilege('service_role', 'public.push_config', 'update')),
    (99, 'Права service_role на push_subscriptions',       has_table_privilege('service_role', 'public.push_subscriptions', 'select') and has_table_privilege('service_role', 'public.push_subscriptions', 'insert') and has_table_privilege('service_role', 'public.push_subscriptions', 'update') and has_table_privilege('service_role', 'public.push_subscriptions', 'delete')),
    (100, 'Расширение pg_cron (для напоминаний)',          exists (select 1 from pg_extension where extname = 'pg_cron')),
    (101, 'Расширение pg_net (для напоминаний)',           exists (select 1 from pg_extension where extname = 'pg_net')),
    (102, 'Ключи push_config заполнены',                   exists (select 1 from public.push_config where id = 1 and vapid_public_key is not null and vapid_public_key <> '' and vapid_private_key is not null and vapid_private_key <> '' and cron_secret is not null and cron_secret <> '')),
    (103, 'Задача cron agv-push-reminders активна',        exists (select 1 from cron.job where jobname = 'agv-push-reminders' and active))
  ) as v(ord, obj, ok)
)
select lpad(ord::text, 2, '0') as n,
       obj as "объект",
       case when ok then 'OK' else 'НЕ НАЙДЕНО' end as "статус"
from checks
order by ord;
