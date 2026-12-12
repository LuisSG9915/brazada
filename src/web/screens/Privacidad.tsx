/** Correo de contacto para solicitudes de acceso y borrado. Play exige uno visible en la política. */
const CONTACTO = 'codigos@lectal.app';

/** Política de privacidad pública (sin sesión). Su URL va en Play Console y en strings.xml de Android. */
export function Privacidad() {
  return (
    <main class="screen-enter">
      <h1>Política de privacidad</h1>
      <p class="muted">Última actualización: 12 de diciembre de 2026.</p>

      <section class="card" aria-label="Qué datos usamos">
        <h2>Qué datos usa Brazada</h2>
        <p>Brazada registra tu comida, entrenos, sueño y bienestar para ayudarte a entrenar y comer mejor. Los datos que escribes tú (comidas, peso, notas, check-ins) se guardan en tu cuenta.</p>
      </section>

      <section class="card" aria-label="Health Connect">
        <h2>Datos de Health Connect (Android)</h2>
        <p>Si conectas Health Connect, Brazada solo <strong>lee</strong>: sueño y sus etapas, frecuencia cardíaca, frecuencia cardíaca en reposo, variabilidad de la frecuencia cardíaca, ejercicio (entrenos), distancia y calorías activas. Nunca escribe en Health Connect.</p>
        <p>Usamos esos datos únicamente para mostrarte tu sueño, recuperación y entrenos en la app y para ajustar tus sugerencias de entrenamiento. Se envían a nuestro servidor por conexión cifrada (HTTPS) y se guardan en tu cuenta.</p>
        <p>No vendemos tus datos, no los compartimos con terceros, no los usamos para publicidad y no los usamos para entrenar modelos de terceros. Puedes revocar el permiso en cualquier momento desde Health Connect; dejamos de leer de inmediato.</p>
      </section>

      <section class="card" aria-label="Servicios">
        <h2>Dónde se guardan</h2>
        <p>Tus datos se almacenan en infraestructura de Cloudflare. Para estimar porciones desde fotos y generar sugerencias, algunas fotos o textos que tú envías se procesan con un servicio de inteligencia artificial; solo se envía lo necesario para esa función.</p>
      </section>

      <section class="card" aria-label="Control">
        <h2>Tu control</h2>
        <p>Puedes editar o borrar tus registros dentro de la app. Para pedir una copia o el borrado completo de tu cuenta y de los datos de salud asociados, escríbenos{CONTACTO ? <> a <a href={`mailto:${CONTACTO}`}>{CONTACTO}</a></> : ''}. Borramos tus datos en un plazo máximo de 30 días.</p>
      </section>

      <p><a href="/">Volver a Brazada</a></p>
    </main>
  );
}
