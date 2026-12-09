-- Esquema inicial (spec §3) + decisiones del ledger: recipe_items sincronizable,
-- workouts.stroke, foods.aliases con FTS de contenido externo.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  tz TEXT NOT NULL DEFAULT 'America/Mexico_City',
  locale TEXT NOT NULL DEFAULT 'es-MX',
  ai_daily_quota INTEGER NOT NULL DEFAULT 60,
  created_at TEXT NOT NULL
);
CREATE TABLE auth_codes (
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX auth_codes_email ON auth_codes(email, created_at);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  user_agent TEXT
);
CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL
);

CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  sex TEXT CHECK (sex IN ('M','F')),
  birth_date TEXT,
  height_cm REAL,
  goal TEXT CHECK (goal IN ('perder','mantener','recomposicion','ganar','rendimiento')),
  protein_g_per_kg REAL NOT NULL DEFAULT 1.8,
  pool_length_m INTEGER NOT NULL DEFAULT 25,
  plate_diameter_cm REAL,
  updated_at TEXT NOT NULL
);
CREATE TABLE body_metrics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  weight_kg REAL,
  waist_cm REAL,
  source TEXT NOT NULL DEFAULT 'manual',
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX bm_user_date ON body_metrics(user_id, local_date);

CREATE TABLE foods (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT,
  source TEXT NOT NULL CHECK (source IN ('smae','usda','off','user','ai')),
  source_ref TEXT,
  barcode TEXT,
  name_es TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '',
  brand TEXT,
  kcal REAL NOT NULL,
  protein_g REAL NOT NULL,
  carbs_g REAL NOT NULL,
  fat_g REAL NOT NULL,
  fiber_g REAL,
  sodium_mg REAL,
  potassium_mg REAL,
  magnesium_mg REAL,
  calcium_mg REAL,
  iron_mg REAL,
  default_portion_g REAL,
  portion_label TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX foods_barcode ON foods(barcode);
CREATE INDEX foods_owner ON foods(owner_user_id);
CREATE VIRTUAL TABLE foods_fts USING fts5(
  name_es, aliases,
  content='foods', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER foods_ai AFTER INSERT ON foods BEGIN
  INSERT INTO foods_fts(rowid, name_es, aliases) VALUES (new.rowid, new.name_es, new.aliases);
END;
CREATE TRIGGER foods_ad AFTER DELETE ON foods BEGIN
  INSERT INTO foods_fts(foods_fts, rowid, name_es, aliases) VALUES ('delete', old.rowid, old.name_es, old.aliases);
END;
CREATE TRIGGER foods_au AFTER UPDATE ON foods BEGIN
  INSERT INTO foods_fts(foods_fts, rowid, name_es, aliases) VALUES ('delete', old.rowid, old.name_es, old.aliases);
  INSERT INTO foods_fts(rowid, name_es, aliases) VALUES (new.rowid, new.name_es, new.aliases);
END;

CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  yield_g REAL NOT NULL,
  notes TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE recipe_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL REFERENCES recipes(id),
  food_id TEXT NOT NULL REFERENCES foods(id),
  grams REAL NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX ri_recipe ON recipe_items(recipe_id);

CREATE TABLE meals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  eaten_at TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('desayuno','colacion_am','comida','colacion_pm','cena','post_entreno')),
  input_mode TEXT NOT NULL CHECK (input_mode IN ('text','photo','voice','barcode','repeat','favorite','manual')),
  raw_input TEXT,
  photo_key TEXT,
  cooking_method TEXT,
  ai_run_id TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX meals_user_date ON meals(user_id, local_date);
CREATE TABLE meal_items (
  id TEXT PRIMARY KEY,
  meal_id TEXT NOT NULL REFERENCES meals(id),
  user_id TEXT NOT NULL,
  food_id TEXT REFERENCES foods(id),
  recipe_id TEXT REFERENCES recipes(id),
  grams REAL NOT NULL,
  ai_grams REAL,
  ai_confidence REAL,
  kcal REAL NOT NULL,
  protein_g REAL NOT NULL,
  carbs_g REAL NOT NULL,
  fat_g REAL NOT NULL,
  fiber_g REAL,
  sodium_mg REAL,
  potassium_mg REAL,
  magnesium_mg REAL,
  calcium_mg REAL,
  iron_mg REAL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX mi_meal ON meal_items(meal_id);
CREATE TABLE water_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  ml INTEGER NOT NULL,
  logged_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX water_user_date ON water_logs(user_id, local_date);
CREATE TABLE portion_calibration (
  user_id TEXT NOT NULL,
  food_id TEXT NOT NULL,
  factor REAL NOT NULL,
  samples INTEGER NOT NULL,
  PRIMARY KEY (user_id, food_id)
);

CREATE TABLE workouts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  started_at TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('swim','gym','other')),
  stroke TEXT,
  duration_min REAL NOT NULL,
  moving_min REAL,
  distance_m REAL,
  avg_hr INTEGER,
  swolf REAL,
  rpe REAL CHECK (rpe BETWEEN 1 AND 10),
  load_srpe REAL,
  kcal_net REAL,
  kcal_device REAL,
  source TEXT NOT NULL DEFAULT 'manual',
  external_id TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (user_id, source, external_id)
);
CREATE INDEX wo_user_date ON workouts(user_id, local_date);
CREATE TABLE swim_sets (
  id TEXT PRIMARY KEY,
  workout_id TEXT NOT NULL REFERENCES workouts(id),
  user_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  block TEXT CHECK (block IN ('calentamiento','tecnica','principal','afloje')),
  reps INTEGER NOT NULL,
  distance_m INTEGER NOT NULL,
  stroke TEXT CHECK (stroke IN ('crol','dorso','pecho','mariposa','combinado','patada','pull','libre')),
  send_off_s INTEGER,
  rest_s INTEGER,
  equipment TEXT,
  avg_pace_100_s INTEGER,
  notes TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE exercises (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT,
  name TEXT NOT NULL,
  muscle_groups TEXT NOT NULL
);
CREATE TABLE gym_sets (
  id TEXT PRIMARY KEY,
  workout_id TEXT NOT NULL REFERENCES workouts(id),
  user_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  exercise_id TEXT NOT NULL REFERENCES exercises(id),
  reps INTEGER,
  weight_kg REAL,
  rir INTEGER,
  rpe REAL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE benchmarks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  workout_id TEXT REFERENCES workouts(id),
  protocol TEXT NOT NULL,
  result TEXT NOT NULL,
  local_date TEXT NOT NULL
);

CREATE TABLE wellness (
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  sleep_h REAL,
  sleep_quality INTEGER,
  fatigue INTEGER,
  stress INTEGER,
  soreness INTEGER,
  hooper INTEGER,
  resting_hr INTEGER,
  hrv_ms REAL,
  pain_regions TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  PRIMARY KEY (user_id, local_date)
);

CREATE TABLE daily_targets (
  user_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  kcal REAL,
  protein_g REAL,
  carbs_g REAL,
  fat_g REAL,
  water_ml INTEGER,
  basis TEXT NOT NULL,
  PRIMARY KEY (user_id, local_date)
);
CREATE TABLE tdee_estimates (
  user_id TEXT NOT NULL,
  week_start TEXT NOT NULL,
  tdee_kcal REAL NOT NULL,
  trend_weight_kg REAL,
  intake_avg_kcal REAL,
  days_logged INTEGER,
  method TEXT NOT NULL,
  PRIMARY KEY (user_id, week_start)
);
CREATE TABLE ai_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_usd REAL,
  latency_ms INTEGER,
  status TEXT NOT NULL,
  error TEXT,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ai_user_day ON ai_runs(user_id, local_date);
CREATE TABLE suggestions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  for_date TEXT NOT NULL,
  kind TEXT NOT NULL,
  input TEXT NOT NULL,
  output TEXT NOT NULL,
  accepted INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE integrations (
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  access_token_enc TEXT,
  refresh_token_enc TEXT,
  expires_at TEXT,
  ingest_token_hash TEXT,
  PRIMARY KEY (user_id, provider)
);
