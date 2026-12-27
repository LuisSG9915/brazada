import { useEffect, useState } from 'preact/hooks';
import { useDialogFocus } from '../a11y';
import { useBackHandler } from '../back';
import { SEARCH_MS, type HeartRateLink, type HrSensor } from '../heart-rate';
import { IconHeart } from './Icons';

const nameOf = (s: HrSensor | null) => s?.name || 'Sensor sin nombre';

/** Pulso en la rutina: conecta la primera vez y después muestra los latidos. */
export function HeartRatePill({ hr }: { hr: HeartRateLink }) {
  const [open, setOpen] = useState(false);
  if (!hr.available) return null;
  const text =
    hr.bpm != null
      ? `${hr.bpm} lpm`
      : !hr.sensor
        ? 'Conectar pulso'
        : hr.state === 'connecting'
          ? 'Buscando sensor…'
          : hr.state === 'connected'
            ? 'Esperando pulso…'
            : 'Sin pulso';
  return (
    <>
      <button
        type="button"
        class={hr.bpm != null ? 'chip hr-pill on-air num' : 'chip hr-pill'}
        aria-haspopup="dialog"
        aria-label={hr.bpm != null ? `Pulso: ${hr.bpm} latidos por minuto` : text}
        onClick={() => setOpen(true)}
      >
        <IconHeart size={16} />
        <span>{text}</span>
      </button>
      {open && <HeartRateDialog hr={hr} onClose={() => setOpen(false)} />}
    </>
  );
}

function HeartRateDialog({ hr, onClose: close }: { hr: HeartRateLink; onClose: () => void }) {
  const live = hr.sensor != null && (hr.state === 'connected' || hr.state === 'connecting');
  const [choosing, setChoosing] = useState(!live);
  const onClose = () => {
    if (choosing) void hr.resume();
    close();
  };
  const ref = useDialogFocus(true, onClose);
  useBackHandler(true, onClose);
  /** Cuántas búsquedas van; null cuando la última ya terminó. */
  const [round, setRound] = useState<number | null>(0);
  useEffect(() => {
    if (!choosing || round == null) return;
    void hr.search();
    const t = setTimeout(() => setRound(null), SEARCH_MS);
    return () => clearTimeout(t);
  }, [choosing, round]);
  const search = () => {
    setChoosing(true);
    setRound((r) => (r ?? 0) + 1);
  };

  return (
    <div class="modal-backdrop" onClick={onClose}>
      <div
        ref={ref}
        class="vestidor swap"
        role="dialog"
        aria-modal="true"
        aria-label="Pulso en vivo"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="section-head">
          <h2>Pulso en vivo</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" onClick={onClose}>
            ×
          </button>
        </div>
        {!choosing ? (
          <>
            <p role="status">
              {hr.state === 'connected' ? 'Conectado a' : hr.state === 'connecting' ? 'Buscando' : 'No encontré'}{' '}
              <strong>{nameOf(hr.sensor)}</strong>.
            </p>
            <button type="button" class="btn full" onClick={search}>
              Buscar otro sensor
            </button>
            <button
              type="button"
              class="link"
              onClick={() => {
                void hr.forget();
                close();
              }}
            >
              Olvidar este sensor
            </button>
          </>
        ) : hr.state === 'off' ? (
          <>
            <p role="status">Enciende el Bluetooth y permite a Tali Fitness ver dispositivos cercanos.</p>
            <button type="button" class="btn primary full" onClick={search}>
              Reintentar
            </button>
          </>
        ) : (
          <>
            <p class="muted" role="status">
              {hr.found.length ? 'Elige el tuyo:' : round != null ? 'Buscando cerca…' : 'No apareció ninguno.'}
            </p>
            <ul class="swap-list">
              {hr.found.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    class="player-next"
                    onClick={() => {
                      setChoosing(false);
                      void hr.pick(s);
                    }}
                  >
                    <strong>{nameOf(s)}</strong>
                  </button>
                </li>
              ))}
            </ul>
            <p class="muted">
              Ponte la banda o activa en el reloj la transmisión de pulso («Transmisión de FC» o «HR broadcast»). No
              todos los relojes la tienen.
            </p>
            <button type="button" class="btn full" onClick={search}>
              Buscar de nuevo
            </button>
          </>
        )}
      </div>
    </div>
  );
}
