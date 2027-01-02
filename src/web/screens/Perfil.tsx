import { bodyRangeError } from '../../shared/body-range';
import { getUnits } from '../units';
import { isDetailMode, setDetailMode } from '../detail-mode';
import { HeightField, WeightField } from '../components/UnitFields';
import { swimUnit } from '../units';
import { ThemeCard } from '../components/ThemeCard';
import { useEffect, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { apiFetch, apiJson } from '../api';
import { navigateBack } from '../back';
import { clearLocalData, localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { IconBack, IconCheck, IconChevronRight } from '../components/Icons';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { PasskeyCard } from '../components/PasskeyCard';
import { SessionsCard } from '../components/SessionsCard';
import { ExportCard } from '../components/ExportCard';
import { DeleteAccountCard } from '../components/DeleteAccountCard';
import { ConsentCard } from '../components/ConsentCard';
import { InstallIosCard } from '../components/InstallIosCard';
import { isInstalled, isIos } from '../ios';
import { IngestTokenCard } from '../components/IngestTokenCard';
import { HealthConnectCard, isHealthConnectHost } from '../components/HealthConnectCard';
import { TrainingProfileForm } from '../components/TrainingProfileForm';
import { fetchTrainingProfile, saveTrainingProfile } from '../training-profile';
import { addDays } from '../../shared/dates';
import {
  MOVEMENT_PROFILES,
  inferMovementProfile,
  suggestProfileChange,
  type MovementProfile,
} from '../../shared/movement-profile';
import { cacheMovementProfile, getMovementProfile, patchProfile } from '../db/preferences';
import { DEFAULT_MASCOT_NAME, getMascotName, setMascotName } from '../mascot-name';
import { type TrainingProfile } from '../../shared/training-profile';
import { trainingProfileInput } from '../../shared/training-profile-schema';
import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { ReCribado } from '../components/ReCribado';
import { isUxOn, setUxOn } from '../ux';
import { cacheGentleMode, gentleProfile, isGentleMode } from '../gentle-mode';
import {
  ageFromBirthDate,
  bmiOf,
  goalBlockedReason,
  LOW_WEIGHT_MESSAGE,
  NO_AGE_MESSAGE,
  type SafetyContext,
} from '../../shared/safety';
import type { AccuracyBucket, AccuracyGroup, AccuracyReport, AccuracySource } from '../../shared/accuracy';
import {
  ALLERGY_OPTIONS,
  CONDITION_OPTIONS,
  CONDITION_NOTES,
  MEDICATION_MAX,
  conditionLabel,
  hasPregnancyOrLactation,
  parseAllergies,
  parseConditions,
  serializeAllergies,
  serializeConditions,
  type ConditionId,
} from '../../shared/clinical';
import { PREGNANCY_SUPPORT_MESSAGE } from '../../shared/safety';
import type { ProfileData } from '../../shared/entities';
import {
  getLocalReminders,
  isNativeReminders,
  requestReminderPermission,
  saveLocalReminders,
  testLocalReminder,
} from '../local-reminders';

type PushSettings = {
  configured: boolean;
  vapidPublicKey: string | null;
  subscribed: boolean;
  subscriptions: number;
  reminders: {
    enabled: boolean;
    desayuno_time: string | null;
    comida_time: string | null;
    cena_time: string | null;
    entreno_time?: string | null;
  };
};

type ReminderForm = {
  desayunoOn: boolean;
  desayuno: string;
  comidaOn: boolean;
  comida: string;
  cenaOn: boolean;
  cena: string;
};

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type CalibrationItem = {
  food_id: string;
  name_es: string;
  factor: number;
  samples: number;
  active: boolean;
};

type Goal = 'perder' | 'mantener' | 'recomposicion' | 'ganar' | 'rendimiento';
const GOALS: [Goal, string][] = [
  ['perder', 'Bajar grasa'],
  ['mantener', 'Mantener'],
  ['recomposicion', 'Recomposición'],
  ['ganar', 'Ganar músculo'],
  ['rendimiento', 'Rendir en el agua'],
];

const MP_LABEL: Record<MovementProfile, string> = { sedentario: 'Me muevo poco', gym: 'Gimnasio', deporte: 'Deporte' };
const ACC_SOURCE: Record<AccuracySource, string> = { foto: 'Foto', texto: 'Texto o voz', cuenta: 'Cuenta' };
const ACC_BUCKET: Record<AccuracyBucket, string> = {
  alta: 'confianza alta',
  media: 'confianza media',
  baja: 'confianza baja o sin dato',
};
const pct = (v: number | null) => (v == null ? '–' : `${Math.round(v * 100)} %`);
const accLine = (g: AccuracyGroup) =>
  `${ACC_SOURCE[g.source]} · ${ACC_BUCKET[g.bucket]}: ${g.n} ${g.n === 1 ? 'corrección' : 'correcciones'}, error mediano ${pct(g.medianAbs)}, 9 de cada 10 por debajo de ${pct(g.p90Abs)}, margen actual ${pct(g.configuredMargin)}${g.suggestedMargin != null && g.suggestedMargin !== g.configuredMargin ? `, sugerido ${pct(g.suggestedMargin)}` : ''}`;
const MP_HINT_KEY = 'brazada.movement_profile_hint_dismissed';
const readDismissed = () => {
  try {
    return localStorage.getItem(MP_HINT_KEY);
  } catch {
    return null;
  }
};

type Seccion = 'cuerpo' | 'salud' | 'entrenamiento' | 'avisos' | 'apariencia' | 'datos';
const SECCIONES: Record<Seccion, { title: string; desc: string }> = {
  cuerpo: { title: 'Cuerpo y metas', desc: 'Datos físicos, objetivo, proteína y alberca' },
  salud: { title: 'Salud', desc: 'Alergias, condiciones, medicamentos y reloj' },
  entrenamiento: { title: 'Entrenamiento', desc: 'Cómo te mueves, equipo y tu semana' },
  avisos: { title: 'Recordatorios', desc: 'Comidas, entreno y avisos en este teléfono' },
  apariencia: { title: 'Apariencia y unidades', desc: 'Tema, unidades, zona horaria y nombre de tu Tali' },
  datos: { title: 'Datos y seguridad', desc: 'Acceso, exportar, permisos y opciones avanzadas' },
};
const isSeccion = (v: string | undefined): v is Seccion => v != null && Object.hasOwn(SECCIONES, v);
/** Anclas de cuando Perfil era una sola página. */
const OLD_HASH: Record<string, Seccion> = {
  recordatorios: 'avisos',
  seguridad: 'datos',
  'health-connect': 'salud',
  apariencia: 'apariencia',
};

/** Nombre de la mascota; vacío vuelve a «Tali». */
function NombreTali() {
  const [name, setName] = useState(getMascotName);
  const [saved, setSaved] = useState(false);
  return (
    <form
      class="card"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setMascotName(name);
        setName(getMascotName());
        setSaved(true);
      }}
    >
      <h2>Tu Tali</h2>
      <label for="mascot-name">Nombre de tu Tali</label>
      <input
        id="mascot-name"
        type="text"
        maxLength={20}
        value={name}
        placeholder={DEFAULT_MASCOT_NAME}
        onInput={(e) => {
          setName((e.target as HTMLInputElement).value);
          setSaved(false);
        }}
      />
      {saved && (
        <p class="status-ok" role="status">
          <IconCheck size={16} />
          <span>Nombre guardado.</span>
        </p>
      )}
      <button class="btn full">Guardar nombre</button>
    </form>
  );
}

export function Perfil({
  onLogout = () => location.assign('/login'),
  seccion,
}: { onLogout?: () => void; seccion?: string } = {}) {
  const { route } = useLocation();
  const sec: Seccion | null = isSeccion(seccion) ? seccion : null;
  /** Lo guardado ya se leyó: antes de eso, guardar escribiría los valores de fábrica. */
  const [ready, setReady] = useState(false);
  /** Secciones con cambios sin guardar; el borrador vive mientras no se salga de Perfil. */
  const [dirty, setDirty] = useState<ReadonlySet<Seccion>>(new Set());
  const mark = (k: Seccion, on = true) =>
    setDirty((cur) => {
      if (cur.has(k) === on) return cur;
      const next = new Set(cur);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });
  const [p, setP] = useState({
    sex: '',
    birth_date: '',
    height_cm: '',
    goal: 'mantener' as Goal,
    protein_g_per_kg: '1.8',
    pool_length_m: '25',
    plate_diameter_cm: '',
  });
  const [weight, setWeight] = useState('');
  const [screeningPositive, setScreeningPositive] = useState(false);
  const [allergies, setAllergies] = useState<string[]>([]);
  const [conditions, setConditions] = useState<string[]>([]);
  const [medications, setMedications] = useState('');
  const [uxOn, setUxOnState] = useState(isUxOn);
  const [detailMode, setDetailModeState] = useState(isDetailMode);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const [unsent, setUnsent] = useState(0);
  const [pushSettings, setPushSettings] = useState<PushSettings | null>(null);
  const [rem, setRem] = useState<ReminderForm>({
    desayunoOn: true,
    desayuno: '11:00',
    comidaOn: true,
    comida: '16:00',
    cenaOn: true,
    cena: '21:30',
  });
  const native = isNativeReminders();
  const [extra, setExtra] = useState(() => {
    const c = getLocalReminders();
    return {
      checkinOn: Boolean(c.checkin),
      checkin: c.checkin ?? '08:30',
      cierreOn: Boolean(c.cierre),
      cierre: c.cierre ?? '21:00',
      entrenoOn: Boolean(c.entreno),
      entreno: c.entreno ?? '18:00',
      revisionOn: Boolean(c.revision),
      revision: c.revision ?? '20:00',
    };
  });
  const [localOn, setLocalOn] = useState(() => native && getLocalReminders().on);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [pushError, setPushError] = useState('');
  const [isReviewer, setIsReviewer] = useState(false);
  const [tp, setTp] = useState<Omit<TrainingProfile, 'updated_at'> | null>(null);
  const [tpBusy, setTpBusy] = useState(false);
  const [mp, setMp] = useState<MovementProfile | null>(getMovementProfile());
  const [mpUnsaved, setMpUnsaved] = useState(false);
  const [recentActs, setRecentActs] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState<string | null>(readDismissed());
  const [tpMsg, setTpMsg] = useState('');
  const [tpError, setTpError] = useState('');
  const [calItems, setCalItems] = useState<CalibrationItem[] | null>(null);
  const [calMinSamples, setCalMinSamples] = useState(5);
  const [calBusy, setCalBusy] = useState<string | null>(null);
  const [calError, setCalError] = useState('');
  const [accuracy, setAccuracy] = useState<AccuracyReport | null>(null);
  const [accuracyError, setAccuracyError] = useState('');

  const pushSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  useEffect(() => {
    void (async () => {
      const today = todayLocal();
      const rows = await localDb
        .table('workout')
        .where('local_date')
        .between(addDays(today, -13), today, true, true)
        .toArray();
      setRecentActs(rows.filter((w) => !w.deleted_at && w.activity).map((w) => String(w.activity)));
    })().catch(() => undefined);
    void localDb
      .table('profile')
      .get('profile')
      .then((row) => {
        if (row && !getMovementProfile() && MOVEMENT_PROFILES.includes(row.movement_profile))
          setMp(row.movement_profile);
        if (row) {
          const pos = row.ed_screen_positive === 1 || row.ed_screen_positive === true;
          const conds = parseConditions(row.conditions);
          setScreeningPositive(pos);
          cacheGentleMode(gentleProfile(row));
          setAllergies(parseAllergies(row.allergies));
          setConditions(conds);
          setMedications(typeof row.medications === 'string' ? row.medications : '');
          setP((cur) => {
            const next = {
              ...cur,
              ...Object.fromEntries(
                Object.entries(row)
                  .filter(([, v]) => v != null)
                  .map(([k, v]) => [k, String(v)]),
              ),
            } as typeof cur;
            const ctx: SafetyContext = {
              age: ageFromBirthDate(next.birth_date, todayLocal()),
              edScreenPositive: pos,
              pregnantOrLactating: hasPregnancyOrLactation(conds),
            };
            if (next.goal && goalBlockedReason(next.goal, ctx)) next.goal = 'mantener';
            return next;
          });
        }
      })
      .catch(() => undefined)
      .finally(() => setReady(true));
    void fetchTrainingProfile().then((t) => {
      if (t) {
        const { updated_at: _u, ...rest } = t;
        setTp(rest);
      }
    });
    void (async () => {
      try {
        const me = await apiJson<{ is_reviewer?: boolean }>('/api/me');
        setIsReviewer(me?.is_reviewer === true);
      } catch {
        // Sin conexión: el enlace de revisión simplemente no aparece.
      }
    })();
    if (native) {
      const c = getLocalReminders();
      setRem({
        desayunoOn: Boolean(c.desayuno),
        desayuno: c.desayuno ?? '11:00',
        comidaOn: Boolean(c.comida),
        comida: c.comida ?? '16:00',
        cenaOn: Boolean(c.cena),
        cena: c.cena ?? '21:30',
      });
    }
    void (async () => {
      if (native) return;
      try {
        const s = await apiJson<PushSettings>('/api/push/settings');
        if (!s || typeof s.configured !== 'boolean') return;
        setPushSettings(s);
        const training = s.reminders.entreno_time;
        setExtra((x) => ({
          ...x,
          entrenoOn: s.reminders.enabled && Boolean(training),
          entreno: training ?? x.entreno,
        }));
        setRem({
          desayunoOn: s.reminders.enabled && Boolean(s.reminders.desayuno_time),
          desayuno: s.reminders.desayuno_time ?? '11:00',
          comidaOn: s.reminders.enabled && Boolean(s.reminders.comida_time),
          comida: s.reminders.comida_time ?? '16:00',
          cenaOn: s.reminders.enabled && Boolean(s.reminders.cena_time),
          cena: s.reminders.cena_time ?? '21:30',
        });
      } catch {
        // Sin conexión o sesión no lista: la tarjeta queda sin bloquear el perfil.
      }
    })();
  }, []);

  useEffect(() => {
    setMsg('');
    setError('');
    document.documentElement.scrollTop = 0;
  }, [sec]);

  // Accesos directos (/perfil/salud#health-connect): muestra la tarjeta y le pasa el foco después de que el anunciador
  // de rutas lo ponga en el h1. Un ancla antigua sobre el índice lleva a su sección.
  useEffect(() => {
    const id = typeof location !== 'undefined' ? decodeURIComponent(location.hash.slice(1)) : '';
    if (!id) return;
    if (!sec) {
      if (Object.hasOwn(OLD_HASH, id))
        route?.(`/perfil/${OLD_HASH[id]}${id === 'health-connect' ? '#health-connect' : ''}`, true);
      return;
    }
    const timer = setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      const det = el.querySelector('details');
      if (det) det.open = true;
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView?.({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [sec]);

  useEffect(() => {
    if (!detailMode || sec !== 'datos') return;
    let off = false;
    setCalError('');
    apiJson<{ items: CalibrationItem[]; min_samples?: number }>('/api/meals/calibration')
      .then((r) => {
        if (off || !r || !Array.isArray(r.items)) return;
        setCalItems(r.items);
        if (typeof r.min_samples === 'number') setCalMinSamples(r.min_samples);
      })
      .catch(() => {
        if (!off) setCalError('No se pudo cargar la calibración. Verifica tu conexión.');
      });
    setAccuracyError('');
    apiJson<AccuracyReport>('/api/meals/accuracy')
      .then((r) => {
        if (off || !r || !Array.isArray(r.groups)) return;
        setAccuracy(r);
      })
      .catch(() => {
        if (!off) setAccuracyError('No se pudo cargar la precisión. Verifica tu conexión.');
      });
    return () => {
      off = true;
    };
  }, [detailMode, sec]);

  async function resetCalibration(foodId: string) {
    setCalBusy(foodId);
    setCalError('');
    try {
      await apiJson(`/api/meals/calibration/${encodeURIComponent(foodId)}`, { method: 'DELETE' });
      setCalItems((prev) => (prev ? prev.filter((item) => item.food_id !== foodId) : prev));
    } catch {
      setCalError('No se pudo restablecer ese alimento.');
    } finally {
      setCalBusy(null);
    }
  }

  const set = (k: keyof typeof p) => (e: Event) => {
    mark('cuerpo');
    setP({ ...p, [k]: (e.target as HTMLInputElement).value });
  };

  const savedProfile = async () => (await localDb.table('profile').get('profile')) as ProfileData | undefined;

  async function saveCuerpo(e: Event) {
    e.preventDefault();
    setError('');
    setMsg('');
    const prev = (await savedProfile()) ?? {};
    // Cuenta lo guardado y también lo marcado en Salud sin guardar: ante la duda, lo más cuidadoso.
    const conds = [...new Set([...parseConditions(prev.conditions), ...conditions])];
    const protein = Number(p.protein_g_per_kg);
    const protMin = conds.includes('renal') ? 0.5 : 1.6;
    if (!(protein >= protMin && protein <= 2.2)) {
      setError(`La proteína va de ${protMin} a 2.2 g por kg.`);
      return;
    }
    const bodyError = bodyRangeError(
      p.height_cm ? Number(p.height_cm) : null,
      weight ? Number(weight) : null,
      getUnits() === 'imperial',
    );
    if (bodyError) {
      setError(bodyError);
      return;
    }
    if (p.plate_diameter_cm) {
      const plate = Number(p.plate_diameter_cm);
      if (!(plate >= 10 && plate <= 45)) {
        setError('El diámetro del plato va de 10 a 45 cm.');
        return;
      }
    }
    const ctx: SafetyContext = {
      age: ageFromBirthDate(p.birth_date, todayLocal()),
      edScreenPositive: screeningPositive || prev.ed_screen_positive === 1,
      pregnantOrLactating: hasPregnancyOrLactation(conds),
      bmi: bmiOf(Number(weight) || null, Number(p.height_cm) || null),
    };
    if (goalBlockedReason(p.goal, ctx)) {
      setError('Por tu seguridad, ese objetivo no está disponible. Elige mantener o rendir.');
      return;
    }
    try {
      await save('profile', {
        ...prev,
        sex: p.sex || null,
        birth_date: p.birth_date || null,
        height_cm: p.height_cm ? Number(p.height_cm) : null,
        goal: p.goal,
        protein_g_per_kg: protein,
        pool_length_m: Number(p.pool_length_m),
        plate_diameter_cm: p.plate_diameter_cm ? Number(p.plate_diameter_cm) : null,
      });
      if (weight)
        await save('body_metric', {
          id: newId(),
          local_date: todayLocal(),
          weight_kg: Number(weight),
          source: 'manual',
        });
    } catch {
      setError('No se pudo guardar en este teléfono. Inténtalo de nuevo.');
      return;
    }
    void syncNow().catch(() => undefined);
    setWeight('');
    mark('cuerpo', false);
    setMsg('Datos guardados.');
  }

  /** Solo toca lo clínico. Si deja bloqueado el objetivo guardado, lo cambia a mantener en el mismo guardado y lo dice. */
  const [needsConsent, setNeedsConsent] = useState(false);
  async function saveSalud(e: Event) {
    e.preventDefault();
    setError('');
    setNeedsConsent(false);
    setMsg('');
    const prev = await savedProfile().catch(() => undefined);
    if (!prev) {
      setError('Aún no tenemos tus datos en este teléfono. Conéctate, o llena primero «Cuerpo y metas».');
      return;
    }
    const ctx: SafetyContext = {
      age: ageFromBirthDate(prev.birth_date, todayLocal()),
      edScreenPositive: screeningPositive || prev.ed_screen_positive === 1,
      pregnantOrLactating: hasPregnancyOrLactation(conditions),
    };
    // Sin el permiso vigente, el servidor no guarda estos datos: decirlo aquí en vez de que desaparezcan después.
    if (!prev.health_consent_at && (allergies.length || conditions.length || medications.trim())) {
      setNeedsConsent(true);
      return;
    }
    const goalOff = Boolean(prev.goal && goalBlockedReason(prev.goal, ctx));
    // El mínimo de proteína baja solo con enfermedad renal; al quitarla vuelve el mínimo normal.
    const protUp =
      !conditions.includes('renal') && typeof prev.protein_g_per_kg === 'number' && prev.protein_g_per_kg < 1.6;
    const ok = await patchProfile({
      // Vacío explícito y no null: con null el servidor conserva lo anterior y no se podría quitar una condición.
      allergies: serializeAllergies(allergies) ?? '[]',
      conditions: serializeConditions(conditions) ?? '[]',
      medications: medications.trim().slice(0, MEDICATION_MAX),
      ...(goalOff ? { goal: 'mantener' } : {}),
      ...(protUp ? { protein_g_per_kg: 1.6 } : {}),
    });
    if (!ok) {
      setError('No se pudo guardar en este teléfono. Inténtalo de nuevo.');
      return;
    }
    cacheGentleMode(ctx.edScreenPositive || ctx.pregnantOrLactating === true);
    setP((cur) => ({
      ...cur,
      goal: goalBlockedReason(cur.goal, ctx) ? 'mantener' : cur.goal,
      protein_g_per_kg: protUp && Number(cur.protein_g_per_kg) < 1.6 ? '1.6' : cur.protein_g_per_kg,
    }));
    void syncNow().catch(() => undefined);
    mark('salud', false);
    setMsg(
      [
        'Salud guardada.',
        goalOff && 'Por tu seguridad, tu objetivo cambió a mantener.',
        protUp && 'Tu proteína subió a 1.6 g por kg.',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }

  const localConfig = (on: boolean) => ({
    on,
    desayuno: rem.desayunoOn ? rem.desayuno : null,
    comida: rem.comidaOn ? rem.comida : null,
    cena: rem.cenaOn ? rem.cena : null,
    checkin: extra.checkinOn ? extra.checkin : null,
    cierre: extra.cierreOn ? extra.cierre : null,
    entreno: extra.entrenoOn ? extra.entreno : null,
    revision: extra.revisionOn ? extra.revision : null,
  });

  async function enableLocal() {
    setPushBusy(true);
    setPushMsg('');
    setPushError('');
    try {
      if (!(await requestReminderPermission())) {
        setPushError('No diste permiso para notificaciones. Actívalo en los ajustes de Android para Tali Fitness.');
        return;
      }
      await saveLocalReminders(localConfig(true));
      setLocalOn(true);
      setPushMsg('Recordatorios activados en este teléfono.');
    } catch {
      setPushError('No se pudieron activar los recordatorios.');
    } finally {
      setPushBusy(false);
    }
  }

  async function enablePush() {
    if (!pushSupported || !pushSettings?.vapidPublicKey) return;
    setPushBusy(true);
    setPushMsg('');
    setPushError('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushError('No diste permiso para notificaciones. Actívalo en los ajustes del navegador.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushSettings.vapidPublicKey),
        });
      }
      const json = sub.toJSON();
      await apiJson('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ endpoint: sub.endpoint, keys: json.keys }),
      });
      setPushSettings({ ...pushSettings, subscribed: true, subscriptions: Math.max(1, pushSettings.subscriptions) });
      setPushMsg('Recordatorios activados en este teléfono.');
    } catch {
      setPushError('No se pudieron activar las notificaciones. Verifica tu conexión.');
    } finally {
      setPushBusy(false);
    }
  }

  async function saveReminders() {
    setPushBusy(true);
    setPushMsg('');
    setPushError('');
    try {
      if (native) {
        await saveLocalReminders(localConfig(localOn));
        setPushMsg('Horarios de recordatorios guardados.');
        return;
      }
      const payload = {
        enabled: rem.desayunoOn || rem.comidaOn || rem.cenaOn || extra.entrenoOn,
        desayuno_time: rem.desayunoOn ? rem.desayuno : null,
        comida_time: rem.comidaOn ? rem.comida : null,
        cena_time: rem.cenaOn ? rem.cena : null,
        entreno_time: extra.entrenoOn ? extra.entreno : null,
      };
      await apiJson('/api/push/reminders', { method: 'POST', body: JSON.stringify(payload) });
      setPushMsg('Horarios de recordatorios guardados.');
    } catch {
      setPushError('No se pudieron guardar los horarios.');
    } finally {
      setPushBusy(false);
    }
  }

  async function testPush() {
    setPushBusy(true);
    setPushMsg('');
    setPushError('');
    try {
      if (native) {
        if (await testLocalReminder()) setPushMsg('Te llegará un aviso de prueba en unos segundos.');
        else setPushError('No diste permiso para notificaciones.');
        return;
      }
      const r = await apiJson<{ sent: number }>('/api/push/test', { method: 'POST', body: '{}' });
      setPushMsg(r.sent > 0 ? 'Te enviamos un aviso de prueba.' : 'No se pudo entregar el aviso.');
    } catch {
      setPushError('No se pudo enviar el aviso de prueba.');
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    setPushBusy(true);
    setPushMsg('');
    setPushError('');
    try {
      if (native) {
        await saveLocalReminders(localConfig(false));
        setLocalOn(false);
        setPushMsg('Recordatorios desactivados en este teléfono.');
        return;
      }
      let endpoint: string | undefined;
      if (pushSupported) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        endpoint = sub?.endpoint;
        if (sub) await sub.unsubscribe();
      }
      await apiJson('/api/push/unsubscribe', {
        method: 'POST',
        body: JSON.stringify(endpoint ? { endpoint } : {}),
      });
      if (pushSettings) setPushSettings({ ...pushSettings, subscribed: false, subscriptions: 0 });
      setPushMsg('Recordatorios desactivados en este teléfono.');
    } catch {
      setPushError('No se pudieron desactivar los recordatorios.');
    } finally {
      setPushBusy(false);
    }
  }

  async function saveTraining() {
    if (!tp) return;
    setTpMsg('');
    setTpError('');
    const body = { ...tp, onboarding_state: 'done' as const };
    if (!trainingProfileInput.safeParse(body).success) {
      setTpError('Revisa tu semana: hay datos que no son válidos.');
      return;
    }
    setTpBusy(true);
    try {
      await saveTrainingProfile(body);
      setTp(body);
      mark('entrenamiento', false);
      setTpMsg('Entrenamiento guardado.');
    } catch {
      setTpError('No se pudo guardar. Revisa tu conexión.');
    } finally {
      setTpBusy(false);
    }
  }

  // Sin perfil guardado ni entrenamiento cargado no se infiere nada: no hay base para afirmar un perfil.
  const currentMp: MovementProfile | null = mp ?? (tp ? inferMovementProfile(tp.activities) : null);
  const suggested = currentMp ? suggestProfileChange(currentMp, recentActs) : null;

  async function chooseMp(v: MovementProfile) {
    // Sin perfil descargado no hay dónde guardar: no se marca ni se cachea como si se hubiera guardado.
    const saved = await patchProfile({ movement_profile: v });
    setMpUnsaved(!saved);
    if (!saved) return;
    setMp(v);
    cacheMovementProfile(v);
  }

  function dismissHint() {
    if (!suggested) return;
    try {
      localStorage.setItem(MP_HINT_KEY, suggested);
    } catch {
      /* sin almacenamiento */
    }
    setDismissed(suggested);
  }

  async function dropThisBrowserPush() {
    if (!('serviceWorker' in navigator)) return;
    const sub = await (await navigator.serviceWorker.ready).pushManager?.getSubscription();
    if (!sub) return;
    await apiFetch('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) });
    await sub.unsubscribe();
  }

  async function logout(discard = false) {
    setLoggingOut(true);
    try {
      await syncNow().catch(() => undefined);
      // Cerrar sesión borra el teléfono: lo que no subió se perdería, así que se pregunta antes.
      const left = discard ? 0 : await localDb.outbox.count();
      setUnsent(left);
      if (left > 0) return;
      // Este navegador deja de recibir avisos de la cuenta que se cierra.
      await dropThisBrowserPush().catch(() => undefined);
      await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined);
      await clearLocalData();
      onLogout();
    } finally {
      setLoggingOut(false);
    }
  }

  const safetyCtx: SafetyContext = {
    age: ageFromBirthDate(p.birth_date, todayLocal()),
    edScreenPositive: screeningPositive,
    pregnantOrLactating: hasPregnancyOrLactation(conditions),
    bmi: bmiOf(Number(weight) || null, Number(p.height_cm) || null),
  };
  const blockReason = goalBlockedReason('perder', safetyCtx);

  const back = sec ? '/perfil' : '/';
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href={back}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack(back);
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>{sec ? SECCIONES[sec].title : 'Tu perfil'}</h1>
          {sec === 'cuerpo' && (
            <p class="subbar-sub">Con estos datos calculamos tus calorías y tu proteína de cada día.</p>
          )}
        </div>
      </header>

      {!sec && (
        <>
          <ul class="settings-list card" role="list">
            {(Object.keys(SECCIONES) as Seccion[]).map((k) => (
              <li key={k}>
                <a href={`/perfil/${k}`}>
                  <span>
                    <strong>{SECCIONES[k].title}</strong>
                    <span class={dirty.has(k) ? 'alert' : 'muted'}>
                      {dirty.has(k) ? 'Tienes cambios sin guardar' : SECCIONES[k].desc}
                    </span>
                  </span>
                  <IconChevronRight size={18} />
                </a>
              </li>
            ))}
            <li>
              <a href="/ayuda">
                <span>
                  <strong>Ayuda y reportes</strong>
                  <span class="muted">Dudas frecuentes y cómo avisarnos si algo falla</span>
                </span>
                <IconChevronRight size={18} />
              </a>
            </li>
          </ul>
          {isReviewer && (
            <section class="card">
              <p>
                <a href="/revisar">Revisar alimentos</a>
              </p>
              <p>
                <a href="/uso">Uso de la app</a>
              </p>
              <p>
                <a href="/estado">Estado de la app</a>
              </p>
            </section>
          )}

          <section class="card">
            <button type="button" class="link alert" disabled={loggingOut} onClick={() => void logout()}>
              {loggingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
            </button>
            {unsent > 0 && (
              <div role="alert">
                <p>
                  {unsent === 1 ? 'Hay 1 cambio que no ha subido' : `Hay ${unsent} cambios que no han subido`} a tu
                  cuenta. Si cierras sesión ahora, se pierde{unsent === 1 ? '' : 'n'}. Conéctate y vuelve a tocar
                  «Cerrar sesión» para conservarlo{unsent === 1 ? '' : 's'}.
                </p>
                <button type="button" class="btn alert" disabled={loggingOut} onClick={() => void logout(true)}>
                  Cerrar sesión y perder {unsent === 1 ? 'el cambio' : 'los cambios'}
                </button>
              </div>
            )}
          </section>
        </>
      )}

      {sec === 'cuerpo' && (
        <form noValidate onSubmit={saveCuerpo}>
          <section class="card">
            <h2>Datos físicos</h2>
            <fieldset>
              <legend>Sexo</legend>
              <div class="choices">
                <label>
                  <input type="radio" name="sex" value="M" checked={p.sex === 'M'} onChange={set('sex')} />
                  Hombre
                </label>
                <label>
                  <input type="radio" name="sex" value="F" checked={p.sex === 'F'} onChange={set('sex')} />
                  Mujer
                </label>
              </div>
            </fieldset>
            <label for="birth">Fecha de nacimiento</label>
            <input id="birth" type="date" value={p.birth_date} onInput={set('birth_date')} />
            <div class="grid2">
              <div>
                <HeightField
                  id="height"
                  value={p.height_cm}
                  onValue={(v) => {
                    mark('cuerpo');
                    setP((cur) => ({ ...cur, height_cm: v }));
                  }}
                />
              </div>
              <div>
                <WeightField
                  id="weight"
                  label="Peso de hoy"
                  value={weight}
                  onValue={(v) => {
                    mark('cuerpo');
                    setWeight(v);
                  }}
                />
              </div>
            </div>
            {!isGentleMode() && (
              <p>
                <a href="/medidas">Medidas del cuerpo y fotos de progreso</a>
              </p>
            )}
          </section>

          <section class="card">
            <h2>Metas y alberca</h2>
            <label for="goal">Objetivo</label>
            <select id="goal" value={p.goal} onChange={set('goal')}>
              {GOALS.filter(([v]) => !goalBlockedReason(v, safetyCtx)).map(([v, l]) => (
                <option value={v}>{l}</option>
              ))}
            </select>
            {blockReason === 'menor' && (
              <p class="muted field-hint" role="note">
                Menor de 18 años: no calculamos metas para bajar de peso.
              </p>
            )}
            {blockReason === 'embarazo' && (
              <p class="muted field-hint" role="note">
                {PREGNANCY_SUPPORT_MESSAGE}
              </p>
            )}
            {blockReason === 'sin_edad' && (
              <p class="muted field-hint" role="note">
                {NO_AGE_MESSAGE}
              </p>
            )}
            {blockReason === 'bajo_peso' && (
              <p class="muted field-hint" role="note">
                {LOW_WEIGHT_MESSAGE}
              </p>
            )}
            {screeningPositive && (
              <p class="muted field-hint" role="note">
                Por tus respuestas sobre alimentación no calculamos metas para bajar de peso. Si necesitas apoyo, habla
                con un profesional. {CRISIS_RESOURCES_LINE}
              </p>
            )}
            <div class="grid2">
              <div>
                <label for="protein">Proteína (g por kg)</label>
                <input
                  id="protein"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={p.protein_g_per_kg}
                  onInput={set('protein_g_per_kg')}
                />
              </div>
              <div>
                <label for="pool">Largo de tu alberca ({swimUnit()})</label>
                <select id="pool" value={p.pool_length_m} onChange={set('pool_length_m')}>
                  <option value="25">25 {swimUnit()}</option>
                  <option value="50">50 {swimUnit()}</option>
                </select>
              </div>
            </div>
            <label for="plate">Diámetro de tu plato habitual (cm, opcional)</label>
            <input
              id="plate"
              type="number"
              inputMode="decimal"
              step="any"
              min="10"
              max="45"
              placeholder="26"
              value={p.plate_diameter_cm}
              onInput={set('plate_diameter_cm')}
            />
            <p class="muted">Ayuda a estimar mejor las porciones en las fotos.</p>
          </section>

          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          {msg && (
            <p class="status-ok" role="status">
              <IconCheck size={16} />
              <span>
                {msg} <a href="/">Ver mi día</a>
              </span>
            </p>
          )}
          <button class="btn primary full" disabled={!ready}>
            Guardar cuerpo y metas
          </button>
        </form>
      )}

      {sec === 'salud' && (
        <>
          <form noValidate onSubmit={saveSalud}>
            <section class="card" aria-label="Contexto clínico">
              <h2>Contexto clínico</h2>
              <p class="muted">Opcional. Lo usamos para avisos de seguridad; no sustituye la atención médica.</p>
              <fieldset>
                <legend>Alergias alimentarias</legend>
                <div class="quick-opts n3" role="group" aria-label="Alergias alimentarias">
                  {ALLERGY_OPTIONS.map((o) => {
                    const on = allergies.includes(o.id);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        class={on ? 'quick-opt on' : 'quick-opt'}
                        onClick={() => {
                          mark('salud');
                          setAllergies(on ? allergies.filter((x) => x !== o.id) : [...allergies, o.id]);
                        }}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              <fieldset>
                <legend>Condiciones</legend>
                <div class="quick-opts n2" role="group" aria-label="Condiciones de salud">
                  {CONDITION_OPTIONS.map((o) => {
                    const on = conditions.includes(o.id);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        class={on ? 'quick-opt on' : 'quick-opt'}
                        onClick={() => {
                          mark('salud');
                          setConditions(on ? conditions.filter((x) => x !== o.id) : [...conditions, o.id]);
                        }}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
              {conditions.length > 0 && (
                <ul>
                  {conditions.map((id) => (
                    <li key={id} class="muted">
                      {conditionLabel(id)}: {CONDITION_NOTES[id as ConditionId]}
                    </li>
                  ))}
                </ul>
              )}
              <label for="meds">Medicamentos que tomas (opcional)</label>
              <input
                id="meds"
                type="text"
                maxLength={MEDICATION_MAX}
                value={medications}
                placeholder="Ninguno"
                onInput={(e) => {
                  mark('salud');
                  setMedications((e.target as HTMLInputElement).value);
                }}
              />
              <p class="muted">La app no revisa interacciones.</p>
              <p>
                <a href="/medicamentos">Gestionar medicamentos y suplementos</a>
              </p>
            </section>

            {needsConsent && (
              <p class="error" role="alert">
                Para guardar esto necesitamos tu permiso sobre tus datos de salud.{' '}
                <a href="/consentimiento">Darlo ahora</a>
              </p>
            )}
            {error && (
              <p class="error" role="alert">
                {error}
              </p>
            )}
            {msg && (
              <p class="status-ok" role="status">
                <IconCheck size={16} />
                <span>
                  {msg} <a href="/">Ver mi día</a>
                </span>
              </p>
            )}
            <button class="btn primary full" disabled={!ready}>
              Guardar salud
            </button>
          </form>
          {isHealthConnectHost() && <HealthConnectCard />}
          <ReCribado
            onResult={(positive) => {
              setScreeningPositive(positive);
              if (positive)
                setP((cur) =>
                  goalBlockedReason(cur.goal, { ...safetyCtx, edScreenPositive: true })
                    ? { ...cur, goal: 'mantener' }
                    : cur,
                );
            }}
          />
          <section class="card" aria-label="Aviso de salud">
            <h2>Aviso de salud</h2>
            <p class="muted">
              Tali Fitness no es un dispositivo médico ni sustituye la atención de un profesional de la salud.
            </p>
            <p>
              <a href="/salud">Leer el aviso de salud</a>
            </p>
          </section>
        </>
      )}

      {sec === 'entrenamiento' && (
        <section class="card" aria-label="Entrenamiento">
          <h2>Cómo te mueves</h2>
          <div role="radiogroup" aria-label="¿Cómo te mueves hoy?">
            {MOVEMENT_PROFILES.map((v) => (
              <label key={v} class="chip">
                <input
                  type="radio"
                  name="movement_profile"
                  checked={currentMp === v}
                  onChange={() => void chooseMp(v)}
                />
                {MP_LABEL[v]}
              </label>
            ))}
          </div>
          {mpUnsaved && (
            <p class="muted field-hint" role="status">
              Conéctate a internet para guardar cómo te mueves.
            </p>
          )}
          {suggested && dismissed !== suggested && (
            <div role="note" class="field-hint">
              <p>Últimamente entrenas más. ¿Cambiamos tu perfil a «{MP_LABEL[suggested]}»?</p>
              <button type="button" class="btn primary" onClick={() => void chooseMp(suggested)}>
                Sí, cambiar
              </button>
              <button type="button" class="btn" onClick={dismissHint}>
                Ahora no
              </button>
            </div>
          )}
          {!tp && <p class="muted field-hint">Conéctate a internet para ver y editar tu entrenamiento.</p>}
          {tp && (
            <>
              <TrainingProfileForm
                value={tp}
                onChange={(v) => {
                  mark('entrenamiento');
                  setTpMsg('');
                  setTp(v);
                }}
              />
              {tp.activities.includes('casa') && (
                <a class="btn full" href="/perfil/equipo">
                  Mi equipo en casa: pesos, banco y más
                </a>
              )}
              {!tp.week.some((d) => d.activity === 'descanso') && (
                <p class="muted field-hint" role="note">
                  Tu semana no tiene ningún día de descanso. Descansar también es parte de entrenar.
                </p>
              )}
              {tpError && (
                <p class="error" role="alert">
                  {tpError}
                </p>
              )}
              {tpMsg && (
                <p class="status-ok" role="status">
                  <IconCheck size={16} />
                  <span>{tpMsg}</span>
                </p>
              )}
              <button type="button" class="btn primary full" disabled={tpBusy} onClick={() => void saveTraining()}>
                Guardar entrenamiento
              </button>
            </>
          )}
          <p>
            <a href="/plan">Plan de entrenamiento multi-semana</a>
          </p>
          <p>
            <a href="/ciclo">Ciclo menstrual</a>
          </p>
          <p>
            <a href="/prueba-css">Prueba de ritmo en alberca (CSS)</a>
          </p>
        </section>
      )}

      {sec === 'avisos' && (
        <section id="recordatorios" tabIndex={-1} class="card" aria-label="Recordatorios">
          <p class="muted">Te avisamos por notificación si se te pasó apuntar una comida o si hoy te toca entrenar.</p>
          {!native && !pushSupported && isIos() && !isInstalled() && <InstallIosCard />}
          {!native && !pushSupported && !(isIos() && !isInstalled()) && (
            <p class="muted field-hint">
              Este navegador no soporta notificaciones push (en Android instala Tali Fitness como app; en iPhone hace
              falta iOS 16.4 o posterior).
            </p>
          )}
          {native && !localOn && (
            <button type="button" class="btn primary full" disabled={pushBusy} onClick={enableLocal}>
              {pushBusy ? 'Activando…' : 'Activar recordatorios en este teléfono'}
            </button>
          )}
          {pushSupported && pushSettings && !pushSettings.configured && (
            <p class="muted field-hint">Las notificaciones push aún no están configuradas en el servidor.</p>
          )}
          {pushSupported && pushSettings?.configured && !pushSettings.subscribed && (
            <button type="button" class="btn primary full" disabled={pushBusy} onClick={enablePush}>
              {pushBusy ? 'Activando…' : 'Activar recordatorios en este teléfono'}
            </button>
          )}
          {(native ? localOn : pushSettings?.subscribed) && (
            <>
              <p class="status-ok" role="status">
                <IconCheck size={16} />
                <span>Activos en este teléfono</span>
              </p>
              <div class="reminder-list">
                <div class="reminder-row">
                  <label class="reminder-check">
                    <input
                      type="checkbox"
                      checked={rem.desayunoOn}
                      onChange={(e) => setRem({ ...rem, desayunoOn: (e.target as HTMLInputElement).checked })}
                    />
                    <span>Desayuno</span>
                  </label>
                  <input
                    aria-label="Hora recordatorio desayuno"
                    type="time"
                    disabled={!rem.desayunoOn}
                    value={rem.desayuno}
                    onInput={(e) => setRem({ ...rem, desayuno: (e.target as HTMLInputElement).value })}
                  />
                </div>
                <div class="reminder-row">
                  <label class="reminder-check">
                    <input
                      type="checkbox"
                      checked={rem.comidaOn}
                      onChange={(e) => setRem({ ...rem, comidaOn: (e.target as HTMLInputElement).checked })}
                    />
                    <span>Comida</span>
                  </label>
                  <input
                    aria-label="Hora recordatorio comida"
                    type="time"
                    disabled={!rem.comidaOn}
                    value={rem.comida}
                    onInput={(e) => setRem({ ...rem, comida: (e.target as HTMLInputElement).value })}
                  />
                </div>
                <div class="reminder-row">
                  <label class="reminder-check">
                    <input
                      type="checkbox"
                      checked={rem.cenaOn}
                      onChange={(e) => setRem({ ...rem, cenaOn: (e.target as HTMLInputElement).checked })}
                    />
                    <span>Cena</span>
                  </label>
                  <input
                    aria-label="Hora recordatorio cena"
                    type="time"
                    disabled={!rem.cenaOn}
                    value={rem.cena}
                    onInput={(e) => setRem({ ...rem, cena: (e.target as HTMLInputElement).value })}
                  />
                </div>
                <div class="reminder-row">
                  <label class="reminder-check">
                    <input
                      type="checkbox"
                      checked={extra.entrenoOn}
                      onChange={(e) => setExtra({ ...extra, entrenoOn: (e.target as HTMLInputElement).checked })}
                    />
                    <span>Entreno (solo los días que te toca)</span>
                  </label>
                  <input
                    aria-label="Hora recordatorio entreno"
                    type="time"
                    disabled={!extra.entrenoOn}
                    value={extra.entreno}
                    onInput={(e) => setExtra({ ...extra, entreno: (e.target as HTMLInputElement).value })}
                  />
                </div>
                {native && (
                  <>
                    <div class="reminder-row">
                      <label class="reminder-check">
                        <input
                          type="checkbox"
                          checked={extra.checkinOn}
                          onChange={(e) => setExtra({ ...extra, checkinOn: (e.target as HTMLInputElement).checked })}
                        />
                        <span>Check-in de la mañana</span>
                      </label>
                      <input
                        aria-label="Hora recordatorio check-in"
                        type="time"
                        disabled={!extra.checkinOn}
                        value={extra.checkin}
                        onInput={(e) => setExtra({ ...extra, checkin: (e.target as HTMLInputElement).value })}
                      />
                    </div>
                    <div class="reminder-row">
                      <label class="reminder-check">
                        <input
                          type="checkbox"
                          checked={extra.cierreOn}
                          onChange={(e) => setExtra({ ...extra, cierreOn: (e.target as HTMLInputElement).checked })}
                        />
                        <span>Cerrar el día</span>
                      </label>
                      <input
                        aria-label="Hora recordatorio cerrar el día"
                        type="time"
                        disabled={!extra.cierreOn}
                        value={extra.cierre}
                        onInput={(e) => setExtra({ ...extra, cierre: (e.target as HTMLInputElement).value })}
                      />
                    </div>
                    <div class="reminder-row">
                      <label class="reminder-check">
                        <input
                          type="checkbox"
                          checked={extra.revisionOn}
                          onChange={(e) => setExtra({ ...extra, revisionOn: (e.target as HTMLInputElement).checked })}
                        />
                        <span>Revisión del domingo</span>
                      </label>
                      <input
                        aria-label="Hora recordatorio revisión del domingo"
                        type="time"
                        disabled={!extra.revisionOn}
                        value={extra.revision}
                        onInput={(e) => setExtra({ ...extra, revision: (e.target as HTMLInputElement).value })}
                      />
                    </div>
                  </>
                )}
              </div>
              <div class="item-row">
                <button type="button" class="btn primary" disabled={pushBusy} onClick={saveReminders}>
                  Guardar horarios
                </button>
                <button type="button" class="btn" disabled={pushBusy} onClick={testPush}>
                  Probar aviso
                </button>
                <button type="button" class="link alert" disabled={pushBusy} onClick={disablePush}>
                  Desactivar
                </button>
              </div>
            </>
          )}
          {pushError && (
            <p class="error" role="alert">
              {pushError}
            </p>
          )}
          {pushMsg && (
            <p class="status-ok" role="status">
              <IconCheck size={16} />
              <span>{pushMsg}</span>
            </p>
          )}
        </section>
      )}

      {sec === 'apariencia' && (
        <>
          <ThemeCard />
          <NombreTali />
        </>
      )}

      {sec === 'datos' && (
        <>
          <PasskeyCard />
          <section class="card">
            <SessionsCard />
          </section>
          <ExportCard />
          <ConsentCard />
          <section class="card" aria-label="Ayudar a mejorar">
            <label class="switch-row" for="ux-on">
              <input
                id="ux-on"
                type="checkbox"
                role="switch"
                checked={uxOn}
                onChange={(e) => {
                  const on = (e.target as HTMLInputElement).checked;
                  setUxOn(on);
                  setUxOnState(on);
                }}
              />
              <span>
                <strong>Ayudar a mejorar la app</strong>
                <br />
                <span class="muted">
                  Cuenta cosas como cuánto toma registrar una comida, sin tu cuenta ni tus datos de salud. Vale para
                  este teléfono. <a href="/privacidad">Qué se cuenta</a>
                </span>
              </span>
            </label>
          </section>
          <section class="card" aria-label="Opciones avanzadas">
            <details class="more">
              <summary>Opciones avanzadas</summary>
              <label class="switch-row" for="detail-mode">
                <input
                  id="detail-mode"
                  type="checkbox"
                  role="switch"
                  checked={detailMode}
                  onChange={(e) => {
                    const on = (e.target as HTMLInputElement).checked;
                    setDetailMode(on);
                    setDetailModeState(on);
                  }}
                />
                <span>
                  <strong>Modo detalle</strong>
                  <br />
                  <span class="muted">Muestra métricas avanzadas y datos del reloj.</span>
                </span>
              </label>
              {(detailMode || isIos()) && <IngestTokenCard />}
              {detailMode && (
                <section class="card" aria-label="Calibración de porciones">
                  <details class="more">
                    <summary>Calibración de porciones</summary>
                    <p class="muted">Ajustes que la app aprende cuando corriges porciones estimadas por IA.</p>
                    {calError && (
                      <p class="error" role="alert">
                        {calError}
                      </p>
                    )}
                    {!calError && calItems === null && <p class="muted">Cargando…</p>}
                    {!calError && calItems && calItems.length === 0 && (
                      <p class="muted">Aún no hay porciones calibradas.</p>
                    )}
                    {calItems && calItems.length > 0 && (
                      <ul>
                        {calItems.map((item) => (
                          <li key={item.food_id} class="item-row">
                            <span>
                              <strong>{item.name_es}</strong> <span class="num">×{item.factor.toFixed(2)}</span>{' '}
                              <span class="muted">
                                ({item.samples} {item.samples === 1 ? 'muestra' : 'muestras'}
                                {!item.active ? ` · requiere ${calMinSamples}` : ''})
                              </span>
                            </span>
                            <button
                              type="button"
                              class="link alert"
                              aria-label={`Restablecer ${item.name_es}`}
                              disabled={calBusy === item.food_id}
                              onClick={() => void resetCalibration(item.food_id)}
                            >
                              {calBusy === item.food_id ? '…' : 'Restablecer'}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                </section>
              )}
              {detailMode && (
                <section class="card" aria-label="Precisión de la IA">
                  <details class="more">
                    <summary>Precisión de la IA</summary>
                    <p class="muted">
                      Compara lo que estimó la IA con los gramos que dejaste al corregir. Los márgenes de kcal son
                      supuestos hasta juntar muestras suficientes (mínimo 5 por grupo).
                    </p>
                    {accuracyError && (
                      <p class="error" role="alert">
                        {accuracyError}
                      </p>
                    )}
                    {!accuracyError && accuracy === null && <p class="muted">Cargando…</p>}
                    {accuracy && (
                      <>
                        <p class="muted">
                          {accuracy.correctedSamples}{' '}
                          {accuracy.correctedSamples === 1 ? 'corrección analizada' : 'correcciones analizadas'} de{' '}
                          {accuracy.totalItems}{' '}
                          {accuracy.totalItems === 1 ? 'alimento estimado' : 'alimentos estimados'} por IA.
                        </p>
                        {accuracy.groups.length === 0 && (
                          <p class="muted">Aún no hay correcciones de gramos para medir el error.</p>
                        )}
                        {accuracy.groups.length > 0 && (
                          <ul>
                            {accuracy.groups.map((g) => (
                              <li key={`${g.source}-${g.bucket}`} class="muted">
                                {accLine(g)}
                                {!g.enough ? ' · muestras insuficientes' : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                        {accuracy.misidentified.total > 0 && (
                          <p class="muted">
                            Platillos mal identificados: {accuracy.misidentified.changed} de{' '}
                            {accuracy.misidentified.total} ({pct(accuracy.misidentified.rate)}).
                          </p>
                        )}
                      </>
                    )}
                  </details>
                </section>
              )}
            </details>
          </section>
          <DeleteAccountCard onDeleted={onLogout} />
          <p class="muted">
            <a href="/privacidad">Política de privacidad</a>
          </p>
          <p class="muted">
            <a href="/voz/LICENSE.md" target="_blank" rel="noopener">
              Powered by KittenML
            </a>
          </p>
        </>
      )}
    </main>
  );
}
