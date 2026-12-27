// Uso: npx tsx scripts/build-mx-usda.ts > migrations/0024_mx_usda.sql
// Requiere data/usda/fndds-json/surveyDownload.json (ignorado por git).
import { readFileSync } from 'node:fs';
import { buildMxUsdaSql, type SurveyFood } from './mx-usda-lib';

const survey = JSON.parse(
  readFileSync(new URL('../data/usda/fndds-json/surveyDownload.json', import.meta.url), 'utf8'),
);
process.stdout.write(
  buildMxUsdaSql(
    readFileSync(new URL('../data/mx-usda-map.csv', import.meta.url), 'utf8'),
    survey.SurveyFoods as SurveyFood[],
  ),
);
