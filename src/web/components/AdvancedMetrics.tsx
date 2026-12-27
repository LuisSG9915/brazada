import { useEffect, useRef, useState } from 'preact/hooks';
import { Jargon } from './Jargon';
import { apiJson } from '../api';
import { localDb } from '../db/local';
import { fmtMmSs } from '../../shared/css';
import { ZONE_LABELS, parseZones } from '../../shared/workout-metrics';
import { formatShortDateEs } from '../../shared/dates';

const CSS_CACHE_KEY = 'benchmarks:css';

type CssLatest = { local_date: string; css_pace_100_s: number } | null;

/**
 * Métricas avanzadas (VO₂ máximo, CSS, zonas de FC y VFC/FC en reposo) sin obligar a
 * activar el modo detalle: el usuario las abre cuando las pide. El CSS se cachea para
 * verlas sin red; VO₂, zonas y VFC salen de la base local (datos del reloj ya sincronizados).
 */
export function AdvancedMetrics() {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [css, setCss] = useState<CssLatest>(null);
  const [vo2, setVo2] = useState<{ value: number; date: string } | null>(null);
  const [zones, setZones] = useState<{ zones: number[]; date: string } | null>(null);
  const [vfc, setVfc] = useState<{ hrv: number | null; rhr: number | null; date: string | null }>({
    hrv: null,
    rhr: null,
    date: null,
  });
  const loadedRef = useRef(false);

  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    void (async () => {
      // CSS: primero la red (y se cachea); sin señal, lo último cacheado.
      try {
        const r = await apiJson<{ latest: CssLatest }>('/api/benchmarks/css');
        setCss(r.latest ?? null);
        await localDb.meta.put({ key: CSS_CACHE_KEY, value: r.latest ?? null }).catch(() => undefined);
      } catch {
        const cached = (await localDb.meta.get(CSS_CACHE_KEY))?.value as CssLatest | undefined;
        setCss(cached ?? null);
      }
      // VO₂ máximo y zonas: del entreno del reloj más reciente con cada dato.
      const workouts = await localDb.table('workout').toArray();
      const chrono = [...workouts]
        .filter((w) => !w.deleted_at)
        .sort((a, b) => String(b.local_date).localeCompare(String(a.local_date)));
      const v = chrono.find((w) => w.vo2max != null);
      if (v) setVo2({ value: Number(v.vo2max), date: String(v.local_date) });
      const z = chrono.map((w) => ({ w, zones: parseZones(w.hr_zones as string | null) })).find((x) => x.zones != null);
      if (z) setZones({ zones: z.zones!, date: String(z.w.local_date) });
      // VFC y FC en reposo: del wellness más reciente con cada valor.
      const wellness = await localDb.table('wellness').toArray();
      const wChrono = [...wellness]
        .filter((w) => !w.deleted_at)
        .sort((a, b) => String(b.local_date).localeCompare(String(a.local_date)));
      const h = wChrono.find((w) => w.hrv_ms != null);
      const r = wChrono.find((w) => w.resting_hr != null);
      setVfc({
        hrv: h?.hrv_ms != null ? Number(h.hrv_ms) : null,
        rhr: r?.resting_hr != null ? Number(r.resting_hr) : null,
        date: (h?.local_date ?? r?.local_date ?? null) as string | null,
      });
    })()
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [open]);

  return (
    <details class="card adv-metrics" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Métricas avanzadas (VO₂, CSS, zonas y VFC)</summary>
      {open &&
        (!loaded ? (
          <p class="muted" role="status">
            Cargando…
          </p>
        ) : (
          <div class="adv-grid">
            <div>
              <h3>
                Velocidad crítica (<Jargon term="CSS" />)
              </h3>
              {css ? (
                <p>
                  <span class="num">{fmtMmSs(css.css_pace_100_s)}</span> /100 m · {formatShortDateEs(css.local_date)}
                </p>
              ) : (
                <p class="muted">Todavía no hiciste la prueba CSS.</p>
              )}
              <p>
                <a href="/prueba-css">Hacer la prueba o ver tu evolución →</a>
              </p>
            </div>
            <div>
              <h3>VO₂ máximo</h3>
              {vo2 ? (
                <p>
                  <span class="num">{vo2.value.toFixed(1)}</span> ml/kg/min · {formatShortDateEs(vo2.date)}
                </p>
              ) : (
                <p class="muted">Tu reloj aún no ha reportado VO₂ máximo.</p>
              )}
            </div>
            <div>
              <h3>Zonas de frecuencia cardíaca</h3>
              {zones ? (
                <ul class="adv-zones">
                  {zones.zones.map((z, i) =>
                    z > 0 ? (
                      <li key={i}>
                        {ZONE_LABELS[i]}: <span class="num">{Math.round(z)}</span> min
                      </li>
                    ) : null,
                  )}
                  <li class="muted">Entreno del {formatShortDateEs(zones.date)}</li>
                </ul>
              ) : (
                <p class="muted">No hay un entreno con zonas registradas.</p>
              )}
            </div>
            <div>
              <h3>
                <Jargon term="VFC" /> / <Jargon term="FC en reposo" />
              </h3>
              {vfc.hrv != null || vfc.rhr != null ? (
                <p>
                  {vfc.hrv != null ? (
                    <>
                      VFC <span class="num">{Math.round(vfc.hrv)}</span> ms
                    </>
                  ) : null}
                  {vfc.hrv != null && vfc.rhr != null ? <> · </> : null}
                  {vfc.rhr != null ? (
                    <>
                      FC en reposo <span class="num">{vfc.rhr}</span> lpm
                    </>
                  ) : null}
                  {vfc.date ? <span class="muted"> · {formatShortDateEs(vfc.date)}</span> : null}
                </p>
              ) : (
                <p class="muted">Aún no hay VFC ni FC en reposo registradas.</p>
              )}
            </div>
          </div>
        ))}
    </details>
  );
}
