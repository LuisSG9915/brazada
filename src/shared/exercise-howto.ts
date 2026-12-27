/** Pasos cortos para hacer bien cada ejercicio del catálogo, pensados para principiantes. */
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
    'Sujeta la liga con las dos manos, con los codos doblados en ángulo recto y pegados al costado.',
    'Gira un antebrazo hacia afuera sin despegar el codo del cuerpo; la otra mano se queda quieta.',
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
  ex_press_banca: [
    'Acuéstate en el banco con los pies firmes en el piso y toma la barra un poco más abierta que los hombros.',
    'Baja la barra con control hasta la mitad del pecho, con los codos a unos 45 grados del cuerpo.',
    'Empuja hasta estirar los brazos, sin despegar la cadera del banco. Usa los seguros del rack o pide ayuda si vas pesado.',
  ],
  ex_press_inclinado: [
    'Inclina el banco unos 30 grados y lleva las mancuernas a los lados del pecho.',
    'Empuja hacia arriba hasta estirar los brazos, sin chocar las mancuernas.',
    'Baja lento hasta sentir que el pecho se estira.',
  ],
  ex_aperturas: [
    'Acostado en el banco, sube las mancuernas sobre el pecho con las palmas enfrentadas y los codos un poco doblados.',
    'Abre los brazos en arco hasta la altura del pecho, sin cambiar el ángulo de los codos.',
    'Cierra apretando el pecho, como si abrazaras un árbol.',
  ],
  ex_lagartijas: [
    'Manos en el piso un poco más abiertas que los hombros y cuerpo recto de cabeza a talones.',
    'Baja el pecho casi hasta el piso con los codos a unos 45 grados del cuerpo.',
    'Empuja sin dejar caer la cadera. Si cuesta, apoya las rodillas.',
  ],
  ex_fondos: [
    'Sujeta las barras paralelas y sostén tu peso con los brazos estirados.',
    'Inclina el torso un poco hacia delante y baja hasta que los codos queden en ángulo recto.',
    'Sube empujando las barras, sin encoger los hombros.',
  ],
  ex_press_militar: [
    'De pie, sujeta la barra a la altura de los hombros, con las manos un poco más abiertas que ellos.',
    'Aprieta abdomen y glúteos y empuja la barra hasta estirar los brazos sobre la cabeza.',
    'Baja con control a los hombros, sin arquear la espalda.',
  ],
  ex_elev_laterales: [
    'De pie, con una mancuerna en cada mano a los lados del cuerpo y los codos un poco doblados.',
    'Sube los brazos hacia los lados hasta la altura de los hombros, sin balancearte.',
    'Baja lento.',
  ],
  ex_pajaros: [
    'Siéntate en la orilla de un banco o silla firme e inclina el torso sobre las piernas, con las mancuernas colgando.',
    'Abre los brazos hacia los lados juntando los omóplatos, con los codos un poco doblados.',
    'Baja lento, sin mover el torso.',
  ],
  ex_face_pull: [
    'Pon la polea a la altura de la cara y toma la cuerda con las dos manos.',
    'Jala hacia la frente separando las manos, con los codos altos.',
    'Junta los omóplatos un segundo y regresa lento.',
  ],
  ex_dominadas: [
    'Cuélgate de la barra con las palmas hacia delante y las manos más abiertas que los hombros.',
    'Baja los hombros y jala hasta que la barbilla pase la barra.',
    'Baja lento hasta estirar los brazos, sin balancearte.',
  ],
  ex_jalon_pecho: [
    'Ajusta los rodillos sobre los muslos y toma la barra más abierta que los hombros.',
    'Jala la barra hacia la parte alta del pecho, llevando los codos hacia abajo.',
    'Sube lento hasta estirar los brazos, sin echar el cuerpo hacia atrás.',
  ],
  ex_remo_barra: [
    'Con las rodillas un poco dobladas, inclina el torso hacia delante con la espalda recta y la barra colgando.',
    'Jala la barra hacia el abdomen juntando los omóplatos.',
    'Baja con control sin redondear la espalda.',
  ],
  ex_remo_mancuerna: [
    'Apoya una rodilla y una mano en un banco o silla firme, con la espalda recta y la mancuerna en la otra mano.',
    'Jala la mancuerna hacia la cadera, con el codo pegado al cuerpo.',
    'Baja lento sin girar el torso. Al terminar, cambia de brazo.',
  ],
  ex_remo_sentado: [
    'Siéntate con los pies en la plataforma, las rodillas un poco dobladas y la espalda recta.',
    'Jala el agarre hacia el abdomen juntando los omóplatos.',
    'Regresa lento hasta estirar los brazos, sin echarte hacia delante.',
  ],
  ex_pullover: [
    'De pie frente a la polea alta, toma la cuerda con los brazos casi rectos e inclina un poco el torso.',
    'Lleva la cuerda hacia los muslos sin doblar los codos, usando la espalda.',
    'Sube lento hasta la altura de la cabeza.',
  ],
  ex_peso_muerto: [
    'Pies al ancho de la cadera, con la barra pegada a las espinillas. Agáchate y tómala con la espalda recta.',
    'Empuja el piso con los pies y levántate con la barra pegada al cuerpo.',
    'Termina de pie, sin echarte hacia atrás.',
    'Baja llevando la cadera hacia atrás y luego dobla las rodillas.',
  ],
  ex_peso_muerto_rumano: [
    'De pie, sujeta la barra frente a los muslos con las rodillas un poco dobladas.',
    'Lleva la cadera hacia atrás y baja la barra pegada a las piernas, con la espalda recta.',
    'Cuando sientas estirar la parte de atrás del muslo, sube apretando los glúteos.',
  ],
  ex_sentadilla: [
    'Apoya la barra en la parte alta de la espalda, con los pies al ancho de los hombros.',
    'Baja la cadera hacia atrás y abajo, con el pecho arriba y las rodillas en dirección de las puntas.',
    'Sube empujando el piso con todo el pie. Usa los seguros del rack.',
  ],
  ex_sentadilla_goblet: [
    'Sujeta el peso pegado al pecho con las dos manos y los pies al ancho de los hombros.',
    'Baja con el pecho arriba hasta que los codos queden entre las rodillas.',
    'Sube empujando el piso con los talones.',
  ],
  ex_sentadilla_bulgara: [
    'De espaldas a un banco o silla firme, apoya encima el empeine de un pie y da un paso largo con el otro.',
    'Baja recto hasta que el muslo de adelante quede casi paralelo al piso.',
    'Sube empujando con el pie de adelante. Al terminar, cambia de pierna.',
  ],
  ex_zancadas: [
    'De pie, da un paso largo hacia delante.',
    'Baja hasta que la rodilla de atrás casi toque el piso, con el torso recto.',
    'Empuja con el pie de adelante y da el siguiente paso con la otra pierna.',
  ],
  ex_prensa: [
    'Siéntate con la espalda y la cadera bien apoyadas y los pies en la plataforma, al ancho de los hombros.',
    'Quita los seguros y baja hasta que las rodillas queden en ángulo recto.',
    'Empuja sin bloquear las rodillas ni despegar la cadera del asiento.',
  ],
  ex_ext_cuadriceps: [
    'Siéntate con el rodillo sobre los tobillos y las rodillas alineadas con el eje de la máquina.',
    'Estira las piernas hasta arriba y aguanta un segundo.',
    'Baja lento, sin soltar el peso.',
  ],
  ex_curl_femoral: [
    'Acuéstate boca abajo con el rodillo justo arriba de los talones.',
    'Dobla las rodillas y lleva los talones hacia los glúteos, sin despegar la cadera.',
    'Baja lento hasta casi estirar las piernas.',
  ],
  ex_hip_thrust: [
    'Apoya la parte alta de la espalda en un banco, con la barra acolchada sobre la cadera y los pies en el piso.',
    'Sube la cadera apretando los glúteos hasta quedar recto de rodillas a hombros.',
    'Aguanta un segundo y baja con control, sin arquear la espalda.',
  ],
  ex_pantorrilla: [
    'Pon las puntas de los pies en la plataforma y los hombros bajo las almohadillas.',
    'Baja los talones hasta sentir que la pantorrilla se estira.',
    'Sube lo más alto que puedas y aguanta un segundo.',
  ],
  ex_curl_biceps: [
    'De pie, sujeta la barra con las palmas hacia delante y los codos pegados al cuerpo.',
    'Sube la barra hacia los hombros sin mover los codos.',
    'Baja lento hasta estirar los brazos, sin balancearte.',
  ],
  ex_curl_martillo: [
    'De pie, con una mancuerna en cada mano y las palmas hacia el cuerpo.',
    'Sube las mancuernas sin girar las muñecas ni mover los codos.',
    'Baja lento.',
  ],
  ex_ext_triceps: [
    'De pie frente a la polea alta, toma la barra con los codos pegados al cuerpo.',
    'Empuja hacia abajo hasta estirar los brazos, sin mover los codos.',
    'Sube lento hasta que los antebrazos queden paralelos al piso.',
  ],
  ex_press_frances: [
    'Acuéstate en el banco y sube las mancuernas sobre los hombros con los brazos estirados.',
    'Dobla solo los codos y baja las mancuernas a los lados de la cabeza.',
    'Estira los brazos sin mover los codos de su lugar.',
  ],
  ex_plancha: [
    'Apoya antebrazos y puntas de los pies, con los codos debajo de los hombros.',
    'Aprieta abdomen y glúteos y mantén el cuerpo recto.',
    'Respira y aguanta el tiempo. Si la cadera se cae, apoya las rodillas.',
  ],
  ex_plancha_lateral: [
    'De lado, apoya el antebrazo con el codo debajo del hombro y las piernas estiradas.',
    'Sube la cadera hasta formar una línea recta de cabeza a pies.',
    'Aguanta el tiempo y cambia de lado. Si cuesta, apoya la rodilla de abajo.',
  ],
  ex_crunch: [
    'Boca arriba, con las rodillas dobladas y las manos junto a la cabeza.',
    'Despega los hombros del piso apretando el abdomen, sin jalar el cuello.',
    'Baja lento. La espalda baja se queda en el piso.',
  ],
  ex_elev_piernas: [
    'Cuélgate de la barra con los brazos estirados y las piernas juntas.',
    'Sube las piernas hasta la altura de la cadera, sin balancearte. Si cuesta, dobla las rodillas.',
    'Baja lento.',
  ],
  ex_rueda: [
    'De rodillas, sujeta la rueda debajo de los hombros y aprieta el abdomen.',
    'Rueda hacia delante hasta donde puedas sin arquear la espalda baja.',
    'Regresa jalando con el abdomen.',
  ],
  ex_pallof: [
    'De lado a la polea, sujeta el agarre con las dos manos frente al pecho.',
    'Estira los brazos al frente sin dejar que el cable te gire.',
    'Aguanta un segundo y regresa. Al terminar, cambia de lado.',
  ],
  ex_superman: [
    'Boca abajo, con los brazos estirados al frente.',
    'Levanta brazos, pecho y piernas al mismo tiempo, mirando al piso.',
    'Aguanta dos segundos y baja lento.',
  ],
  ex_bird_dog: [
    'Ponte en cuatro puntos: manos bajo los hombros y rodillas bajo la cadera.',
    'Estira un brazo al frente y la pierna contraria hacia atrás, sin girar la cadera.',
    'Aguanta un segundo, regresa y cambia de lado.',
  ],
  ex_salto_cajon: [
    'Párate frente a un cajón firme, con los pies al ancho de los hombros.',
    'Dobla un poco las rodillas, lleva los brazos hacia atrás y salta.',
    'Cae suave con todo el pie y las rodillas dobladas. Baja caminando, no saltando.',
  ],
  ex_burpees: [
    'De pie, agáchate y apoya las manos en el piso.',
    'Lleva los pies hacia atrás hasta quedar en plancha y baja el pecho si puedes.',
    'Regresa los pies hacia las manos y salta con los brazos arriba. Cae con las rodillas dobladas.',
  ],
  ex_kettlebell_swing: [
    'Pies más abiertos que los hombros y la kettlebell en una mano, con la espalda recta.',
    'Lleva la cadera hacia atrás y deja pasar la pesa entre las piernas.',
    'Empuja la cadera con fuerza hacia delante: la pesa sube sola hasta la altura del pecho.',
    'El brazo solo guía. Al terminar, cambia de mano.',
  ],
  ex_ligas_streamline: [
    'Ancla la liga arriba y al frente, y sujétala con los brazos estirados sobre la cabeza, como al deslizarte en el agua.',
    'Jala hacia los muslos con los codos altos, como en la brazada.',
    'Regresa lento a la posición estirada, sin arquear la espalda.',
  ],
  fx_Rope_Jumping: [
    'Sujeta la cuerda con los codos pegados al cuerpo y gírala con las muñecas.',
    'Da saltos bajos, apenas lo necesario para que pase la cuerda.',
    'Cae en la punta de los pies con las rodillas un poco dobladas.',
  ],
  fx_Freehand_Jump_Squat: [
    'Pies al ancho de los hombros y brazos cruzados o al frente.',
    'Baja a una sentadilla con el pecho arriba y salta lo más alto que puedas.',
    'Cae suave con las rodillas dobladas y pasa a la siguiente repetición.',
  ],
  fx_Mountain_Climbers: [
    'Ponte en posición de lagartija, con las manos debajo de los hombros.',
    'Lleva una rodilla hacia el pecho y cambia de pierna rápido, como si corrieras.',
    'Mantén la cadera baja y el abdomen firme.',
  ],
  'fx_Push-Up_Wide': [
    'Ponte en posición de lagartija, con las manos bastante más abiertas que los hombros.',
    'Baja el pecho casi hasta el piso con el cuerpo recto.',
    'Empuja hasta estirar los brazos, sin dejar caer la cadera.',
  ],
  'fx_Push-Ups_-_Close_Triceps_Position': [
    'Ponte en posición de lagartija, con las manos más juntas que los hombros.',
    'Baja con los codos pegados al cuerpo.',
    'Empuja hasta estirar los brazos. Si cuesta, apoya las rodillas.',
  ],
  'fx_Incline_Push-Up': [
    'Apoya las manos en un banco o mesa firme, con el cuerpo recto.',
    'Baja el pecho hacia la orilla doblando los codos.',
    'Empuja hasta estirar los brazos. Mientras más alto el apoyo, más fácil.',
  ],
  'fx_Push-Ups_With_Feet_Elevated': [
    'Apoya los pies en un banco o silla firme y las manos en el piso, un poco más abiertas que los hombros.',
    'Baja el pecho casi hasta el piso, con el abdomen firme.',
    'Empuja sin dejar caer la cadera.',
  ],
  fx_Push_Up_to_Side_Plank: [
    'Haz una lagartija con el cuerpo recto.',
    'Al subir, gira hacia un lado y lleva un brazo hacia el techo.',
    'Regresa la mano al piso, haz otra lagartija y gira hacia el otro lado.',
  ],
  'fx_Plyo_Push-up': [
    'Ponte en posición de lagartija y baja el pecho casi hasta el piso.',
    'Empuja con fuerza para que las manos se despeguen del piso.',
    'Cae con los codos un poco doblados y sigue con la siguiente.',
  ],
  'fx_Handstand_Push-Ups': [
    'Ponte en parada de manos con los talones apoyados en la pared.',
    'Baja lento hasta que la cabeza casi toque el piso.',
    'Empuja hasta estirar los brazos. Hazlo solo si ya dominas la parada de manos.',
  ],
  fx_Bench_Dips: [
    'Siéntate en la orilla de un banco o silla firme, apoya las manos junto a la cadera y saca la cadera al frente.',
    'Baja doblando los codos hacia atrás, hasta el ángulo recto.',
    'Empuja hasta estirar los brazos. Con las rodillas dobladas es más fácil.',
  ],
  fx_Single_Leg_Glute_Bridge: [
    'Boca arriba, con un pie apoyado en el piso y la otra pierna levantada.',
    'Sube la cadera empujando con el talón, sin girarla.',
    'Aguanta un segundo y baja lento. Al terminar, cambia de pierna.',
  ],
  fx_Bottoms_Up: [
    'Boca arriba, con las piernas estiradas y los brazos a los lados.',
    'Lleva las rodillas al pecho y luego estira las piernas hacia el techo.',
    'Despega la cadera del piso con el abdomen y baja lento.',
  ],
  'fx_Step-up_with_Knee_Raise': [
    'De pie frente a un escalón o banco firme, apoya todo un pie encima.',
    'Sube empujando con ese pie y lleva la otra rodilla hacia arriba.',
    'Baja con control por el mismo camino y cambia de pierna.',
  ],
  fx_Natural_Glute_Ham_Raise: [
    'Arrodíllate sobre una superficie acolchada, con los tobillos bien sujetos.',
    'Baja el cuerpo hacia delante lo más lento que puedas, recto de rodillas a cabeza.',
    'Regresa con la fuerza de las piernas o ayúdate con las manos.',
  ],
  fx_Hyperextensions_With_No_Hyperextension_Bench: [
    'Boca abajo en un banco, con la cadera en la orilla, mientras alguien te sujeta las piernas.',
    'Baja el torso hacia el piso con la espalda recta.',
    'Sube hasta quedar en línea con las piernas, sin arquearte de más.',
  ],
  fx_Russian_Twist: [
    'Sentado con las rodillas dobladas, inclina el torso hacia atrás con la espalda recta.',
    'Junta las manos al frente y gira el torso hacia un lado.',
    'Gira hacia el otro lado, moviendo los hombros y no solo los brazos.',
  ],
  fx_Flutter_Kicks: [
    'Boca abajo en un banco, con la cadera en la orilla y las manos sujetando el banco.',
    'Levanta las piernas estiradas hasta la altura de la cadera, apretando los glúteos.',
    'Sube una pierna mientras baja la otra, con movimientos cortos.',
  ],
  fx_Scissor_Kick: [
    'Boca arriba, con las piernas estiradas y un poco despegadas del piso.',
    'Sube una pierna mientras baja la otra, sin tocar el piso.',
    'Mantén la espalda baja pegada al piso. Si se despega, sube más las piernas.',
  ],
  fx_Reverse_Crunch: [
    'Boca arriba, con las piernas levantadas y los brazos a los lados.',
    'Lleva las rodillas hacia el pecho y despega la cadera del piso.',
    'Baja lento, sin impulso.',
  ],
  'fx_Oblique_Crunches_-_On_The_Floor': [
    'Acuéstate de lado con las rodillas un poco dobladas y la mano de arriba detrás de la cabeza.',
    'Sube el hombro acercando el codo a la cadera.',
    'Baja lento. Al terminar, cambia de lado.',
  ],
  'fx_Sit-Up': [
    'Boca arriba, con las rodillas dobladas y los pies fijos en el piso.',
    'Sube el torso hacia las rodillas apretando el abdomen, sin jalar el cuello.',
    'Baja lento, vértebra por vértebra.',
  ],
  fx_Leg_Lift: [
    'De pie, apóyate en una silla o pared firme.',
    'Lleva una pierna hacia atrás apretando el glúteo, sin arquear la espalda.',
    'Baja lento. Al terminar, cambia de pierna.',
  ],
  fx_Air_Bike: [
    'Boca arriba, con las manos junto a la cabeza y las rodillas levantadas.',
    'Acerca un codo a la rodilla contraria mientras estiras la otra pierna.',
    'Cambia de lado con ritmo lento, sin jalar el cuello.',
  ],
  fx_Elbow_to_Knee: [
    'Boca arriba, cruza un tobillo sobre la rodilla contraria y pon las manos detrás de la cabeza.',
    'Sube el hombro y acerca el codo a la rodilla cruzada.',
    'Baja lento. Al terminar, cambia de lado.',
  ],
  'fx_Jackknife_Sit-Up': [
    'Boca arriba, con los brazos estirados detrás de la cabeza y las piernas rectas.',
    'Sube brazos y piernas al mismo tiempo hasta que las manos se acerquen a los pies.',
    'Baja lento. Si cuesta, dobla las rodillas.',
  ],
  'fx_Frog_Sit-Ups': [
    'Boca arriba, junta las plantas de los pies y deja caer las rodillas hacia los lados.',
    'Sube los hombros apretando el abdomen, sin jalar el cuello.',
    'Baja lento.',
  ],
  fx_Isometric_Wipers: [
    'Ponte en posición de lagartija, con las manos un poco más abiertas que los hombros.',
    'Lleva el peso hacia un lado doblando ese codo y bajando el pecho.',
    'Pasa al otro lado con el cuerpo recto.',
  ],
  fx_Spider_Crawl: [
    'Ponte en posición de lagartija, con el cuerpo recto.',
    'Lleva una rodilla por fuera hacia el codo del mismo lado.',
    'Regresa el pie y cambia de pierna, sin levantar la cadera.',
  ],
  fx_Star_Jump: [
    'De pie, dobla un poco las rodillas y junta los brazos al cuerpo.',
    'Salta abriendo brazos y piernas como una estrella.',
    'Junta las piernas antes de caer y aterriza con las rodillas dobladas.',
  ],
  fx_Split_Jump: [
    'Ponte en posición de zancada, con un pie adelante y otro atrás.',
    'Baja un poco y salta usando los brazos para impulsarte.',
    'Cae en la misma posición con las rodillas dobladas. A la mitad, cambia de pierna.',
  ],
  fx_Knee_Tuck_Jump: [
    'De pie, con las rodillas un poco dobladas y las manos al frente a la altura del pecho.',
    'Baja un poco y salta llevando las rodillas hacia las manos.',
    'Cae suave con las rodillas dobladas.',
  ],
  fx_Standing_Long_Jump: [
    'De pie, con los pies al ancho de la cadera, dobla las rodillas y lleva los brazos hacia atrás.',
    'Salta hacia delante lo más lejos que puedas, impulsándote con los brazos.',
    'Cae con los dos pies y las rodillas dobladas.',
  ],
  fx_Lateral_Bound: [
    'Con las rodillas un poco dobladas, pasa el peso a una pierna.',
    'Empuja y salta hacia el otro lado lo más lejos que puedas.',
    'Cae con la rodilla doblada y regresa saltando al lado contrario.',
  ],
  fx_Fast_Skipping: [
    'Avanza con pasos saltados, alternando las piernas.',
    'Hazlo rápido, con los pies poco tiempo en el aire.',
    'Mueve los brazos al ritmo y cae en la punta de los pies.',
  ],
  fx_Double_Leg_Butt_Kick: [
    'De pie, dobla un poco las rodillas y salta hacia arriba.',
    'En el aire, lleva los talones hacia los glúteos.',
    'Cae suave con las rodillas dobladas.',
  ],
  fx_Wind_Sprints: [
    'Cuélgate de una barra con los brazos estirados y el cuerpo quieto.',
    'Sube una rodilla lo más alto que puedas, sin balancearte.',
    'Bájala mientras subes la otra y sigue alternando.',
  ],
  fx_Bicycling: [
    'Ajusta el asiento: con el pedal abajo, la rodilla queda casi estirada.',
    'Empieza suave unos minutos y luego sube al ritmo que te toca.',
    'Usa casco y una marcha que te deje pedalear fluido.',
  ],
  fx_Trail_Running_Walking: [
    'Empieza caminando unos minutos para calentar.',
    'Da pasos cortos y ligeros, con la mirada unos metros adelante.',
    'Baja el ritmo en subidas y terreno suelto. Termina caminando.',
  ],
  'fx_Chin-Up': [
    'Cuélgate de la barra con las palmas hacia ti y las manos al ancho de los hombros.',
    'Jala hasta que la barbilla pase la barra, con los codos hacia abajo.',
    'Baja lento hasta estirar los brazos.',
  ],
  'fx_Dips_-_Triceps_Version': [
    'Sostén tu peso en las barras paralelas, con los brazos estirados y el torso recto.',
    'Baja con los codos pegados al cuerpo hasta el ángulo recto.',
    'Sube estirando los brazos, sin encoger los hombros.',
  ],
  fx_Hanging_Pike: [
    'Cuélgate de la barra con las piernas juntas y las rodillas dobladas.',
    'Lleva las piernas hacia arriba y estíralas hasta acercar los pies a la barra.',
    'Baja lento, sin balancearte.',
  ],
  'fx_Straight-Arm_Pulldown': [
    'De pie frente a la polea alta, toma la barra con los brazos casi rectos.',
    'Llévala hacia los muslos en arco, sin doblar los codos.',
    'Sube lento hasta la altura de los hombros.',
  ],
  fx_Cable_Internal_Rotation: [
    'De lado a la polea, toma el agarre con la mano más cercana y el codo pegado al cuerpo en ángulo recto.',
    'Gira el antebrazo hacia el abdomen sin mover el codo.',
    'Regresa lento. Al terminar, cambia de brazo.',
  ],
  fx_Cable_Crossover: [
    'De pie entre las dos poleas altas, toma los agarres y da un paso al frente.',
    'Con los codos un poco doblados, junta las manos frente al cuerpo apretando el pecho.',
    'Abre lento hasta sentir que el pecho se estira.',
  ],
  fx_Smith_Machine_Squat: [
    'Pon la barra en la parte alta de la espalda y los pies un poco adelante de ella.',
    'Gira la barra para soltarla y baja hasta que los muslos queden paralelos al piso.',
    'Sube empujando con todo el pie y engancha la barra al terminar.',
  ],
  fx_Barbell_Glute_Bridge: [
    'Boca arriba en el piso, con las rodillas dobladas y la barra acolchada sobre la cadera.',
    'Sube la cadera empujando con los talones y apretando los glúteos.',
    'Aguanta un segundo y baja con control.',
  ],
  fx_Running_Treadmill: [
    'Ponte el seguro y empieza caminando unos minutos.',
    'Sube la velocidad poco a poco hasta tu ritmo, sin sujetarte de las barras.',
    'Da pasos cortos y termina caminando.',
  ],
  fx_Walking_Treadmill: [
    'Ponte el seguro y empieza a una velocidad cómoda.',
    'Camina con el torso recto y mueve los brazos, sin sujetarte de las barras.',
    'Para exigirte más, sube un poco la inclinación.',
  ],
  fx_Elliptical_Trainer: [
    'Sube con cuidado y apoya todo el pie en los pedales.',
    'Empuja y jala las barras al ritmo de las piernas, con el torso recto.',
    'Ajusta la resistencia para mantener un ritmo parejo.',
  ],
  fx_Rowing_Stationary: [
    'Sujeta los pies con las correas y empieza con las rodillas dobladas y los brazos estirados.',
    'Empuja primero con las piernas, luego inclina un poco el torso atrás y jala hacia el abdomen.',
    'Regresa al revés: brazos, torso y rodillas.',
  ],
  fx_Stairmaster: [
    'Empieza a una velocidad baja y apoya todo el pie en cada escalón.',
    'Sube con el torso recto, sin cargar tu peso en las barras.',
    'Sube la velocidad solo si mantienes la postura.',
  ],
  fx_Internal_Rotation_with_Band: [
    'De lado al anclaje, toma la liga con la mano más cercana y el codo pegado al cuerpo en ángulo recto.',
    'Gira el antebrazo hacia el abdomen sin mover el codo.',
    'Regresa lento. Al terminar, cambia de brazo.',
  ],
  'fx_Lateral_Raise_-_With_Bands': [
    'Pisa la liga y toma los extremos con los brazos a los lados.',
    'Sube los brazos hacia los lados hasta la altura de los hombros.',
    'Baja lento, sin soltar la tensión.',
  ],
  'fx_Shoulder_Press_-_With_Bands': [
    'Pisa la liga y lleva los extremos a la altura de los hombros.',
    'Empuja hacia arriba hasta estirar los brazos, con el abdomen firme.',
    'Baja lento a los hombros.',
  ],
  'fx_Upright_Row_-_With_Bands': [
    'Pisa la liga y toma los extremos frente a los muslos.',
    'Sube las manos pegadas al cuerpo hasta el pecho, con los codos hacia afuera.',
    'Baja lento. No subas los codos más arriba de los hombros.',
  ],
  'fx_Back_Flyes_-_With_Bands': [
    'Ancla la liga al frente, a la altura del pecho, y toma los extremos con los brazos estirados.',
    'Abre los brazos hacia los lados juntando los omóplatos.',
    'Regresa lento.',
  ],
  'fx_Cross_Over_-_With_Bands': [
    'De espaldas al anclaje, toma los extremos de la liga con los brazos abiertos a los lados.',
    'Junta las manos frente al pecho, con los codos un poco doblados.',
    'Abre lento sin soltar la tensión.',
  ],
  'fx_Squats_-_With_Bands': [
    'Pisa la liga con los pies al ancho de los hombros y lleva los extremos a los hombros.',
    'Baja la cadera como para sentarte, con el pecho arriba.',
    'Sube empujando el piso con los talones.',
  ],
  fx_Hip_Lift_with_Band: [
    'Boca arriba, con la liga sobre la cadera y bien sujeta a los lados, y las rodillas dobladas.',
    'Sube la cadera contra la liga apretando los glúteos.',
    'Aguanta un segundo y baja lento.',
  ],
  fx_Band_Good_Morning: [
    'Pisa la liga y pásala por detrás del cuello, sobre los hombros.',
    'Lleva la cadera hacia atrás e inclina el torso con la espalda recta y las rodillas un poco dobladas.',
    'Sube apretando los glúteos.',
  ],
  fx_Band_Hip_Adductions: [
    'Ancla la liga a un poste y pásala por el tobillo más cercano.',
    'Con la pierna recta, acerca ese pie al otro contra la liga.',
    'Regresa lento. Al terminar, cambia de pierna.',
  ],
  fx_Speed_Band_Overhead_Triceps: [
    'Ancla la liga abajo o písala, y llévala detrás de la cabeza con los codos hacia arriba.',
    'Estira los brazos hacia el techo sin mover los codos.',
    'Baja lento.',
  ],
  'fx_Calf_Raises_-_With_Bands': [
    'Pisa la liga con las puntas de los pies y lleva los extremos a los hombros.',
    'Sube los talones lo más alto que puedas y aguanta un segundo.',
    'Baja lento.',
  ],
  fx_Dumbbell_Bench_Press: [
    'Acostado en el banco, lleva las mancuernas a los lados del pecho con los pies firmes.',
    'Empuja hacia arriba hasta estirar los brazos.',
    'Baja lento con los codos a unos 45 grados del cuerpo.',
  ],
  fx_Dumbbell_Floor_Press: [
    'Boca arriba en el piso, con las rodillas dobladas y las mancuernas sobre el pecho.',
    'Baja hasta que los brazos toquen el piso y haz una pausa.',
    'Empuja hasta estirar los brazos.',
  ],
  fx_Dumbbell_Shoulder_Press: [
    'Lleva las mancuernas a la altura de los hombros, con las palmas hacia delante.',
    'Empuja hasta estirar los brazos sobre la cabeza, con el abdomen firme.',
    'Baja lento sin arquear la espalda.',
  ],
  fx_Arnold_Dumbbell_Press: [
    'Sujeta las mancuernas frente a los hombros con las palmas hacia ti.',
    'Empuja hacia arriba mientras giras las palmas hacia delante.',
    'Baja girando de regreso.',
  ],
  fx_Front_Dumbbell_Raise: [
    'De pie, con las mancuernas frente a los muslos.',
    'Sube los brazos al frente hasta la altura de los hombros, sin balancearte.',
    'Baja lento.',
  ],
  fx_Reverse_Flyes: [
    'Boca abajo en un banco inclinado, con las mancuernas colgando y las palmas enfrentadas.',
    'Abre los brazos hacia los lados juntando los omóplatos.',
    'Baja lento.',
  ],
  fx_Reverse_Flyes_With_External_Rotation: [
    'Boca abajo en un banco inclinado, con las mancuernas colgando y las palmas hacia abajo.',
    'Abre los brazos hacia los lados mientras giras los pulgares hacia el techo.',
    'Baja lento girando de regreso. Usa poco peso.',
  ],
  fx_Dumbbell_Scaption: [
    'De pie, con las mancuernas a los lados y los pulgares hacia arriba.',
    'Sube los brazos en diagonal, formando una Y, hasta la altura de los hombros.',
    'Baja lento.',
  ],
  fx_Cuban_Press: [
    'De pie, sube los codos a la altura de los hombros, con los antebrazos colgando.',
    'Gira los antebrazos hacia arriba sin mover los codos y empuja sobre la cabeza.',
    'Regresa por el mismo camino. Usa poco peso.',
  ],
  fx_External_Rotation: [
    'Acuéstate de lado, con la mancuerna en la mano de arriba y el codo doblado y pegado al cuerpo.',
    'Gira el antebrazo hacia el techo sin despegar el codo.',
    'Baja lento. Al terminar, cambia de lado. Usa poco peso.',
  ],
  fx_Dumbbell_Bicep_Curl: [
    'De pie, con las mancuernas a los lados y las palmas hacia delante.',
    'Sube hacia los hombros sin mover los codos.',
    'Baja lento.',
  ],
  fx_Concentration_Curls: [
    'Sentado, apoya el codo en la parte interna del muslo, con la mancuerna colgando.',
    'Sube la mancuerna hacia el hombro sin despegar el codo.',
    'Baja lento. Al terminar, cambia de brazo.',
  ],
  fx_Tricep_Dumbbell_Kickback: [
    'Inclina el torso con la espalda recta y sube los codos pegados al cuerpo.',
    'Estira los brazos hacia atrás sin mover los codos.',
    'Regresa lento.',
  ],
  fx_Standing_Dumbbell_Triceps_Extension: [
    'De pie, sujeta una mancuerna con las dos manos sobre la cabeza.',
    'Dobla los codos y bájala detrás de la cabeza, con los codos cerca de las orejas.',
    'Estira los brazos sin arquear la espalda.',
  ],
  'fx_Bent_Over_Two-Dumbbell_Row': [
    'Con las rodillas un poco dobladas, inclina el torso con la espalda recta y las mancuernas colgando.',
    'Jala las mancuernas hacia los costados juntando los omóplatos.',
    'Baja lento.',
  ],
  fx_Dumbbell_Incline_Row: [
    'Apoya el pecho en un banco inclinado, con las mancuernas colgando.',
    'Jala hacia los costados juntando los omóplatos.',
    'Baja lento sin despegar el pecho.',
  ],
  'fx_Straight-Arm_Dumbbell_Pullover': [
    'Acostado en el banco, sujeta una mancuerna con las dos manos sobre el pecho.',
    'Llévala hacia atrás de la cabeza con los brazos casi rectos.',
    'Regresa sobre el pecho en cuanto sientas el estiramiento.',
  ],
  fx_Dumbbell_Lunges: [
    'De pie, con una mancuerna en cada mano, da un paso largo al frente.',
    'Baja hasta que la rodilla de atrás casi toque el piso.',
    'Empuja con el pie de adelante para regresar y cambia de pierna.',
  ],
  fx_Dumbbell_Rear_Lunge: [
    'De pie, con una mancuerna en cada mano, da un paso largo hacia atrás.',
    'Baja hasta que la rodilla de atrás casi toque el piso, con el torso recto.',
    'Empuja con el pie de adelante para regresar y cambia de pierna.',
  ],
  fx_Dumbbell_Step_Ups: [
    'Con una mancuerna en cada mano, apoya todo un pie en un banco firme.',
    'Sube empujando con ese pie, sin impulsarte con el de abajo.',
    'Baja con control. Al terminar, cambia de pierna.',
  ],
  fx_Dumbbell_Squat: [
    'Pies al ancho de los hombros y una mancuerna en cada mano a los lados.',
    'Baja la cadera como para sentarte, con el pecho arriba.',
    'Sube empujando el piso con los talones.',
  ],
  fx_Plie_Dumbbell_Squat: [
    'Pies muy abiertos con las puntas hacia afuera, y una mancuerna colgando con las dos manos.',
    'Baja recto, con las rodillas en dirección de las puntas.',
    'Sube apretando los glúteos.',
  ],
  'fx_Stiff-Legged_Dumbbell_Deadlift': [
    'De pie, con las mancuernas frente a los muslos y las rodillas un poco dobladas.',
    'Lleva la cadera hacia atrás y baja las mancuernas pegadas a las piernas, con la espalda recta.',
    'Sube apretando los glúteos.',
  ],
  fx_Standing_Dumbbell_Calf_Raise: [
    'De pie, con una mancuerna en cada mano. Si puedes, apoya las puntas en un escalón.',
    'Sube los talones lo más alto que puedas y aguanta un segundo.',
    'Baja lento.',
  ],
  fx_Dumbbell_Shrug: [
    'De pie, con una mancuerna en cada mano y los brazos estirados.',
    'Sube los hombros hacia las orejas, sin girarlos.',
    'Aguanta un segundo y baja lento.',
  ],
  fx_Dumbbell_Side_Bend: [
    'De pie, con una mancuerna en una mano y la otra en la cintura.',
    'Inclínate hacia el lado de la mancuerna, sin girar el torso.',
    'Regresa con el abdomen. Al terminar, cambia de lado.',
  ],
  'fx_Kettlebell_Turkish_Get-Up_Squat_style': [
    'Boca arriba, sube la kettlebell con un brazo estirado y dobla la rodilla del mismo lado.',
    'Apóyate en el otro brazo para sentarte y luego en el pie para levantarte, con la pesa siempre arriba.',
    'Mira la pesa todo el tiempo y baja por el mismo camino.',
    'Practica primero sin peso. Al terminar, cambia de lado.',
  ],
  fx_Kettlebell_Windmill: [
    'Sube la kettlebell sobre la cabeza con un brazo estirado y abre los pies.',
    'Lleva la cadera hacia el lado de la pesa y baja la mano libre hacia el pie de su mismo lado.',
    'Mira la pesa y sube apretando el abdomen. Al terminar, cambia de lado.',
  ],
  'fx_Two-Arm_Kettlebell_Row': [
    'Con las rodillas un poco dobladas, inclina el torso con la espalda recta y una kettlebell en cada mano.',
    'Jala hacia el abdomen con los codos pegados al cuerpo.',
    'Baja lento.',
  ],
  fx_Kettlebell_Thruster: [
    'Sujeta las kettlebells a la altura de los hombros, con los pies al ancho de los hombros.',
    'Baja a una sentadilla con el pecho arriba.',
    'Sube con fuerza y, con ese impulso, estira los brazos sobre la cabeza.',
    'Baja las pesas a los hombros y repite.',
  ],
  'fx_Kettlebell_One-Legged_Deadlift': [
    'De pie sobre una pierna, con la kettlebell en la mano del mismo lado.',
    'Lleva la cadera hacia atrás y estira la otra pierna hacia atrás, con la espalda recta.',
    'Sube apretando el glúteo. Al terminar, cambia de pierna.',
  ],
  fx_Kettlebell_Figure_8: [
    'Pies más abiertos que los hombros, rodillas dobladas y espalda recta.',
    'Pasa la kettlebell entre las piernas de una mano a la otra, dibujando un ocho.',
    'Mantén el torso firme y la mirada al frente.',
  ],
  'fx_Two-Arm_Kettlebell_Military_Press': [
    'Lleva las kettlebells a la altura de los hombros.',
    'Aprieta el abdomen y empuja hasta estirar los brazos sobre la cabeza.',
    'Baja lento a los hombros.',
  ],
  fx_Alternating_Renegade_Row: [
    'Ponte en posición de lagartija con las manos sobre dos kettlebells y los pies abiertos.',
    'Jala una pesa hacia el costado sin girar la cadera.',
    'Bájala con control y cambia de brazo.',
  ],
  fx_Medicine_Ball_Chest_Pass: [
    'Frente a una pared o compañero, sujeta el balón a la altura del pecho.',
    'Lánzalo al frente estirando los brazos con fuerza.',
    'Recíbelo con los codos doblados y repite.',
  ],
  fx_Overhead_Slam: [
    'De pie, sube el balón sobre la cabeza con los brazos estirados.',
    'Azótalo contra el piso frente a ti, doblando la cadera y las rodillas.',
    'Recógelo con la espalda recta y repite.',
  ],
  fx_Medicine_Ball_Full_Twist: [
    'De pie, de espaldas a un compañero, sujeta el balón frente al abdomen.',
    'Gira cadera y hombros hacia un lado y pásale el balón.',
    'Recíbelo por el otro lado. A la mitad, cambia de dirección. Sin compañero, gira de lado a lado.',
  ],
  fx_Exercise_Ball_Crunch: [
    'Apoya la espalda baja en la pelota, con los pies firmes en el piso.',
    'Sube los hombros apretando el abdomen, sin jalar el cuello.',
    'Baja lento hasta sentir que el abdomen se estira.',
  ],
  fx_Ball_Leg_Curl: [
    'Boca arriba, apoya los talones en la pelota y sube la cadera.',
    'Dobla las rodillas y acerca la pelota a los glúteos.',
    'Estira las piernas lento, sin bajar la cadera.',
  ],
  'fx_Exercise_Ball_Pull-In': [
    'En posición de lagartija, apoya las espinillas en la pelota.',
    'Lleva las rodillas hacia el pecho rodando la pelota.',
    'Regresa lento con el cuerpo recto.',
  ],
  fx_Physioball_Hip_Bridge: [
    'Apoya la parte alta de la espalda en la pelota, con los pies en el piso y la cadera abajo.',
    'Sube la cadera apretando los glúteos hasta quedar recto de rodillas a hombros.',
    'Aguanta un segundo y baja lento.',
  ],
  fx_90_90_Hamstring: [
    'Boca arriba, con una pierna estirada y la otra con cadera y rodilla en ángulo recto.',
    'Sujeta el muslo y estira la rodilla hacia el techo hasta sentir tensión suave.',
    'Regresa lento y repite. A mitad del tiempo cambia de pierna.',
  ],
  fx_Ankle_Circles: [
    'De pie, sujétate de algo firme y despega un poco un pie del piso.',
    'Dibuja círculos grandes con la punta del pie, en las dos direcciones.',
    'A mitad del tiempo cambia de pie.',
  ],
  fx_Ankle_On_The_Knee: [
    'Boca arriba, con las rodillas dobladas, cruza un tobillo sobre la rodilla contraria.',
    'Sujeta el muslo de abajo y jálalo hacia el pecho.',
    'Aguanta con los hombros relajados. A mitad del tiempo cambia de lado.',
  ],
  fx_Arm_Circles: [
    'De pie, abre los brazos a los lados a la altura de los hombros.',
    'Haz círculos pequeños y hazlos más grandes poco a poco.',
    'A mitad del tiempo cambia de dirección.',
  ],
  fx_Calf_Stretch_Hands_Against_Wall: [
    'De pie frente a una pared, apoya las manos y pon un pie adelante y otro atrás.',
    'Inclínate hacia la pared con la pierna de atrás recta y el talón en el piso.',
    'Aguanta sin rebotar. A mitad del tiempo cambia de pierna.',
  ],
  fx_Calf_Stretch_Elbows_Against_Wall: [
    'De pie a un paso largo de la pared, apoya los antebrazos.',
    'Mantén los talones en el piso y el cuerpo recto.',
    'Aguanta sin rebotar. Aléjate de la pared para estirar más.',
  ],
  fx_Cat_Stretch: [
    'Ponte en cuatro puntos: manos bajo los hombros y rodillas bajo la cadera.',
    'Mete el abdomen y redondea la espalda, dejando caer la cabeza.',
    'Aguanta respirando y regresa a la espalda recta.',
  ],
  fx_Childs_Pose: [
    'De rodillas, siéntate sobre los talones.',
    'Inclínate hacia delante hasta apoyar la frente en el piso, con los brazos relajados.',
    'Respira hondo hacia la espalda y aguanta.',
  ],
  fx_Chin_To_Chest_Stretch: [
    'Sentado con la espalda recta, entrelaza las manos detrás de la cabeza.',
    'Lleva la barbilla hacia el pecho con el peso de los brazos, sin jalar fuerte.',
    'Aguanta respirando y sube la cabeza lento.',
  ],
  fx_Dancers_Stretch: [
    'Sentado con una pierna estirada, cruza la otra por encima con la rodilla doblada.',
    'Apoya el brazo contrario en la rodilla cruzada y gira el torso hacia ella.',
    'Aguanta con la espalda recta. A mitad del tiempo cambia de lado.',
  ],
  fx_Dynamic_Back_Stretch: [
    'De pie, con los pies al ancho de los hombros y los brazos rectos.',
    'Balancea los brazos al frente y hacia arriba.',
    'Sube un poco más en cada repetición, hasta llevarlos sobre la cabeza.',
  ],
  fx_Dynamic_Chest_Stretch: [
    'De pie, junta las manos al frente con los brazos estirados.',
    'Abre los brazos hacia atrás hasta sentir que el pecho se estira.',
    'Regresa al frente y repite con ritmo suave.',
  ],
  fx_Front_Leg_Raises: [
    'De pie, sujétate de una silla o pared.',
    'Balancea una pierna recta hacia delante y luego hacia atrás, con el torso quieto.',
    'Sube un poco más en cada repetición. A mitad del tiempo cambia de pierna.',
  ],
  fx_Standing_Toe_Touches: [
    'De pie, con las piernas casi rectas.',
    'Dobla la cadera y deja colgar el torso y los brazos hacia el piso.',
    'Aguanta sin rebotar y sube lento con las rodillas un poco dobladas.',
  ],
  fx_Hug_Knees_To_Chest: [
    'Boca arriba, lleva las dos rodillas hacia el pecho.',
    'Sujeta los muslos por detrás de las rodillas y jala suave.',
    'Aguanta respirando, con la cabeza en el piso.',
  ],
  fx_Knee_Across_The_Body: [
    'Boca arriba, con una pierna estirada y la otra doblada.',
    'Cruza la rodilla doblada hacia el lado contrario y guíala con la mano.',
    'Mantén los dos hombros en el piso y aguanta. A mitad del tiempo cambia de lado.',
  ],
  fx_Kneeling_Forearm_Stretch: [
    'De rodillas, apoya las palmas en el piso con los dedos hacia ti.',
    'Lleva la cadera hacia atrás sin despegar las palmas.',
    'Aguanta al sentir tensión suave en los antebrazos.',
  ],
  fx_Kneeling_Hip_Flexor: [
    'Apoya una rodilla en el piso y el otro pie adelante.',
    'Lleva la cadera hacia delante con el torso recto.',
    'Aguanta al sentir el estiramiento al frente de la cadera. A mitad del tiempo cambia de lado.',
  ],
  'fx_Leg-Up_Hamstring_Stretch': [
    'Boca arriba, con una rodilla doblada y el pie en el piso.',
    'Sube la otra pierna hacia el techo y estira la rodilla hasta donde puedas.',
    'Aguanta sin rebotar. A mitad del tiempo cambia de pierna.',
  ],
  fx_Middle_Back_Stretch: [
    'De pie, con los pies al ancho de los hombros y las manos en la cintura.',
    'Gira el torso hacia un lado hasta sentir tensión suave.',
    'Aguanta y gira hacia el otro lado.',
  ],
  fx_On_Your_Side_Quad_Stretch: [
    'Acuéstate de lado, con la rodilla de abajo doblada al frente.',
    'Dobla la rodilla de arriba y sujeta ese pie por detrás.',
    'Lleva la cadera hacia delante y aguanta. A mitad del tiempo cambia de lado.',
  ],
  fx_One_Arm_Against_Wall: [
    'De pie junto a una pared, apoya un antebrazo con el codo doblado y en alto.',
    'Inclina el cuerpo hacia ese brazo hasta sentir el costado de la espalda.',
    'Aguanta. A mitad del tiempo cambia de brazo.',
  ],
  fx_One_Knee_To_Chest: [
    'Boca arriba, con una pierna estirada.',
    'Lleva la otra rodilla al pecho, sujetándola por detrás.',
    'Aguanta respirando. A mitad del tiempo cambia de pierna.',
  ],
  fx_Pelvic_Tilt_Into_Bridge: [
    'Boca arriba, con los pies en el piso y los talones debajo de las rodillas.',
    'Mete el abdomen, pega la espalda baja al piso y levanta solo la punta de la cadera.',
    'Sigue subiendo la espalda poco a poco hasta el puente y baja igual de lento.',
  ],
  fx_Runners_Stretch: [
    'Da un paso largo hacia atrás y baja el torso, con las manos a los lados del pie de adelante.',
    'Mantén el talón de adelante en el piso.',
    'Sube la cadera estirando la pierna de adelante y aguanta. A mitad del tiempo cambia de pierna.',
  ],
  fx_Seated_Calf_Stretch: [
    'Sentado, dobla una rodilla con el pie en el piso y estira la otra pierna.',
    'Jala la punta del pie hacia ti con la mano, una toalla o una liga.',
    'Aguanta con la espalda recta. A mitad del tiempo cambia de pierna.',
  ],
  fx_Seated_Floor_Hamstring_Stretch: [
    'Sentado, estira una pierna y apoya la planta del otro pie en el muslo.',
    'Inclínate desde la cadera hacia el pie estirado, con la espalda recta.',
    'Aguanta sin rebotar. A mitad del tiempo cambia de pierna.',
  ],
  fx_Shoulder_Circles: [
    'De pie o sentado, con los brazos sueltos a los lados.',
    'Gira los hombros hacia delante, arriba, atrás y abajo, lento.',
    'A mitad del tiempo cambia de dirección.',
  ],
  fx_Shoulder_Stretch: [
    'Cruza un brazo estirado frente al pecho.',
    'Jálalo suave hacia ti con el otro brazo, sin subir el hombro.',
    'Aguanta. A mitad del tiempo cambia de brazo.',
  ],
  'fx_Side-Lying_Floor_Stretch': [
    'Acuéstate de lado, con la rodilla de abajo doblada al frente.',
    'Estira el brazo de arriba sobre la cabeza y jala suave la muñeca con la otra mano.',
    'Aguanta al sentir todo el costado. A mitad del tiempo cambia de lado.',
  ],
  fx_Side_Neck_Stretch: [
    'De pie o sentado, con los hombros relajados.',
    'Inclina la cabeza hacia un hombro y ayúdate con la mano, muy suave.',
    'Aguanta sin subir el otro hombro. A mitad del tiempo cambia de lado.',
  ],
  fx_Side_Lying_Groin_Stretch: [
    'Acuéstate de lado, con la rodilla de abajo doblada al frente.',
    'Sube la pierna de arriba y sujétala por detrás de la rodilla o del pie.',
    'Acércala al hombro y aguanta. A mitad del tiempo cambia de lado.',
  ],
  fx_Standing_Hip_Circles: [
    'De pie, sujétate de algo firme y sube una rodilla a la altura de la cadera.',
    'Abre la rodilla hacia afuera dibujando un círculo grande.',
    'Hazlo lento, sin mover el torso. A mitad del tiempo cambia de pierna.',
  ],
  fx_Standing_Hip_Flexors: [
    'De pie, pon un pie adelante y otro atrás.',
    'Dobla las rodillas, despega el talón de atrás y lleva la cadera hacia delante.',
    'Aguanta con el torso recto. A mitad del tiempo cambia de pierna.',
  ],
  fx_Standing_Lateral_Stretch: [
    'De pie, con los pies un poco abiertos y una mano en la cadera.',
    'Lleva la otra mano detrás de la cabeza e inclínate hacia el lado de la cadera apoyada.',
    'Aguanta sin girar el torso. A mitad del tiempo cambia de lado.',
  ],
  fx_Standing_Soleus_And_Achilles_Stretch: [
    'De pie, pon un pie un poco adelante del otro.',
    'Dobla las dos rodillas sin despegar el talón de atrás.',
    'Aguanta al sentir la parte baja de la pantorrilla. A mitad del tiempo cambia de pierna.',
  ],
  fx_Triceps_Stretch: [
    'Lleva una mano detrás de la cabeza, con el codo hacia arriba.',
    'Con la otra mano, jala suave el codo.',
    'Aguanta sin arquear la espalda. A mitad del tiempo cambia de brazo.',
  ],
  fx_Upper_Back_Stretch: [
    'De pie, entrelaza los dedos y estira los brazos al frente.',
    'Redondea los hombros y empuja las manos lejos de ti.',
    'Aguanta al sentir que se separan los omóplatos.',
  ],
  fx_Worlds_Greatest_Stretch: [
    'Da una zancada larga y baja hasta que la rodilla de atrás casi toque el piso.',
    'Baja el codo del lado de la pierna de adelante hacia ese pie y aguanta.',
    'Apoya las manos a los lados del pie y estira la pierna de adelante.',
    'A mitad del tiempo cambia de lado.',
  ],
  fx_Wrist_Circles: [
    'De pie, estira los brazos a los lados con las palmas hacia abajo.',
    'Haz círculos solo con las muñecas, sin mover los brazos.',
    'A mitad del tiempo cambia de dirección.',
  ],
  'fx_3_4_Sit-Up': [
    'Boca arriba, con las rodillas dobladas y los pies fijos.',
    'Sube el torso hacia las rodillas, sin jalar el cuello.',
    'Baja solo tres cuartas partes del camino y vuelve a subir.',
  ],
  fx_Alternate_Heel_Touchers: [
    'Boca arriba, con las rodillas dobladas, los pies separados y los brazos a los lados.',
    'Despega los hombros e inclínate hacia un lado para tocar el talón.',
    'Cambia de lado sin bajar los hombros.',
  ],
  'fx_Bent-Knee_Hip_Raise': [
    'Boca arriba, con las rodillas dobladas y los pies un poco despegados del piso.',
    'Lleva las rodillas hacia ti hasta despegar la cadera del piso.',
    'Baja lento sin tocar el piso con los pies.',
  ],
  'fx_Butt-Ups': [
    'Apoya antebrazos y puntas de los pies, como en una plancha.',
    'Sube la cadera hacia el techo apretando el abdomen.',
    'Baja lento hasta quedar recto, sin dejar caer la cadera.',
  ],
  fx_Cocoons: [
    'Boca arriba, con las piernas estiradas y los brazos detrás de la cabeza.',
    'Lleva las rodillas al pecho mientras subes los brazos y los hombros.',
    'Regresa lento a la posición estirada.',
  ],
  'fx_Cross-Body_Crunch': [
    'Boca arriba, con las rodillas dobladas y las manos detrás de la cabeza.',
    'Acerca un codo a la rodilla contraria.',
    'Baja lento y cambia de lado.',
  ],
  'fx_Crunch_-_Hands_Overhead': [
    'Boca arriba, con las rodillas dobladas y los brazos estirados detrás de la cabeza.',
    'Despega los hombros del piso con los brazos en línea con la cabeza.',
    'Baja lento.',
  ],
  'fx_Flat_Bench_Leg_Pull-In': [
    'Acuéstate en un banco con las piernas estiradas fuera de él y sujétate de los lados.',
    'Dobla las rodillas y llévalas hacia el pecho.',
    'Estira las piernas lento, sin arquear la espalda.',
  ],
  fx_Flat_Bench_Lying_Leg_Raise: [
    'Acuéstate en un banco con las piernas estiradas fuera de él y sujétate de los lados.',
    'Sube las piernas casi rectas hasta apuntar al techo.',
    'Baja lento y detente antes de que la espalda se arquee.',
  ],
  'fx_Incline_Push-Up_Close-Grip': [
    'Apoya las manos juntas en una barra o mueble firme, con el cuerpo recto.',
    'Baja el pecho con los codos pegados al cuerpo.',
    'Empuja hasta estirar los brazos.',
  ],
  'fx_Incline_Push-Up_Wide': [
    'Apoya las manos bien abiertas en una barra o mueble firme, con el cuerpo recto.',
    'Baja el pecho hasta casi tocar el apoyo.',
    'Empuja sin dejar caer la cadera.',
  ],
  fx_Isometric_Chest_Squeezes: [
    'De pie o sentado, junta las palmas frente al pecho con los codos doblados.',
    'Empuja una mano contra la otra, subiendo la fuerza poco a poco.',
    'Sostén unos segundos sin dejar de respirar, relaja y repite.',
  ],
  'fx_Leg_Pull-In': [
    'Boca arriba, con las piernas estiradas y las manos a los lados.',
    'Dobla las rodillas y llévalas hacia el pecho.',
    'Estira las piernas lento, sin tocar el piso.',
  ],
  fx_Pushups_Close_and_Wide_Hand_Positions: [
    'Ponte en posición de lagartija, con las manos más abiertas que los hombros, y haz una repetición.',
    'Junta las manos y haz la siguiente con los codos pegados al cuerpo.',
    'Sigue alternando con el cuerpo recto. Si cuesta, apoya las rodillas.',
  ],
  fx_Seated_Leg_Tucks: [
    'Siéntate en la orilla de un banco o silla firme, sujétate de los lados e inclina el torso hacia atrás.',
    'Lleva las rodillas hacia el pecho y acerca el torso.',
    'Estira las piernas lento sin tocar el piso.',
  ],
  fx_Tuck_Crunch: [
    'Boca arriba, cruza los tobillos y sube las piernas hasta que los muslos apunten al techo.',
    'Despega los hombros del piso apretando el abdomen.',
    'Baja los hombros lento, sin mover las piernas.',
  ],
  'fx_V-Bar_Pullup': [
    'Cuélgate del agarre neutro, con las palmas enfrentadas y los brazos estirados.',
    'Baja los hombros y jala hasta que la barbilla pase las manos.',
    'Baja lento, sin balancearte.',
  ],
  'fx_Band_Assisted_Pull-Up': [
    'Amarra la liga al centro de la barra y mete una rodilla en ella. Revisa que no se resbale.',
    'Cuélgate con las manos más abiertas que los hombros y jala hasta pasar la barbilla.',
    'Baja lento. Mientras más gruesa la liga, más ayuda.',
  ],
  fx_Body_Tricep_Press: [
    'Sujeta una barra fija a la altura del pecho y da un paso atrás, con el cuerpo recto e inclinado.',
    'Dobla los codos y acerca la cabeza a la barra.',
    'Empuja hasta estirar los brazos. Revisa antes que la barra no se mueva.',
  ],
  'fx_Barbell_Incline_Bench_Press_-_Medium_Grip': [
    'Acuéstate en un banco inclinado y toma la barra un poco más abierta que los hombros.',
    'Baja la barra con control a la parte alta del pecho.',
    'Empuja hasta estirar los brazos. Usa los seguros o pide ayuda si vas pesado.',
  ],
  fx_Barbell_Lunge: [
    'Apoya la barra en la parte alta de la espalda y da un paso largo al frente.',
    'Baja hasta que la rodilla de atrás casi toque el piso, con el torso recto.',
    'Empuja con el pie de adelante para regresar y cambia de pierna.',
  ],
  fx_Barbell_Shrug: [
    'De pie, sujeta la barra frente a los muslos con los brazos estirados.',
    'Sube los hombros hacia las orejas, sin doblar los codos.',
    'Aguanta un segundo y baja lento.',
  ],
  'fx_Close-Grip_Barbell_Bench_Press': [
    'Acostado en el banco, toma la barra con las manos al ancho de los hombros.',
    'Baja a la mitad del pecho con los codos pegados al cuerpo.',
    'Empuja hasta estirar los brazos. Usa los seguros o pide ayuda si vas pesado.',
  ],
  fx_Front_Barbell_Squat: [
    'Apoya la barra al frente de los hombros, con los codos altos.',
    'Baja con el torso lo más recto que puedas y los talones en el piso.',
    'Sube empujando con todo el pie, sin bajar los codos. Usa los seguros del rack.',
  ],
  fx_Barbell_Shoulder_Press: [
    'Sentado con la espalda apoyada, toma la barra más abierta que los hombros.',
    'Empuja hasta estirar los brazos sobre la cabeza.',
    'Baja con control a la altura de los hombros, sin arquear la espalda.',
  ],
  'fx_Reverse_Grip_Bent-Over_Rows': [
    'Toma la barra con las palmas hacia delante e inclina el torso con la espalda recta.',
    'Jala hacia el abdomen con los codos pegados al cuerpo.',
    'Baja lento sin mover el torso.',
  ],
  'fx_Stiff-Legged_Barbell_Deadlift': [
    'De pie, sujeta la barra frente a los muslos con las rodillas un poco dobladas y fijas.',
    'Dobla la cadera y baja la barra pegada a las piernas, con la espalda recta.',
    'Sube apretando los glúteos en cuanto sientas el estiramiento.',
  ],
  fx_Trap_Bar_Deadlift: [
    'Párate al centro de la barra hexagonal, agáchate y toma los agarres con el pecho arriba.',
    'Empuja el piso con los pies hasta quedar de pie, con la espalda recta.',
    'Baja llevando la cadera hacia atrás y doblando las rodillas.',
  ],
  fx_Reverse_Barbell_Curl: [
    'De pie, toma la barra con las palmas hacia abajo y los codos pegados al cuerpo.',
    'Sube la barra sin mover los codos ni doblar las muñecas.',
    'Baja lento.',
  ],
  fx_Alternate_Hammer_Curl: [
    'De pie, con una mancuerna en cada mano y las palmas hacia el cuerpo.',
    'Sube una mancuerna sin girar la muñeca ni mover el codo.',
    'Baja lento y cambia de brazo.',
  ],
  fx_Alternate_Incline_Dumbbell_Curl: [
    'Sentado en un banco inclinado, deja colgar los brazos con las mancuernas.',
    'Sube una mancuerna girando la palma hacia arriba, sin mover el codo.',
    'Baja lento y cambia de brazo.',
  ],
  fx_Alternating_Deltoid_Raise: [
    'De pie, con las mancuernas a los lados y los codos un poco doblados.',
    'Súbelas al frente hasta la altura de los hombros y bájalas.',
    'En la siguiente repetición súbelas hacia los lados. Sigue alternando.',
  ],
  'fx_Bent-Arm_Dumbbell_Pullover': [
    'Apoya los hombros atravesados en el banco, con los pies firmes y la mancuerna sobre el pecho.',
    'Con los codos doblados, llévala hacia atrás de la cabeza.',
    'Regresa sobre el pecho sin cambiar el ángulo de los codos.',
  ],
  'fx_Bent_Over_Two-Dumbbell_Row_With_Palms_In': [
    'Inclina el torso con la espalda recta y las mancuernas colgando, con las palmas enfrentadas.',
    'Jala hacia los costados con los codos pegados al cuerpo.',
    'Baja lento.',
  ],
  'fx_Close-Grip_Dumbbell_Press': [
    'Acostado en el banco, sujeta una mancuerna con las dos manos sobre el pecho.',
    'Bájala hacia el pecho con los codos cerca del cuerpo.',
    'Empuja hasta estirar los brazos.',
  ],
  fx_Cross_Body_Hammer_Curl: [
    'De pie, con una mancuerna en cada mano y las palmas hacia el cuerpo.',
    'Sube una mancuerna cruzándola hacia el hombro contrario.',
    'Baja lento y cambia de brazo.',
  ],
  fx_Decline_Dumbbell_Bench_Press: [
    'Sujeta las piernas en el banco declinado y acuéstate con las mancuernas a los lados del pecho.',
    'Empuja hasta estirar los brazos.',
    'Baja lento con los codos a unos 45 grados del cuerpo.',
  ],
  fx_Dumbbell_Alternate_Bicep_Curl: [
    'De pie, con las mancuernas a los lados y las palmas hacia el cuerpo.',
    'Sube una girando la palma hacia arriba, sin mover el codo.',
    'Baja lento y cambia de brazo.',
  ],
  fx_Dumbbell_Bench_Press_with_Neutral_Grip: [
    'Acostado en el banco, sujeta las mancuernas sobre el pecho con las palmas enfrentadas.',
    'Baja con los codos cerca del cuerpo.',
    'Empuja hasta estirar los brazos.',
  ],
  'fx_Dumbbell_One-Arm_Shoulder_Press': [
    'De pie o sentado, lleva una mancuerna a la altura del hombro.',
    'Empuja hasta estirar el brazo sobre la cabeza, sin inclinarte.',
    'Baja lento. Al terminar, cambia de brazo.',
  ],
  'fx_Dumbbell_One-Arm_Triceps_Extension': [
    'De pie o sentado, sube una mancuerna sobre la cabeza con el brazo estirado.',
    'Dobla el codo y bájala detrás de la cabeza, con el brazo cerca de la oreja.',
    'Estira el brazo sin mover el codo. Al terminar, cambia de lado.',
  ],
  'fx_Dumbbell_Seated_One-Leg_Calf_Raise': [
    'Sentado, apoya la punta de un pie en un escalón y la mancuerna sobre ese muslo.',
    'Sube el talón lo más alto que puedas y aguanta un segundo.',
    'Baja lento. Al terminar, cambia de pierna.',
  ],
  fx_Dumbbell_Squat_To_A_Bench: [
    'De pie, de espaldas a un banco o silla firme, con una mancuerna en cada mano.',
    'Baja la cadera hasta tocar el asiento, sin dejarte caer.',
    'Sube empujando el piso con los talones.',
  ],
  fx_Hammer_Grip_Incline_DB_Bench_Press: [
    'En un banco inclinado, lleva las mancuernas a los hombros con las palmas enfrentadas.',
    'Empuja hasta estirar los brazos.',
    'Baja lento con los codos cerca del cuerpo.',
  ],
  fx_Incline_Dumbbell_Curl: [
    'Sentado en un banco inclinado, deja colgar los brazos con las palmas hacia delante.',
    'Sube las mancuernas sin adelantar los codos.',
    'Baja lento hasta estirar los brazos.',
  ],
  fx_Incline_Dumbbell_Flyes: [
    'En un banco inclinado, sube las mancuernas sobre el pecho con las palmas enfrentadas.',
    'Abre los brazos en arco, con los codos un poco doblados.',
    'Cierra apretando el pecho.',
  ],
  fx_Incline_Hammer_Curls: [
    'Sentado en un banco inclinado, deja colgar los brazos con las palmas enfrentadas.',
    'Sube las mancuernas sin girar las muñecas ni adelantar los codos.',
    'Baja lento.',
  ],
  fx_Lying_Rear_Delt_Raise: [
    'Boca abajo en un banco plano, con las mancuernas colgando y las palmas enfrentadas.',
    'Abre los brazos hacia los lados hasta la altura de los hombros.',
    'Baja lento sin despegar el pecho.',
  ],
  'fx_One-Arm_Side_Laterals': [
    'De pie, sujétate de algo firme con una mano y toma la mancuerna con la otra.',
    'Sube el brazo hacia un lado hasta la altura del hombro.',
    'Baja lento. Al terminar, cambia de brazo.',
  ],
  fx_One_Arm_Dumbbell_Bench_Press: [
    'Acostado en el banco, sujeta una mancuerna junto al pecho, con los pies firmes.',
    'Empuja hasta estirar el brazo, sin girar el torso.',
    'Baja lento. Al terminar, cambia de brazo.',
  ],
  fx_One_Arm_Dumbbell_Preacher_Curl: [
    'Apoya la parte de atrás del brazo en el banco predicador, con la mancuerna arriba.',
    'Baja lento hasta casi estirar el brazo.',
    'Sube sin despegar el brazo. Al terminar, cambia de lado.',
  ],
  'fx_Palms-Down_Dumbbell_Wrist_Curl_Over_A_Bench': [
    'De rodillas frente a un banco o silla firme, apoya los antebrazos con las palmas hacia abajo y las muñecas fuera.',
    'Sube las mancuernas moviendo solo las muñecas.',
    'Baja lento. Usa poco peso.',
  ],
  'fx_Palms-Up_Dumbbell_Wrist_Curl_Over_A_Bench': [
    'De rodillas frente a un banco o silla firme, apoya los antebrazos con las palmas hacia arriba y las muñecas fuera.',
    'Sube las mancuernas moviendo solo las muñecas.',
    'Baja lento hasta sentir el estiramiento.',
  ],
  fx_Seated_Dumbbell_Curl: [
    'Sentado con la espalda recta y las mancuernas a los lados.',
    'Súbelas girando las palmas hacia arriba, sin mover los codos.',
    'Baja lento.',
  ],
  fx_Seated_Dumbbell_Press: [
    'Sentado con la espalda apoyada, lleva las mancuernas a los hombros con las palmas hacia delante.',
    'Empuja hasta estirar los brazos sobre la cabeza.',
    'Baja lento sin arquear la espalda.',
  ],
  fx_Seated_Side_Lateral_Raise: [
    'Sentado en la orilla de un banco o silla firme, con las mancuernas a los lados.',
    'Sube los brazos hacia los lados hasta la altura de los hombros, sin balancearte.',
    'Baja lento.',
  ],
  'fx_Standing_Palms-In_Dumbbell_Press': [
    'De pie, lleva las mancuernas a los hombros con las palmas enfrentadas.',
    'Aprieta el abdomen y empuja hasta estirar los brazos.',
    'Baja lento a los hombros.',
  ],
  fx_Zottman_Curl: [
    'De pie, con las mancuernas a los lados, súbelas girando las palmas hacia arriba.',
    'Arriba, gira las palmas hacia abajo.',
    'Baja lento en esa posición y vuelve a girar al llegar abajo.',
  ],
  fx_Cable_Chest_Press: [
    'Siéntate de espaldas a las poleas y toma los agarres a la altura del pecho.',
    'Empuja al frente hasta estirar los brazos.',
    'Regresa lento hasta que los codos queden en ángulo recto.',
  ],
  fx_Cable_Crunch: [
    'De rodillas frente a la polea alta, sujeta la cuerda junto a la cara.',
    'Dobla el torso hacia el piso con el abdomen, sin mover la cadera.',
    'Sube lento.',
  ],
  'fx_Cable_Hammer_Curls_-_Rope_Attachment': [
    'De pie frente a la polea baja, toma la cuerda con las palmas enfrentadas.',
    'Sube las manos hacia los hombros sin mover los codos.',
    'Baja lento.',
  ],
  fx_Cable_Hip_Adduction: [
    'De lado a la polea baja, engancha la tobillera en la pierna más cercana y sujétate del apoyo.',
    'Cruza esa pierna por delante de la otra, con la rodilla casi recta.',
    'Regresa lento. Al terminar, cambia de pierna.',
  ],
  fx_Cable_One_Arm_Tricep_Extension: [
    'De pie frente a la polea alta, toma el agarre con la palma hacia arriba y el codo pegado al cuerpo.',
    'Estira el brazo hacia abajo sin mover el codo.',
    'Sube lento. Al terminar, cambia de brazo.',
  ],
  fx_Cable_Preacher_Curl: [
    'Apoya los brazos en el banco predicador frente a la polea baja y toma la barra.',
    'Sube la barra sin despegar los brazos del banco.',
    'Baja lento hasta casi estirar los codos.',
  ],
  fx_Cable_Rear_Delt_Fly: [
    'Entre dos poleas altas, toma cada agarre con la mano contraria, cruzando los brazos.',
    'Abre los brazos hacia atrás y afuera, casi rectos.',
    'Regresa lento.',
  ],
  fx_Cable_Rope_Overhead_Triceps_Extension: [
    'De espaldas a la polea baja, sube la cuerda sobre la cabeza con los codos cerca de las orejas.',
    'Dobla los codos y baja las manos detrás de la cabeza.',
    'Estira los brazos sin mover los codos.',
  ],
  fx_Standing_Cable_Lift: [
    'De lado a la polea baja, toma el agarre con las dos manos y dobla un poco las rodillas.',
    'Levántate y lleva las manos en diagonal hacia arriba y al otro lado, girando el torso.',
    'Regresa lento. Al terminar, cambia de lado.',
  ],
  fx_Cable_Seated_Lateral_Raise: [
    'Siéntate entre dos poleas bajas y toma cada agarre con la mano contraria, inclinando el torso.',
    'Abre los brazos hacia los lados hasta la altura de los hombros.',
    'Baja lento.',
  ],
  fx_Cable_Shoulder_Press: [
    'De pie entre dos poleas bajas, lleva los agarres a los hombros con las palmas hacia delante.',
    'Empuja hasta estirar los brazos sobre la cabeza, con el abdomen firme.',
    'Baja lento.',
  ],
  'fx_Close-Grip_Front_Lat_Pulldown': [
    'Ajusta los rodillos sobre los muslos y toma la barra con las manos más juntas que los hombros.',
    'Jala hacia la parte alta del pecho, con los codos hacia abajo.',
    'Sube lento hasta estirar los brazos.',
  ],
  fx_External_Rotation_with_Cable: [
    'De lado a la polea, a la altura del codo, toma el agarre con la mano más lejana.',
    'Con el codo pegado al cuerpo en ángulo recto, gira el antebrazo hacia afuera.',
    'Regresa lento. Al terminar, cambia de brazo. Usa poco peso.',
  ],
  fx_Front_Cable_Raise: [
    'De espaldas a la polea baja, toma el agarre con una mano frente al muslo.',
    'Sube el brazo al frente hasta la altura del hombro, sin balancearte.',
    'Baja lento. Al terminar, cambia de brazo.',
  ],
  fx_Kneeling_High_Pulley_Row: [
    'De rodillas frente a la polea alta, toma la cuerda con los brazos estirados.',
    'Jala hacia la parte alta del pecho juntando los omóplatos.',
    'Regresa lento.',
  ],
  fx_Low_Cable_Crossover: [
    'Entre dos poleas bajas, toma los agarres y da un paso al frente, con las palmas hacia delante.',
    'Sube las manos en arco hasta juntarlas a la altura del pecho.',
    'Baja lento con los codos un poco doblados.',
  ],
  'fx_One-Legged_Cable_Kickback': [
    'Frente a la polea baja, engancha la tobillera y sujétate del apoyo.',
    'Lleva la pierna hacia atrás apretando el glúteo, sin arquear la espalda.',
    'Regresa lento. Al terminar, cambia de pierna.',
  ],
  fx_One_Arm_Lat_Pulldown: [
    'Ajusta los rodillos sobre los muslos y toma el agarre con una mano.',
    'Jala llevando el codo hacia el costado.',
    'Sube lento hasta estirar el brazo. Al terminar, cambia de lado.',
  ],
  fx_Pull_Through: [
    'De espaldas a la polea baja, toma la cuerda entre las piernas y da unos pasos al frente.',
    'Lleva la cadera hacia atrás con la espalda recta y las rodillas un poco dobladas.',
    'Empuja la cadera al frente hasta quedar de pie, apretando los glúteos.',
  ],
  fx_Reverse_Grip_Triceps_Pushdown: [
    'Frente a la polea alta, toma la barra con las palmas hacia arriba y los codos pegados al cuerpo.',
    'Estira los brazos hacia abajo sin mover los codos.',
    'Sube lento.',
  ],
  'fx_Seated_One-arm_Cable_Pulley_Rows': [
    'Sentado con los pies en la plataforma y la espalda recta, toma el agarre con una mano.',
    'Jala hacia el costado con el codo pegado al cuerpo, sin girar el torso.',
    'Regresa lento. Al terminar, cambia de brazo.',
  ],
  fx_Standing_Biceps_Cable_Curl: [
    'De pie frente a la polea baja, toma la barra con las palmas hacia arriba.',
    'Súbela hacia los hombros sin mover los codos.',
    'Baja lento.',
  ],
  fx_Standing_Cable_Wood_Chop: [
    'De lado a la polea alta, toma el agarre con las dos manos y los brazos casi rectos.',
    'Jala en diagonal hacia la rodilla contraria, girando torso y cadera.',
    'Regresa lento. Al terminar, cambia de lado.',
  ],
  'fx_Triceps_Pushdown_-_Rope_Attachment': [
    'Frente a la polea alta, toma la cuerda con los codos pegados al cuerpo.',
    'Estira los brazos hacia abajo y separa las puntas de la cuerda al final.',
    'Sube lento sin mover los codos.',
  ],
  fx_Underhand_Cable_Pulldowns: [
    'Ajusta los rodillos sobre los muslos y toma la barra con las palmas hacia ti, al ancho de los hombros.',
    'Jala hacia la parte alta del pecho, con los codos hacia abajo.',
    'Sube lento hasta estirar los brazos.',
  ],
  fx_Ab_Crunch_Machine: [
    'Siéntate con los pies bajo los rodillos y toma los agarres de arriba. Empieza con poco peso.',
    'Acerca el pecho a las rodillas con el abdomen, sin jalar con los brazos.',
    'Regresa lento.',
  ],
  fx_Butterfly: [
    'Siéntate con la espalda apoyada y los agarres a la altura del pecho.',
    'Junta los agarres al frente apretando el pecho.',
    'Abre lento hasta sentir un estiramiento suave.',
  ],
  fx_Calf_Press_On_The_Leg_Press_Machine: [
    'En la prensa, estira las piernas sin bloquear las rodillas y apoya solo las puntas en la orilla.',
    'Empuja con las puntas lo más lejos que puedas.',
    'Regresa lento hasta estirar la pantorrilla. Deja puestos los seguros.',
  ],
  fx_Dip_Machine: [
    'Siéntate firme y toma los agarres con los codos pegados al cuerpo.',
    'Empuja hacia abajo hasta estirar los brazos.',
    'Sube lento hasta el ángulo recto.',
  ],
  fx_Hack_Squat: [
    'Apoya la espalda en el respaldo y los hombros bajo las almohadillas, con los pies al ancho de los hombros.',
    'Quita los seguros y baja hasta que los muslos queden paralelos a la plataforma.',
    'Sube empujando con los talones, sin bloquear las rodillas.',
  ],
  fx_Leverage_Chest_Press: [
    'Ajusta el asiento para que los agarres queden a la mitad del pecho.',
    'Empuja al frente hasta estirar los brazos, sin despegar la espalda.',
    'Regresa lento.',
  ],
  fx_Leverage_High_Row: [
    'Ajusta el asiento para alcanzar los agarres de arriba y pon los rodillos sobre los muslos.',
    'Jala hacia el torso juntando los omóplatos.',
    'Regresa lento hasta estirar los brazos.',
  ],
  fx_Leverage_Incline_Chest_Press: [
    'Ajusta el asiento para que los agarres queden en la parte alta del pecho.',
    'Empuja hacia arriba y al frente hasta estirar los brazos.',
    'Regresa lento.',
  ],
  fx_Leverage_Iso_Row: [
    'Ajusta el asiento para que los agarres queden a la altura del pecho.',
    'Jala hacia el torso juntando los omóplatos, sin echarte hacia atrás.',
    'Regresa lento.',
  ],
  fx_Leverage_Shoulder_Press: [
    'Ajusta el asiento para que los agarres queden a la altura de los hombros.',
    'Empuja hacia arriba hasta estirar los brazos, con la espalda apoyada.',
    'Baja lento.',
  ],
  'fx_Lying_T-Bar_Row': [
    'Apoya el pecho en la almohadilla y toma los agarres con los brazos estirados.',
    'Jala juntando los omóplatos, sin despegar el pecho.',
    'Baja lento.',
  ],
  fx_Machine_Bench_Press: [
    'Siéntate con la espalda apoyada y toma los agarres a la altura del pecho.',
    'Empuja hasta estirar los brazos.',
    'Regresa lento hasta sentir que el pecho se estira.',
  ],
  fx_Machine_Bicep_Curl: [
    'Ajusta el asiento y apoya los brazos en las almohadillas.',
    'Dobla los codos y acerca los agarres a los hombros.',
    'Baja lento hasta casi estirar los brazos.',
  ],
  fx_Machine_Preacher_Curls: [
    'Siéntate con los brazos apoyados en la almohadilla y las palmas hacia arriba.',
    'Sube los agarres sin despegar los brazos.',
    'Baja lento.',
  ],
  fx_Machine_Triceps_Extension: [
    'Ajusta el asiento y apoya los brazos en las almohadillas.',
    'Estira los codos hasta el final.',
    'Regresa lento.',
  ],
  fx_Reverse_Machine_Flyes: [
    'Siéntate con el pecho contra el respaldo y los agarres a la altura de los hombros.',
    'Abre los brazos hacia atrás juntando los omóplatos.',
    'Regresa lento.',
  ],
  fx_Seated_Calf_Raise: [
    'Siéntate con las puntas en la plataforma y la almohadilla sobre los muslos.',
    'Quita el seguro y baja los talones hasta sentir el estiramiento.',
    'Sube lo más alto que puedas y aguanta un segundo.',
  ],
  fx_Seated_Leg_Curl: [
    'Siéntate con la espalda apoyada, el rodillo bajo las pantorrillas y la almohadilla sobre los muslos.',
    'Dobla las rodillas llevando los talones hacia abajo y atrás.',
    'Regresa lento hasta casi estirar las piernas.',
  ],
  'fx_Single-Leg_Leg_Extension': [
    'Siéntate con el rodillo sobre el tobillo y la rodilla alineada con el eje de la máquina.',
    'Estira una pierna hasta arriba y aguanta un segundo.',
    'Baja lento. Al terminar, cambia de pierna.',
  ],
  fx_Smith_Machine_Bench_Press: [
    'Pon el banco bajo la barra para que baje a la mitad del pecho.',
    'Toma la barra más abierta que los hombros, gírala para soltarla y baja con control.',
    'Empuja hasta estirar los brazos y engancha la barra al terminar.',
  ],
  fx_Smith_Machine_Incline_Bench_Press: [
    'Pon un banco inclinado bajo la barra para que baje a la parte alta del pecho.',
    'Gira la barra para soltarla y baja con control.',
    'Empuja hasta estirar los brazos y engancha la barra al terminar.',
  ],
  fx_Standing_Leg_Curl: [
    'De pie en la máquina, pon el rodillo detrás del tobillo y sujétate de los agarres.',
    'Dobla la rodilla y lleva el talón hacia el glúteo.',
    'Baja lento. Al terminar, cambia de pierna.',
  ],
  fx_Thigh_Abductor: [
    'Siéntate con la espalda apoyada y las almohadillas por fuera de las rodillas.',
    'Abre las piernas contra la resistencia, sin mover el torso.',
    'Regresa lento sin dejar caer el peso.',
  ],
  fx_Thigh_Adductor: [
    'Siéntate con la espalda apoyada y las almohadillas por dentro de las rodillas.',
    'Junta las piernas contra la resistencia.',
    'Abre lento hasta sentir un estiramiento suave.',
  ],
};

export function howTo(exerciseId: string): string[] | undefined {
  return HOW_TO[exerciseId];
}
