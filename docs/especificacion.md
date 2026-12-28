# Brazada: especificación v0.1

> Nombre provisional. App de nutrición, entrenamiento (natación y gimnasio) y recuperación.
> Fecha: 2026-12-09. Estado: borrador para revisión.

## 1. Alcance y principios

- **Usuario inicial:** uno (el autor). El sistema es **multiusuario desde el esquema**: todo dato lleva `user_id` y nada depende de que exista una sola cuenta.
- **Contexto:** México (UTC−6, español, comida casera mexicana, alberca de 25 m).
- **Reloj:** Huawei Watch GT4 (ver §8).
- **Principios:**
  1. La IA **identifica y estima cantidades**. Los macros siempre se calculan de forma determinística desde el catálogo.
  2. Registrar cualquier comida no debe llevar más de 10 segundos en el caso común (repetir, favorito, texto).
  3. Funciona sin conexión. Las llamadas a IA se encolan y se procesan al volver la señal.
  4. Los números importan en promedio semanal. El gasto real se calibra con la tendencia de peso (TDEE adaptativo).

## 2. Arquitectura

| Capa | Elección |
|---|---|
| Frontend | PWA con Vite + Preact (o React), Workers Static Assets, Service Worker, IndexedDB (Dexie) |
| API | Un Cloudflare Worker con Hono, validación con zod |
| Datos | D1 con Drizzle ORM y FTS5 para buscar alimentos |
| Archivos | R2 privado; fotos en WebP comprimidas en el cliente y sin EXIF |
| IA | **Workers AI** (plan Workers Paid) vía AI Gateway: **DeepSeek V4.1 Flash** (`@cf/deepseek-ai/deepseek-v4.1-flash-1214`) para texto y visión, con nivel normal (`reasoning_effort: none`) y fuerte (`high`); Whisper para voz. Sin API keys externas |
| Tareas programadas | Cron Triggers: metas diarias, TDEE semanal, revisión dominical |
| Push | Web Push (VAPID), con las suscripciones guardadas en D1 |
| Auth | Código por email (OTP) + cookie de sesión. Passkeys en una fase posterior |

### Multiusuario
- El `user_id` sale **siempre de la sesión**, nunca del cuerpo de la petición.
- El acceso a datos pasa por un helper `scoped(db, userId)` que añade `WHERE user_id = ?`. Un test verifica que ninguna consulta de dominio omita el filtro.
- Catálogo de alimentos: las filas con `owner_user_id IS NULL` son globales (SMAE, USDA, OFF) y las que tienen dueño son personales.
- Cuota de IA por usuario y día (`ai_runs`) para controlar el costo cuando haya más usuarios.

## 3. Esquema D1

Convenciones:
- IDs en ULID generados en el cliente, lo que hace idempotente la sincronización.
- `local_date` en formato `YYYY-MM-DD` en la zona horaria del usuario. Los timestamps van en UTC ISO.
- Borrado lógico con `deleted_at` y `updated_at` en toda tabla sincronizable.

```sql
-- ── Identidad ─────────────────────────────────────────────
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  tz TEXT NOT NULL DEFAULT 'America/Mexico_City',
  locale TEXT NOT NULL DEFAULT 'es-MX',
  ai_daily_quota INTEGER NOT NULL DEFAULT 60,
  created_at TEXT NOT NULL
);
CREATE TABLE auth_codes (
  email TEXT NOT NULL, code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL, user_agent TEXT
);
CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL
);

-- ── Perfil y cuerpo ───────────────────────────────────────
CREATE TABLE profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  sex TEXT CHECK (sex IN ('M','F')),
  birth_date TEXT, height_cm REAL,
  goal TEXT CHECK (goal IN ('perder','mantener','recomposicion','ganar','rendimiento')),
  protein_g_per_kg REAL NOT NULL DEFAULT 1.8,
  pool_length_m INTEGER NOT NULL DEFAULT 25,
  plate_diameter_cm REAL,            -- objeto de referencia para estimar porciones
  updated_at TEXT NOT NULL
);
CREATE TABLE body_metrics (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  local_date TEXT NOT NULL, weight_kg REAL, waist_cm REAL,
  source TEXT NOT NULL DEFAULT 'manual',
  updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX bm_user_date ON body_metrics(user_id, local_date);

-- ── Catálogo ──────────────────────────────────────────────
CREATE TABLE foods (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT,                 -- NULL = global
  source TEXT NOT NULL CHECK (source IN ('smae','usda','off','user','ai')),
  source_ref TEXT, barcode TEXT,
  name_es TEXT NOT NULL, brand TEXT,
  -- nutrientes por 100 g
  kcal REAL NOT NULL, protein_g REAL NOT NULL, carbs_g REAL NOT NULL, fat_g REAL NOT NULL,
  fiber_g REAL, sodium_mg REAL, potassium_mg REAL, magnesium_mg REAL,
  calcium_mg REAL, iron_mg REAL,
  default_portion_g REAL, portion_label TEXT,  -- "1 tortilla" = 30 g
  verified INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX foods_barcode ON foods(barcode);
CREATE VIRTUAL TABLE foods_fts USING fts5(name_es, aliases, content='', tokenize='unicode61 remove_diacritics 2');

CREATE TABLE recipes (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  name TEXT NOT NULL, yield_g REAL NOT NULL,   -- peso total cocinado
  notes TEXT, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE TABLE recipe_items (
  recipe_id TEXT NOT NULL REFERENCES recipes(id),
  food_id TEXT NOT NULL REFERENCES foods(id),
  grams REAL NOT NULL
);

-- ── Comidas ───────────────────────────────────────────────
CREATE TABLE meals (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  local_date TEXT NOT NULL, eaten_at TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('desayuno','colacion_am','comida','colacion_pm','cena','post_entreno')),
  input_mode TEXT NOT NULL CHECK (input_mode IN ('text','photo','voice','barcode','repeat','favorite','manual')),
  raw_input TEXT, photo_key TEXT, cooking_method TEXT,
  ai_run_id TEXT,
  updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX meals_user_date ON meals(user_id, local_date);
CREATE TABLE meal_items (
  id TEXT PRIMARY KEY, meal_id TEXT NOT NULL REFERENCES meals(id), user_id TEXT NOT NULL,
  food_id TEXT REFERENCES foods(id), recipe_id TEXT REFERENCES recipes(id),
  grams REAL NOT NULL,
  ai_grams REAL,          -- estimación original de la IA (para calibrar)
  ai_confidence REAL,
  grams_source TEXT,      -- foto | texto | cuenta | ajuste | persona (migración 0026)
  ai_name TEXT,           -- nombre que propuso la IA en el primer análisis (migración 0028)
  ai_food_id TEXT,        -- alimento que se le asignó entonces; no cambia al corregir ni al aclarar
  -- copia de nutrientes calculados al guardar
  kcal REAL NOT NULL, protein_g REAL NOT NULL, carbs_g REAL NOT NULL, fat_g REAL NOT NULL,
  fiber_g REAL, sodium_mg REAL, potassium_mg REAL, magnesium_mg REAL, calcium_mg REAL, iron_mg REAL,
  updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE TABLE water_logs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  local_date TEXT NOT NULL, ml INTEGER NOT NULL, logged_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE TABLE portion_calibration (       -- recalculada por cron
  user_id TEXT NOT NULL, food_id TEXT NOT NULL,
  factor REAL NOT NULL, samples INTEGER NOT NULL,
  PRIMARY KEY (user_id, food_id)
);

-- ── Entrenamiento ─────────────────────────────────────────
CREATE TABLE workouts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  local_date TEXT NOT NULL, started_at TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('swim','gym','other')),
  duration_min REAL NOT NULL, moving_min REAL,       -- tiempo nadando real si se conoce
  distance_m REAL, avg_hr INTEGER, swolf REAL,
  rpe REAL CHECK (rpe BETWEEN 1 AND 10),
  load_srpe REAL,                                    -- rpe × duration_min
  kcal_net REAL,                                     -- estimación propia (MET−1)
  kcal_device REAL,                                  -- lo que reporta el reloj
  source TEXT NOT NULL DEFAULT 'manual',             -- manual|screenshot|strava|health_ingest
  external_id TEXT, notes TEXT,
  updated_at TEXT NOT NULL, deleted_at TEXT,
  UNIQUE (user_id, source, external_id)
);
CREATE INDEX wo_user_date ON workouts(user_id, local_date);
CREATE TABLE swim_sets (
  id TEXT PRIMARY KEY, workout_id TEXT NOT NULL REFERENCES workouts(id), user_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  block TEXT CHECK (block IN ('calentamiento','tecnica','principal','afloje')),
  reps INTEGER NOT NULL, distance_m INTEGER NOT NULL,
  stroke TEXT CHECK (stroke IN ('crol','dorso','pecho','mariposa','combinado','patada','pull','libre')),
  send_off_s INTEGER, rest_s INTEGER,
  equipment TEXT,        -- JSON: ["aletas","paletas","pull_buoy","snorkel"]
  avg_pace_100_s INTEGER, notes TEXT
);
CREATE TABLE exercises (
  id TEXT PRIMARY KEY, owner_user_id TEXT,
  name TEXT NOT NULL, muscle_groups TEXT NOT NULL   -- JSON
);
CREATE TABLE gym_sets (
  id TEXT PRIMARY KEY, workout_id TEXT NOT NULL REFERENCES workouts(id), user_id TEXT NOT NULL,
  ord INTEGER NOT NULL, exercise_id TEXT NOT NULL REFERENCES exercises(id),
  reps INTEGER, weight_kg REAL, rir INTEGER, rpe REAL
);
CREATE TABLE benchmarks (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, workout_id TEXT REFERENCES workouts(id),
  protocol TEXT NOT NULL,          -- 'css_400_200' | '5x100_fijo'
  result TEXT NOT NULL,            -- JSON: {t400_s, t200_s, css_pace_100_s}
  local_date TEXT NOT NULL
);

-- ── Recuperación ──────────────────────────────────────────
CREATE TABLE wellness (
  user_id TEXT NOT NULL, local_date TEXT NOT NULL,
  sleep_h REAL, sleep_quality INTEGER,     -- Hooper, 1 = muy bien … 7 = muy mal
  fatigue INTEGER, stress INTEGER, soreness INTEGER,
  hooper INTEGER,                          -- suma 4–28
  resting_hr INTEGER, hrv_ms REAL,
  pain_regions TEXT,                       -- JSON: [{"region":"hombro_der","level":3}]
  source TEXT NOT NULL DEFAULT 'manual',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, local_date)
);

-- ── Metas, estimaciones e IA ──────────────────────────────
CREATE TABLE daily_targets (
  user_id TEXT NOT NULL, local_date TEXT NOT NULL,
  kcal REAL, protein_g REAL, carbs_g REAL, fat_g REAL, water_ml INTEGER,
  basis TEXT NOT NULL,             -- JSON con los insumos del cálculo
  PRIMARY KEY (user_id, local_date)
);
CREATE TABLE tdee_estimates (
  user_id TEXT NOT NULL, week_start TEXT NOT NULL,
  tdee_kcal REAL NOT NULL, trend_weight_kg REAL, intake_avg_kcal REAL,
  days_logged INTEGER, method TEXT NOT NULL,   -- 'formula' | 'adaptive'
  PRIMARY KEY (user_id, week_start)
);
CREATE TABLE ai_runs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  kind TEXT NOT NULL,   -- parse_meal | suggest_workout | close_day | weekly_review | read_screenshot
  provider TEXT NOT NULL, model TEXT NOT NULL,
  input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL, latency_ms INTEGER,
  status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL
);
CREATE INDEX ai_user_day ON ai_runs(user_id, created_at);
CREATE TABLE suggestions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL,
  for_date TEXT NOT NULL, kind TEXT NOT NULL,
  input TEXT NOT NULL, output TEXT NOT NULL,
  accepted INTEGER, created_at TEXT NOT NULL
);

-- ── Integraciones ─────────────────────────────────────────
CREATE TABLE integrations (
  user_id TEXT NOT NULL, provider TEXT NOT NULL,   -- strava | health_ingest
  access_token_enc TEXT, refresh_token_enc TEXT, expires_at TEXT,
  ingest_token_hash TEXT,                          -- token personal para el webhook
  PRIMARY KEY (user_id, provider)
);
```

## 4. Sincronización offline

- El cliente escribe en IndexedDB y agrega la mutación a una cola de salida (`outbox`).
- `POST /api/sync`:
  ```json
  {
    "cursor": "2026-12-09T14:02:11Z",
    "mutations": [
      { "id": "01JF...", "entity": "meal", "op": "upsert",
        "data": { "...": "..." }, "updated_at": "2026-12-09T14:05:00Z" }
    ]
  }
  ```
  Respuesta:
  ```json
  { "applied": ["01JF..."], "rejected": [{ "id": "...", "reason": "..." }],
    "changes": [ { "entity": "...", "data": { } } ], "cursor": "..." }
  ```
- Conflictos: gana el `updated_at` más reciente, por registro.
- Si se toma una foto sin conexión, se guarda el blob y la comida queda como `pending_ai`. Se sube y se analiza al reconectar.
- iOS no tiene Background Sync: se sincroniza al abrir la app, al recuperar la visibilidad y con el evento `online`.

## 5. Contratos de IA

Todas las llamadas van por AI Gateway, piden JSON estricto y se validan con zod. Si la respuesta no es válida, se reintenta una vez y después se usa el modelo de respaldo. Cada llamada queda en `ai_runs`.

### 5.1 `parse_meal` (texto, voz transcrita o foto)

Entrada al modelo (la arma el Worker):
```json
{
  "mode": "photo",
  "text": "pechuga a la plancha sin aceite, 2 tortillas",
  "cooking_method": "asado",
  "slot": "comida",
  "reference": { "plate_diameter_cm": 26 },
  "frequent_foods": [ { "id": "f_tortilla_maiz", "name": "tortilla de maíz" } ]
}
```
Salida esperada del modelo:
```json
{
  "items": [
    { "name_es": "pechuga de pollo asada", "match_id": null,
      "grams": 140, "confidence": 0.7, "visible": true },
    { "name_es": "tortilla de maíz", "match_id": "f_tortilla_maiz",
      "grams": 60, "confidence": 0.9, "visible": true }
  ],
  "hidden_additions": [ { "name_es": "aceite vegetal", "grams": 5, "reason": "asado en sartén" } ],
  "question": null
}
```
Procesamiento en el servidor:
1. Si `match_id` no viene, se busca en FTS5 (personales primero, luego globales). Si no hay coincidencia, se crea un alimento `source='ai'` sin verificar, con macros pedidos en una segunda llamada y marcados para revisión.
2. Se aplica el factor de `portion_calibration` si tiene al menos 5 muestras.
3. Se calculan los macros con el catálogo y se devuelve al cliente una lista editable (gramos, ×0.5/×1/×1.5, borrar, agregar).
4. Al confirmar, se guardan `ai_grams` (estimación), `grams` (valor final) y `grams_source` (de dónde salieron los gramos).

**Rango de kcal.** Las kcal estimadas se muestran como rango al registrar y en Hoy. El valor guardado es el central y es el que usan las metas, los promedios y el TDEE. Margen hacia cada lado (`GRAM_ERROR` en `src/shared/kcal-range.ts`):

| Origen de los gramos | Confianza ≥ 0.8 | 0.5 a < 0.8 | < 0.5 o sin dato |
|---|---|---|---|
| `foto` | 35 % | 45 % | 50 % |
| `texto` (incluye voz) | 25 % | 35 % | 50 % |
| `cuenta` (solo piezas) y `ajuste` (Menos/Más) | 20 % | 20 % | 20 % |
| `persona` (gramos o porción fijados, o un peso escrito por la persona) | 10 % | 10 % | 10 % |

- Con `cal_factor`, foto y texto usan como máximo 25 %. Con 10 % o menos se muestra un solo número.
- `cuenta` es solo para piezas ("3 tacos"). Un recipiente contado (plato, taza, vaso…) usa los gramos de su medida, pero cuenta como `foto` o `texto`: no se sabe cuánto llevaba.
- Un peso escrito por la persona ("200 g de pollo", "medio kilo") es `persona` y no lleva factor de calibración. Si el mismo peso coincide con más alimentos que las veces que se escribió, no se marca ninguno.
- En Hoy, con la meta dentro del rango: "Estás cerca de tu meta" si el valor central está a 10 % o menos de la meta; si no, "Puede que ya hayas llegado a tu meta".
- Dentro de una comida los márgenes se suman; entre comidas se combinan con la raíz de la suma de cuadrados.
- `ajuste` no cuenta como muestra de calibración, y `cuenta` solo si la persona la corrigió.
- **Los márgenes son supuestos de producto, no mediciones.** Al 2026-12-15 había 45 alimentos estimados por la IA y ninguno corregido. Con unas 50 correcciones, comparar `abs(grams / ai_grams − 1)` por origen y confianza con esta tabla y ajustarla.
- La migración `0026` se aplica antes de desplegar el Worker.

**Platillo mal identificado.** Una foto puede confundir la proteína (atún registrado como pollo). Reglas:

- **Pregunta.** Si la IA no preguntó nada y un alimento visible con proteína en el nombre tiene confianza menor a 0.7 (`PROTEIN_ASK_BELOW`), se pregunta `¿Es correcto «{nombre}»? Si no, escribe qué es.` por el de menor confianza. No se pregunta si la nota ya dice esa proteína (negarla, como en «no es pollo», no cuenta), ni con texto, ni después de una aclaración. Nunca bloquea Guardar.
- **0.7 es un supuesto, no una medición.** Sale de repetir 5 veces una sola foto, con confianzas de 0.45 a 0.62. Se revisa comparando `ai_food_id` con `food_id` cuando haya más correcciones.
- **Aclarar.** Después de una foto siempre se puede tocar «¿Algo no es correcto?». La petición lleva `refine: { previous_items: [{ ref, name_es, grams }], correction, has_photo }` y la IA devuelve en `ref` de qué alimento previo viene cada uno (`null` si es nuevo). `has_photo` dice si la pantalla ya tiene la foto guardada; si es falso, se guarda. Si no viene (versión anterior), se guarda solo cuando no hay alimentos previos. Si mientras llega la respuesta se abre otra foto o lista, se ignora.
- **Unión con la lista** (`src/web/refine-merge.ts`). Nunca se cambia un alimento que la persona eligió o agregó. Los gramos que tocó se conservan, salvo que la aclaración mencione una cantidad de ese alimento y la IA los haya cambiado: «la mitad del arroz» solo cambia el arroz, «y 2 tortillas» no cambia los demás y «la mitad» cambia todos. Si el alimento sigue siendo el mismo, el factor aprendido no se aplica otra vez. Lo que la IA ya no devuelve se quita, salvo lo que la persona eligió, agregó o ajustó uno por uno; Menos y Más no cuentan como ajuste. Lo agregado a mano no guarda `ai_grams`. Una aclaración fallida o sin alimentos no cambia nada.
- **Otra proteína no sirve** (`src/shared/protein.ts`). Se descartan el `match_id` y los parecidos semánticos que mencionen una proteína incompatible en el nombre o en los alias. Si el nombre ya dice alguna, los alias solo suman animales concretos: «Tilapia» sirve para mojarra por su alias, pero no para atún por «pescado». «Carne» y «pescado» solo cuentan si no se nombra el animal; entre los que quedan se prefiere el que la comparte. Si no queda ninguno, sale como `sin_coincidencia`.
- **Alimento usado.** La respuesta incluye `food_name` y el editor muestra «Calculado con: X» si difiere del nombre de la IA.
- **Registro del error.** `ai_name` y `ai_food_id` guardan el primer análisis. Son nulos en filas anteriores a la migración `0028` y en lo que no vino de la IA; repetir una comida no los copia. La calibración ignora las filas con `ai_name` cuyo `ai_food_id` no es el `food_id` final.
- La migración `0028` se aplica antes de desplegar el Worker.

### 5.2 `suggest_workout`

Las reglas (§6.4) calculan antes las restricciones y filtran la biblioteca de plantillas. El modelo solo elige y ajusta.
```json
{
  "date": "2026-12-10",
  "goal": "resistencia en crol",
  "readiness": { "hooper": 14, "sleep_h": 6.8, "acwr": 1.12,
                 "pain": [ { "region": "hombro_der", "level": 3 } ] },
  "last_3_days": [ { "date": "2026-12-09", "kind": "gym", "load": 420, "focus": ["pecho","hombro"] } ],
  "constraints": ["sin_paletas", "sin_mariposa", "volumen_max_m:2500"],
  "templates": [ { "id": "t_aer_02", "summary": "aeróbico 8×200 @pace CSS+8s", "volume_m": 2400 } ]
}
```
Salida:
```json
{
  "template_id": "t_aer_02",
  "adjustments": { "volume_factor": 0.9, "notes": "patada sin aletas en lugar de pull" },
  "blocks": [ { "block": "principal", "reps": 8, "distance_m": 200, "stroke": "crol", "send_off_s": 200 } ],
  "rationale_es": "Hombro derecho en 3/10 tras gym de pecho: sin paletas, volumen −10 %."
}
```
El servidor rechaza cualquier salida que viole las `constraints`.

### 5.3 `close_day` (cerrar la brecha de macros)
Entrada: `{ "remaining": {"kcal": 520, "protein_g": 38, "carbs_g": 45}, "time_local": "20:10", "usual_foods": [...30 más frecuentes] }`
Salida: `{ "options": [ { "name": "...", "items": [ {"food_id": "...", "grams": 0} ], "why": "..." } ] }`. Los macros los calcula el servidor y se descartan las opciones que no cierran al menos el 70 % de la proteína faltante.

### 5.4 `read_screenshot` (resumen de Huawei Health)
Entrada: una captura del resumen del entrenamiento o del sueño.
Salida:
```json
{ "type": "swim_pool", "date": "2026-12-09", "start": "07:02",
  "duration_s": 3120, "moving_s": 2580, "distance_m": 2000, "pool_length_m": 25,
  "avg_hr": 138, "swolf": 41, "kcal": 480, "strokes": { "crol": 1600, "dorso": 400 } }
```
o `{ "type": "sleep", "sleep_h": 7.2, "deep_min": 85, "score": 81, "resting_hr": 54 }`. Siempre se muestra al usuario para confirmar antes de guardar.

### 5.5 `coach` (Coach IA, "Preguntar a Braza")
`POST /api/ai/coach` con `{ question, date? }` (zod; idempotencia por `Idempotency-Key`; cuota de `ai_runs` con `kind: 'coach'`, sin proveedor ni cuota nuevos).
El Worker arma el contexto de los últimos 28 días (`src/worker/ai/coach.ts`): kcal/proteína del día contra metas, entrenos, sueño, VFC/FC en reposo, Hooper/ánimo, peso, TDEE adaptativo, ACWR/monotonía/strain, recuperación para entrenar (RPE máximo, volumen y avisos, los mismos del entreno sugerido; los avisos pueden reflejar dolor reportado), plan multi-semana activo (semana, foco, avance y pendientes) y alimentos más frecuentes. **No** se envían datos clínicos (alergias, condiciones, medicamentos) ni el ciclo menstrual.
Salida validada: `{ answer }` (texto). El prompt exige español conciso, citar solo cifras del contexto, decir cuando falta información, no dar diagnóstico médico y derivar a un profesional ante señales de trastorno alimentario o emergencia.

## 6. Reglas determinísticas

### 6.1 Gasto base
- BMR con Mifflin–St Jeor: `10·kg + 6.25·cm − 5·edad + 5` (M) o `− 161` (F).
- Base diaria = `BMR × 1.2`. **No** se usa un factor de actividad mayor: el ejercicio se suma aparte.
- Cuando existe una estimación adaptativa (§6.3), sustituye a `BMR × 1.2 + ejercicio promedio`.

### 6.2 Kcal de ejercicio (netas)
`kcal_net = (MET − 1) × kg × horas_efectivas`

| Natación (por RPE) | MET |
|---|---|
| Técnica o recuperación (RPE ≤ 3) | 4.8 |
| Moderado (RPE 4–6) | 6.5 (crol) · 5.0 (dorso) · 5.3 (pecho) |
| Intenso (RPE 7–8) | 8.3 |
| Muy intenso o series rápidas (RPE ≥ 9) | 9.8 |

- Horas efectivas = `moving_min` si se conoce (el GT4 lo da), o la suma de distancia / ritmo de las series, o `duration_min × 0.75` como último recurso.
- Gimnasio: MET 3.5 (RPE ≤ 5) o 5.0 (RPE ≥ 6) × tiempo total.
- Si existe `kcal_device`, se muestra al lado, pero el cálculo usa la estimación propia hasta que el TDEE adaptativo indique cuál de las dos se acerca más.

### 6.3 TDEE adaptativo (semanal, por cron)
1. Peso de tendencia: media móvil exponencial diaria con α = 0.1, interpolando los días sin pesaje.
2. Requisito: al menos 5 de 7 días con comidas registradas y al menos 2 pesajes en la semana.
3. `tdee_medido = ingesta_promedio − (Δtendencia_kg × 7700) / días`.
4. `tdee_nuevo = 0.7 × tdee_anterior + 0.3 × tdee_medido`, limitado a ±150 kcal por semana.
5. Se muestra la confianza según la cantidad de semanas válidas.

### 6.4 Carga y preparación
- `load_srpe = RPE × duration_min`.
- ACWR = `suma 7 días / (suma 28 días / 4)`.
- Hooper = sueño + fatiga + estrés + dolor muscular (4–28).

| Condición | Restricción |
|---|---|
| sleep_h < 6 **o** Hooper ≥ 20 | Solo técnica, patada o recuperación (RPE ≤ 4) |
| ACWR > 1.5 | Volumen −25 %, sin series RPE ≥ 8 |
| Dolor de hombro ≥ 4 | Sin paletas ni mariposa; pull limitado; prioridad a patada |
| Gym de pecho u hombro ayer | Sin paletas; series principales de dorso o pecho permitidas |
| 3 días seguidos con RPE ≥ 7 | Sugerir descanso o recuperación activa |

### 6.5 Metas del día
- Proteína: `protein_g_per_kg × peso_tendencia`, constante todos los días. Recordatorio de 0.3–0.4 g/kg por comida.
- Carbohidratos según la carga planeada o registrada del día:

| Día | g/kg |
|---|---|
| Descanso o técnica | 3–5 |
| Moderado (~1 h) | 5–7 |
| Alto o doble sesión | 6–10 |

- Grasa: al menos 0.8 g/kg. El resto de las kcal hasta la meta va a grasa o carbohidratos según el objetivo.
- Kcal = TDEE del día ± ajuste del objetivo (−15 % perder, +5–10 % ganar, 0 % mantener o rendimiento, −5–10 % recomposición).
- Agua: `35 ml × kg` + 500–750 ml por hora de natación (más la tasa de sudoración medida, si existe).

## 7. Pantallas del MVP

1. **Hoy:** barras de kcal y proteína (con carbohidratos y grasas secundarios), promedio de 7 días, botón grande "+ Comida", agua en un toque, check-in matutino si falta.
2. **+ Comida:** pestañas Texto / Foto / Repetir / Favoritos. Lista editable con gramos y selector de método de cocción.
3. **+ Entreno:** natación (resumen rápido o series detalladas, o importar captura) y gimnasio (ejercicio × series). RPE con un deslizador.
4. **Check-in:** 4 preguntas Hooper, horas de sueño, mapa de dolor y peso opcional.
5. **Semana:** tendencias de peso, ingesta, carga y sueño. Revisión dominical.

## 7b. Fase 1.5: cara amable (borrador, 2026-12-12)

Objetivo: una app gráfica, cálida y simple, en la línea de Otterlife. Registrar y entender el día no debe exigir leer números ni conocer jerga. Referencia por confirmar: no se ha revisado Otterlife por dentro.

**Principios de UI**
1. Un foco por pantalla. Los banners se reemplazan por una sola tarjeta "Siguiente paso" que rota entre check-in, comida, entreno y agua.
2. Gráfico antes que numérico: anillos, caritas, chips con icono. Los números exactos van al tocar.
3. Sin jerga en la vista normal (Hooper, RPE, SWOLF, TDEE, zonas de FC). Viven en el **modo detalle** (Perfil), activable.
4. Tono positivo. La mascota reacciona al progreso; no castiga.
5. Respetar `prefers-reduced-motion`.

**Navegación:** barra inferior con Hoy, Comer, Entrenar, Progreso. Botón central "+" abre una hoja con tres tarjetas grandes: Comida, Entreno, Agua. Perfil es el avatar arriba.

**Pantallas**
- **Hoy:** mascota (estados estáticos: contenta, nadando, descansando), anillo grande de kcal con anillos internos de proteína y agua, carbohidratos y grasa al tocar, racha visible, tarjeta "Siguiente paso".
- **Comer:** un campo "¿Qué comiste?" con botones grandes de foto y voz; chips de repetir y favoritos; cocción como chip opcional; confirmación visual con la mascota.
- **Entrenar:** tarjeta "Hoy toca…" con botón Empezar (reutiliza `ReproductorRutina`). Registro manual con tipo en icono grande, duración y esfuerzo con caritas. SWOLF, FC y series solo en el detalle del entreno.
- **Check-in:** 3 toques con emojis (sueño, energía, dolor sí/no). Peso aparte y opcional. Se retiran las 4 preguntas Hooper y el mapa de dolor del flujo normal; los campos de esquema se conservan.
- **Progreso:** calendario de rachas, gráfica semanal de kcal y proteína contra la meta, línea de peso suavizada, 5-8 insignias (p. ej. 7 días seguidos, primer km nadado).
- **Onboarding:** 3 pantallas (objetivo, datos básicos, nombre de la mascota); el resto con valores por defecto.

**Gamificación:** rachas, insignias e interacciones con la mascota. Sin monedas ni tienda. Perder la racha no se castiga (por confirmar).

**Trabajo técnico previo:** dividir `src/web/screens/Hoy.tsx` (~470 líneas) en `DayRing`, `NextStepCard`, `Mascot`, `StreakBadge`; sustituir `MacroBar` (corchera) por anillos o conservarla como detalle.

**Riesgos:** no copiar la mascota ni las ilustraciones de Otterlife (hacer 3-4 poses propias en SVG). Ocultar datos puede frustrar al usuario técnico: mitigado con el modo detalle.

**Decisiones por defecto de la fase 4 (2026-12-12, por confirmar):** se mantiene la identidad visual actual (teal y amarillo, tema alberca); la mascota es la nutria propia en SVG con tres poses; la racha no tiene consecuencias (con 0 días no se muestra nada ni se resta nada) y es visible en Hoy; modo detalle desactivado por defecto. Cualquiera de estas puede cambiarse sin tocar el esquema.

**Por decidir:** qué gusta exactamente de Otterlife (mascota, tono, rachas, estética); mascota (nutria nadadora propia u otro animal); cuánto ocultar; si se cambia la identidad visual (hoy teal/amarillo, tema alberca) o se mantiene; si la racha tiene consecuencias.

## 7c. Reemplazo de OtterLife y HUAWEI Health+ (2026-12-17)

Plan completo en `docs/plan-de-trabajo.md`. Brazada absorbe lo que se usaba de ambas apps, sin servicios de pago nuevos; se conserva Huawei Health (gratis) y Health Sync → Health Connect → Brazada. Offline-first: todo funciona sin red salvo el Coach IA.

- **Base de sync (`KEEP_IF_NULL`):** vive en `src/shared/entities.ts`; el worker lo aplica con `COALESCE` (`sync/apply.ts`) y el cliente fusiona la fila en `save()` (`web/db/local.ts`). Guardar ánimo o check-in no borra sueño, VFC ni FC del reloj.
- **Ánimo:** `wellness.mood` (1 muy mal … 5 muy bien) y `wellness.mood_note` (migración `0032_wellness_mood.sql`). `MoodPicker` en Hoy: 5 emojis y nota opcional; solo toca ánimo y nota.
- **Energía/estrés:** `src/shared/energy.ts` — puntaje 0–100 y nivel `alta | normal | baja` con base personal de 28 días (mínimo 5 muestras de VFC/FC) y factores VFC, FC en reposo, sueño, Hooper/estrés/fatiga y ánimo. En Hoy, sin red: puntaje en `DayBand`; nivel y explicación en `RestCard`; es estimación de bienestar, no diagnóstico.
- **Diagnóstico Health Connect:** `hcSync` devuelve `{ days, samples, error, missingPermission, at }` y lo guarda en `meta.hc_diag` + localStorage. `HealthConnectCard` (Perfil) muestra última sincronización, días con datos de los últimos 7, permisos faltantes, último error, pendientes de outbox y rechazados, con "Reintentar".
- **Coach IA:** §5.5. Pantalla `/coach` con sugerencias, estados de carga/error/sin conexión; enlaces desde Hoy y Progreso.
- **Mascota:** `src/shared/mascot.ts` — XP determinista desde `Progress.totals` (2/día registrado, 5/entreno, 1/100 m nadados, 8/día de mejor racha, 20/semana constante), 6 niveles por XP acumulada (Chispa 0, Brote 150, Constante 400, En Ritmo 800, Sólido 1500, Leyenda 3000) y 7 accesorios SVG propios: lentes de natación y café de olla (nivel 2), banda deportiva (3), mini mancuerna y gorro de chef (4), antifaz de descanso (5) y corona (6). Se lleva como máximo uno por zona (cabeza, frente, mano): el que la persona elige en el vestidor o, sin elección, el desbloqueado más reciente; el antifaz solo se lleva si se elige. Sin monedas ni tienda; la racha no se castiga. Tarjeta de nivel en Progreso; accesorios visibles en Hoy desde `progress:last`.
- **Planes multi-semana:** tabla `plans` (migración `0033_plans.sql`; semanas 1–12, días/semana 1–7, estado activo/archivado). `src/shared/plan.ts`: plan activo, semana actual, sesiones con `planForDate` del perfil, avance por entrenos hechos y foco semanal (base, carga, consolidación, descarga). La semana son 7 días desde el inicio del plan; los días por semana son el tope de sesiones y, sin perfil, la meta de días con entreno. Pantalla `/plan`; enlaces desde Progreso y Perfil.
- **Ciclo menstrual:** tabla `cycle_logs` (migración `0034_cycle.sql`; flujo 0–4, síntomas JSON, notas). `src/shared/cycle.ts`: inicios de periodo, promedio válido de 21–45 días, próximo periodo, días de retraso y fase estimada (un día sin registrar no parte el periodo). Pantalla `/ciclo` con calendario mensual. **Estimación orientativa de bienestar; no es método anticonceptivo ni diagnóstico.** Mismas reglas de `user_id`, sync, exportación y borrado que el resto.
- **Respiración y descanso:** tabla `practice_logs` (migración `0035_practice.sql`; caja 4-4-4-4, 4-7-8 y suave 4-6; 1, 3 o 5 min). `src/shared/practice.ts`. Pantalla `/respiracion` con círculo animado por CSS (respeta `prefers-reduced-motion`), guía por fases, vibración opcional y guardado offline. Sin audio ni clips de terceros. Enlace desde `RestCard` cuando la energía está baja.
- **Widget Android:** plugin Capacitor `WidgetPlugin` (JSON → `SharedPreferences`) + `BrazadaWidget` (`AppWidgetProvider`): Tali con su ánimo, nivel y accesorios (`TaliBitmap`, mismos trazos que `Mascot.tsx`; si la energía es baja, descansa), energía, racha y barras de avance de calorías, proteína y agua (`WidgetBars`) del último día abierto; diseño de 3×2 y compacto de 2×2; sin meta se oculta la barra; al tocar abre la app. Solo espejo de lectura: no sincroniza ni lee Health Connect. Payload puro en `src/shared/widget.ts`; llamada no-op en web (`src/web/widget.ts`); se actualiza desde Hoy solo con el día actual; al cambiar el día (zona horaria de la persona) las barras se vacían y las cifras pasan a guiones hasta abrir la app, con una alarma que no despierta el teléfono, y se vacía al cerrar sesión o eliminar la cuenta.

> Las migraciones `0032`–`0035` se aplican antes de desplegar el Worker. La verificación del widget en dispositivo/emulador y la compilación de `android/` quedan pendientes del usuario (sin SDK de Android en el entorno de desarrollo de estas fases).

## 8. Huawei Watch GT4

El GT4 registra natación en alberca (largos, distancia, SWOLF, brazadas por estilo, FC), sueño (TruSleep), FC en reposo y estrés/HRV. Todo eso vive en la app **Huawei Health**, que no expone una API sencilla para uso personal.

Rutas, de menor a mayor esfuerzo:

1. **Captura de pantalla + IA (fase 1b).** Compartes la captura del resumen del entrenamiento o del sueño a la PWA (Web Share Target en Android) y `read_screenshot` extrae los datos. Funciona igual para cualquier usuario y cualquier reloj, sin integraciones.
2. **Huawei Health → Strava (fase 3).** Huawei Health puede sincronizar entrenamientos con Strava; desde ahí, webhook de Strava → Worker. Solo cubre entrenamientos, no sueño. Hay que revisar los términos actuales de la API de Strava.
3. **Puente desde el teléfono (fase 3).**
   - Android: la app *Health Sync* copia datos de Huawei Health a Health Connect; luego Tasker (u otra automatización) envía JSON a `POST /api/ingest/health`.
   - iPhone: Huawei Health puede escribir en Apple Health, y un Atajo matutino envía los datos al mismo endpoint.
   - **Verificar** qué datos exporta realmente cada puente antes de construirlo.
4. **Huawei Health Kit (cloud API).** Requiere cuenta de desarrollador y revisión de Huawei. Solo vale la pena si la app crece a muchos usuarios.

Endpoint de ingesta (autenticado con token personal `Bearer`):
```json
POST /api/ingest/health
{
  "date": "2026-12-09",
  "sleep": { "start": "2026-12-08T23:40:00-06:00", "end": "2026-12-09T06:55:00-06:00", "deep_min": 85 },
  "resting_hr": 54, "hrv_ms": 48,
  "workouts": [ { "external_id": "hw-123", "type": "swim_pool", "start": "...",
                  "duration_s": 3120, "moving_s": 2580, "distance_m": 2000,
                  "avg_hr": 138, "swolf": 41, "kcal": 480 } ]
}
```
La operación es idempotente por `(user_id, source, external_id)`.

## 9. Fases

| Fase | Entregable | Criterio de salida |
|---|---|---|
| 0 | Esquema y migraciones, auth OTP, carga del catálogo USDA curado + alimentos personales, PWA instalable con cola offline | Registrar un alimento sin conexión y que se sincronice |
| 1 | `parse_meal` por texto, favoritos, recetas, repetir ayer, entrenamiento manual (natación y gimnasio), check-in, peso, metas §6.5, pantalla Hoy | 14 días de uso seguido |
| 1.5 | **Cara amable** (§7b): tokens de diseño, barra de 4 pestañas con botón "+", Hoy con anillos y tarjeta "Siguiente paso", check-in de 3 toques, rachas, mascota estática, pantalla Progreso básica, modo detalle | Hoy se entiende en 5 segundos sin leer texto; 14 días de uso seguido con la nueva UI |
| 1b | Foto + método de cocción (opcional), voz (Whisper), `read_screenshot` del GT4, conjunto de prueba de 20 comidas pesadas, calibración de porciones | Error medido de kcal por foto ≤ 20 % |
| 2 | Código de barras (OFF + zxing-wasm), TDEE adaptativo (en segundo plano, sin interfaz propia), `suggest_workout` con biblioteca de plantillas | El TDEE converge (cambio < 50 kcal/semana) |
| 3 | Push, revisión dominical, `close_day`, protocolo CSS, hallazgos personales, ingesta automática (Strava o puente del teléfono), registro abierto a otros usuarios con cuotas | Primer usuario externo activo |

## 10. Decisiones tomadas (2026-12-09)
- Teléfono: **Android**. Disponibles BarcodeDetector, Background Sync, Web Share Target y push. El respaldo con zxing queda para cuando haya usuarios de iOS. Puente automático: Huawei Health → Health Sync → Health Connect → Tasker → `/api/ingest/health`.
- IA: todo en Workers AI. Un modelo, `@cf/deepseek-ai/deepseek-v4.1-flash-1214`, para texto y visión; su ID va en la variable `AI_MODEL`. Toda la app comparte un tope diario de gasto estimado, `AI_DAILY_BUDGET_USD` (USD, día UTC; "0" apaga la IA), que se suma en `ai_spend_daily` (migración `0060`, se aplica antes de desplegar). Al llegar, la IA se pausa y lo demás sigue.
- Catálogo inicial: **no SMAE** (libro con derechos de autor, incompatible con una app multiusuario). Se usa USDA FoodData Central (dominio público: Foundation, SR Legacy y FNDDS, que incluye platillos mexicanos) traducido y curado en `data/seed-foods.csv`, más alimentos personales.
- Catálogo mexicano (2026-12-15): todo sale de USDA FoodData Central, con cuatro aportes.
  - 11 platillos que FNDDS ya trae (`data/mx-usda-map.csv`, migración `0024`).
  - 26 platillos calculados con recetas estándar (`data/mx-recipes.csv`, migración `0023`) a partir de ingredientes USDA que ya están en el catálogo. Llevan `source='usda'`, `source_ref='receta:<slug>'` e `id='mx_<slug>'`.
  - Atún a la mexicana, calculado igual, en un archivo aparte para no reescribir `0023` (`data/mx-recipes-2.csv`, migración `0027`). Se regenera con `npx tsx scripts/build-mx-recipes.ts data/mx-recipes-2.csv > migrations/0027_mx_recipes_2.sql`.
  - Medidas caseras extra por alimento en la tabla `food_portions` (migración `0025`).
  - Los gramos de cada receta y de cada medida son estimaciones de cocina casera, no datos medidos.
  - El sodio queda vacío en los platillos calculados porque se desconoce la sal añadida. Un día con un alimento sin sodio conocido no cuenta para el hallazgo de sodio bajo; el de sodio alto sí lo usa, con «al menos» en el promedio, y Hoy muestra su sodio como «al menos X mg».
  - La app muestra el crédito «Catálogo base: USDA FoodData Central y recetas estándar de Brazada» bajo los resultados de búsqueda.
  - Las migraciones se aplican antes de desplegar el Worker (`food_portions` debe existir cuando llegue el código que la lee).
  - Para regenerar: `npx tsx scripts/build-mx-recipes.ts > migrations/0023_mx_recipes.sql` y `npx tsx scripts/build-mx-usda.ts > migrations/0024_mx_usda.sql`. El segundo requiere `data/usda/fndds-json/surveyDownload.json`, ignorado por git: se descarga de fdc.nal.usda.gov (FNDDS, formato JSON).
  - Siguen fuera SMAE (derechos de autor) y las tablas INCMNSZ/CONABIO y BAM, cuya licencia no se pudo verificar.

## 11. Pendientes
- Roadmap de la fase 4 (reemplazar HUAWEI Health+ y OtterLife): **implementado** en las fases 0–8 (§7c). Cierre operativo en `docs/plan-de-trabajo.md` (fase 10): confirmar cancelaciones, licencia única de Health Sync y exportación local.
- Nombre definitivo de la app.
- Validar con el conjunto de prueba de la fase 1b que la visión de DeepSeek V4.1 Flash da un error ≤ 20 %; si no, probar otro modelo de visión de Workers AI cambiando `AI_MODEL`.
- Aplicar las migraciones `0032`–`0035` antes de desplegar el Worker; compilar `android/` (`./gradlew assembleDebug`) y verificar el widget en dispositivo/emulador.
- Backlog de la fase 9: dividir `NuevaComida.tsx` y los reproductores, costos de IA (caché de comidas repetidas), WorkManager, VO₂/CSS/VFC sin fricción y spike de puente Health Kit si la licencia única de Health Sync no basta.
