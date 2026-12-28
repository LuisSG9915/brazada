import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/preact';
import { AvisoSalud } from '../../src/web/screens/AvisoSalud';
import { Privacidad } from '../../src/web/screens/Privacidad';
import { CRISIS_RESOURCES_LINE } from '../../src/shared/crisis';

it('Aviso de salud: sección de respiración con límites, precauciones y SOS', () => {
  render(<AvisoSalud />);
  const sec = screen.getByRole('region', { name: 'Respiración' });
  const text = sec.textContent ?? '';
  expect(within(sec).getByRole('heading', { name: 'Respiración y ejercicios de bienestar' })).toBeTruthy();
  expect(text).toMatch(/no tratan ni diagnostican/i);
  expect(text).toMatch(/mareo|hormigueo|falta de aire/i); // cuándo parar
  expect(text).toMatch(/nunca en el agua/i); // retenciones y activación
  expect(text).toMatch(/manejando/i);
  expect(text).toMatch(/embarazo/i);
  expect(text).toMatch(/epilepsia/i);
  expect(text).toContain(
    'Si marcaste embarazo o hipertensión en tu perfil, sugerimos ritmos sin retener el aire. Es una regla prudente de la app, no una indicación médica.',
  );
  expect(text).toMatch(/solo para personas adultas|solo adultos|mayores de 18/i); // activación
  expect(text).toMatch(/SOS/);
  expect(text).toMatch(/no sustituye/i);
  expect(text).toMatch(/sugerencias.*orientativas|orientativas/i);
  expect(text).toContain(CRISIS_RESOURCES_LINE); // el SOS no reemplaza el apoyo en crisis
});

it('Aviso de salud: sigue diciendo que la respiración no trata condiciones', () => {
  render(<AvisoSalud />);
  expect(screen.getByText(/los ejercicios de respiración acompañan tu descanso/)).toBeTruthy();
});

const PRIVACY_PHRASES = [
  /protocolo, duración, ciclos, ritmo guiado, cómo te sentías antes y después y qué la motivó/,
  /«Sugerido ahora» se calcula en tu teléfono/,
  /con tu sueño, ánimo, estrés, energía, entrenos de hoy y las condiciones de salud de tu perfil/,
  /preferencias de sonido y vibración y tus ritmos guardados se quedan solo en tu teléfono/,
  /paisajes sonoros, voz, duraciones que aceptas y cuándo te lo preguntamos, guía de aire/,
  /Al terminar, la app revisa en tu teléfono tus sesiones de los últimos 14 días para ofrecerte más duración/,
  /También compara cómo te sentías antes y después de tus sesiones de los últimos 90 días; puedes apagarlo en los Ajustes de Respiración/,
  /La voz es opcional y sintética: sus audios se descargan de nuestro servidor la primera vez\. No usamos el micrófono en Respiración/,
];

it('Privacidad (pantalla): qué se guarda de una sesión de respiración y qué se queda en el teléfono', () => {
  render(<Privacidad />);
  const sec = screen.getByRole('region', { name: 'Qué datos usamos' });
  for (const p of PRIVACY_PHRASES) expect(sec.textContent ?? '').toMatch(p);
  expect(sec.textContent).toMatch(/no se envía a la inteligencia artificial/i);
});

it('Privacidad (página pública): mismo texto que la pantalla', () => {
  const html = readFileSync('public/privacidad.html', 'utf8').replace(/<[^>]+>/g, '');
  for (const p of PRIVACY_PHRASES) expect(html).toMatch(p);
  expect(html).toMatch(/no se envía a la inteligencia artificial/i);
});

it('Aviso de salud y Privacidad explican las prácticas intensas', () => {
  const flat = () => document.body.textContent!.replace(/\s+/g, ' ');
  const r = render(<AvisoSalud />);
  expect(flat()).toContain(
    'Las prácticas intensas (Rondas con retención, Apnea en seco, Kapalabhati y Respiración conectada) son opcionales y solo para personas adultas. Pueden causar mareo, calambres o pérdida del conocimiento sin aviso. En el agua o manejando pueden ser mortales. No las hagas a solas ni con problemas del corazón o pulmonares, presión alta, epilepsia, glaucoma, pánico, embarazo, cirugía reciente o desmayos previos. Los límites de la app son prudentes, pero no eliminan el riesgo.',
  );
  r.unmount();
  render(<Privacidad />);
  expect(flat()).toContain(
    'La hora de tu última práctica intensa se queda solo en tu teléfono, para no ofrecerte Apnea justo después.',
  );
});

it('la política pública dice, párrafo por párrafo, lo mismo que la pantalla', () => {
  const flat = (s: string) =>
    s
      .replace(/\s+/g, ' ')
      .replace(/ ([.,])/g, '$1')
      .trim();
  const page = new DOMParser().parseFromString(readFileSync('public/privacidad.html', 'utf8'), 'text/html');
  const html = flat(page.body.textContent ?? '');
  const { container } = render(<Privacidad />);
  const missing = [...container.querySelectorAll('section p')]
    .map((p) => flat(p.textContent ?? ''))
    .filter((p) => !html.includes(p));
  expect(missing).toEqual([]);
});

it('Aviso de salud: dice qué condiciones sí cambian las metas y cuáles no', () => {
  render(<AvisoSalud />);
  const text = screen.getByRole('region', { name: 'Qué es Tali Fitness' }).textContent!.replace(/\s+/g, ' ');
  expect(text).toContain(
    'Si marcas embarazo o lactancia en tu perfil, no mostramos meta de calorías ni metas para bajar de peso',
  );
  expect(text).toContain('si marcas enfermedad renal, limitamos la proteína y no ponemos meta de agua');
  expect(text).toContain('no consideran medicamentos, alergias ni otras enfermedades');
  expect(text).not.toMatch(/No consideran embarazo/);
});
