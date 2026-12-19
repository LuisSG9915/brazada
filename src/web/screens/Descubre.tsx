import type { ComponentChildren } from 'preact';
import { isGentleMode } from '../gentle-mode';
import {
  IconAlert, IconCamera, IconChart, IconCheck, IconDrop, IconMic, IconMoon, IconSparkles, IconWave,
} from '../components/Icons';

type Tone = 'registrar' | 'entender' | 'salud';
type Item = { href: string; icon: ComponentChildren; title: string; desc: string };
type Group = { title: string; tone: Tone; items: Item[] };

/** Tile del mosaico: icono grande de color y título corto. La descripción la lee solo el lector de pantalla. */
function Tile({ item, tone, id }: { item: Item; tone: Tone; id: string }) {
  return (
    <li class="discover-cell">
      <a class={`discover-tile discover-tile--${tone}`} href={item.href} aria-describedby={id}>
        <span class="discover-ico" aria-hidden="true">{item.icon}</span>
        <span class="discover-title">{item.title}</span>
      </a>
      <span id={id} class="sr">{item.desc}</span>
    </li>
  );
}

/**
 * Descubre: lo que se puede hacer y quizá no se sabía, como mosaico de iconos por grupo.
 * Los avances viven en Progreso, lo vital en Hoy y los ajustes en Perfil: aquí no se repiten.
 */
export function Descubre() {
  const gentle = isGentleMode();

  const groups: Group[] = [
    {
      title: 'Registra más rápido', tone: 'registrar',
      items: [
        { href: '/comida/nueva?captura=foto', icon: <IconCamera size={44} />, title: 'Foto de comida', desc: 'Toma una foto y estimamos calorías y proteína.' },
        { href: '/comida/nueva?captura=voz', icon: <IconMic size={44} />, title: 'Dictar comida', desc: 'Di lo que comiste; lo convertimos en registro.' },
        { href: '/checkin', icon: <IconCheck size={44} />, title: 'Check-in', desc: 'Cuenta cómo dormiste y te sientes; ajustamos tu día.' },
        { href: '/cerrar-dia', icon: <IconMoon size={44} />, title: 'Cierra tu día', desc: 'Ideas para completar tu proteína antes de dormir.' },
      ],
    },
    {
      title: 'Pregunta y entrena', tone: 'entender',
      items: [
        { href: '/coach', icon: <IconSparkles size={44} />, title: 'Preguntar a Tali', desc: 'Coach IA que responde con tus datos reales.' },
        { href: '/prueba-css', icon: <IconWave size={44} />, title: 'Prueba de ritmo en alberca', desc: 'Mide tu ritmo (CSS) y sigue tu evolución.' },
      ],
    },
    {
      title: 'Tu salud', tone: 'salud',
      items: [
        { href: '/ciclo', icon: <IconDrop size={44} />, title: 'Ciclo menstrual', desc: 'Registro y estimación orientativa.' },
        { href: '/medicamentos', icon: <IconAlert size={44} />, title: 'Medicamentos y suplementos', desc: 'Registro diario y aviso opcional.' },
        ...(gentle ? [] : [{ href: '/medidas', icon: <IconChart size={44} />, title: 'Medidas del cuerpo', desc: 'Cintura, cadera, pecho, brazo y muslo.' }]),
      ],
    },
  ];

  return (
    <main>
      <header class="top"><h1>Descubre</h1></header>
      <p class="muted discover-intro">Todo lo que puedes hacer en Tali Fitness, a un toque.</p>
      {groups.map((g, gi) => (
        <section key={g.title} class="discover-group" aria-labelledby={`dg-${gi}`}>
          <h2 id={`dg-${gi}`}>{g.title}</h2>
          <ul class="discover-grid" role="list">
            {g.items.map((it, ii) => <Tile key={it.href} item={it} tone={g.tone} id={`dd-${gi}-${ii}`} />)}
          </ul>
        </section>
      ))}
    </main>
  );
}
