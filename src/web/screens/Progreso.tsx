import { Mascot } from '../components/Mascot';

/** Marcador de lugar: la pantalla de progreso (rachas, semana, peso) llega después en la fase 1.5. */
export function Progreso() {
  return (
    <main>
      <header class="top"><h1>Progreso</h1></header>
      <section class="card empty-progress">
        <Mascot mood="rest" />
        <p><strong>Pronto verás aquí tus rachas y tu semana.</strong></p>
        <p class="muted">Sigue registrando: con unos días de datos habrá algo que mostrar.</p>
      </section>
    </main>
  );
}
