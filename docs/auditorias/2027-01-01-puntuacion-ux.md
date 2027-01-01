# Puntuación de diseño y uso de Tali Fitness (1 de enero de 2027)

Evaluación heurística hecha por tres evaluadores de IA (Opus) con enfoques distintos. No es una prueba con usuarios.

| Dimensión | Persona nueva | Uso diario | Dirección de diseño | Promedio |
|---|---|---|---|---|
| Diseño visual | 7.6 | 7.4 | 7.0 | **7.3** |
| UI/UX | 6.3 | 6.3 | 6.3 | **6.3** |
| Facilidad de uso | 5.8 | 6.5 | 6.5 | **6.3** |
| Practicidad | 7.0 | 6.8 | 7.0 | **6.9** |
| Consistencia | 6.4 | 6.2 | 5.8 | **6.1** |
| Global | 6.5 | 6.6 | 6.5 | **6.5** |

Escala: 5 funciona con fricción clara, 7 competente, 9 al nivel de las mejores apps.

## Evidencia

- Capturas de la web local (412 px, cuenta de prueba con cuatro semanas de datos, tema oscuro y parte en claro).
- Siete capturas de la app en un Samsung Galaxy Z Flip5, solo navegando.
- El menú Registrar solo se vio en el teléfono, porque la captura local falló.
- Los toques por tarea se reconstruyeron con capturas y código, sin recorrer los flujos completos.
- Sin probar: funciones con IA, Health Connect, notificaciones y los pasos 2 a 4 del alta.

## Arreglos que más subirían la nota

1. **Barra inferior desbordada en Progreso, en el teléfono.** «Progreso» sale cortado. No se reproduce con la cuenta de prueba a 412 px; la causa no está confirmada.
2. **Agregar un alimento desde Buscar no da señal.** El alimento y «Guardar» quedan debajo de la lista.
3. **Revisión semanal y gráficas que confunden.** Dice «Vas muy bien» con 1470 kcal diarias frente a una meta de 2489, porque el consejo no mira las calorías (`src/shared/weekly-review.ts:108-118`). El promedio incluye el día en curso, con una sola comida. «Llegaste a tu proteína 6 días» cuenta desde el 90 % de la meta (`src/shared/weekly-review.ts:6`) sin decirlo, y «Tu historial» dibuja un eje de −120 minutos.
4. **Hoy es larga y repite datos** (calorías, proteína, entreno, sueño y medicinas).
5. **Un mismo control cambia de aspecto y de color** entre pantallas (selección, desplegables; calorías y proteína cambian de color entre Hoy y Progreso).

## Otros hallazgos

- El menú Registrar no tiene panel de fondo.
- «Ciclo menstrual» aparece en Descubre con un perfil de hombre.
- Hay jerga sin explicación donde aparece (FC reposo, 1RM, «base y descarga»).
- Sueño y Respiración no están en Descubre ni en la barra.
- Los anillos vacíos de Hoy parecen completos.

## Bien resuelto

El check-in, la identidad visual (Tali, paisaje, tipografía) y el buscador con porciones mexicanas.

## Nota sobre el estado del código

Durante la evaluación aparecieron cambios sin confirmar en `NuevaComida.tsx`, `styles.css` y su prueba (aviso al agregar y etiqueta que parte línea). Esta evaluación no los hizo ni los probó; probablemente vienen de otra sesión activa en el mismo repositorio. Parecen atender los arreglos 1 y 2, y las capturas son anteriores.

## Seguimiento

El arreglo 3 se corrigió después de la evaluación (sin desplegar). Las notas de arriba son anteriores.
