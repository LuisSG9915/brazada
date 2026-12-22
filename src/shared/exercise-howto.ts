/** Pasos cortos para hacer bien cada ejercicio de calentamiento, pensados para principiantes. */
const HOW_TO: Record<string, string[]> = {
  fx_Bicycling_Stationary: [
    'Ajusta el asiento: con el pedal abajo, la rodilla queda casi estirada.',
    'Pedalea suave, a un ritmo en el que puedas hablar.',
  ],
  fx_Band_Pull_Apart: [
    'De pie, sujeta la liga frente al pecho con los brazos estirados.',
    'Abre los brazos hacia los lados hasta que la liga toque el pecho, juntando los omóplatos.',
    'Regresa lento, sin soltar la tensión.',
  ],
  ex_rot_externa: [
    'Codo pegado al costado y doblado en ángulo recto, con la liga en la mano.',
    'Gira el antebrazo hacia afuera sin despegar el codo del cuerpo.',
    'Regresa lento. A mitad del tiempo cambia de brazo.',
  ],
  fx_Hip_Circles_prone: [
    'Ponte en cuatro puntos: manos bajo los hombros y rodillas bajo la cadera.',
    'Levanta una rodilla hacia el lado, sin estirar la pierna, hasta la altura de la cadera.',
    'Dibuja círculos con esa rodilla sin mover la espalda. A mitad del tiempo cambia de pierna.',
  ],
  fx_Inchworm: [
    'De pie, dobla la cadera y apoya las manos en el piso. Si no llegas, dobla las rodillas.',
    'Camina con las manos hacia delante hasta quedar en plancha: cuerpo recto, manos bajo los hombros.',
    'Camina con los pies hacia las manos, con pasos cortos, y ponte de pie. Repite.',
    'Si la plancha cuesta, apoya las rodillas en el piso.',
  ],
  fx_Bodyweight_Squat: [
    'Pies al ancho de los hombros, puntas un poco hacia afuera.',
    'Baja la cadera como para sentarte en una silla, con el pecho arriba y las rodillas hacia afuera.',
    'Sube empujando el piso con los talones.',
  ],
  fx_Butt_Lift_Bridge: [
    'Boca arriba, rodillas dobladas y pies apoyados en el piso.',
    'Sube la cadera apretando los glúteos hasta formar una línea de rodillas a hombros.',
    'Baja lento.',
  ],
  fx_Dead_Bug: [
    'Boca arriba, brazos hacia el techo y rodillas dobladas en el aire.',
    'Estira un brazo hacia atrás y la pierna contraria hacia delante, sin despegar la espalda baja del piso.',
    'Regresa y cambia de lado.',
  ],
  fx_Glute_Kickback: [
    'Ponte en cuatro puntos: manos bajo los hombros y rodillas bajo la cadera.',
    'Empuja un pie hacia atrás y arriba, con la rodilla doblada, apretando el glúteo.',
    'Baja sin arquear la espalda. A mitad del tiempo cambia de pierna.',
  ],
  ex_colgarse: [
    'Sujeta la barra con las manos al ancho de los hombros y los pulgares alrededor.',
    'Cuélgate con los brazos rectos y baja los hombros, lejos de las orejas.',
    'Respira y aguanta sin balancearte. Baja con los pies al banco, sin saltar.',
  ],
  ex_dominada_escapular: [
    'Cuélgate de la barra con los brazos rectos.',
    'Sin doblar los codos, baja los hombros y junta los omóplatos: el cuerpo sube unos centímetros.',
    'Aguanta un segundo y regresa lento.',
  ],
  ex_remo_invertido: [
    'Pon una barra a la altura de la cintura y acuéstate debajo, con los talones en el piso.',
    'Con el cuerpo recto, jala el pecho hacia la barra.',
    'Baja lento. Si cuesta, dobla las rodillas o sube la barra.',
  ],
  ex_dominada_negativa: [
    'Súbete a un banco firme hasta tener la barbilla arriba de la barra.',
    'Despega los pies y baja lo más lento que puedas, hasta estirar los brazos.',
    'Vuelve a subir con el banco, sin saltar.',
  ],
  fx_Monster_Walk: [
    'Pon la liga alrededor de las piernas, arriba de las rodillas.',
    'Baja a media sentadilla.',
    'Da pasos cortos hacia un lado con la liga siempre tensa, y luego regresa hacia el otro.',
  ],
};

export function howTo(exerciseId: string): string[] | undefined {
  return HOW_TO[exerciseId];
}
