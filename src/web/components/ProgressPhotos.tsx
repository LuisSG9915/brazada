import { useEffect, useState } from 'preact/hooks';
import { formatShortDateEs } from '../../shared/dates';
import { defaultPair, POSES, type Pose, type ProgressPhoto } from '../../shared/progress-photos';
import { fmtWeight } from '../../shared/units';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { compressMealPhoto } from '../image';
import { todayLocal } from '../today';
import { getUnits } from '../units';
import { Camara } from './Camara';
import { fetchAndSave } from './ExportCard';

const API = '/api/progress-photos';
const LABEL: Record<Pose, string> = { frente: 'Frente', lado: 'Lado', espalda: 'Espalda' };
const MAX_DIM = 1280;
const PAGE = 6;
const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
const src = (p: ProgressPhoto) => `${API}/${encodeURIComponent(p.id)}/image`;
const when = (d: string) => `${formatShortDateEs(d)} ${d.slice(0, 4)}`;

// Se borra al cerrar sesión: otra cuenta en este teléfono también debe ver el aviso.
const COPY_NOTICE_KEY = 'brazada.aviso_copia_fotos';
const copyNoticeSeen = () => {
  try {
    return localStorage.getItem(COPY_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
};

/** Avisa de la copia de seguridad antes de activarla: al dar el permiso se dijo que no había respaldo. */
function CopyNotice() {
  const [seen, setSeen] = useState(copyNoticeSeen);
  if (seen) return null;
  return (
    <div role="group" aria-label="Aviso sobre tus fotos">
      <h3>Vamos a guardar una copia de seguridad de tus fotos</h3>
      <p>
        Antes te dijimos que no había respaldo. Pronto guardaremos una copia privada, también de tus fotos de comida,
        por si se pierden por un error. Si borras una foto, su copia se elimina en 30 días como máximo. Si no quieres
        copia de tus fotos de progreso, puedes borrarlas aquí antes.
      </p>
      <button
        type="button"
        class="btn full"
        onClick={() => {
          try {
            localStorage.setItem(COPY_NOTICE_KEY, '1');
          } catch {
            /* sin almacenamiento */
          }
          setSeen(true);
        }}
      >
        Entendido
      </button>
    </div>
  );
}

/** Un error del servidor en palabras de la persona. */
function why(e: unknown, fallback: string): string {
  const code = (e as { body?: { error?: string } | null }).body?.error;
  if (code === 'consentimiento_requerido')
    return 'Falta tu permiso sobre tus datos de salud. Actívalo en Perfil → Datos y seguridad.';
  if (code === 'demasiadas_fotos') return 'Llegaste al máximo de 200 fotos. Borra alguna para agregar otra.';
  if (code === 'fecha_invalida') return 'La fecha no puede ser futura.';
  return fallback;
}

function Shot({ photo, weight }: { photo: ProgressPhoto; weight?: string }) {
  const [gone, setGone] = useState(false);
  const alt = `${LABEL[photo.pose]}, ${when(photo.local_date)}`;
  return (
    <figure class="body-photo">
      {gone ? (
        <p class="muted">No se pudo cargar.</p>
      ) : (
        <img src={src(photo)} alt={alt} loading="lazy" onError={() => setGone(true)} />
      )}
      <figcaption>
        {when(photo.local_date)}
        {weight ? ` · ${weight}` : ''}
      </figcaption>
    </figure>
  );
}

/** Fotos de progreso: viven solo en la cuenta, no en el teléfono, y nunca pasan por la IA. */
export function ProgressPhotos({
  onlyDelete = false,
}: {
  /** Con la sección oculta: sin imágenes, solo la opción de borrarlas. */ onlyDelete?: boolean;
}) {
  const today = todayLocal();
  const [photos, setPhotos] = useState<ProgressPhoto[] | null>(null);
  const [consent, setConsent] = useState(false);
  const [ok, setOk] = useState(false);
  const [failed, setFailed] = useState(false);
  const [weights, setWeights] = useState<Map<string, string>>(new Map());
  const [pose, setPose] = useState<Pose>('frente');
  const [date, setDate] = useState(today);
  const [draft, setDraft] = useState('');
  const [camera, setCamera] = useState(false);
  const [pick, setPick] = useState<{ a?: string; b?: string }>({});
  const [shown, setShown] = useState(PAGE);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function load() {
    try {
      const r = await apiJson<{ consent: boolean; photos: ProgressPhoto[] }>(API);
      setPhotos(r.photos);
      setConsent(r.consent);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => {
    void load();
    void localDb
      .table('body_metric')
      .toArray()
      .then((rows) => {
        const live = rows
          .filter((r) => !r.deleted_at && r.weight_kg != null)
          .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)));
        setWeights(new Map(live.map((r) => [String(r.local_date), fmtWeight(Number(r.weight_kg), getUnits())])));
      })
      .catch(() => undefined);
  }, []);

  async function run(f: () => Promise<unknown>, fallback: string, done = '') {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await f();
      setConfirm('');
      await load();
      setStatus(done);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(why(e, fallback));
    } finally {
      setBusy(false);
    }
  }
  const send = (method: string, path = '', body?: unknown) =>
    apiJson(`${API}${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

  async function choose(e: Event) {
    const input = e.target as HTMLInputElement,
      f = input.files?.[0];
    input.value = '';
    if (!f) return;
    setError('');
    setStatus('');
    // Volver a dibujarla quita los metadatos, incluida la ubicación.
    try {
      setDraft(await compressMealPhoto(f, MAX_DIM, 0.82));
    } catch {
      setError('No pudimos leer esa imagen. Prueba con otra.');
    }
  }

  if (onlyDelete && !photos?.length) return null;
  if (failed && !photos) {
    return (
      <section class="card" aria-label="Fotos de progreso">
        <h2>Fotos de progreso</h2>
        <p class="muted">Necesitas conexión para ver tus fotos.</p>
        <button type="button" class="btn" onClick={() => void load()}>
          Reintentar
        </button>
      </section>
    );
  }
  if (!photos)
    return (
      <section class="card" aria-label="Fotos de progreso" aria-busy="true">
        <h2>Fotos de progreso</h2>
      </section>
    );

  const mine = photos.filter((p) => p.pose === pose);
  const pair = defaultPair(mine);
  const a = mine.find((p) => p.id === pick.a) ?? pair?.[0],
    b = mine.find((p) => p.id === pick.b) ?? pair?.[1];
  const last = photos.at(-1);
  const replaces = photos.some((p) => p.pose === pose && p.local_date === date);
  const days = a && b ? Math.abs(Date.parse(a.local_date) - Date.parse(b.local_date)) / 86_400_000 : 0;

  return (
    <section class="card progress-photos" aria-label="Fotos de progreso">
      <h2>Fotos de progreso</h2>
      {camera && (
        <Camara
          mode="photo"
          maxDim={MAX_DIM}
          onPhoto={(d) => {
            setCamera(false);
            setDraft(d);
            setError('');
          }}
          onClose={() => setCamera(false)}
        />
      )}
      {error && (
        <p class="error" role="alert">
          {error}
        </p>
      )}
      {status && (
        <p class="status-ok" role="status">
          {status}
        </p>
      )}

      {(consent || photos.length > 0) && <CopyNotice />}

      {!consent && !onlyDelete && (
        <>
          <p>Compara cómo cambias con los meses. Se guardan en tu cuenta, no en este teléfono.</p>
          <ul>
            <li>Solo se abren con tu sesión. Quien administra el servidor podría tener acceso técnico a ellas.</li>
            <li>No se analizan con inteligencia artificial ni se envían al Coach.</li>
            <li>Puedes borrarlas cuando quieras. No hay copia de respaldo: descarga las que no quieras perder.</li>
          </ul>
          <label class="check-row">
            <input type="checkbox" checked={ok} onChange={(e) => setOk((e.target as HTMLInputElement).checked)} />{' '}
            <span>Acepto que Tali Fitness guarde fotos de mi cuerpo en mi cuenta.</span>
          </label>
          <button
            type="button"
            class="btn primary full"
            disabled={!ok || busy}
            onClick={() => void run(() => send('POST', '/consent', {}), 'No se pudo activar. Revisa tu conexión.')}
          >
            Activar fotos
          </button>
        </>
      )}

      {onlyDelete && <p>Tienes {photos.length} guardadas en tu cuenta.</p>}
      {!onlyDelete && (consent || photos.length > 0) && (
        <div class="chips" role="group" aria-label="Pose">
          {POSES.map((p) => (
            <button
              key={p}
              type="button"
              class={`chip${pose === p ? ' on' : ''}`}
              aria-pressed={pose === p}
              onClick={() => {
                setPose(p);
                setPick({});
                setShown(PAGE);
              }}
            >
              {LABEL[p]}
            </button>
          ))}
        </div>
      )}

      {!onlyDelete && a && b && (
        <div role="group" aria-label="Comparar">
          <div class="body-photos">
            <Shot key={a.id} photo={a} weight={weights.get(a.local_date)} />
            <Shot key={b.id} photo={b} weight={weights.get(b.local_date)} />
          </div>
          <p class="muted">
            {days} {days === 1 ? 'día' : 'días'} entre una y otra.
          </p>
          <div class="grid2">
            {(
              [
                ['a', 'Primera', a],
                ['b', 'Segunda', b],
              ] as const
            ).map(([k, label, cur]) => (
              <div key={k}>
                <label for={`pp-${k}`}>{label}</label>
                <select id={`pp-${k}`} value={cur.id} onChange={(e) => setPick({ ...pick, [k]: val(e) })}>
                  {mine.map((p) => (
                    <option key={p.id} value={p.id}>
                      {when(p.local_date)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}
      {!onlyDelete && mine.length === 1 && (
        <p class="muted">Con otra foto de {LABEL[pose].toLowerCase()} podrás compararlas.</p>
      )}

      {consent && !onlyDelete && (
        <div role="group" aria-label="Agregar foto">
          <h3>Agregar foto de {LABEL[pose].toLowerCase()}</h3>
          <p class="muted">
            Una cada 4 semanas basta{last ? `; la última es del ${when(last.local_date)}` : ''}. Misma luz, distancia y
            ropa. Con la cámara de tu teléfono puedes usar el temporizador y luego elegirla aquí.
          </p>
          <label for="pp-date">Fecha</label>
          <input id="pp-date" type="date" max={today} value={date} onInput={(e) => setDate(val(e) || today)} />
          {!draft ? (
            <div class="goal-actions">
              <button type="button" class="btn" onClick={() => setCamera(true)}>
                Tomar foto
              </button>
              <label class="btn" for="pp-file">
                Elegir foto
              </label>
              <input id="pp-file" class="sr" type="file" accept="image/*" onChange={(e) => void choose(e)} />
            </div>
          ) : (
            <>
              <figure class="body-photo">
                <img src={draft} alt="Foto por guardar" />
              </figure>
              {replaces && (
                <p class="banner" role="note">
                  Ya tienes una foto de {LABEL[pose].toLowerCase()} de ese día. Al guardar, esta la reemplaza.
                </p>
              )}
              <div class="goal-actions">
                <button
                  type="button"
                  class="btn primary"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      async () => {
                        await send('POST', '', { local_date: date, pose, image: draft });
                        setDraft('');
                        setPick({});
                      },
                      'No se pudo guardar. Revisa tu conexión; la foto sigue aquí.',
                      'Foto guardada.',
                    )
                  }
                >
                  {busy ? 'Guardando…' : 'Guardar foto'}
                </button>
                <button type="button" class="btn" disabled={busy} onClick={() => setDraft('')}>
                  Descartar
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {!onlyDelete && mine.length > 0 && (
        <details class="more">
          <summary>
            Todas las de {LABEL[pose].toLowerCase()} ({mine.length})
          </summary>
          <ul class="body-photos">
            {[...mine]
              .reverse()
              .slice(0, shown)
              .map((p) => (
                <li key={p.id}>
                  <Shot photo={p} weight={weights.get(p.local_date)} />
                  {confirm === p.id ? (
                    <>
                      <button
                        type="button"
                        class="link alert"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => send('DELETE', `/${encodeURIComponent(p.id)}`),
                            'No se pudo borrar. Revisa tu conexión.',
                            'Foto borrada.',
                          )
                        }
                      >
                        Sí, borrar
                      </button>
                      <button type="button" class="link" onClick={() => setConfirm('')}>
                        No
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        class="link"
                        aria-label={`Descargar foto del ${when(p.local_date)}`}
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () =>
                              fetchAndSave(
                                src(p),
                                `tali-fitness-foto.${p.ext}`,
                                p.ext === 'jpg' ? 'image/jpeg' : `image/${p.ext}`,
                              ),
                            'No se pudo descargar. Revisa tu conexión o actualiza la app.',
                          )
                        }
                      >
                        Descargar
                      </button>
                      <button
                        type="button"
                        class="link alert"
                        aria-label={`Borrar foto del ${when(p.local_date)}`}
                        onClick={() => setConfirm(p.id)}
                      >
                        Borrar
                      </button>
                    </>
                  )}
                </li>
              ))}
          </ul>
          {mine.length > shown && (
            <button type="button" class="btn full" onClick={() => setShown(shown + PAGE)}>
              Ver más
            </button>
          )}
        </details>
      )}

      {(consent || photos.length > 0) &&
        (confirm === 'todas' ? (
          <div class="goal-actions">
            <p>Se borran {photos.length} fotos de todas las poses y se retira tu permiso. No se pueden recuperar.</p>
            <button
              type="button"
              class="btn danger"
              disabled={busy}
              onClick={() =>
                void run(
                  async () => {
                    await send('DELETE');
                    setDraft('');
                    setOk(false);
                  },
                  'No se pudieron borrar. Revisa tu conexión.',
                  'Fotos borradas.',
                )
              }
            >
              Sí, borrar todas
            </button>
            <button type="button" class="btn" onClick={() => setConfirm('')}>
              No
            </button>
          </div>
        ) : (
          <button type="button" class="link alert" onClick={() => setConfirm('todas')}>
            Borrar todas y retirar el permiso
          </button>
        ))}
    </section>
  );
}
