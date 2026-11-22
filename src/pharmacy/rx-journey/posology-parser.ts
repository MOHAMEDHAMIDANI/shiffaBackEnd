/**
 * Turns a free-text posology ("3 fois par jour", "matin et soir", "1-0-1",
 * "toutes les 8 h", "si douleur"…) into a reminder schedule (plan step 08 §5).
 * French, English and common Arabic forms. When unsure, `confident` is false
 * and the reminder is flagged for the patient to review.
 */

export type ParsedFrequency = 'ONCE_DAILY' | 'TWICE_DAILY' | 'THREE_TIMES_DAILY' | 'FOUR_TIMES_DAILY' | 'AS_NEEDED' | 'CUSTOM';

export interface ParsedPosology {
  frequency: ParsedFrequency;
  times: string[];
  confident: boolean;
}

const DEFAULT_TIMES: Record<number, string[]> = {
  1: ['08:00'],
  2: ['08:00', '20:00'],
  3: ['08:00', '14:00', '20:00'],
  4: ['08:00', '12:00', '16:00', '20:00'],
};
const FREQ_BY_COUNT: Record<number, ParsedFrequency> = { 1: 'ONCE_DAILY', 2: 'TWICE_DAILY', 3: 'THREE_TIMES_DAILY', 4: 'FOUR_TIMES_DAILY' };
const MOMENTS: Array<[RegExp, string]> = [
  [/\b(matin|morning|reveil|صباح)/, '08:00'],
  [/\b(midi|noon|lunch|dejeuner|ظهر)/, '12:00'],
  [/\b(gouter|apres midi|afternoon|عصر)/, '16:00'],
  [/\b(soir|evening|diner|dinner|مساء)/, '20:00'],
  [/\b(coucher|bedtime|nuit|night|نوم|ليل)/, '22:00'],
];

const WORD_COUNTS: Array<[RegExp, number]> = [
  [/\b(une fois|once)\b|مرة واحدة/, 1],
  [/\b(deux fois|twice|two times)\b|مرتين/, 2],
  [/\b(trois fois|three times)\b|ثلاث مرات/, 3],
  [/\b(quatre fois|four times)\b|أربع مرات/, 4],
];
const DAILY = /(par jour|daily|a day|\/ ?j\b|يوميا)/;

function byCount(n: number, confident = true): ParsedPosology {
  if (n >= 1 && n <= 4) return { frequency: FREQ_BY_COUNT[n]!, times: DEFAULT_TIMES[n]!, confident };
  if (n > 4 && n <= 8) {
    const step = Math.floor(16 / (n - 1));
    const times = Array.from({ length: n }, (_, i) => `${String(6 + i * step).padStart(2, '0')}:00`);
    return { frequency: 'CUSTOM', times, confident };
  }
  return { frequency: 'ONCE_DAILY', times: DEFAULT_TIMES[1]!, confident: false };
}

function normalize(v: string): string {
  return v
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function parsePosology(input: string | null | undefined): ParsedPosology {
  const raw = normalize(String(input ?? ''));
  if (!raw) return { ...byCount(1), confident: false };

  // As needed
  if (/(si besoin|au besoin|en cas de|si douleur|si fievre|as needed|\bprn\b|when needed|عند الحاجة)/.test(raw)) {
    return { frequency: 'AS_NEEDED', times: [], confident: true };
  }

  // "1-0-1", "1/0/1", "1-1-1-1" (morning-noon-evening[-bedtime])
  const grid = /\b([0-4](?:[.,]5)?)\s*[-/]\s*([0-4](?:[.,]5)?)\s*[-/]\s*([0-4](?:[.,]5)?)(?:\s*[-/]\s*([0-4](?:[.,]5)?))?\b/.exec(raw);
  if (grid) {
    const slots = grid[4] !== undefined ? ['08:00', '12:00', '20:00', '22:00'] : ['08:00', '12:00', '20:00'];
    const times = slots.filter((_, i) => Number(String(grid[i + 1]).replace(',', '.')) > 0);
    if (times.length) {
      if (times.length === 3 && !grid[4]) return { frequency: 'THREE_TIMES_DAILY', times: DEFAULT_TIMES[3]!, confident: true };
      return { frequency: FREQ_BY_COUNT[times.length] && sameAsDefault(times) ? FREQ_BY_COUNT[times.length]! : 'CUSTOM', times, confident: true };
    }
  }

  // "toutes les 8 heures", "every 6 h", "/8h"
  const every = /(?:toutes? les|every|chaque|كل)\s*(\d{1,2})\s*(?:h|heures?|hours?|hrs?|ساعات?)|\/\s*(\d{1,2})\s*h\b/.exec(raw);
  if (every) {
    const hours = Number(every[1] ?? every[2]);
    if (hours >= 2 && hours <= 24 && 24 % hours === 0) {
      const n = 24 / hours;
      if (n <= 4) return byCount(n);
      const times = Array.from({ length: n }, (_, i) => `${String((6 + i * hours) % 24).padStart(2, '0')}:00`).sort();
      return { frequency: 'CUSTOM', times, confident: true };
    }
  }

  // "3 fois par jour", "2x/j", "3 times a day", "deux fois", "3 prises"
  const counted = /(\d)\s*(?:x|fois|times|prises?|مرات)\b|(\d)\s*x\s*\/?\s*j/.exec(raw);
  if (counted) return byCount(Number(counted[1] ?? counted[2]));
  for (const [re, n] of WORD_COUNTS) if (re.test(raw)) return byCount(n);
  // "1 comprimé par jour"
  if (/^1\s/.test(raw) && DAILY.test(raw)) return byCount(1);

  // Moments of the day: "matin et soir", "au coucher"
  const found = [...new Set(MOMENTS.filter(([re]) => re.test(raw)).map(([, t]) => t))].sort();
  if (found.length) {
    return { frequency: FREQ_BY_COUNT[found.length] && sameAsDefault(found) ? FREQ_BY_COUNT[found.length]! : 'CUSTOM', times: found, confident: true };
  }

  if (DAILY.test(raw)) return byCount(1, false);
  return { ...byCount(1), confident: false };
}

function sameAsDefault(times: string[]): boolean {
  const d = DEFAULT_TIMES[times.length];
  return !!d && d.every((t, i) => t === times[i]);
}

/** Days of treatment from the item: durationDays, else a "qsp" text ("qsp 10 jours", "1 mois"). */
export function treatmentDays(durationDays: number | null | undefined, qsp: string | null | undefined): number | null {
  if (durationDays && durationDays > 0) return durationDays;
  const raw = normalize(String(qsp ?? ''));
  const m = /(\d{1,3})\s*(j|jours?|days?|d|semaines?|weeks?|sem|mois|months?)\b/.exec(raw);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2]!;
  if (/^(semaine|week|sem)/.test(unit)) return n * 7;
  if (/^(mois|month)/.test(unit)) return n * 30;
  return n;
}
