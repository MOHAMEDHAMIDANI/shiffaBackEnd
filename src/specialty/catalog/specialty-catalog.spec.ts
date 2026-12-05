import { SPECIALTIES } from './specialties.data';
import {
  resolveSpecialty,
  specialtyLabel,
  specialtyModules,
  specialtyPractitioner,
  specialtyWithChildren,
} from './specialty-catalog.service';

const LEGACY_ENUM = [
  'GENERAL_MEDICINE', 'INTERNAL_MEDICINE', 'EMERGENCY', 'GENERAL_SURGERY', 'ORTHOPEDICS',
  'NEUROSURGERY', 'CARDIAC_SURGERY', 'PLASTIC_SURGERY', 'UROLOGY', 'THORACIC_SURGERY',
  'CARDIOLOGY', 'NEUROLOGY', 'GASTROENTEROLOGY', 'PULMONOLOGY', 'PNEUMOLOGY', 'ENDOCRINOLOGY',
  'RHEUMATOLOGY', 'NEPHROLOGY', 'HEMATOLOGY', 'INFECTIOUS_DISEASE', 'ONCOLOGY', 'DENTAL',
  'OPHTHALMOLOGY', 'DERMATOLOGY', 'ORL', 'PSYCHIATRY', 'GYNECOLOGY', 'PEDIATRICS', 'RADIOLOGY',
  'ANESTHESIOLOGY', 'PHYSICAL_MEDICINE', 'PATHOLOGY',
];

describe('specialty catalog', () => {
  it('has unique keys and valid parents', () => {
    const keys = SPECIALTIES.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const s of SPECIALTIES) {
      if (s.parent) expect(keys).toContain(s.parent);
      expect(s.label.fr && s.label.en && s.label.ar).toBeTruthy();
      expect(s.practitioner.fr && s.practitioner.en && s.practitioner.ar).toBeTruthy();
    }
  });

  it('resolves every key, label and alias back to its own key', () => {
    for (const s of SPECIALTIES) {
      expect(resolveSpecialty(s.key)).toBe(s.key);
      for (const l of [s.label.fr, s.label.en, s.label.ar]) expect(resolveSpecialty(l)).toBe(s.key);
    }
  });

  it('every alias resolves to its own specialty (no collisions)', () => {
    for (const s of SPECIALTIES) {
      for (const a of s.aliases) expect(resolveSpecialty(a)).toBe(s.key);
    }
  });

  it('keeps every legacy enum value resolvable', () => {
    for (const k of LEGACY_ENUM) expect(resolveSpecialty(k)).not.toBeNull();
    expect(resolveSpecialty('PNEUMOLOGY')).toBe('PULMONOLOGY');
    expect(resolveSpecialty('DENTISTRY')).toBe('DENTAL');
  });

  it('resolves common free text', () => {
    expect(resolveSpecialty('Médecine générale')).toBe('GENERAL_MEDICINE');
    expect(resolveSpecialty('  cardiologue ')).toBe('CARDIOLOGY');
    expect(resolveSpecialty('Gynécologue')).toBe('GYNECOLOGY');
    expect(resolveSpecialty('Chirurgien-dentiste')).toBe('DENTAL');
    expect(resolveSpecialty('dentistry')).toBe('DENTAL');
    expect(resolveSpecialty('gynecology')).toBe('GYNECOLOGY');
    expect(resolveSpecialty('Radiologie')).toBe('RADIOLOGY');
    expect(resolveSpecialty('طب الأطفال')).toBe('PEDIATRICS');
  });

  it('returns null for unknown or empty input', () => {
    expect(resolveSpecialty('astrologie')).toBeNull();
    expect(resolveSpecialty('')).toBeNull();
    expect(resolveSpecialty(null)).toBeNull();
  });

  it('labels and practitioner titles', () => {
    expect(specialtyLabel('CARDIOLOGY', 'fr')).toBe('Cardiologie');
    expect(specialtyPractitioner('Cardiologie', 'fr')).toBe('Cardiologue');
    expect(specialtyLabel('Something else')).toBe('Something else');
  });

  it('sub-specialties inherit modules and are found with their parent', () => {
    expect(specialtyModules('ORTHODONTICS')).toContain('TOOTH_MAP');
    expect(specialtyModules('NEONATOLOGY')).toContain('GROWTH');
    expect(specialtyWithChildren('DENTAL')).toEqual(expect.arrayContaining(['DENTAL', 'ORTHODONTICS']));
  });
});
