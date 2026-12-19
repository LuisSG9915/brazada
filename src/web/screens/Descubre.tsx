import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { localDb } from '../db/local';
import { todayLocal } from '../today';
import { PROGRESS_CACHE_KEY, useTali } from '../tali';
import { isGentleMode } from '../gentle-mode';
import { isHealthConnectHost } from '../health-connect';
import { swimUnit } from '../units';
import { currentStreak, travesiaGoal, travesiaProgress, type Progress } from '../../shared/progress';
import { MASCOT_MAX_LEVEL } from '../../shared/mascot';
import { activePlan, weekNumberFor, type PlanRow } from '../../shared/plan';
import {
  IconCamera, IconChart, IconCheck, IconDrop, IconFlame, IconMic, IconMoon, IconRefresh,
  IconSparkles, IconUser, IconWave, IconAlert,
} from '../components/Icons';

type Item = { href: string; icon: ComponentChildren; title: string; desc: string };
type Group = { title: string; items: Item[] };

/** Tarjeta-enlace: toda la tarjeta es el objetivo táctil y su nombre accesible es título + descripción. */
function FeatureLink({ href, icon, title, desc }: Item) {
  return (
    <li>
      <a class="card feature-link" href={href}>
        <span class="feature-ico">{icon}</span>
        <span class="feature-text"><strong>{title}</strong><span class="muted">{desc}</span></span>
      </a>
    </li>
  );
}

/** Algo que avanza: valor visible en texto (lo lee el lector de pantalla) y barra solo visual. */
function ProgressLink(props: { href: string; icon: ComponentChildren; title: string; value: string; pct: number; hint: string }) {
  return (
    <li>
      <a class="card progress-link" href={props.href}>
        <span class="progress-head">
          <span class="feature-ico">{props.icon}</span>
          <strong>{props.title}</strong>
          <span class="num progress-value">{props.value}</span>
        </span>
        <progress max={100} value={Math.max(0, Math.min(100, props.pct))} aria-hidden="true" />
        <span class="muted">{props.hint}</span>
      </a>
    </li>
  );
}

/**
 * Descubre: lo que avanza (plan, nivel de Tali, racha, travesías) arriba y en grande,
 * y debajo las funciones que no se ven en Hoy, cada una con acceso directo.
 */
export function Descubre() {
  const tali = useTali();
  const gentle = isGentleMode();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [plan, setPlan] = useState<PlanRow | null>(null);

  useEffect(() => {
    let off = false;
    void localDb.meta.get(PROGRESS_CACHE_KEY)
      .then((r) => { if (!off) setProgress((r?.value as Progress | undefined) ?? null); })
      .catch(() => undefined);
    void (localDb.table('plan').toArray() as Promise<PlanRow[]>)
      .then((rows) => { if (!off) setPlan(activePlan(rows.filter((p) => !p.deleted_at))); })
      .catch(() => undefined);
    return () => { off = true; };
  }, []);

  const today = todayLocal();
  const week = plan ? weekNumberFor(plan, today) : null;
  const last7 = progress ? progress.days.slice(-7).filter((d) => d.meals > 0 || d.workouts > 0).length : 0;
  const streak = progress ? currentStreak(progress.days) : 0;
  const trav = progress ? travesiaProgress(progress.totals.swim_m) : null;
  const t = tali.state;
  const showPlan = plan != null && week != null;
  const showStreak = !gentle && progress != null;
  const showTrav = trav?.next != null && (progress?.totals.swim_m ?? 0) > 0;

  const groups: Group[] = [
    {
      title: 'Registra más rápido',
      items: [
        { href: '/comida/nueva?captura=foto', icon: <IconCamera size={22} />, title: 'Foto de comida', desc: 'Toma una foto y estimamos calorías y proteína.' },
        { href: '/comida/nueva?captura=voz', icon: <IconMic size={22} />, title: 'Dictar comida', desc: 'Di lo que comiste; lo convertimos en registro.' },
        { href: '/checkin', icon: <IconCheck size={22} />, title: 'Check-in', desc: 'Cuenta cómo dormiste y te sientes; ajustamos tu día.' },
        { href: '/cerrar-dia', icon: <IconMoon size={22} />, title: 'Cierra tu día', desc: 'Ideas para completar tu proteína antes de dormir.' },
      ],
    },
    {
      title: 'Entiende tus datos',
      items: [
        { href: '/revision', icon: <IconChart size={22} />, title: 'Tu semana', desc: 'Resumen de tus últimos 7 días.' },
        { href: '/hallazgos', icon: <IconSparkles size={22} />, title: 'Lo que vemos en tus datos', desc: 'Patrones entre sueño, comidas y entrenos.' },
        { href: '/sueno', icon: <IconMoon size={22} />, title: 'Sueño', desc: 'Historial, fases y tendencias de descanso.' },
        { href: '/coach', icon: <IconSparkles size={22} />, title: 'Preguntar a Tali', desc: 'Coach IA que responde con tus datos reales.' },
      ],
    },
    {
      title: 'Entrena y descansa',
      items: [
        { href: '/plan', icon: <IconWave size={22} />, title: 'Plan de entrenamiento', desc: 'Planes de varias semanas con tu avance.' },
        { href: '/prueba-css', icon: <IconWave size={22} />, title: 'Prueba de ritmo en alberca', desc: 'Mide el ritmo que puedes sostener nadando (CSS) y sigue tu evolución.' },
        { href: '/respiracion', icon: <IconRefresh size={22} />, title: 'Respiración', desc: 'Sesiones guiadas para bajar el estrés.' },
      ],
    },
    {
      title: 'Tu salud',
      items: [
        { href: '/ciclo', icon: <IconDrop size={22} />, title: 'Ciclo menstrual', desc: 'Registro y estimación orientativa.' },
        { href: '/medicamentos', icon: <IconAlert size={22} />, title: 'Medicamentos y suplementos', desc: 'Registro diario y aviso opcional.' },
        ...(gentle ? [] : [{ href: '/medidas', icon: <IconChart size={22} />, title: 'Medidas del cuerpo', desc: 'Cintura, cadera, pecho, brazo y muslo.' }]),
      ],
    },
    {
      title: 'Ajustes útiles',
      items: [
        { href: '/perfil#apariencia', icon: <IconUser size={22} />, title: 'Apariencia y unidades', desc: `Modo oscuro, kg o lb y alberca en ${swimUnit() === 'yd' ? 'yardas o metros' : 'metros o yardas'}.` },
        { href: '/perfil#recordatorios', icon: <IconCheck size={22} />, title: 'Recordatorios', desc: 'Avisos si se te pasa apuntar una comida.' },
        ...(isHealthConnectHost() ? [{ href: '/perfil#health-connect', icon: <IconRefresh size={22} />, title: 'Health Connect', desc: 'Trae sueño y entrenos de tu reloj.' }] : []),
        { href: '/perfil#seguridad', icon: <IconUser size={22} />, title: 'Seguridad y datos', desc: 'Llaves de acceso, sesiones y exportar tus datos.' },
      ],
    },
  ];

  return (
    <main>
      <header class="top"><h1>Descubre</h1></header>
      <p class="muted discover-intro">Todo lo que puedes hacer en Tali Fitness, a un toque.</p>

      <section class="discover-group discover-progress" aria-labelledby="dg-progreso">
        <h2 id="dg-progreso">En progreso</h2>
        <ul class="discover-list" role="list">
          {showPlan && (
            <ProgressLink href="/plan" icon={<IconWave size={22} />} title={plan.name}
              value={`Semana ${week} de ${plan.weeks}`} pct={(week / plan.weeks) * 100} hint="Ver la semana y tu avance" />
          )}
          {t && (
            <ProgressLink href="/progreso" icon={<IconSparkles size={22} />} title={t.name}
              value={`Nivel ${t.level} de ${MASCOT_MAX_LEVEL}`} pct={t.pct}
              hint={t.nextName ? `Rumbo a ${t.nextName} · toca para ver y vestir a Tali` : '¡Nivel máximo!'} />
          )}
          {showStreak && (
            <ProgressLink href="/progreso" icon={<IconFlame size={22} />} title="Racha"
              value={`${streak} ${streak === 1 ? 'día' : 'días'}`} pct={(last7 / 7) * 100}
              hint={`${last7} de 7 días con registro esta semana`} />
          )}
          {showTrav && trav?.next && (
            <ProgressLink href="/progreso" icon={<IconDrop size={22} />} title="Travesía"
              value={`${trav.pct}%`} pct={trav.pct}
              hint={`Siguiente meta: ${travesiaGoal(trav.next)}. Tus metros nadados se suman como un viaje.`} />
          )}
        </ul>
        {!showPlan && !t && !showStreak && !showTrav && (
          <p class="muted">{progress || t ? 'Aún no hay nada en marcha. Empieza un plan o registra tu día y aquí verás tu avance.' : 'Abre Progreso con conexión una vez para ver aquí tu avance.'}</p>
        )}
      </section>

      {groups.map((g, i) => (
        <section key={g.title} class="discover-group" aria-labelledby={`dg-${i}`}>
          <h2 id={`dg-${i}`}>{g.title}</h2>
          <ul class="discover-list" role="list">
            {g.items.map((it) => <FeatureLink key={it.href} {...it} />)}
          </ul>
        </section>
      ))}
    </main>
  );
}
