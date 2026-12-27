// Uso: npx tsx scripts/validate-vision.ts data/vision-test.csv --cookie "sid=..." [--base https://brazada.lectal.app] [--limit N]
//
// Mide la visión con el banco de comidas pesadas (spec §11, fase 1b): cada fila es una comida
// con su foto y los gramos pesados de cada alimento (`nombre:gramos;nombre:gramos`). Sube cada
// foto a /api/meals/parse en modo foto pura, empareja los alimentos devueltos con los esperados
// y calcula el error de gramos. Criterio de éxito: error medio ≤ 20 %.
//
// Cada foto gasta un uso de la cuota diaria de IA (lleva su propio Idempotency-Key por corrida,
// así que re-correr el script vuelve a cobrar). La sesión se pasa con --cookie o BRAZADA_COOKIE.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type Expected = { name: string; weighed_g: number };
type Row = { meal: string; photo: string; slot: string; items: Expected[] };

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** CSV simple con campos entre comillas dobles (los nombres pueden llevar comas). */
function parseCsv(text: string): Row[] {
  const lines = text.replace(/^/, '').trim().split(/\r?\n/);
  if (!lines[0]?.startsWith('meal,photo,slot,items')) {
    throw new Error('CSV inválido: la primera fila debe ser meal,photo,slot,items');
  }
  return lines
    .slice(1)
    .filter((l) => l.trim())
    .map((line, idx) => {
      const fields: string[] = [];
      let cur = '';
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (quoted && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else quoted = !quoted;
        } else if (ch === ',' && !quoted) {
          fields.push(cur);
          cur = '';
        } else cur += ch;
      }
      fields.push(cur);
      const [meal, photo, slot, itemsRaw] = fields.map((f) => f.trim());
      if (!meal || !photo || !slot || !itemsRaw) throw new Error(`Fila ${idx + 2}: faltan campos`);
      const items = itemsRaw.split(';').map((pair) => {
        const m = /^([^:]+):\s*(\d+(?:[.,]\d+)?)$/.exec(pair.trim());
        if (!m) throw new Error(`Fila ${idx + 2}: alimento mal formado "${pair}" (usa nombre:gramos)`);
        return { name: m[1].trim(), weighed_g: Number(m[2].replace(',', '.')) };
      });
      return { meal, photo, slot, items };
    });
}

function dataUrlFor(path: string): string {
  const ext = path.toLowerCase().split('.').pop();
  const mime =
    ext === 'webp' ? 'image/webp' : ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : null;
  if (!mime) throw new Error(`Foto sin extensión conocida: ${path}`);
  const bytes = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)));
  const b64 = Buffer.from(bytes).toString('base64');
  if (b64.length > 2_000_000) throw new Error(`La foto pesa demasiado (máx ~2 MB base64): ${path}`);
  return `data:${mime};base64,${b64}`;
}

type ReturnedItem = { name_es: string; ai_grams?: number | null; grams?: number };

/** Empareja un alimento esperado con el mejor de los devueltos: identidad primero, contenido después. */
function matchItem(expected: string, returned: ReturnedItem[]): ReturnedItem | null {
  const e = fold(expected);
  const byExact = returned.find((r) => fold(r.name_es) === e);
  if (byExact) return byExact;
  const byContains = returned.find((r) => fold(r.name_es).includes(e) || e.includes(fold(r.name_es)));
  return byContains ?? null;
}

async function main() {
  const args = process.argv.slice(2);
  const csvPath = args.find((a) => !a.startsWith('--'));
  if (!csvPath)
    throw new Error('Falta el CSV: npx tsx scripts/validate-vision.ts data/vision-test.csv --cookie "sid=..."');
  const argOf = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const base = (argOf('base') ?? process.env.BRAZADA_BASE ?? 'https://brazada.lectal.app').replace(/\/$/, '');
  const cookie = argOf('cookie') ?? process.env.BRAZADA_COOKIE;
  if (!cookie) throw new Error('Falta la sesión: --cookie "sid=..." o BRAZADA_COOKIE');
  const limit = Number(argOf('limit') ?? '0') || undefined;

  const rows = parseCsv(readFileSync(fileURLToPath(new URL(`../${csvPath}`, import.meta.url)), 'utf8'));
  const subset = limit ? rows.slice(0, limit) : rows;
  console.log(`${subset.length} comidas pesadas contra ${base}\n`);

  type Result = { meal: string; item: string; weighed: number; estimated: number | null; errPct: number | null };
  const results: Result[] = [];
  for (const row of subset) {
    const image = dataUrlFor(row.photo);
    const res = await fetch(`${base}/api/meals/parse`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ image, slot: row.slot }),
    });
    if (!res.ok) {
      console.log(`✗ ${row.meal}: HTTP ${res.status} ${await res.text().catch(() => '')}`);
      for (const it of row.items)
        results.push({ meal: row.meal, item: it.name, weighed: it.weighed_g, estimated: null, errPct: null });
      continue;
    }
    const body = (await res.json()) as { items?: ReturnedItem[]; error?: string };
    if (body.error) {
      console.log(`✗ ${row.meal}: ${body.error}`);
      for (const it of row.items)
        results.push({ meal: row.meal, item: it.name, weighed: it.weighed_g, estimated: null, errPct: null });
      continue;
    }
    const returned = body.items ?? [];
    console.log(`• ${row.meal}`);
    for (const it of row.items) {
      const m = matchItem(it.name, returned);
      const estimated = m ? (m.ai_grams ?? m.grams ?? null) : null;
      const errPct =
        estimated != null && it.weighed_g > 0 ? (Math.abs(estimated - it.weighed_g) / it.weighed_g) * 100 : null;
      results.push({ meal: row.meal, item: it.name, weighed: it.weighed_g, estimated, errPct });
      if (!m)
        console.log(
          `   ✗ ${it.name}: no encontrado entre ${returned.map((r) => r.name_es).join(', ') || '(sin alimentos)'}`,
        );
      else if (estimated != null && errPct != null)
        console.log(
          `   ${errPct <= 20 ? '✓' : '✗'} ${it.name}: pesado ${it.weighed_g} g · estimado ${Math.round(estimated)} g · error ${errPct.toFixed(1)} %`,
        );
    }
  }

  const ok = results.filter((r) => r.errPct != null);
  const missing = results.length - ok.length;
  if (!ok.length) {
    console.log('\nSin mediciones: revisa la sesión, las fotos y el CSV.');
    process.exitCode = 1;
    return;
  }
  const mean = ok.reduce((s, r) => s + (r.errPct as number), 0) / ok.length;
  const within20 = ok.filter((r) => (r.errPct as number) <= 20).length;
  console.log(
    `\nError medio: ${mean.toFixed(1)} % · dentro del 20 %: ${within20}/${ok.length}` +
      (missing ? ` · sin medir: ${missing}` : ''),
  );
  console.log(
    mean <= 20
      ? 'CUMPLE: error ≤ 20 % (spec §11, fase 1b).'
      : 'NO CUMPLE: revisa el modelo de visión (AI_MODEL) o las fotos.',
  );
  if (mean > 20) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
