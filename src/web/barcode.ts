export type Detector = { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> };

export const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

let override: Detector | null = null;
let cached: Promise<Detector> | null = null;

/** Solo pruebas: fija el detector que devuelve `getDetector` (null para quitarlo). */
export function setDetectorForTests(d: Detector | null) {
  override = d;
  cached = null;
}

type NativeCtor = {
  new (opts: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

async function load(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: NativeCtor }).BarcodeDetector;
  if (Native) {
    const supported = await Native.getSupportedFormats().catch(() => [] as string[]);
    if (supported.includes('ean_13')) return new Native({ formats: [...BARCODE_FORMATS] });
  }
  // iPhone y navegadores sin detector nativo: ZXing en WebAssembly, servido desde la app (nunca CDN).
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
  });
  return new BarcodeDetector({ formats: [...BARCODE_FORMATS] });
}

/** Detector de códigos de producto: nativo si existe, si no el respaldo ZXing cargado al primer uso. */
export function getDetector(): Promise<Detector> {
  if (override) return Promise.resolve(override);
  cached ??= load().catch((e) => {
    cached = null;
    throw e;
  });
  return cached;
}
