/** Small builders shared by the record-type definition files. */
import type { L3, SelectOption } from './types';

export const L = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
export const opt = (value: string, fr: string, en: string, ar: string): SelectOption => ({ value, label: L(fr, en, ar) });

export const round = (v: number, decimals = 0) => {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
};

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const SECTION_NOTES = L('Conclusion', 'Conclusion', 'الخلاصة');

export const YES_NO = [opt('YES', 'Oui', 'Yes', 'نعم'), opt('NO', 'Non', 'No', 'لا')];

export const NORMAL_ABNORMAL = [
  opt('NORMAL', 'Normal', 'Normal', 'طبيعي'),
  opt('ABNORMAL', 'Anormal', 'Abnormal', 'غير طبيعي'),
  opt('NOT_DONE', 'Non fait', 'Not done', 'لم يُجرَ'),
];

/** Free-text conclusion and plan, at the end of most records. */
export const conclusionFields = (section = 'notes') => [
  { key: 'conclusion', section, type: 'text' as const, multiline: true, maxLength: 2000, label: L('Conclusion', 'Conclusion', 'الخلاصة') },
  { key: 'plan', section, type: 'text' as const, multiline: true, maxLength: 1000, label: L('Conduite à tenir', 'Plan', 'الخطة') },
];

/**
 * A questionnaire item (PHQ-9, GAD-7, CAT…): a required select answered on a
 * row of choices; the option values are the item scores ('0', '1'…).
 */
export const scaleItem = (key: string, section: string, label: L3, options: SelectOption[]) => ({
  key, section, label, options, type: 'select' as const, display: 'scale' as const, required: true,
});

/** Sum of the scores of questionnaire items; null until every item is answered. */
export const itemsTotal = (d: Record<string, any>, keys: string[]): number | null => {
  const v = keys.map((k) => (d[k] === undefined || d[k] === null || d[k] === '' ? NaN : Number(d[k])));
  return v.some((x) => !Number.isFinite(x)) ? null : v.reduce((a, b) => a + b, 0);
};
