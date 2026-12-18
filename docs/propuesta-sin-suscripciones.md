# Brazada sin suscripciones: OtterLife, Huawei Health y próximas mejoras

Fecha: 2026-12-17. Estado: propuesta para decidir, sin código nuevo.

## 1. Resumen

Brazada ya cubre la mayor parte de lo que ofrecen OtterLife y Huawei Health+:
nutrición con foto/voz/código de barras, entrenos de natación y gimnasio, sueño con
etapas, VFC/FC en reposo, carga y recuperación, planes sugeridos, revisión semanal,
rachas, insignias, mascota, exportación y borrado de cuenta. Las pruebas pasan
(142 archivos, 1399 pruebas).

Lo que todavía se paga y no está resuelto del todo es:

1. **El puente automático de datos del reloj.** Si "Huawei Connect" es *Health Sync*,
   ese es el único servicio que Brazada necesita hoy para recibir sueño, VFC,
   entrenos y pasos sin capturas.
2. **La capa de juego y hábito de OtterLife:** ánimo, "energía"/estrés visible,
   niveles y accesorios de la mascota, widget de inicio y recordatorios.
3. **Contenido guiado de Huawei Health+:** clases, planes, sonidos para dormir y
   meditación. Los planes y la nutrición ya los cubre Brazada mejor; el contenido
   de audio/video es lo único que no tiene equivalente.

Recomendación: cancelar OtterLife y Huawei Health+ ya. Para el puente del reloj,
elegir entre construir el puente propio con Huawei Health Kit o quedarse con una
licencia de pago único de Health Sync mientras se construye.

## 2. Qué es cada servicio (para no confundirlos)

| Servicio | Qué es | Costo | Qué aporta a Brazada |
|---|---|---|---|
| **Huawei Health** | App gratuita que empareja el Watch GT4 y guarda los datos crudos (sueño, FC, VFC, estrés, natación, pasos). | Gratis | Es la fuente de los datos. No se cancela. |
| **Huawei Health+** | Suscripción premium dentro de Huawei Health: masterclasses, planes personalizados, sonidos para dormir, meditación y análisis nutricional. | ~$119 MXN/mes o $1,099 MXN/año en México | Casi nada exclusivo: nutrición, planes y recuperación ya están en Brazada. |
| **Health Sync** (appyhapps) | App de terceros que lee Huawei Health por Health Kit (nube) y escribe en Health Connect. | Prueba de 1 semana; licencia de pago único o suscripción de 6 meses | Es el puente que hoy usa Brazada para sincronizar automáticamente. |
| **Google Health Connect** | Hub gratuito de salud de Android. Brazada lo lee con `@capgo/capacitor-health`. | Gratis | No se cancela; es el destino del puente. |
| **OtterLife** | App gamificada de salud con nutria mascota. Lee Apple Health, Health Connect o Huawei Health (nube). | Suscripción mensual/anual | Ánimo, estrés/VFC, ciclo, agua, planes, widget, mascota con niveles y accesorios. |

Nota: "Huawei Connect" no es el nombre de una suscripción de consumo. En este
documento se cubren las dos cosas que puede significar: **Huawei Health+** y
**Health Sync**.

## 3. OtterLife: qué hace bien y qué ya tenemos

OtterLife vende hábito con juego: la nutria sube de nivel y desbloquea accesorios
al cumplir metas diarias; muestra sueño, ejercicio, estrés (VFC), ánimo, agua,
ciclo menstrual, pasos, déficit calórico y "Body Energy" (MET); tiene widget de
inicio, app para Apple Watch y algunos Huawei Fit, y planes de entrenamiento.
En Android con Huawei lee la nube de Huawei directamente, no Health Connect.

| Función de OtterLife | Brazada hoy | Veredicto |
|---|---|---|
| Comida, agua, déficit calórico | Foto, voz, texto, código de barras, recetas, calibración de porciones, catálogo mexicano | **Brazada es superior.** No integrar nada. |
| Sueño y etapas | Hipnograma, puntuación, tendencias día/semana/mes/año, FC y VFC | **Brazada es superior.** |
| Entrenos y planes | Natación con SWOLF/ritmo, gimnasio con RIR, plantillas, reproductor guiado, sugerencia según carga | **Brazada es superior** salvo planes multi-semana. |
| Estrés / VFC / "Body Energy" | VFC y FC en reposo se ingieren y alimentan `readiness`, pero no hay una tarjeta diaria de "energía" ni comparación con la base de 30 días | **Integrar:** puntaje explicable de energía/estrés. |
| Ánimo | Check-in rápido con sueño, energía y dolor; sin emoción ni nota | **Integrar:** ánimo de un toque + correlaciones. |
| Mascota con niveles y accesorios | Mascota SVG con 7 estados, racha, insignias, travesías; sin niveles ni colección | **Integrar:** progresión propia sin monedas ni tienda. |
| Widget de inicio | PWA con atajos `?quick=water` y `?quick=voice`; sin widget Android | **Integrar:** widget Android. |
| Recordatorios | Push de comidas, cierre de día y revisión semanal | **Optimizar:** añadir descanso/sueño. |
| Ciclo menstrual | No existe | **No hacer** salvo que se use; es opcional y de bajo valor para el usuario actual. |
| App de reloj | No existe | **No hacer:** alto costo, poco retorno; el reloj ya alimenta los datos. |
| "IA de salud" | Hallazgos con prueba estadística (Welch/Hedges), revisión dominical, cierre de día | **Brazada es más rigurosa.** No copiar métricas mágicas. |

## 4. Huawei Health+ y el puente del reloj

Huawei Health+ incluye clases magistrales, planes de entrenamiento, música para
dormir, meditación y análisis nutricional. Brazada ya tiene planes adaptativos
(`suggest_workout`, plantillas, reproductor), análisis nutricional con catálogo
mexicano y recuperación basada en carga/sueño. Cancelar Health+ no quita datos:
los datos crudos siguen en Huawei Health gratis.

Lo que sí se pierde al cancelar Health+ es contenido de audio/video. Se puede
reemplazar con poco esfuerzo por una pantalla de respiración/relajación con
temporizador y vibración (4-7-8 o caja), más un recordatorio de "bajar
revoluciones" antes de dormir. No hace falta licenciar audio.

El puente sí es el punto crítico:

- **Hoy:** Huawei Health → Health Sync → Health Connect → Brazada.
- **Si se cancela Health Sync sin reemplazo:** se pierde la sincronización
  automática; quedan las capturas de pantalla con IA (ya funcionan para sueño y
  entreno) y el registro manual.
- **Opción A, cero desarrollo:** comprar la licencia de pago único de Health Sync
  si hoy se paga la suscripción de 6 meses. Deja de ser gasto recurrente, pero
  sigue siendo un pago y una dependencia externa.
- **Opción B, puente propio (recomendada a medio plazo):** integrar Huawei Health
  Kit en la app Android que ya existe (Capacitor). La app pide autorización una
  vez, lee sueño, FC, VFC, estrés, pasos y entrenos, y los manda al endpoint
  existente `POST /api/integrations/health-sync`. No hay que tocar el modelo de
  datos: el endpoint ya acepta sueño, FC en reposo, VFC, pasos, peso y entrenos.
  Requiere cuenta de desarrollador Huawei, registrar la app en AGC, configurar
  firma y solicitar permisos de Health Kit; los permisos restringidos tardan más
  en aprobarse. Es la única forma de dejar de pagar el puente sin perder
  automatización.
- **Opción C, Health Kit por REST desde el Worker:** OAuth de Huawei y lectura
  periódica por cron. Más limpio para multiusuario, pero más trabajo y más riesgo
  de aprobación que la opción B para uso personal.
- **Descartado:** Strava como puente. Solo trae entrenos (no sueño) y su política
  actual prohíbe combinar los datos con IA y otros datos (ver
  `docs/ola-3b-strava-passkeys.md`).

Además, hoy Health Connect solo lee sueño, FC en reposo, VFC, FC durante entrenos,
entrenos, peso y pasos (`src/web/health-connect.ts`). No lee estrés, SpO2 ni
calorías activas. Si se construye el puente propio, conviene decidir qué datos
más valen la pena: el estrés de Huawei y la FC fuera de entrenos solo si cambian
alguna decisión de Brazada.

## 5. Qué integrar (impacto alto, esfuerzo bajo o medio)

1. **Energía/estrés del día con datos que ya llegan.** Calcular una señal
   explicable con VFC y FC en reposo contra la base personal de 30 días (ya existe
   `personalRange`), cruzada con sueño y carga. Mostrarla en Hoy como estado de la
   mascota y en la tarjeta "Siguiente paso". No guardar bpm crudo en el servidor
   (coherente con `concepts_brief.md`). Etiquetar como bienestar, no diagnóstico.
2. **Ánimo de un toque.** Un selector de emoción + nota opcional en el check-in
   rápido. Añadir ánimo como dimensión de `Hallazgos` y de la revisión semanal.
   Es lo que OtterLife hace bien y a Brazada le falta.
3. **Progresión de la mascota.** Niveles y accesorios SVG propios (gorro de
   natación, goggles, toalla, medalla) ganados con constancia y metas, sin monedas
   ni tienda (respeta la decisión de §7b). Reutilizar racha, insignias y travesías.
4. **Widget Android.** kcal/proteína/agua/racha y botón de +250 ml usando el
   atajo que ya existe (`/?quick=water`). Es retención diaria sin abrir la app.
5. **Diagnóstico de sincronización.** Tarjeta "Datos del reloj" con última
   sincronización, qué llegó y qué falta, y botón de reintento. Hoy no se puede
   saber si faltan lecturas (hallazgo del `concepts_brief.md`).
6. **Planes multi-semana.** Bloques de 4 semanas de natación (técnica/ritmo CSS) y
   fuerza (RIR/progresión) que se ajustan a la disposición del día. Reutiliza
   `suggest_workout`, plantillas y reproductor; reemplaza las masterclasses.
7. **Respiración y descanso.** Temporizador guiado (caja/4-7-8) con vibración y
   recordatorio de cierre del día. Reemplaza meditación/sonidos de Health+ sin
   audio licenciado.

## 6. Qué optimizar

1. **Sincronización en segundo plano.** Hoy Health Connect solo sincroniza al
   abrir la app y si pasaron ≥6 h. En Android se puede usar WorkManager para
   sincronizar aunque la app no se abra; reduce huecos y depende menos del puente.
2. **Costo y latencia de IA.** Cachear resultados de comidas repetidas y evitar
   reenviar imagen en aclaraciones cuando no hace falta; revisar `ai_runs` para
   ver gasto real. La cola offline y la cuota diaria ya existen.
3. **Límites conocidos de platillos.** Quedan decisiones abiertas del plan de
   corrección: el umbral 0.7 se calibró con una sola foto; una aclaración con
   cantidad puede afectar a toda la lista; si cambia el alimento, los gramos
   corregidos después no enseñan porciones; y aún no hay historial de correcciones
   para sugerir. No es urgente, pero conviene cerrarlo con las siguientes 20
   comidas con foto.
4. **Ingeniería.** Añadir CI que corra `npm test` y `vite build`; script de
   `typecheck`; mover los informes y capturas de la raíz a `docs/reportes/` y
   `docs/capturas/`; ignorar `*.apk` y `.DS_Store`. Hoy hay ~20 MB de APK y
   archivos sueltos sin versionar.
5. **Privacidad clínica.** Revisar que alergias, condiciones y medicamentos no se
   envíen a la IA si no son necesarios para la tarea; documentar retención y
   consentimiento del puente Health Kit. Exportación y borrado ya están.
6. **Pantallas grandes.** `NuevaComida.tsx` (1088 líneas) y los reproductores
   (~1000 líneas) son candidatos a dividir, como ya se hizo con Hoy.

## 7. Qué innovar (donde ninguno de los dos gana)

1. **Energía con explicación y acción.** OtterLife da un número; Huawei da otro.
   Brazada puede decir "hoy tu VFC está 12 % abajo de tu base y dormiste 5.8 h;
   cambiamos fuerza por técnica suave" y enlazarlo con la comida y la carga. Ese
   cierre entre datos y decisión es el diferencial.
2. **Ciclo completo de entrenamiento.** Sugerir → ejecutar con reproductor →
   fusionar con el entreno del reloj → revisar el domingo → recalibrar TDEE y
   plan. Ya existen las piezas; falta hacerlo visible como un solo flujo.
3. **Nutrición mexicana que aprende.** Catálogo propio, corrección de platillos,
   porciones que se calibran y hallazgos con significancia estadística. Ninguna
   de las dos apps pagadas compite en comida casera mexicana.
4. **Datos abiertos y portabilidad.** Exportación CSV/JSON, token de ingesta y
   borrado real. Es un argumento de confianza frente a apps que encierran datos.
5. **Compartir con alguien de confianza (opcional).** Un resumen semanal
   compartible o vista de solo lectura para pareja/coach. OtterLife ya movió esa
   ficha; en Brazada encaja mejor como exportación que como red social.

## 8. Plan sugerido

| Fase | Trabajo | Termina cuando |
|---|---|---|
| 0. Ahorro inmediato | Cancelar OtterLife y Huawei Health+; exportar historial si se quiere conservar. Decidir qué es "Huawei Connect". Si es Health Sync y se paga suscripción, pasar a licencia única o mantener hasta tener puente propio. | Dejan de salir cargos recurrentes sin perder datos. |
| 1. Hábito y datos | Energía/estrés diario, ánimo de un toque, diagnóstico de sync, progresión de mascota, widget Android. | Hoy muestra energía y ánimo, y se ve si el reloj dejó huecos. |
| 2. Contenido y planes | Planes multi-semana, respiración/descanso, sync en segundo plano. | Un plan de 4 semanas se sigue desde la app sin contenido externo. |
| 3. Puente propio | Spike de Health Kit en Android (AGC, firma, permisos, plugin Capacitor) y envío al ingest existente. | Una sincronización completa sin Health Sync. Si no se aprueba, quedan capturas + licencia única. |
| Continuo | Cerrar límites de platillos, CI, higiene del repo. | `npm test` y build en cada push; raíz limpia. |

## 9. Decisiones pendientes

1. ¿"Huawei Connect" es Health Sync (puente), Huawei Health+ (contenido) o ambos?
2. ¿Qué es lo que más se usa de OtterLife: mascota, estrés/VFC, ánimo, widget,
   racha o planes?
3. ¿La sincronización automática del reloj es imprescindible? Si sí, ¿se invierte
   en el puente Health Kit o se acepta una licencia única de Health Sync?
4. ¿Se usa ciclo menstrual, meditación o planes guiados? Si no, se descartan.
5. ¿Brazada sigue siendo personal o se abrirá a más usuarios? Cambia el orden de
   Health Kit (revisión de Huawei) y de compartir.

## 10. Fuentes

- OtterLife sitio oficial y FAQ: https://otterlife.app/ , https://docs.otterlife.app/en/faq
- OtterLife en App Store México: https://apps.apple.com/mx/app/otterlife-salud-con-ai/id6475028592
- OtterLife en Google Play: https://play.google.com/store/apps/details?id=com.ruguoapp.otterlife
- Huawei Health México: https://consumer.huawei.com/mx/mobileservices/health/
- Precio Health+ México (prensa): https://edomexaldia.com/que-es-huawei-health-todo-lo-que-debes-saber-sobre-la-nueva-plataforma-para-entrenar-y-meditar-potenciada-con-ia/
- Health Sync (precio, licencia y Huawei Health): https://healthsync.app/about/ , https://healthsync.app/f-a-q/
- Health Kit REST de Huawei: https://developer.huawei.com/consumer/en/doc/HMSCore-Guides-V5/use-restful-api-0000001050071697-V5
- Política de Strava y decisión previa: `docs/ola-3b-strava-passkeys.md`
