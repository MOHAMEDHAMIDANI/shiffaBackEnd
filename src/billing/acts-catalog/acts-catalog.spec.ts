import { SPECIALTY_KEYS, SpecialtyGroup } from 'src/specialty/catalog/specialties.data';
import { ACTS, actsForSpecialty, actByCode } from './acts-catalog';

const GROUPS: SpecialtyGroup[] = ['GENERAL', 'MEDICAL', 'SURGICAL', 'SENSORY', 'WOMEN_CHILD', 'MENTAL', 'DIAGNOSTIC', 'DENTAL', 'PARAMEDICAL'];

describe('acts catalog', () => {
  it('has unique codes, three labels and only known specialties', () => {
    const codes = ACTS.map((a) => a.code.toLowerCase());
    expect(new Set(codes).size).toBe(codes.length);
    for (const a of ACTS) {
      expect(a.label.fr && a.label.en && a.label.ar).toBeTruthy();
      expect(a.code.length).toBeLessThanOrEqual(50); // billing_price_list.service_code
      for (const f of a.for) {
        if (f.startsWith('@')) expect(GROUPS).toContain(f.slice(1));
        else expect(SPECIALTY_KEYS).toContain(f);
      }
    }
  });

  it('gives every consulting specialty its own acts plus the common ones', () => {
    const cardio = actsForSpecialty('CARDIOLOGY').map((a) => a.code);
    // its own acts come before the ones shared by every doctor
    expect(cardio.indexOf('ECHO_CARDIO')).toBeLessThan(cardio.indexOf('CONS'));
    expect(cardio).toEqual(expect.arrayContaining(['ECG', 'HOLTER_ECG', 'CONS', 'CONS_CTRL']));
    expect(cardio).not.toContain('composite');
    const dent = actsForSpecialty('Chirurgien-dentiste').map((a) => a.code);
    expect(dent).toEqual(expect.arrayContaining(['composite', 'scaling', 'implant']));
    expect(dent).not.toContain('CONS');
    expect(actsForSpecialty('PHYSIOTHERAPY').map((a) => a.code)).toContain('SEANCE_KINE');
    expect(actsForSpecialty(null).map((a) => a.code)).toContain('CONS');
    expect(actByCode('ecg')?.label.fr).toMatch(/ECG/);
  });

  it('leaves no specialty that sees patients without suggestions', () => {
    for (const key of SPECIALTY_KEYS.filter((k) => !['RADIOLOGY', 'CLINICAL_BIOLOGY', 'PATHOLOGY', 'NUCLEAR_MEDICINE', 'GENETICS'].includes(k))) {
      expect([key, actsForSpecialty(key).length]).toEqual([key, expect.any(Number)]);
      expect(actsForSpecialty(key).length).toBeGreaterThan(2);
    }
  });
});
