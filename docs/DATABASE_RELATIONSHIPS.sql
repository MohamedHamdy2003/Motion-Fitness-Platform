-- Motion Fitness Platform — PostgreSQL Schema & Relationship Reference
-- Synchronized with PostgreSQL 17 (82 tables, 1 view, 113 foreign keys).
-- Read-only documentation + live inspection query; changes no data.

/*
FOREIGN KEY RELATIONSHIP MAP BY DOMAIN
======================================

ACCOUNTS, AUTHENTICATION AND SECURITY (12 FKs)
----------------------------------------------
account_deletions(user_id) -> users(id) [ON DELETE SET NULL]
auth_challenges(user_id) -> users(id) [ON DELETE CASCADE]
auth_identities(user_id) -> users(id) [ON DELETE CASCADE]
auth_refresh_tokens(parent_token_id) -> auth_refresh_tokens(id) [ON DELETE CASCADE]
auth_refresh_tokens(session_id) -> auth_sessions(id) [ON DELETE CASCADE]
auth_sessions(user_id) -> users(id) [ON DELETE CASCADE]
media_assets(owner_user_id) -> users(id) [ON DELETE CASCADE]
media_assets(thumbnail_media_id) -> media_assets(id) [ON DELETE SET NULL]
user_roles(role_code) -> roles(code)
user_roles(user_id) -> users(id) [ON DELETE CASCADE]
verification_tokens(session_id) -> auth_sessions(id) [ON DELETE CASCADE]
verification_tokens(user_id) -> users(id) [ON DELETE CASCADE]

LOOKUPS, USER PROFILES AND RESTRICTIONS (18 FKs)
------------------------------------------------
body_areas_injuries(parent_code) -> body_areas_injuries(code)
user_allergies(allergen_code) -> allergens(code)
user_allergies(user_id) -> users(id) [ON DELETE CASCADE]
user_check_ins(enrollment_id) -> program_enrollments(id) [ON DELETE SET NULL]
user_check_ins(user_id) -> users(id) [ON DELETE CASCADE]
user_disliked_foods(food_id) -> food_reference_items(id)
user_disliked_foods(user_id) -> users(id) [ON DELETE CASCADE]
user_food_preferences(user_id) -> users(id) [ON DELETE CASCADE]
user_injuries(body_area_code) -> body_areas_injuries(code)
user_injuries(user_id) -> users(id) [ON DELETE CASCADE]
user_profiles(avatar_media_id) -> media_assets(id) [ON DELETE SET NULL]
user_profiles(fitness_level) -> fitness_levels(code)
user_profiles(gender) -> genders(code)
user_profiles(primary_goal) -> primary_goals(code)
user_profiles(user_id) -> users(id) [ON DELETE CASCADE]
user_restriction_states(user_id) -> users(id) [ON DELETE CASCADE]
user_settings(user_id) -> users(id) [ON DELETE CASCADE]
weight_logs(user_id) -> users(id) [ON DELETE CASCADE]

CONTENT, EXERCISE AND NUTRITION LIBRARY (17 FKs)
------------------------------------------------
exercise_revisions(exercise_id) -> exercises(id)
exercise_revisions(media_id) -> media_assets(id)
food_exchange_group_versions(group_id) -> food_exchange_groups(id)
food_exchange_members(food_version_id) -> food_versions(id)
food_exchange_members(group_version_id) -> food_exchange_group_versions(id)
food_ingredients(food_version_id) -> food_versions(id) [ON DELETE CASCADE]
food_ingredients(ingredient_id) -> ingredients(id)
food_versions(food_id) -> foods(id)
food_versions(media_id) -> media_assets(id)
foods(id) -> food_reference_items(id)
ingredient_allergens(allergen_code) -> allergens(code)
ingredient_allergens(ingredient_id) -> ingredients(id)
ingredients(id) -> food_reference_items(id)
meal_items(default_exchange_member_id) -> food_exchange_members(id)
meal_items(meal_version_id) -> meal_versions(id) [ON DELETE CASCADE]
meal_versions(meal_id) -> meals(id)
meal_versions(section_id) -> meal_sections(id)

PROGRAMS, WORKOUTS AND NUTRITION TEMPLATES (23 FKs)
---------------------------------------------------
meal_slots(default_meal_version_id) -> meal_versions(id)
meal_slots(template_day_id) -> nutrition_template_days(id)
monthly_plans(program_version_id) -> program_versions(id)
nutrition_plan_versions(nutrition_plan_id) -> nutrition_plans(id)
nutrition_template_days(nutrition_plan_version_id) -> nutrition_plan_versions(id)
plan_days(nutrition_template_day_id) -> nutrition_template_days(id)
plan_days(week_id) -> plan_weeks(id)
plan_days(workout_revision_id) -> workout_revisions(id)
plan_weeks(monthly_plan_id) -> monthly_plans(id)
program_hint_versions(approved_by) -> users(id) [ON DELETE SET NULL]
program_hint_versions(program_version_id) -> program_versions(id)
program_version_supported_goals(primary_goal_code) -> primary_goals(code)
program_version_supported_goals(program_version_id) -> program_versions(id) [ON DELETE CASCADE]
program_version_supported_levels(fitness_level_code) -> fitness_levels(code)
program_version_supported_levels(program_version_id) -> program_versions(id) [ON DELETE CASCADE]
program_versions(approved_hint_version_id) -> program_hint_versions(id)
program_versions(ideal_level) -> fitness_levels(code)
program_versions(nutrition_plan_version_id) -> nutrition_plan_versions(id)
program_versions(primary_goal) -> primary_goals(code)
program_versions(program_id) -> programs(id)
workout_exercises(exercise_revision_id) -> exercise_revisions(id)
workout_exercises(workout_revision_id) -> workout_revisions(id)
workout_revisions(workout_id) -> workouts(id)

AI MATCHING, FITTING AND PROGRAM ENROLLMENTS (14 FKs)
-----------------------------------------------------
ai_rewrite_runs(user_id) -> users(id) [ON DELETE CASCADE]
completed_training_months(enrollment_id) -> program_enrollments(id) [ON DELETE CASCADE]
completed_training_months(monthly_plan_id) -> monthly_plans(id)
daily_fitting_runs(scheduled_day_id) -> scheduled_days(id) [ON DELETE CASCADE]
program_enrollments(program_version_id) -> program_versions(id)
program_enrollments(recommendation_run_id) -> recommendation_runs(id)
program_enrollments(user_id) -> users(id) [ON DELETE CASCADE]
recommendation_runs(ruleset_id) -> matching_rulesets(id)
recommendation_runs(user_id) -> users(id) [ON DELETE CASCADE]
scheduled_days(completion_fitting_run_id) -> daily_fitting_runs(id) [ON DELETE SET NULL]
scheduled_days(enrollment_id) -> program_enrollments(id) [ON DELETE CASCADE]
scheduled_days(exemption_fitting_run_id) -> daily_fitting_runs(id) [ON DELETE SET NULL]
scheduled_days(nutrition_template_day_id) -> nutrition_template_days(id)
scheduled_days(plan_day_id) -> plan_days(id)

WORKOUTS, MEAL EXECUTION AND DAILY ACTIVITY (23 FKs)
----------------------------------------------------
daily_steps(user_id) -> users(id) [ON DELETE CASCADE]
meal_item_substitutions(from_member_id) -> food_exchange_members(id)
meal_item_substitutions(scheduled_meal_item_id) -> scheduled_meal_items(id) [ON DELETE CASCADE]
meal_item_substitutions(to_member_id) -> food_exchange_members(id)
meal_substitutions(from_meal_version_id) -> meal_versions(id)
meal_substitutions(scheduled_meal_id) -> scheduled_meals(id) [ON DELETE CASCADE]
meal_substitutions(to_meal_version_id) -> meal_versions(id)
nutrition_days(enrollment_id) -> program_enrollments(id) [ON DELETE CASCADE]
nutrition_days(template_day_id) -> nutrition_template_days(id)
scheduled_meal_items(original_exchange_member_id) -> food_exchange_members(id)
scheduled_meal_items(scheduled_meal_id) -> scheduled_meals(id) [ON DELETE CASCADE]
scheduled_meal_items(selected_exchange_member_id) -> food_exchange_members(id)
scheduled_meals(meal_slot_id) -> meal_slots(id)
scheduled_meals(nutrition_day_id) -> nutrition_days(id) [ON DELETE CASCADE]
scheduled_meals(original_meal_version_id) -> meal_versions(id)
scheduled_meals(selected_meal_version_id) -> meal_versions(id)
water_logs(user_id) -> users(id) [ON DELETE CASCADE]
workout_manual_completions(session_id) -> workout_sessions(id) [ON DELETE CASCADE]
workout_manual_completions(workout_exercise_id) -> workout_exercises(id)
workout_sessions(scheduled_day_id) -> scheduled_days(id) [ON DELETE CASCADE]
workout_sessions(user_id) -> users(id) [ON DELETE CASCADE]
workout_set_logs(session_id) -> workout_sessions(id) [ON DELETE CASCADE]
workout_set_logs(workout_exercise_id) -> workout_exercises(id)

NOTIFICATIONS, SUPPORT, JOBS AND SYSTEM HEALTH (6 FKs)
------------------------------------------------------
domain_events(user_id) -> users(id) [ON DELETE CASCADE]
jobs(user_id) -> users(id) [ON DELETE CASCADE]
legal_acceptances(legal_document_id) -> legal_documents(id) [ON DELETE CASCADE]
legal_acceptances(user_id) -> users(id) [ON DELETE CASCADE]
notifications(user_id) -> users(id) [ON DELETE CASCADE]
user_push_tokens(user_id) -> users(id) [ON DELETE CASCADE]

VIEWS
-----
available_food_references -> published food_reference_items joined with active food_versions
*/

-- Read-only live PostgreSQL relationship inventory
SELECT
  con.conname AS constraint_name,
  src.relname AS source_table,
  array_agg(src_att.attname ORDER BY ord.n) AS source_columns,
  dst.relname AS target_table,
  array_agg(dst_att.attname ORDER BY ord.n) AS target_columns,
  CASE con.confdeltype
    WHEN 'a' THEN 'NO ACTION'
    WHEN 'r' THEN 'RESTRICT'
    WHEN 'c' THEN 'CASCADE'
    WHEN 'n' THEN 'SET NULL'
    WHEN 'd' THEN 'SET DEFAULT'
  END AS on_delete
FROM pg_constraint con
JOIN pg_class src ON src.oid = con.conrelid
JOIN pg_class dst ON dst.oid = con.confrelid
JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS ord(src_attnum, dst_attnum, n) ON true
JOIN pg_attribute src_att ON src_att.attrelid = con.conrelid AND src_att.attnum = ord.src_attnum
JOIN pg_attribute dst_att ON dst_att.attrelid = con.confrelid AND dst_att.attnum = ord.dst_attnum
WHERE con.contype = 'f'
  AND src.relnamespace = 'public'::regnamespace
GROUP BY con.conname, src.relname, dst.relname, con.confdeltype
ORDER BY src.relname, con.conname;
