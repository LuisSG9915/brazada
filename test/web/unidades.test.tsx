// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import {
  cmToFtIn,
  fmtLength,
  fmtVolume,
  fmtWeight,
  ftInToCm,
  lbToKg,
  kgToLb,
  weightIn,
  weightOut,
} from '../../src/shared/units';
import { getUnits, inputToKgText, kgTextToInput, setUnits } from '../../src/web/units';
import { HeightField, WeightField } from '../../src/web/components/UnitFields';
import { ThemeCard } from '../../src/web/components/ThemeCard';

beforeEach(() => localStorage.clear());

describe('conversiones', () => {
  it('kg ↔ lb y formatos', () => {
    expect(kgToLb(70)).toBeCloseTo(154.32, 1);
    expect(lbToKg(154.32)).toBeCloseTo(70, 1);
    expect(fmtWeight(70, 'metric')).toBe('70 kg');
    expect(fmtWeight(70, 'imperial')).toBe('154.3 lb');
    expect(fmtLength(80, 'imperial')).toBe('31.5 in');
    expect(fmtVolume(250, 'metric')).toBe('250 ml');
    expect(fmtVolume(250, 'imperial')).toBe('8.5 fl oz');
  });
  it('ida y vuelta de lo mostrado no cambia (45 lb sigue siendo 45 lb)', () => {
    for (const lb of [45, 135, 225, 12.5, 154.3]) expect(weightOut(weightIn(lb, 'imperial'), 'imperial')).toBe(lb);
  });
  it('estatura: 175 cm ≈ 5 ft 9 in y 5 ft 9 in ≈ 175.3 cm; 12 in pasa a un pie', () => {
    expect(cmToFtIn(175)).toEqual({ ft: 5, in: 9 });
    expect(ftInToCm(5, 9)).toBe(175.3);
    expect(cmToFtIn(182.9)).toEqual({ ft: 6, in: 0 });
  });
  it('pesas guardadas en kg se muestran y se vuelven a leer en la unidad elegida', () => {
    expect(kgTextToInput('20.41', 'metric')).toBe('20.41');
    expect(kgTextToInput('20.41', 'imperial')).toBe('45');
    expect(inputToKgText('45', 'imperial')).toBe('20.41');
    expect(kgTextToInput('', 'imperial')).toBe('');
    expect(inputToKgText('abc', 'imperial')).toBe('abc');
  });
});

describe('preferencia', () => {
  it('por defecto métrica; imperial se guarda y métrica la borra', () => {
    expect(getUnits()).toBe('metric');
    setUnits('imperial');
    expect(getUnits()).toBe('imperial');
    setUnits('metric');
    expect(localStorage.getItem('brazada.units')).toBeNull();
  });
});

function Harness({ kg0 = '' }: { kg0?: string }) {
  const [kg, setKg] = useState(kg0);
  return (
    <>
      <WeightField id="w" value={kg} onValue={setKg} />
      <output data-testid="kg">{kg}</output>
    </>
  );
}
function HHarness() {
  const [cm, setCm] = useState('');
  return (
    <>
      <HeightField id="h" value={cm} onValue={setCm} />
      <output data-testid="cm">{cm}</output>
    </>
  );
}

describe('campos con unidades', () => {
  it('métrico: peso y estatura como siempre', () => {
    render(<Harness />);
    fireEvent.input(screen.getByLabelText('Peso (kg)'), { target: { value: '70' } });
    expect(screen.getByTestId('kg').textContent).toBe('70');
  });
  it('imperial: se escribe en libras y el valor de fuera queda en kg', () => {
    setUnits('imperial');
    render(<Harness />);
    fireEvent.input(screen.getByLabelText('Peso (lb)'), { target: { value: '154.3' } });
    expect(Number(screen.getByTestId('kg').textContent)).toBeCloseTo(69.99, 1);
    expect((screen.getByLabelText('Peso (lb)') as HTMLInputElement).value).toBe('154.3');
  });
  it('imperial: un valor inicial en kg se ve en libras', () => {
    setUnits('imperial');
    render(<Harness kg0="70" />);
    expect((screen.getByLabelText('Peso (lb)') as HTMLInputElement).value).toBe('154.3');
  });
  it('imperial: pies y pulgadas dan cm', () => {
    setUnits('imperial');
    render(<HHarness />);
    fireEvent.input(screen.getByLabelText('Pies'), { target: { value: '5' } });
    fireEvent.input(screen.getByLabelText('Pulgadas'), { target: { value: '9' } });
    expect(screen.getByTestId('cm').textContent).toBe('175.3');
  });
});

describe('ThemeCard unidades', () => {
  it('elegir imperiales se guarda', () => {
    render(<ThemeCard />);
    fireEvent.click(screen.getByRole('button', { name: /Imperiales/ }));
    expect(getUnits()).toBe('imperial');
    expect(screen.getByRole('button', { name: /Imperiales/ }).getAttribute('aria-pressed')).toBe('true');
  });
});

import { mToSwim, swimToM, swimUnit } from '../../src/web/units';
describe('natación en yardas', () => {
  it('métrico: sin cambios', () => {
    expect(swimUnit()).toBe('m');
    expect(swimToM(100)).toBe(100);
    expect(mToSwim(914)).toBe(914);
  });
  it('imperial: yardas ↔ metros reales', () => {
    setUnits('imperial');
    expect(swimUnit()).toBe('yd');
    expect(swimToM(100)).toBe(91);
    expect(swimToM(1000)).toBe(914);
    expect(mToSwim(914)).toBe(1000);
    expect(mToSwim(swimToM(1650))).toBe(1650);
  });
});
