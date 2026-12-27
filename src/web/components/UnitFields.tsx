import { useEffect, useState } from 'preact/hooks';
import { cmToFtIn, ftInToCm, kgToLb, lbToKg } from '../../shared/units';
import { getUnits } from '../units';

type Common = { id: string; value: string; onValue: (v: string) => void };

/**
 * Peso: el valor que entra y sale siempre son kg (texto). En imperial se escribe en libras y se convierte.
 * Un texto de libras a medias ("15") no se pisa mientras se escribe: solo se actualiza si el valor de fuera cambió.
 */
export function WeightField({
  id,
  value,
  onValue,
  label = 'Peso',
  suffix = '',
  min = 30,
  max = 250,
}: Common & { label?: string; suffix?: string; min?: number; max?: number }) {
  const imp = getUnits() === 'imperial';
  const [text, setText] = useState(() => (imp && value ? String(Math.round(kgToLb(Number(value)) * 10) / 10) : value));
  useEffect(() => {
    if (!imp) {
      setText(value);
      return;
    }
    const kg = Number(value);
    const current = Number(text);
    if (!value) {
      if (text !== '') setText('');
      return;
    }
    if (!Number.isFinite(current) || Math.abs(lbToKg(current) - kg) > 0.02)
      setText(String(Math.round(kgToLb(kg) * 10) / 10));
  }, [value]);
  return (
    <>
      <label for={id}>
        {label} ({imp ? 'lb' : 'kg'}
        {suffix})
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step="any"
        min={imp ? Math.round(kgToLb(min)) : min}
        max={imp ? Math.round(kgToLb(max)) : max}
        value={text}
        onInput={(e) => {
          const t = (e.target as HTMLInputElement).value;
          setText(t);
          const n = Number(t);
          onValue(!imp || t === '' || !Number.isFinite(n) ? t : String(Math.round(lbToKg(n) * 100) / 100));
        }}
      />
    </>
  );
}

/** Estatura: entra y sale en cm (texto). En imperial se capturan pies y pulgadas. */
export function HeightField({ id, value, onValue }: Common) {
  const imp = getUnits() === 'imperial';
  const init = imp && value ? cmToFtIn(Number(value)) : null;
  const [ft, setFt] = useState(init ? String(init.ft) : '');
  const [inch, setInch] = useState(init ? String(init.in) : '');
  useEffect(() => {
    if (!imp) return;
    if (!value) {
      setFt('');
      setInch('');
      return;
    }
    const cur = ft === '' && inch === '' ? NaN : ftInToCm(Number(ft || 0), Number(inch || 0));
    if (!Number.isFinite(cur) || Math.abs(cur - Number(value)) > 1.3) {
      const c = cmToFtIn(Number(value));
      setFt(String(c.ft));
      setInch(String(c.in));
    }
  }, [value]);
  if (!imp) {
    return (
      <>
        <label for={id}>Estatura (cm)</label>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min="120"
          max="230"
          value={value}
          onInput={(e) => onValue((e.target as HTMLInputElement).value)}
        />
      </>
    );
  }
  const push = (f: string, i: string) =>
    onValue(f === '' && i === '' ? '' : String(ftInToCm(Number(f || 0), Number(i || 0))));
  return (
    <>
      <label for={`${id}-ft`}>Estatura (pies y pulgadas)</label>
      <div class="grid2">
        <input
          id={`${id}-ft`}
          aria-label="Pies"
          type="number"
          inputMode="numeric"
          min="3"
          max="7"
          placeholder="ft"
          value={ft}
          onInput={(e) => {
            const v = (e.target as HTMLInputElement).value;
            setFt(v);
            push(v, inch);
          }}
        />
        <input
          id={`${id}-in`}
          aria-label="Pulgadas"
          type="number"
          inputMode="numeric"
          min="0"
          max="11"
          placeholder="in"
          value={inch}
          onInput={(e) => {
            const v = (e.target as HTMLInputElement).value;
            setInch(v);
            push(ft, v);
          }}
        />
      </div>
    </>
  );
}
