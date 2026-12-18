# Fase 4: reemplazar HUAWEI Health+ y OtterLife (roadmap)

> Fecha: 2026-12-17. Estado: propuesta para aprobación.
> Contexto: el usuario dejará de pagar las dos suscripciones. Brazada debe absorber
> el valor que dan, sin copiar contenido con derechos de autor.
> Investigación de respaldo: `docs/especificacion.md` §7b y §8.

## Qué offeren los dos servicios y quién lo cubre

| Función | Origen | Brazada |
|---|---|---|
| Sync automático de sueño, FC, HRV, entrenos del reloj | Huawei Health / OtterLife | ✅ lectura nativa de Health Connect |
| Capturas de cualquier reloj como respaldo | — | ✅ `read_screenshot` |
| Rachas e insignias | OtterLife | ✅ `src/shared/progress.ts` |
| Anillos y "siguiente paso" | ambos | ✅ pantalla Hoy |
| Revisión semanal e insights | Health+ / OtterLife | ✅ Revisión, Hallazgos, tendencias de sueño |
| TDEE adaptativo, readiness (Hooper/ACWR) | Health+ | ✅ `src/shared/readiness.ts`, `src/worker/tdee` |
| Sesiones guiadas | Health+ | ✅ ReproductorRutina / ReproductorPiscina |
| IA que interpreta tus datos ("Salud con AI", insights) | ambos | ❌ incremento 2 |
| Planes multi-semana (Stay Fit, master-class) | Health+ | ❌ incremento 3 |
| Mascota que reacciona a datos + niveles/outfits | OtterLife | 🟡 Braza existe (`src/web/mascot-name.ts`), sin reaccionar → incremento 4 |
| Ánimo diario (mood log) | OtterLife | 🟡 el check-in trae Hooper; falta el ánimo (dentro del incremento 4) |
| Música para dormir / meditación | Health+ | ❌ fuera: el reloj ya trae lo básico gratis |

**No se copia:** clases en video (contenido con derechos), app de reloj (el GT4 se queda
con Huawei Health gratis), amigos/competencias (el esquema ya es multiusuario, fase futura)
y ciclo menstrual (solo si aplica).

## 0. Cancelar sin perder datos (antes de escribir código)

1. Verificar que el sync de Health Connect ya trajo el historial: Perfil → Health Connect →
   "Sincronizar ahora" (pide historial completo al conectar, `requestHistoryAccess: true`).
2. OtterLife no guarda datos de salud en la nube; comidas y ánimo cifrados en sus servidores:
   pedir borrado si se desea. Cancelar la suscripción.
3. Cancelar HUAWEI Health+. Se conserva: Huawei Health gratis + puente Health Sync →
   Health Connect → Brazada (todo gratuito) y captura de pantallas.
4. El GT4 conserva todas sus funciones gratuitas; el reloj sigue emparejado a Huawei Health.

## 1. Tarjeta "estado del día" (ganancia rápida)

- **Reemplaza:** Body Energy (MET) y el insight de HRV de OtterLife.
- **Qué hace:** tarjeta en Hoy que traduce HRV contra el baseline propio de 30 días,
  FC en reposo y sueño en una frase y una carita. Determinística; la frase puede pulirse
  con Workers AI sin cambiar los números.
- **Alcance:** cálculo en el worker (los datos ya se sincronizan: `hrv_ms`, `resting_hr`,
  sueño) + componente en Hoy. Sin cambios de esquema.
- **Salida:** estado coherente con los datos, visible en modo normal y en modo detalle.

## 2. Coach IA sobre los propios datos

- **Reemplaza:** "Salud con AI" de OtterLife y los insights de Health+.
- **Qué hace:** chat para preguntar por sueño, carga, nutrición y recuperación
  ("¿por qué nadé tan mal ayer?", "¿cómo voy de proteína?", "¿puedo entrenar fuerte hoy?").
  Los números salen siempre de D1 (determinísticos); Workers AI solo narra y explica.
- **Alcance:** endpoint `POST /api/coach` + pantalla de chat + constructor de contexto
  (últimos 7–28 días: comidas, entrenos, sueño, peso, TDEE, readiness). Respeta `ai_runs`
  (cuota diaria) y el principio §1.1 de la spec.
- **Salida:** respuestas citan datos reales, no inventan cifras, y la cuota se aplica.

## 3. Plan semanal personalizado

- **Reemplaza:** Stay Fit y las master-class de Health+.
- **Qué hace:** genera la semana de sesiones (natación + gimnasio) desde la biblioteca de
  plantillas + readiness + objetivo, la ajusta a mitad de semana y la reporta el domingo.
- **Alcance:** extiende `suggest_workout` (`src/worker/suggestions`,
  `src/shared/workout-templates.ts`) a varias semanas; la validación de constraints ya existe (§5.2).
- **Salida:** semana válida (cero constraints violadas) que se adapta a Hooper/ACWR y al hombro.

## 4. Braza reactiva + niveles

- **Reemplaza:** la nutria de OtterLife (sin copiar su arte: poses SVG propias, §7b).
- **Qué hace:** el estado de Braza sigue los datos del día (sueño, Hooper, ACWR, racha);
  XP por registrar (comida, entreno, check-in); niveles; outfits como recompensa de
  insignias. Sin monedas ni tienda; perder la racha no se castiga (§7b).
  Incluye el toque de ánimo/energía en el check-in (mood log).
- **Alcance:** migración (XP, outfits desbloqueados, ánimo), cálculo de estado desde datos
  existentes, 3–4 poses SVG propias.
- **Salida:** la mascota refleja el día real; el XP acumula; el ánimo alimenta Hooper.

## 5. Deuda técnica y pendientes (transversal)

- Cerrar la rama actual (`fix/aclaracion-de-platillos`): verificar y cerrar los hallazgos
  mayores restantes de la revisión (cantidades por alimento en la aclaración, frase de la
  pregunta compartida por texto exacto en dos archivos, negaciones en la nota).
- Dividir `src/web/screens/Hoy.tsx` (~470 líneas) en DayRing/NextStepCard/Mascot/StreakBadge (§7b).
- Validar la visión con el conjunto de 20 comidas pesadas, error ≤ 20 % (§11).
- Nombre definitivo de la app (§11).
- Mover los reportes de revisión de la raíz a `docs/` y marcar como ejecutados los planes ya implementados.

## Orden propuesto

1 → 2 → 3 → 4, con 5 en paralelo. El incremento 1 y el 2 comparten el cálculo de
"condición del día"; el 4 solo necesita esquema y datos ya sincronizados.