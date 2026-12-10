import { localDate } from '../shared/dates';

export const DEFAULT_TZ = 'America/Mexico_City';
export const todayLocal = (tz = DEFAULT_TZ) => localDate(new Date().toISOString(), tz);
