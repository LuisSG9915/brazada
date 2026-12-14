# Ola 3b: diseño de Passkeys y Strava

Estado: Passkeys implementadas; Strava sin implementar. Fecha: 2026-12-13.

Para activar la app Android: `ANDROID_CERT_SHA256` en `wrangler.jsonc` (huellas separadas por comas). El Worker sirve `assetlinks.json` y deriva el origen `android:apk-key-hash:`; no hay archivo estático.

## Recomendación

1. **Passkeys: implementar.** No necesita credenciales externas ni cambios de DNS.
2. **Importar desde Strava: no implementar.** Las condiciones vigentes (1 de junio de 2026) chocan con el núcleo de Brazada:
   - Política §5.3: prohíbe usar datos de Strava en cualquier aplicación de IA, incluidos derivados y agregados.
   - Política §5.4 y §5.10: prohíbe combinarlos con otros datos del usuario (carga, ACWR, travesías, SWOLF).
   - Política §6.2: caché máxima de 7 días.
   - Solo el propio usuario puede verlos.
   - Crear la app exige suscripción de Strava; admite 1 atleta, 10 al ampliar, y más solo tras revisión.

   Con esas reglas, lo importado solo podría mostrarse aislado durante 7 días. Quien use reloj ya puede traer entrenos por Health Connect.
3. **Alternativa, si se quiere Strava:** solo *enviar* entrenos de Brazada a Strava (`activity:write`). No consume datos de Strava. Antes de construirlo hay que revisar la política completa para este caso.

La lectura de la política es técnica, no asesoría legal. Fuentes: <https://www.strava.com/legal/api_policy>, <https://www.strava.com/legal/api>.

## A. Passkeys

El correo con código (OTP) se mantiene como alta y recuperación. La passkey es un acceso adicional para cuentas existentes.

### Migración `migrations/0018_passkeys.sql`

```sql
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,            -- credential id, base64url
  user_id TEXT NOT NULL REFERENCES users(id),
  public_key TEXT NOT NULL,       -- base64url
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,                -- JSON
  backed_up INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX passkeys_user ON passkeys(user_id);

CREATE TABLE webauthn_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),  -- NULL al iniciar sesión
  kind TEXT NOT NULL CHECK (kind IN ('register','login')),
  challenge TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
```

### Rutas

`/api/auth/*` es público en `src/worker/auth/session.ts`. Por eso las rutas que exigen sesión van fuera de ese prefijo.

| Ruta | Sesión | Función |
|---|---|---|
| `POST /api/passkeys/register/options` | sí | opciones y challenge |
| `POST /api/passkeys/register/verify` | sí | guarda la credencial |
| `GET /api/passkeys` | sí | lista |
| `DELETE /api/passkeys/:id` | sí | borra una propia |
| `POST /api/auth/passkey/options` | no | challenge sin correo (credencial descubrible) |
| `POST /api/auth/passkey/verify` | no | crea sesión igual que `/verify` |

Reglas:

- `rpID`: `brazada.lectal.app`.
- Orígenes esperados: `https://brazada.lectal.app` y `android:apk-key-hash:<hash>` de cada certificado de firma.
- `userVerification: 'required'`, `residentKey: 'required'`.
- Challenge de un solo uso (se borra al leerlo con `DELETE ... RETURNING`), 5 minutos de vida.
- `POST /api/auth/passkey/verify` aplica `checkSignup` igual que el OTP.
- `purgeExpiredAuth` (`src/worker/index.ts`) borra challenges vencidos.

### Cliente

- `Login.tsx`: botón "Entrar con passkey", visible si existe `PublicKeyCredential`.
- `Perfil.tsx`: tarjeta para crear, listar y borrar.
- Dependencias: `@simplewebauthn/server` y `@simplewebauthn/browser`.

**Riesgo:** la documentación de `@simplewebauthn/server` solo declara Node 22+ y Deno. El primer paso es una prueba en Workers (`nodejs_compat` ya está activo).

### Android (Capacitor)

- `MainActivity.java`: `WebSettingsCompat.setWebAuthenticationSupport(..., WEB_AUTHENTICATION_SUPPORT_FOR_APP)` tras comprobar `WebViewFeature.WEB_AUTHENTICATION`; requiere `androidx.webkit` 1.12 o posterior.
- `public/.well-known/assetlinks.json` con `delegate_permission/common.get_login_creds`, paquete `app.brazada` y las huellas SHA-256.
- Probar en dispositivo real, no solo en emulador.

### Lo que debe aportar el usuario

- Huellas SHA-256 de cada certificado de firma que se distribuya (Play App Signing, AppGallery, debug).
- Un teléfono Android para probar.
- Nada de DNS ni secretos nuevos.

## B. Strava (solo si se decide seguir pese a la recomendación)

Diseño de la variante de **envío** (Brazada hacia Strava).

### Credenciales y configuración

- Suscripción de Strava y app en <https://www.strava.com/settings/api>.
- Authorization Callback Domain: `brazada.lectal.app`. Sin cambios de DNS.
- `wrangler secret put STRAVA_CLIENT_ID`
- `wrangler secret put STRAVA_CLIENT_SECRET`
- `wrangler secret put STRAVA_VERIFY_TOKEN` (aleatorio)
- `wrangler secret put TOKEN_ENC_KEY` (32 bytes, AES-GCM)

### Migración `migrations/0019_strava.sql`

```sql
ALTER TABLE integrations ADD COLUMN external_user_id TEXT;
CREATE UNIQUE INDEX integrations_external ON integrations(provider, external_user_id) WHERE external_user_id IS NOT NULL;
ALTER TABLE integrations ADD COLUMN oauth_state_hash TEXT;

CREATE TABLE strava_uploads (
  user_id TEXT NOT NULL,
  workout_id TEXT NOT NULL REFERENCES workouts(id),
  activity_id TEXT,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, workout_id)
);
```

Los tokens van cifrados en `access_token_enc` y `refresh_token_enc`, que ya existen.

### Rutas

| Ruta | Sesión | Función |
|---|---|---|
| `GET /api/integrations/strava/connect` | sí | genera `state` y redirige (`scope=activity:write`) |
| `GET /api/integrations/strava/callback` | sí | valida `state`, canjea y guarda tokens |
| `DELETE /api/integrations/strava` | sí | revoca (`POST /oauth/revoke`) y borra |
| `POST /api/integrations/strava/upload/:workoutId` | sí | crea la actividad |
| `GET /api/strava/webhook` | no | valida `hub.verify_token`, devuelve `hub.challenge` |
| `POST /api/strava/webhook` | no | desautorización |

- El webhook se añade a `PUBLIC` en `session.ts`.
- Responde 200 en menos de 2 s y procesa con `waitUntil`.
- Los eventos no van firmados. Comprobar `subscription_id` y, antes de borrar tokens por `"authorized":"false"`, confirmar que Strava rechaza el token (401).
- Hay una sola suscripción por app; se crea una vez con `POST /api/v3/push_subscriptions`.
- Cada refresco puede rotar el refresh token: guardar siempre el último.
- Límites por aplicación: por defecto 200 peticiones cada 15 min y 2 000 al día. Ante un 429, no reintentar en bucle.
- En la app Android, comprobar que el OAuth vuelve al WebView con la cookie de sesión.

## Plan de pruebas

**Passkeys**

- Registro y login con un autenticador virtual (respuestas generadas en el test).
- Challenge vencido, reutilizado o de otro `kind`: rechazado.
- Origen o `rpID` incorrectos: rechazado.
- Borrar una passkey ajena: 404.
- `/api/passkeys/*` sin sesión: 401.
- Contador que retrocede: rechazado.
- Añadir `passkeys` y `webauthn_challenges` a `resetDb`.
- Manual: Chrome, Safari y Android real.

**Strava**

- `state` inválido o de otra sesión: rechazado.
- Tokens nunca en claro en D1 ni en logs.
- Refresco con rotación.
- Webhook: `verify_token` incorrecto da 403; `subscription_id` desconocido se ignora.
- Subida idempotente por `(user_id, workout_id)`.
- Desconectar borra tokens.

## Orden de entrega

1. Prueba de `@simplewebauthn/server` en Workers.
2. Migración 0018, rutas y tests.
3. Interfaz web.
4. Android y `assetlinks.json`.

En cada despliegue: aplicar la migración remota antes de `npm run deploy`.
