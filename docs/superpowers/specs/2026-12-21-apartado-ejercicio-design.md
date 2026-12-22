# Apartado Ejercicio organizado por deporte

Fecha: 2026-12-21. Estado: aprobado en conversación («Sí, Para ti primero»).

## Intención

La pestaña «Rutina» solo muestra la sugerencia del día; las sesiones, los ejercicios y los entrenos pasados no se pueden explorar. Se organiza como el apartado Ejercicio de Huawei Health: primero el deporte y, dentro, todo lo suyo.

## Metas

- Pestañas: **Para ti** (primera), Alberca, Pesas, Cardio, Movilidad. «Para ti» es la sugerencia de siempre, sin cambios.
- Alberca y Pesas: resumen del mes, Empezar y sesiones; Alberca se filtra por objetivo. Pesas agrega ejercicios por músculo, equipo y buscador.
- Cardio: caminata, carrera, bici y futbol (registro manual) y ejercicios de cardio con ficha.
- Movilidad: sesiones de hombro y core, y ejercicios suaves del catálogo.
- Ficha de sesión (duración 30/45/60, Empezar o registrar) y ficha de ejercicio (fotos, pasos, registrar).
- Historial por mes con filtro por deporte.

## No metas

- Sin GPS, sin servidor ni migraciones nuevas, sin cambios al cálculo de la sugerencia.
- El menú + sigue siendo el lugar para registrar.

## Restricciones

- Todo sale de Dexie: funciona sin conexión.
- Una sesión elegida a mano respeta dolor, fatiga y equipo. La no disponible se ve apagada y dice por qué.
- La protección de hombro «mañana nadas» es una preferencia de la sugerencia automática: no bloquea lo elegido a mano.
- Accesibilidad: objetivos ≥44 px, foco visible, claro y oscuro.
- Las direcciones actuales (`/entreno/sugerido`, widget, plan) siguen funcionando. Al abrir desde Plan no hay pestañas.

## Enfoques

1. **Envolver la pantalla actual con pestañas en la misma dirección, `?ver=pesas` (elegido).** No rompe enlaces y deja intacta la sugerencia.
2. Pantalla nueva `/ejercicio` con enlace a Rutina: un toque más para la sugerencia y dos lugares para lo mismo.
3. Todo dentro de Descubre: ahí se esconde, y Descubre no repite lo de otras pestañas.

## Decisiones del constructor

- «Empezar» abre una sesión disponible que rota cada día.
- El músculo de un ejercicio es el primero de su lista (el principal).
- En el catálogo no hay estiramientos; Movilidad usa los ejercicios de calentamiento, hombro y core que existen.
