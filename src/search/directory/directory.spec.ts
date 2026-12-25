import { DirectoryRow, matchDirectory } from './directory.match';
import { fold, tokens, wilayaId, wilayaNames } from './directory.text';

const row = (o: Partial<DirectoryRow> & { specialty?: string; clinic?: string }): DirectoryRow => ({
  id: o.name!, type: 'CLINIC', clinicType: null, clinicId: 'c', branchId: 'b', clinicName: '', parentName: null, isDepartment: false, pagePath: '/x',
  image: null, isVerified: false, rating: 0, ratingCount: 0, address: null, commune: null, wilaya: 'Blida', latitude: 36.47, longitude: 2.83,
  phone: null, openingTime: null, closingTime: null, openDays: null, openState: true, closedUntil: null, onlineBooking: false,
  specialties: [], offers: [], ...o,
  text: { name: fold(o.name), specialty: fold(o.specialty), clinic: fold(o.clinic), place: fold(o.wilaya ?? 'Blida'), kind: '' },
}) as DirectoryRow;

const offer = (nameFr: string, text = nameFr) => ({ nameFr, nameEn: null, nameAr: null, price: 500, text: fold(text) });
const rows = [
  row({ name: 'Sarah Khélifi', type: 'DOCTOR', specialty: 'Cardiologie Cardiologue', specialties: ['CARDIOLOGY'], wilaya: 'الجزائر', onlineBooking: true }),
  row({ name: 'Clinique du Cœur', specialty: 'Cardiologie', specialties: ['CARDIOLOGY'] }),
  row({ name: 'Labo Ibn Sina', type: 'LABORATORY', offers: [offer('Glycémie à jeun'), offer('Créatinine')] }),
  row({ name: 'Cardio Pharma', type: 'PHARMACY' }),
];
const names = (q: any, open = () => true) => matchDirectory(rows, q, open).hits.map((h) => h.row.name);

describe('directory search', () => {
  it('ignores accents, case and the order of the words', () => {
    expect(names({ q: 'khelifi SARAH' })).toEqual(['Sarah Khélifi']);
    expect(names({ q: 'coeur' })).toEqual(['Clinique du Cœur']);
  });

  it('Arabic letters written in different ways are the same', () => {
    expect(fold('أشعّة')).toBe(fold('اشعه'));
    expect(tokens('clinique de la vue')).toEqual(['clinique', 'vue']);
  });

  it('a name comes before a specialty, and every kind is counted', () => {
    const r = matchDirectory(rows, { q: 'cardio' }, () => true);
    expect(r.hits[0].row.name).toBe('Cardio Pharma');
    expect(r.all).toBe(3);
    expect(r.counts).toMatchObject({ DOCTOR: 1, CLINIC: 1, PHARMACY: 1, LABORATORY: 0 });
    expect(matchDirectory(rows, { q: 'cardio', type: 'DOCTOR' }, () => true).hits).toHaveLength(1);
  });

  it('finds a lab by a test it does, with that test, and a word of the city', () => {
    const [h] = matchDirectory(rows, { q: 'glycemie blida' }, () => true).hits;
    expect(h.row.name).toBe('Labo Ibn Sina');
    expect(h.offers.map((o) => o.nameFr)).toEqual(['Glycémie à jeun']);
    expect(names({ q: 'glycemie oran' })).toEqual([]);
  });

  it('a wilaya is the same in French, English and Arabic', () => {
    expect(wilayaId('Algiers')).toBe(wilayaId('الجزائر'));
    expect(wilayaNames('Alger')).toContain('algiers');
    expect(names({ wilaya: 'Alger' })).toEqual(['Sarah Khélifi']);
  });

  it('filters: specialty, booking, open now, distance', () => {
    expect(names({ specialties: ['CARDIOLOGY'] })).toHaveLength(2);
    expect(names({ specialties: [] })).toEqual([]);
    expect(names({ booking: true })).toEqual(['Sarah Khélifi']);
    expect(names({ openNow: true }, () => false)).toEqual([]);
    expect(names({ latitude: 35.7, longitude: -0.6, radiusKm: 20 })).toEqual([]);
  });

  it('a doctor in two places is listed once', () => {
    const two = [rows[0], { ...rows[0], branchId: 'b2' }];
    expect(matchDirectory(two, {}, () => true).all).toBe(1);
  });
});
