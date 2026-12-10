CREATE TABLE training_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  activities TEXT NOT NULL,
  equipment TEXT NOT NULL,
  week TEXT NOT NULL,
  onboarding_state TEXT NOT NULL CHECK (onboarding_state IN ('pending','done','skipped')),
  updated_at TEXT NOT NULL
);

-- Re-etiquetado del equipo de gimnasio
UPDATE exercises SET place = 'barra' WHERE id IN ('ex_press_banca','ex_press_militar','ex_remo_barra','ex_peso_muerto','ex_peso_muerto_rumano','ex_sentadilla','ex_hip_thrust','ex_curl_biceps');
UPDATE exercises SET place = 'maquinas' WHERE id IN ('ex_dominadas','ex_fondos','ex_prensa','ex_ext_cuadriceps','ex_curl_femoral','ex_pantorrilla','ex_elev_piernas');
UPDATE exercises SET place = 'poleas' WHERE id IN ('ex_face_pull','ex_remo_sentado','ex_pullover','ex_ext_triceps','ex_pallof');
UPDATE exercises SET place = 'maquinas' WHERE place = 'gimnasio';
