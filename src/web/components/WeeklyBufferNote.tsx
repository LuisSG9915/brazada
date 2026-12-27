import { Jargon } from './Jargon';

const PREFIX = 'Colchón semanal:';

/** Mensaje del colchón semanal: el texto completo queda junto y la explicación se abre aparte, para no partir la frase (el texto llega con el prefijo desde el servidor). */
export function WeeklyBufferNote({ message, class: cls }: { message: string; class: string }) {
  const text = message.startsWith(PREFIX) ? message : `${PREFIX} ${message}`;
  return (
    <p class={cls}>
      {text} <Jargon term="Colchón semanal">¿Qué es el colchón semanal?</Jargon>
    </p>
  );
}
