import { IconBack } from '../components/Icons';
import { navigateBack } from '../back';
import { CONTACTO } from '../../shared/contact';

/** Política de privacidad pública (sin sesión). Su URL va en Play Console y en strings.xml de Android. */
export function Privacidad() {
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil/datos"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/perfil/datos');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Política de privacidad</h1>
        </div>
      </header>
      <p class="muted">Última actualización: 28 de diciembre de 2026.</p>

      <section class="card" aria-label="Qué datos usamos">
        <h2>Qué datos usa Tali Fitness</h2>
        <p>
          Tali Fitness registra tu comida, entrenos, sueño y bienestar (ánimo, energía y ciclo menstrual) para ayudarte
          a entrenar y comer mejor. Los datos que escribes tú (comidas, peso, notas, check-ins, días de tu ciclo,
          sesiones de respiración, hábitos, medicamentos que registres, ejercicios propios, planes y metas) se guardan
          en tu cuenta. De cada sesión de respiración se guarda el protocolo, duración, ciclos, ritmo guiado, cómo te
          sentías antes y después y qué la motivó (por ejemplo, un entreno reciente o el botón SOS); si usas el modo
          libre, el ritmo de esa sesión se guarda con ella. Opcionalmente puedes guardar alergias, condiciones de salud
          y medicamentos para mostrarte avisos de seguridad; puedes omitirlos o borrarlos cuando quieras.
        </p>
        <p>
          En Respiración, «Sugerido ahora» se calcula en tu teléfono con tu sueño, ánimo, estrés, energía, entrenos de
          hoy y las condiciones de salud de tu perfil. También compara cómo te sentías antes y después de tus sesiones
          de los últimos 90 días; puedes apagarlo en los Ajustes de Respiración. Al terminar, la app revisa en tu
          teléfono tus sesiones de los últimos 14 días para ofrecerte más duración. El resumen semanal y el historial
          reciente también se calculan localmente a partir de tus sesiones guardadas. Esa información no se envía a la
          inteligencia artificial ni a ningún servicio externo para elegir el ejercicio. Tus preferencias de sonido y
          vibración y tus ritmos guardados se quedan solo en tu teléfono (paisajes sonoros, voz, duraciones que aceptas
          y cuándo te lo preguntamos, guía de aire y hasta 6 ritmos propios con nombre, sin sincronizarse en tu cuenta);
          el sonido de fondo se genera en el dispositivo. La voz es opcional y sintética: sus audios se descargan de
          nuestro servidor la primera vez. No usamos el micrófono en Respiración. La hora de tu última práctica intensa
          se queda solo en tu teléfono, para no ofrecerte Apnea justo después.
        </p>
        <p>
          Si conectas una banda o un reloj de pulso por Bluetooth durante una rutina (Android, opcional), la app muestra
          tus latidos en vivo y guarda en tu cuenta solo la media y el máximo de ese entreno. El identificador del
          sensor se queda en tu teléfono. El permiso de dispositivos cercanos no se usa para conocer tu ubicación.
        </p>
        <p>
          Para crear tu cuenta usamos tu correo electrónico. En tu perfil puedes indicar sexo, fecha de nacimiento,
          estatura y peso para calcular tus objetivos. Si dictas una comida, la grabación de voz se envía a nuestro
          servidor solo para transcribirla a texto. Al iniciar sesión guardamos el tipo de dispositivo y navegador
          (user-agent) de la sesión.
        </p>
      </section>

      <section class="card" aria-label="Health Connect">
        <h2>Datos de Health Connect (Android)</h2>
        <p>
          Si conectas Health Connect, Tali Fitness <strong>lee</strong>: sueño y sus etapas, frecuencia cardíaca,
          frecuencia cardíaca en reposo, variabilidad de la frecuencia cardíaca, oxígeno en sangre (SpO₂), ejercicio
          (entrenos), distancia, calorías activas, pasos, peso y el historial anterior a la conexión de esos mismos
          datos (para completar tus tendencias). Solo escribe en Health Connect si tú activas, de forma separada y
          opcional, «Compartir agua y comidas con Health Connect»: entonces copia ahí el agua que registres (volumen) y,
          si no tienes activado el modo suave, la energía (calorías) y la proteína de tus comidas, únicamente de lo
          registrado desde que lo activas. Puedes desactivarlo cuando quieras; lo ya copiado se administra o borra desde
          Health Connect, porque Tali Fitness no puede corregirlo ni borrarlo allá. Nunca escribimos peso, entrenos ni
          datos de salud distintos de esos.
        </p>
        <p>
          Usamos esos datos únicamente para mostrarte tu sueño, recuperación y entrenos en la app y para ajustar tus
          sugerencias de entrenamiento; las calorías activas también ajustan tu meta de calorías del día. Si usas el
          Coach IA, un resumen de tu sueño, frecuencia cardíaca en reposo y variabilidad de los últimos 28 días se
          procesa con inteligencia artificial en Cloudflare para responderte. Se envían a nuestro servidor por conexión
          cifrada (HTTPS) y se guardan en tu cuenta.
        </p>
        <p>
          No vendemos tus datos, no los compartimos con terceros (salvo los proveedores que nos prestan el servicio,
          descritos más abajo), no los usamos para publicidad y no los usamos para entrenar modelos de terceros. Si
          activas la sincronización en segundo plano (opcional, desde Perfil → Salud → Health Connect), Tali Fitness lee
          sueño, frecuencia cardíaca en reposo, frecuencia cardíaca durante el sueño (para estimar la de reposo si tu
          reloj no la comparte), variabilidad, oxígeno en sangre, pasos y calorías activas de los últimos días cada unas
          6 horas aunque la app esté cerrada, con el permiso «leer en segundo plano» de Health Connect; puedes apagarla
          en la app o revocar ese permiso cuando quieras. Puedes revocar cualquier permiso en cualquier momento desde
          Health Connect; dejamos de leer de inmediato.
        </p>
      </section>

      <section class="card" aria-label="Servicios">
        <h2>Dónde se guardan</h2>
        <p>
          Tus datos se almacenan en infraestructura de Cloudflare. Para estimar porciones desde fotos, generar
          sugerencias y responder tus preguntas en el Coach IA, algunas fotos, textos o resúmenes de tus registros
          recientes se procesan con un servicio de inteligencia artificial; solo se envía lo necesario para esa función.
          Al Coach IA le llegan tu pregunta, el nombre de tu mascota, sexo, edad, peso, objetivo, tus resúmenes de
          comidas, entrenos, sueño y ánimo de los últimos 28 días, y los nombres de tu plan y de tus alimentos más
          frecuentes. No recibe tus datos clínicos (alergias, condiciones de salud ni medicamentos), tus hábitos ni tus
          notas; solo una señal genérica de seguridad (por ejemplo, que no debe sugerir déficit calórico) y un piso
          calórico. La edad puede dejar ver el motivo de esa señal.
        </p>
        <p>
          Cloudflare opera una red global, por lo que tus datos pueden almacenarse o procesarse en países distintos al
          tuyo. Los protegemos con conexión cifrada (HTTPS) y solo los usamos para las funciones descritas aquí.
        </p>
      </section>

      <section class="card" aria-label="Responsable, finalidades y conservación">
        <h2>Responsable, finalidades y conservación</h2>
        <p>
          <strong>Responsable:</strong> el equipo de Tali Fitness. Para cualquier tema de privacidad escríbenos a{' '}
          <a href={`mailto:${CONTACTO}`}>{CONTACTO}</a>.
        </p>
        <p>
          <strong>Para qué usamos tus datos.</strong> Finalidades necesarias: crear y proteger tu cuenta, calcular tus
          metas, registrar tu comida, entrenos, sueño y bienestar, y darte sugerencias, avisos de seguridad y el Coach
          IA. La única finalidad secundaria es opcional y está apagada hasta que la aceptes: los conteos de uso
          descritos abajo. No hacemos publicidad ni perfiles comerciales.
        </p>
        <p>
          <strong>Proveedores (encargados).</strong> Usamos Cloudflare para alojar la app, guardar los datos y procesar
          la inteligencia artificial, y Resend para enviarte el correo con tu código de acceso (solo recibe tu correo).
          Actúan por nuestra cuenta y solo para prestar el servicio; no usan tus datos para otros fines.
        </p>
        <p>
          <strong>Otros servicios.</strong> Cuando escaneas un código de barras que no está en nuestro catálogo, nuestro
          servidor consulta ese código en Open Food Facts; no le enviamos tu cuenta ni tus datos. Si activas avisos en
          el navegador, estos pasan por el servicio de notificaciones de tu navegador (por ejemplo, de Google, Apple o
          Mozilla), que recibe el mensaje cifrado y no puede leerlo.
        </p>
        <p>
          <strong>Cuánto tiempo.</strong> Conservamos tus datos mientras tengas cuenta. Tu sesión caduca tras 30 días
          sin usar la app. Al eliminar tu cuenta borramos tus datos y fotos de inmediato; las copias de seguridad pueden
          tardar hasta 30 días en purgarse.
        </p>
        <p>
          <strong>Errores técnicos.</strong> Si la app o el servidor fallan, guardamos el mensaje y el detalle técnico
          del error y en qué parte ocurrió, sin tu cuenta, tu correo ni tus datos de salud (quitamos correos y números
          largos). Los conservamos 30 días y solo sirven para corregir fallas.
        </p>
        <p>
          <strong>Mensajes de ayuda.</strong> Si nos escribes desde Perfil → Ayuda y reportes, guardamos tu mensaje con
          tu cuenta, el tipo de dispositivo y navegador y, si vienes de un error, la pantalla donde ocurrió. Lo lee el
          equipo de Tali Fitness para ayudarte y corregir fallas, y puede contestarte a tu correo. Lo conservamos hasta
          180 días o hasta que elimines tu cuenta.
        </p>
        <p>
          <strong>Conteos de uso (opcional).</strong> Solo si lo aceptas, contamos cuántas veces se termina cada paso de
          la bienvenida, cuánto tiempo pasa hasta la primera comida, cuántos segundos toma registrar una comida según
          cómo la captures y si la app se vuelve a abrir una semana después. Tu sesión autoriza el envío, pero guardamos
          solo totales por semana: sin tu cuenta, tu correo, tu dispositivo, lo que comiste ni ningún dato de salud.
          Sirven solo para mejorar la app y los conservamos 180 días. Está apagado hasta que lo actives y puedes
          quitarlo cuando quieras en Perfil → Datos y seguridad → Ayudar a mejorar la app; como los totales no dicen de
          quién son, no podemos retirar los que ya se sumaron.
        </p>
        <p>
          <strong>Consentimiento.</strong> Tratamos tus datos de salud solo con tu consentimiento expreso, que das al
          empezar. Puedes retirarlo cuando quieras en Perfil → Datos y seguridad → Permiso sobre tus datos de salud:
          dejamos de recibir esos datos y el Coach y la lectura con IA de fotos, voz, textos y capturas quedan en pausa
          hasta que lo aceptes de nuevo.
        </p>
        <p>
          <strong>Fotos de progreso.</strong> Son opcionales y piden un permiso aparte. Se guardan en tu cuenta y solo
          se muestran con tu sesión; quien administra el servidor podría tener acceso técnico a ellas. No se analizan
          con inteligencia artificial, no se envían al Coach y no se comparten. Antes de subirlas quitamos los
          metadatos, incluida la ubicación. Puedes descargar o borrar cada una, o borrarlas todas y retirar el permiso,
          en Medidas. Guardamos una copia de seguridad privada de tus fotos, también las de comida, por si se pierden
          por un error; cuando borras una, su copia se elimina en 30 días como máximo.
        </p>
        <p>
          <strong>Menores de edad.</strong> Tali Fitness es solo para personas de 18 años o más y no está dirigida a
          menores. Si crees que una persona menor de edad creó una cuenta, escríbenos y la eliminaremos.
        </p>
      </section>

      <section class="card" aria-label="Control">
        <h2>Tu control</h2>
        <p>
          Puedes exportar una copia de tus datos (JSON y CSV; las fotos de progreso se descargan una por una en Medidas)
          y eliminar tu cuenta y todos los datos de salud asociados desde la app, en Perfil → Datos y seguridad →
          Eliminar cuenta y datos. Al eliminarla borramos tus registros y fotos de inmediato; las copias de seguridad
          pueden tardar hasta 30 días en purgarse. También puedes eliminarla sin la app, con un código que mandamos a tu
          correo, en <a href="/eliminar-cuenta">brazada.lectal.app/eliminar-cuenta</a>. Los alimentos que compartiste
          con el catálogo se conservan sin tu nombre ni tu correo, y durante unos 60 días guardamos un identificador
          interno para no recuperar tu cuenta por error al restaurar una copia. Para ejercer tus derechos de acceso,
          rectificación, cancelación y oposición (ARCO) o resolver dudas, escríbenos a{' '}
          <a href={`mailto:${CONTACTO}`}>{CONTACTO}</a>.
        </p>
      </section>

      <p>
        <a href="/">Volver a Tali Fitness</a>
      </p>
    </main>
  );
}
