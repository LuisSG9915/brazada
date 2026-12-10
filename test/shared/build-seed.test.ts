import { it, expect } from 'vitest';
import { buildSeedSql, parseCsv } from '../../scripts/seed-lib';

const HEADER = 'id,name_es,aliases,source,source_ref,kcal,protein_g,carbs_g,fat_g,fiber_g,sodium_mg,potassium_mg,magnesium_mg,calcium_mg,iron_mg,default_portion_g,portion_label';

it('parseCsv respeta comillas y comas internas', () => {
  const rows = parseCsv(`${HEADER}\nf1,"Pan ""bolillo"", blanco",bolillo|telera,usda,123,264,8.9,50,3.3,,,,,,,60,1 pieza`);
  expect(rows[0].name_es).toBe('Pan "bolillo", blanco');
  expect(rows[0].aliases).toBe('bolillo|telera');
  expect(rows[0].fiber_g).toBe('');
});

it('buildSeedSql genera INSERT global verificado con escape y NULL', () => {
  const sql = buildSeedSql(`${HEADER}\nf1,Pan de muerto d'Oaxaca,pan dulce|pan,usda,123,350,7,55,10,,,,,,,90,1 pieza`);
  expect(sql).toContain("INSERT INTO foods");
  expect(sql).toContain("'Pan de muerto d''Oaxaca'");
  expect(sql).toContain("'pan dulce pan'");          // aliases para FTS separados por espacio
  expect(sql).toMatch(/NULL, 'usda', '123'/);         // owner_user_id NULL
  expect(sql).toMatch(/, 1, '2026-12-09T00:00:00Z'\);/); // verified 1 + updated_at fijo
});

it('buildSeedSql rechaza filas sin kcal', () => {
  expect(() => buildSeedSql(`${HEADER}\nf1,Algo,,usda,1,,1,1,1,,,,,,,,`)).toThrow(/kcal/);
});
