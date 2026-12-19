import { Jargon } from './Jargon';

const PREFIX = 'Colchón semanal:';

/** Mensaje del colchón semanal con el término explicable al tocarlo (el texto llega con el prefijo desde el servidor). */
export function WeeklyBufferNote({ message, class: cls }: { message: string; class: string }) {
  const rest = message.startsWith(PREFIX) ? message.slice(PREFIX.length) : ` ${message}`;
  return <p class={cls}><Jargon term="Colchón semanal" />:{rest}</p>;
}
