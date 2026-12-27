# Inventario de equipo en casa

Fecha: 2026-12-27. Estado: por aprobar. Primero de tres proyectos; los otros dos son descanso (respiración, vibración y
vista previa) y voz de movimiento.

## Por qué

Luis entrena en casa con pocas mancuernas y sin banco. Hoy la app le sugiere press de banca con solo marcar «mancuernas» y
le pide pesos que no tiene. Quiere rutinas que pueda hacer tal cual y saber qué le conviene comprar.

## Objetivos

- En casa solo se sugieren ejercicios que se pueden hacer con lo que hay.
- Los pesos sugeridos existen en el inventario.
- La app recomienda pesos y equipo por comprar, y explica por qué.
- Queda claro que se anota el peso de una mancuerna, no la suma.

**No incluye:** precios, tiendas ni enlaces; inventario del gimnasio; descanso ni voz.

**Sería un fracaso si:** hay que llenar un formulario largo para entrenar, la app insiste en comprar, o una rutina se queda
corta sin explicación.

## Enfoques

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Inventario completo (elegido por Luis)** | Filtra, ajusta pesos y recomienda compras propias | Se capturan los pesos una vez; es el cambio más grande |
| B. Aprender de lo registrado | Casi nada que capturar | Tarda, no distingue una mancuerna de un par |
| C. Filtrar y dar una lista fija | Rápido | Sigue pidiendo pesos que no hay |

## Lo que se ve

Pantalla «Mi equipo», con entrada desde Ejercicio y desde Perfil, Entrenamiento:

```
Mi equipo en casa
Mancuernas   5 kg ×2   8 kg ×2   12 kg ×1   [+ Peso]
             [ ] También tengo ajustables
Banco        [No]  [Plano]  [Inclinable]
Otros        ligas · anclaje para puerta · kettlebell · pelota grande ·
             balón medicinal · tapete · rueda · cajón o escalón firme · cuerda

Qué te conviene comprar
1. Par de 10 kg: el de 8 ya te quedó chico en 3 ejercicios
   [Ya lo tengo]  [No me interesa]
2. Banco inclinable: agrega press, aperturas y remo apoyado
```

- «+ Peso» pide el peso, en la unidad de la persona, y si tiene una o dos.
- Se pueden tener fijas y ajustables a la vez; los pesos disponibles son la suma de ambas. Las ajustables piden mínimo, máximo, salto y si son una o dos. Las kettlebells se capturan igual que las mancuernas fijas.
- El anclaje solo aparece si hay ligas.
- La bienvenida no crece: conserva sus opciones actuales. Después, Ejercicio muestra una vez «Dinos qué pesos tienes».

## Reglas

### 1. Qué ejercicios salen

Cada ejercicio conserva su equipo principal y suma lo que necesita además:

| Necesita | Ejercicios |
|---|---|
| Banco plano | Press de pecho, a un brazo y con agarre neutro; press cerrado; aperturas; press francés; los dos pullover; pájaros acostado; patada de nado; rodillas al pecho y elevación de piernas en banco |
| Banco inclinable | Press, aperturas y curls inclinados; remo con pecho apoyado; las dos aperturas invertidas |
| Cajón o escalón firme | Salto al cajón; las dos subidas a escalón; pantorrilla sentado a una pierna |
| Rueda | Rueda abdominal |
| Cuerda | Salto con cuerda, también en la sesión combinada |
| Anclaje | Rotación interna, aperturas posteriores, cruce de pecho y aducción con liga. La rotación externa no: se hace sujetando la liga con las dos manos, y sus pasos lo dirán |
| Pelota grande | Crunch, curl femoral, rodillas al pecho y puente |
| Balón medicinal | Pase de pecho, azote y giro |
| No se sugiere en casa | Press declinado, curl predicador, curl nórdico y extensión de espalda que pide a alguien sujetando |

- Un banco inclinable también sirve como plano.
- Los que se pueden hacer con una silla o mueble firme no piden banco: remo con mancuerna, búlgara, sentadilla al banco, press,
  curl, laterales, pájaros y rodillas al pecho sentado, curls de muñeca, fondos y lagartijas inclinadas o con pies elevados. Sus instrucciones dirán
  «banco o silla firme» cuando sea seguro.
- El puente con liga no pide anclaje: la liga se sujeta con las manos.
- Los ejercicios con dos mancuernas o kettlebells piden un par del mismo peso. Los de una sola aceptan cualquiera.
- Cada ejercicio declara cuántas piezas se sostienen, junto a lo que necesita. No se deduce de los kilos movidos: los curls
  alternos sostienen dos y mueven una por repetición, y varios ejercicios no tienen peso de referencia.
- La regla vale para la sugerencia automática, la de IA, la que se arma sin conexión, «Cambiar», las alternativas de la ficha, el
  calentamiento de hombro y el cardio de la sesión combinada. El servidor y el teléfono usan la misma función.
- En la lista de ejercicios no se oculta nada: dice «Te falta: banco». Se agrega el filtro «Con lo que tengo».
- **Si faltan ejercicios:** el hueco se llena con otro permitido del mismo grupo muscular, aunque sea sin peso o con liga. Si aun así
  quedan menos de 3, se agregan de otros grupos. Si no se puede, sale más corta y dice por qué: «Sin banco quedan pocas opciones de
  pecho». Vale para las tres vías: IA, automática y sin conexión.
- **Ejercicios creados por la persona:** no se les pide nada nuevo. Usan su equipo principal, cuentan una pieza, dicen «kg» y no
  avisan que falte equipo.
- Una rutina propia tampoco se recorta: avisa qué falta y ofrece «Cambiar».
- El botón actual para decir que falta equipo nombra lo que falta («No tengo banco») y quita eso, no todas las mancuernas.
- Las sesiones de gimnasio no revisan estas necesidades ni el inventario.

**Qué cuenta como «en casa»:** la actividad de la sesión.

- Sugerida: la que ya trae.
- Repetida: la del entreno original.
- Rutina propia o ejercicio suelto: casa si la persona solo entrena en casa. Si marcó casa y gimnasio, pregunta al empezar
  «¿Casa o gimnasio?» y recuerda la última respuesta.
- Sesiones listas para empezar: si la persona marcó casa y gimnasio, un selector «Casa / Gimnasio» arriba de la lista la rehace con
  el equipo de ese lugar. Usa la misma última respuesta.
- Registro a mano: el tipo elegido.
- El reproductor, con sus botones − y +, usa la actividad de la rutina que tiene abierta.

### 2. Qué pesos se sugieren

Se aplica solo en casa y solo a mancuernas y kettlebells. Si no hay pesos capturados, se conserva el salto actual de 2 kg.

- **Primer peso:** el más pesado disponible que no pase de la estimación. Si todos pasan, se usa el más ligero solo si permite al
  menos 6 repeticiones con la reserva pedida; si no, se elige otro ejercicio. Esto se decide al elegir los ejercicios, no al poner
  los pesos: para entonces la rutina ya está armada.
- **Subir, salto normal:** al siguiente peso disponible, cuando la fórmula actual calcule el mínimo del rango. Mientras, suben
  las repeticiones, como hoy.
- **Subir, salto grande:** si para eso harían falta más de 25, las repeticiones suben hasta 30 y se cambia en cuanto se calculen
  al menos 6 con el peso nuevo. La meta con ese peso empieza en lo calculado y vuelve a subir. Mientras la persona cumpla esa meta,
  no se considera demasiado pesado aunque esté debajo del rango. Ejemplos, con reserva de 2: de 5 a 8 kg se pasa cerca de 30; de 8
  a 12, cerca de 25.
- **Tope:** si ni con 30 se calculan 6, o no hay un peso mayor, se mantiene y la nota dice «Este peso ya te quedó chico». De 8 a 15
  o de 12 a 20 kg no se salta: ahí toca comprar uno intermedio. Los ejercicios de cuidado conservan su tope de repeticiones y no
  usan el salto grande.
- **Bajar o descargar:** al siguiente más ligero disponible. Si no hay, se conserva el peso y bajan series o repeticiones.
- **Peso anterior que no está en casa**, por ejemplo del gimnasio: se toma el disponible igual o menor.
- **Botones − y + del reproductor:** recorren los pesos disponibles y se detienen en los extremos. Escribir otro peso sigue
  permitido.
- La aproximación usa pesos disponibles y omite los que se repitan.

### 3. Qué comprar

Hasta 3 recomendaciones, en este orden:

1. **Completar un par**, si una mancuerna suelta deja fuera ejercicios que ya tocan.
2. **El siguiente peso**, si uno o más ejercicios llegaron a su tope. Se elige el que destraba más ejercicios y permite el mínimo
   de repeticiones, entre pesos comunes: en kg 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20 y 25; en libras, múltiplos de 5.
3. **Equipo**, según los ejercicios que agrega a los músculos con menos opciones en casa.

- Siempre recomienda pesos sueltos para ir comprando. Si propone tres, agrega una línea: «Unas ajustables cubrirían los tres».
- Sin historial, usa el peso inicial estimado y propone hasta tres pesos: para músculos chicos, medianos y piernas. Lo dice como
  «estimado». Sin peso corporal ni historial, solo recomienda equipo e invita a completar el peso.
- Con dolor o en semana de descarga no recomienda más peso.
- «Ya lo tengo» lo agrega al inventario. «No me interesa» lo oculta 90 días en ese teléfono.
- Solo aparece en «Mi equipo». No hay notificaciones de compra.

### 4. Dos mancuernas

- Se anota el peso de **una**. El campo dice «kg cada una» o «lb cada una», con la ayuda «Si son distintas, anota la más ligera».
- Aplica al reproductor, el registro a mano, la corrección y el detalle del entreno. Los de una sola pieza siguen diciendo «kg».
- Lo guardado no cambia: historial, marcas y progresión ya usan el peso por mancuerna, y los kilos movidos ya cuentan las dos.
- El press cubano y los dos curls de muñeca se cuentan por dos; hoy cuentan una. Los kilos movidos que ya se mostraron no se guardan,
  así que no hay nada que migrar.

## Datos

- El detalle vive en `equipment.casa_detalle`, dentro del JSON que ya guarda `training_profiles`. No necesita migración ni APK.

```ts
type HomeGear = {
  bench: 'no' | 'plano' | 'inclinable';
  extras: ('anclaje' | 'pelota_grande' | 'balon' | 'rueda' | 'cajon' | 'cuerda')[];
  dumbbells: Weights;
  kettlebells: Weights;
};
type Weights = {
  fixed: { kg: number; count: 1 | 2 }[];
  adjustable: { min_kg: number; max_kg: number; step_kg: number; count: 1 | 2 } | null;
};
```

- `equipment.casa` sigue diciendo si hay mancuernas, kettlebell, ligas, pelota y tapete. `pelota` queda marcada si hay pelota
  grande o balón medicinal.
- Si `casa_detalle` falta, no se asume banco, rueda, cajón, cuerda ni anclaje. `pelota` cuenta como ambas. Ejercicio pide
  completar el equipo con una tarjeta que se puede cerrar.
- Una versión anterior de la app guarda el perfil sin `casa_detalle`: el servidor conserva el que ya tenía.
- Límites: hasta 30 pesos por tipo, de 0.5 a 100 kg, sin repetidos; en ajustables, mínimo menor que máximo y salto mayor que 0.
- Sin conexión se usa la última copia del perfil. Guardar pide conexión, como hoy; si falla, lo capturado no se pierde de la pantalla.
- Cambiar el equipo rehace la rutina sugerida sin aceptar. Si ya se aceptó, avisa qué ejercicio no se puede hacer.

## Dónde se toca

- Reglas compartidas: `src/shared/training-profile.ts`, `workout-templates.ts` (`isExerciseAllowed`), `starting-weight.ts`,
  `progression.ts` (`weightGrid`), `gym-progression.ts`, `exercise-swap.ts` y `combined-session.ts`.
- Servidor: `src/worker/training/routes.ts` y `src/worker/suggestions/suggest.ts`.
- Pantallas: `SugerenciaEntreno`, `ReproductorRutina`, `NuevoEntreno`, `EditarEntreno`, `FichaEjercicio`, `Ejercicio`, `Perfil`
  y la nueva «Mi equipo».
- Las necesidades, los pesos disponibles y las compras van en módulos compartidos propios, sin red ni pantalla.

## Cómo se comprueba

- Una prueba recorre todos los ejercicios de casa: si sus pasos mencionan banco, cajón, rueda, cuerda, anclaje o pelota, deben
  tener su necesidad declarada o estar en la lista de «sirve una silla».
- Con mancuernas y sin banco: ninguna vía de sugerencia ofrece un ejercicio de banco.
- Con 5, 8 y 15 kg: nunca se sugiere otro peso; de 5 a 8 sí se llega cumpliendo cada sesión, no se regresa a 5 de inmediato, y no se
  salta de 8 a 15.
- Sin banco y con pocas opciones, la rutina se completa o dice por qué quedó corta.
- Con una sola de 12 kg: no aparece en ejercicios de dos mancuernas y sí en los de una.
- El servidor y el teléfono dan el mismo resultado con el mismo inventario.
- Un guardado de una versión anterior no borra el inventario.
- El gimnasio, los perfiles sin pesos y los entrenos en libras conservan su resultado actual.

## Decisiones que no pidió Luis

Son propuestas de quien escribe este documento, para confirmar al revisarlo:

- La silla o mueble firme se da por disponible; el cajón o escalón no.
- Se agregan anclaje para ligas y la separación entre pelota grande y balón medicinal: tienen el mismo problema que el banco.
- Las rutinas propias avisan y no se recortan.
- Los umbrales de 6, 25 y 30 repeticiones, los 90 días y las 3 recomendaciones son criterio propio, no una tabla validada.

- Los ejercicios creados por la persona no declaran equipo adicional ni número de mancuernas.

## Pendiente de Luis

Si hasta ahora anotó el peso de una mancuerna o la suma de las dos. Este diseño supone una. Si fue la suma, sus registros anteriores
de ejercicios con dos mancuernas necesitan corregirse antes de usarlos para sugerir pesos o compras.

## A criterio de quien lo construya

Nombres internos, acomodo visual dentro del estilo actual y textos exactos, siempre que respeten estas reglas.
