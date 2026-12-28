import { CRISIS_RESOURCES_LINE } from '../../shared/crisis';
import { IconBack } from '../components/Icons';
import { navigateBack } from '../back';

/** Aviso de salud público. Explica límites de la app y cuándo buscar ayuda profesional. */
export function AvisoSalud() {
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil/salud"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/perfil/salud');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Aviso de salud</h1>
        </div>
      </header>

      <section class="card" aria-label="Qué es Tali Fitness">
        <h2>Qué es y qué no es Tali Fitness</h2>
        <p>
          Tali Fitness es una herramienta para llevar tu registro de comidas, entrenamiento, sueño y bienestar.{' '}
          <strong>
            No es un dispositivo médico ni sustituye la valoración, el diagnóstico o el tratamiento de un profesional de
            la salud.
          </strong>
        </p>
        <p>
          Las metas de calorías, proteína y ejercicio son estimaciones calculadas con fórmulas generales. Si marcas
          embarazo o lactancia en tu perfil, no mostramos meta de calorías ni metas para bajar de peso, porque no
          podemos calcular la energía extra que necesitas; si marcas enfermedad renal, limitamos la proteína y no
          ponemos meta de agua. Las metas no consideran medicamentos, alergias ni otras enfermedades: revísalas con tu
          profesional de salud.
        </p>
        <p>
          La energía, el ánimo y la fase del ciclo menstrual son estimaciones de bienestar; el registro del ciclo{' '}
          <strong>no es un método anticonceptivo</strong>. El Coach IA responde con tus datos registrados pero no es un
          profesional de la salud, y los ejercicios de respiración acompañan tu descanso: ninguno trata ni diagnostica
          condiciones médicas.
        </p>
      </section>

      <section class="card" aria-label="Cuándo buscar ayuda">
        <h2>Cuándo buscar ayuda profesional</h2>
        <p>
          Si tienes dolor en el pecho, te falta el aire, te desmayas o sientes mareos intensos durante el ejercicio,
          detente y busca atención médica de inmediato. En México puedes llamar al <strong>911</strong>.
        </p>
        <p>
          Si te preocupa tu relación con la comida o con tu cuerpo (atracones, vómitos, restricción severa, miedo
          intenso a subir de peso), habla con un profesional de la salud mental o de la nutrición con experiencia en
          trastornos de la conducta alimentaria. No estás solo/a.
        </p>
        <p>{CRISIS_RESOURCES_LINE}</p>
        <p>
          Si tienes una lesión o un dolor que no mejora, consulta a un médico o fisioterapeuta antes de seguir
          entrenando.
        </p>
      </section>

      <section class="card" aria-label="Respiración">
        <h2>Respiración y ejercicios de bienestar</h2>
        <p>
          Los ejercicios de respiración de Tali Fitness acompañan tu descanso y tu entrenamiento: no tratan ni
          diagnostican condiciones médicas y no sustituyen la atención de un profesional de la salud. «Sugerido ahora» y
          las demás sugerencias son orientativas: se calculan con lo que registraste y pueden no ajustarse a ti.
        </p>
        <p>
          Respira siempre con comodidad. Si sientes mareo, hormigueo, falta de aire o malestar, para y vuelve a respirar
          con normalidad. Practica sentado/a o recostado/a, nunca en el agua ni manejando, y no hagas retenciones de
          aire dentro del agua. Si tienes asma, problemas del corazón o de las vías respiratorias, o estás en embarazo,
          consulta a tu médico antes de usar ejercicios con retenciones. Si marcaste embarazo o hipertensión en tu
          perfil, sugerimos ritmos sin retener el aire. Es una regla prudente de la app, no una indicación médica.
        </p>
        <p>
          La «Activación suave» es opcional, solo para personas adultas, y dura un minuto como máximo. No la uses si
          estás en embarazo o tienes epilepsia o problemas del corazón.
        </p>
        <p>
          Las prácticas intensas (Rondas con retención, Apnea en seco, Kapalabhati y Respiración conectada) son
          opcionales y solo para personas adultas. Pueden causar mareo, calambres o pérdida del conocimiento sin aviso.
          En el agua o manejando pueden ser mortales. No las hagas a solas ni con problemas del corazón o pulmonares,
          presión alta, epilepsia, glaucoma, pánico, embarazo, cirugía reciente o desmayos previos. Los límites de la
          app son prudentes, pero no eliminan el riesgo.
        </p>
        <p>
          El botón SOS de 90 segundos es un ejercicio para soltar la tensión; no sustituye la ayuda en una crisis.{' '}
          {CRISIS_RESOURCES_LINE}
        </p>
      </section>

      <section class="card" aria-label="Menores y objetivos">
        <h2>Menores y objetivos de peso</h2>
        <p>
          En personas menores de 18 años Tali Fitness no calcula metas para bajar de peso ni déficits calóricos: el
          crecimiento y la salud requieren acompañamiento profesional.
        </p>
        <p>
          Ninguna meta diaria de la app debe estar por debajo de los pisos de seguridad que aplicamos. Si sientes que la
          app te empuja a comer menos de lo saludable, escríbenos o busca apoyo profesional.
        </p>
      </section>

      <section class="card" aria-label="Tus datos">
        <h2>Tus datos</h2>
        <p>
          Consulta cómo tratamos tus datos de salud en nuestra <a href="/privacidad">política de privacidad</a>.
        </p>
      </section>

      <p>
        <a href="/">Volver a Tali Fitness</a>
      </p>
    </main>
  );
}
