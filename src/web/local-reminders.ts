import { isGentleMode } from './gentle-mode';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { addDays } from '../shared/dates';
import { dayEntryOf } from '../shared/plan';
import { localDb } from './db/local';
import { todayLocal } from './today';
import { weekReviewDue } from './week-review-seen';

/**
 * Recordatorios de comidas en la app nativa de Android: notificaciones locales (el WebView no tiene Web Push).
 * Se repiten a diario aunque la app no se abra; al abrirla o cerrarla se revisan y se omite lo ya registrado hoy.
 */
export const REMINDER_SLOTS = ['desayuno', 'comida', 'cena'] as const;
export type ReminderSlot = (typeof REMINDER_SLOTS)[number];

/** Avisos que no son comidas: el check-in de la mañana, cerrar el día y el entreno (solo los días planeados). Quien ya tenía la config guardada los recibe apagados. */
export const EXTRA_REMINDERS = ['checkin', 'cierre', 'entreno'] as const;
export type ExtraReminder = (typeof EXTRA_REMINDERS)[number];

/** `revision`: la del domingo. Aparte de los extras, que se avisan a diario. */
export type LocalReminderConfig = { on: boolean; revision: string | null } & Record<
  ReminderSlot | ExtraReminder,
  string | null
>;

const KEY = 'brazada.local_reminders';
const ID_BASE = 9000;
export const DEFAULT_LOCAL_REMINDERS: LocalReminderConfig = {
  on: false,
  desayuno: '11:00',
  comida: '16:00',
  cena: '21:30',
  checkin: null,
  cierre: null,
  entreno: null,
  revision: null,
};

const REVIEW_COPY = { title: 'Tali Fitness', body: 'Tu semana está lista para revisar.', url: '/revision' };
const GENTLE_COPY = { title: 'Tali Fitness', body: '¿Cómo vas hoy? Toca para abrir tu espacio.' };

const EXTRA_COPY: Record<ExtraReminder, { title: string; body: string; url: string }> = {
  checkin: {
    title: 'Tali Fitness',
    body: '¿Cómo amaneciste? Un check-in de 20 segundos ajusta tu día.',
    url: '/checkin',
  },
  cierre: { title: 'Tali Fitness', body: '¿Cerramos el día? Mira si te falta algo por registrar.', url: '/cerrar-dia' },
  entreno: { title: 'Tali Fitness', body: 'Hoy toca entrenar. ¿Empezamos?', url: '/entreno/sugerido' },
};

const COPY: Record<ReminderSlot, { title: string; body: string }> = {
  desayuno: { title: 'Tali Fitness', body: '¿Ya apuntaste tu desayuno? Toca para registrarlo en segundos.' },
  comida: { title: 'Tali Fitness', body: '¿Ya apuntaste tu comida? Toca para registrarla en segundos.' },
  cena: { title: 'Tali Fitness', body: '¿Ya apuntaste tu cena? Toca para registrarla en segundos.' },
};

export const isNativeReminders = (): boolean => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

type LocalNotification = Parameters<typeof LocalNotifications.schedule>[0]['notifications'][number];
type Schedule = NonNullable<LocalNotification['schedule']>;

/**
 * Horarios de un aviso diario que no caduca. Android no permite «a diario, menos hoy»: si lo de hoy ya está hecho se
 * usan los otros 6 días de la semana, más avisos sueltos para este mismo día en las próximas 4 semanas.
 * El siguiente refresco (al abrir la app otro día) vuelve al aviso diario único. No usar `at` + `repeats`:
 * el plugin repite cada `at - ahora`, no cada 24 h.
 */
function dailySchedules(hhmm: string, doneToday: boolean): Schedule[] {
  const [hour, minute] = hhmm.split(':').map(Number);
  const today = new Date();
  today.setHours(hour, minute, 0, 0);
  if (!doneToday || today.getTime() <= Date.now()) return [{ on: { hour, minute, second: 0 }, allowWhileIdle: true }];
  const others = [1, 2, 3, 4, 5, 6].map((d) => ({
    on: { weekday: ((today.getDay() + d) % 7) + 1, hour, minute, second: 0 },
    allowWhileIdle: true,
  }));
  const sameWeekday = [7, 14, 21, 28].map((d) => {
    const at = new Date(today);
    at.setDate(at.getDate() + d);
    return { at, allowWhileIdle: true };
  });
  return [...others, ...sameWeekday];
}

/** Los refrescos van en fila: dos a la vez podrían dejar programados el aviso diario y los semanales. */
let queue: Promise<void> = Promise.resolve();
/** Lo último programado por grupo en esta ejecución; al arrancar siempre se reprograma (forzar detención borra las alarmas). */
const applied = new Map<number, string>();

/** Deja programado exactamente `build()` en el rango [from, to). Reprogramar quita el aviso visible, así que sin cambios no se toca. */
function refreshRange(from: number, to: number, build: () => Promise<LocalNotification[]>): Promise<void> {
  if (!isNativeReminders()) return Promise.resolve();
  queue = queue
    .then(async () => {
      const granted = (await LocalNotifications.checkPermissions()).display === 'granted';
      const wanted = granted ? await build() : [];
      const signature = JSON.stringify([Intl.DateTimeFormat().resolvedOptions().timeZone, wanted]);
      if (applied.get(from) === signature) return;
      applied.delete(from);
      const { notifications: pending } = await LocalNotifications.getPending();
      const ours = pending.filter((n) => n.id >= from && n.id < to);
      if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
      if (wanted.length) await LocalNotifications.schedule({ notifications: wanted });
      applied.set(from, signature);
    })
    .catch(() => undefined); // el plugin no está disponible: sin recordatorios locales
  return queue;
}

export function getLocalReminders(): LocalReminderConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') {
      const pick = (s: ReminderSlot) => (typeof raw[s] === 'string' && HHMM.test(raw[s]) ? raw[s] : null);
      const pickX = (k: ExtraReminder) => (typeof raw[k] === 'string' && HHMM.test(raw[k]) ? raw[k] : null);
      return {
        on: raw.on === true,
        desayuno: pick('desayuno'),
        comida: pick('comida'),
        cena: pick('cena'),
        checkin: pickX('checkin'),
        cierre: pickX('cierre'),
        entreno: pickX('entreno'),
        revision: typeof raw.revision === 'string' && HHMM.test(raw.revision) ? raw.revision : null,
      };
    }
  } catch {
    /* almacenamiento o JSON inválido */
  }
  return { ...DEFAULT_LOCAL_REMINDERS };
}

export async function saveLocalReminders(cfg: LocalReminderConfig): Promise<void> {
  try {
    localStorage.setItem(KEY, JSON.stringify(cfg));
  } catch {
    /* sin almacenamiento */
  }
  await refreshLocalReminders();
}

/** Pide el permiso de notificaciones (Android 13+). Devuelve true si quedó concedido. */
export async function requestReminderPermission(): Promise<boolean> {
  if (!isNativeReminders()) return false;
  const cur = await LocalNotifications.checkPermissions();
  if (cur.display === 'granted') return true;
  return (await LocalNotifications.requestPermissions()).display === 'granted';
}

/** Apaga y cancela todo: al cerrar sesión o borrar datos. */
export async function cancelLocalReminders(): Promise<void> {
  if (!isNativeReminders()) return;
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(MED_KEY);
  } catch {
    /* sin almacenamiento */
  }
  await refreshLocalReminders();
  await refreshMedReminders();
}

/** El check-in de hoy ya se hizo (sueño y energía guardados): no se avisa. */
async function checkinDoneToday(): Promise<boolean> {
  try {
    const w = await localDb.table('wellness').get(todayLocal());
    return !!w && !w.deleted_at && w.sleep_quality != null && w.fatigue != null;
  } catch {
    return false;
  }
}

const TRAINING_DAYS_AHEAD = 28;
/** Tope por los ids del grupo; con 3 entrenos por semana alcanza para 3 semanas. */
const TRAINING_MAX = 9;

/**
 * Avisos sueltos para los próximos días con entreno. A diferencia de los de comidas, se acaban si la app no se abre
 * en semanas: el plan pudo terminar y no se insiste.
 */
async function trainingSchedules(hhmm: string): Promise<{ schedule: Schedule; program: boolean }[]> {
  try {
    const { localTrainings } = await import('./db/programs');
    const [hour, minute] = hhmm.split(':').map(Number);
    const today = todayLocal();
    const dates = Array.from({ length: TRAINING_DAYS_AHEAD }, (_, i) => addDays(today, i));
    const trainings = await localTrainings(dates);
    const trained = (await localDb.table('workout').where('local_date').equals(today).toArray()).some(
      (w) => !w.deleted_at,
    );
    const out: { schedule: Schedule; program: boolean }[] = [];
    for (let i = 0; i < dates.length && out.length < TRAINING_MAX; i++) {
      const [y, m, d] = dates[i].split('-').map(Number);
      const at = new Date(y, m - 1, d, hour, minute, 0, 0);
      if (at.getTime() <= Date.now() || (i === 0 && trained)) continue;
      const t = trainings[i];
      if (t && dayEntryOf(t)?.activity !== 'descanso')
        out.push({ schedule: { at, allowWhileIdle: true }, program: t.kind === 'program' });
    }
    return out;
  } catch {
    return [];
  }
}

const REVIEW_WEEKS = 4;

/**
 * Los próximos domingos, sueltos: una alarma semanal repetida no permite saltarse la semana que ya se revisó.
 * Como los de entreno, se acaban si la app no se abre en ese tiempo.
 */
function sundaySchedules(hhmm: string): Schedule[] {
  const [hour, minute] = hhmm.split(':').map(Number);
  const today = todayLocal();
  const [y, m, d] = today.split('-').map(Number);
  const toSunday = (7 - new Date(y, m - 1, d).getDay()) % 7;
  const out: Schedule[] = [];
  for (let day = toSunday; out.length < REVIEW_WEEKS; day += 7) {
    const at = new Date(y, m - 1, d + day, hour, minute, 0, 0);
    if (at.getTime() <= Date.now() || (day === 0 && !weekReviewDue(today))) continue;
    out.push({ at, allowWhileIdle: true });
  }
  return out;
}

async function loggedSlotsToday(): Promise<Set<string>> {
  try {
    const meals = await localDb.table('meal').where('local_date').equals(todayLocal()).toArray();
    return new Set(meals.filter((m) => !m.deleted_at).map((m) => String(m.slot)));
  } catch {
    return new Set();
  }
}

/** Reprograma las notificaciones según la configuración guardada. Seguro de llamar muchas veces. */
export function refreshLocalReminders(): Promise<void> {
  return refreshRange(ID_BASE, ID_BASE + 100, async () => {
    const cfg = getLocalReminders();
    if (!cfg.on) return [];
    // Modo suave: sin invitación a registrar comida; un aviso neutro.
    const gentle = isGentleMode();
    const logged = await loggedSlotsToday();
    const checkinDone = await checkinDoneToday();
    const entries = [
      ...REMINDER_SLOTS.map((slot) => ({
        hhmm: cfg[slot],
        done: logged.has(slot),
        copy: gentle ? { ...GENTLE_COPY, url: '/' } : { ...COPY[slot], url: `/comida/nueva?slot=${slot}` },
      })),
      ...EXTRA_REMINDERS.filter((k) => k !== 'entreno').map((k) => ({
        hhmm: cfg[k],
        done: k === 'checkin' && checkinDone,
        // Modo suave: el cierre del día (kcal, proteína) se cambia por el aviso neutro.
        copy: gentle && k === 'cierre' ? { ...GENTLE_COPY, url: '/' } : EXTRA_COPY[k],
      })),
    ];
    const daily = entries.flatMap(({ hhmm, done, copy }, i) =>
      (hhmm ? dailySchedules(hhmm, done) : []).map((schedule, k) => ({
        id: ID_BASE + k * 10 + i + 1,
        title: copy.title,
        body: copy.body,
        schedule,
        extra: { url: copy.url },
      })),
    );
    const training = (cfg.entreno ? await trainingSchedules(cfg.entreno) : []).map(({ schedule, program }, k) => ({
      id: ID_BASE + k * 10 + 9,
      title: EXTRA_COPY.entreno.title,
      body: EXTRA_COPY.entreno.body,
      schedule,
      extra: { url: program ? '/plan' : EXTRA_COPY.entreno.url },
    }));
    const copy = gentle ? { ...GENTLE_COPY, url: '/' } : REVIEW_COPY;
    const review = (cfg.revision ? sundaySchedules(cfg.revision) : []).map((schedule, k) => ({
      id: ID_BASE + k * 10 + 6,
      title: copy.title,
      body: copy.body,
      schedule,
      extra: { url: copy.url },
    }));
    return [...daily, ...training, ...review];
  });
}

/** Al tocar una notificación abre el registro de la comida. Devuelve la función de limpieza. */
export function installReminderTapHandler(go: (url: string) => void): () => void {
  if (!isNativeReminders()) return () => undefined;
  let handle: { remove: () => Promise<void> } | null = null;
  let disposed = false;
  void LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const url = e.notification.extra?.url;
    if (typeof url === 'string' && url.startsWith('/')) go(url);
  })
    .then((h) => {
      if (disposed) void h.remove();
      else handle = h;
    })
    .catch(() => undefined);

  // También al ocultarse: recoge lo registrado, sincronizado o cambiado (modo suave) mientras estuvo abierta.
  const refresh = () => {
    void refreshLocalReminders();
    void refreshMedReminders();
  };
  document.addEventListener('visibilitychange', refresh);
  refresh();
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', refresh);
    void handle?.remove();
  };
}

/** Aviso de prueba a los 3 segundos. */
export async function testLocalReminder(): Promise<boolean> {
  if (!(await requestReminderPermission())) return false;
  await LocalNotifications.schedule({
    notifications: [
      {
        id: ID_BASE + 99,
        title: 'Tali Fitness',
        body: 'Así se verán tus recordatorios de comidas.',
        schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true },
        extra: { url: '/' },
      },
    ],
  });
  return true;
}

// ---- Recordatorio de tomas (medicamentos y suplementos) ----

const MED_KEY = 'brazada.med_reminders';
const MED_ID_BASE = 9100;
const MED_ID_MAX = 9400;

export const getMedRemindersOn = (): boolean => {
  try {
    return JSON.parse(localStorage.getItem(MED_KEY) ?? '{}').on === true;
  } catch {
    return false;
  }
};

/**
 * Qué impide que el aviso de una toma llegue a su hora: notificaciones apagadas (no llega) o sin alarmas exactas
 * (Android puede retrasarlo). null si todo está bien o no se puede saber.
 */
export async function medReminderProblem(): Promise<'notificaciones' | 'exactas' | null> {
  if (!isNativeReminders()) return null;
  try {
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return 'notificaciones';
    return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted' ? null : 'exactas';
  } catch {
    return null; // plugin viejo
  }
}

/** Abre el ajuste de Android «Alarmas y recordatorios» y vuelve a programar las tomas con lo que se elija. */
export async function allowExactReminders(): Promise<void> {
  await LocalNotifications.changeExactNotificationSetting().catch(() => undefined);
  applied.delete(MED_ID_BASE);
  await refreshMedReminders();
}

export async function setMedRemindersOn(on: boolean): Promise<boolean> {
  if (on && !(await requestReminderPermission())) return false;
  try {
    localStorage.setItem(MED_KEY, JSON.stringify({ on }));
  } catch {
    /* sin almacenamiento */
  }
  await refreshMedReminders();
  return true;
}

/**
 * Reprograma los avisos de tomas: uno diario por medicamento con hora. Apagado por defecto.
 * El texto no lleva el nombre (se ve en la pantalla bloqueada) y es igual en modo suave.
 */
export function refreshMedReminders(): Promise<void> {
  return refreshRange(MED_ID_BASE, MED_ID_MAX, async () => {
    if (!getMedRemindersOn()) return [];
    const { activeMeds, takenIds } = await import('./meds');
    const meds = (await activeMeds()).filter((m) => m.time_hhmm && HHMM.test(m.time_hhmm)).slice(0, 30);
    const taken = await takenIds(todayLocal());
    return meds.flatMap((m, i) =>
      dailySchedules(m.time_hhmm!, taken.has(m.id)).map((schedule, k) => ({
        id: MED_ID_BASE + i * 10 + k,
        title: 'Tali Fitness',
        body: `Tienes una toma programada a las ${m.time_hhmm}.`,
        schedule,
        extra: { url: '/medicamentos' },
      })),
    );
  });
}
