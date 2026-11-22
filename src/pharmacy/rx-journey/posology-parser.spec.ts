import { parsePosology, treatmentDays } from './posology-parser';

describe('parsePosology', () => {
  it.each([
    ['3 fois par jour', 'THREE_TIMES_DAILY', ['08:00', '14:00', '20:00']],
    ['2x/j', 'TWICE_DAILY', ['08:00', '20:00']],
    ['1 comprimé par jour', 'ONCE_DAILY', ['08:00']],
    ['Twice daily', 'TWICE_DAILY', ['08:00', '20:00']],
    ['deux fois par jour', 'TWICE_DAILY', ['08:00', '20:00']],
    ['1-0-1', 'TWICE_DAILY', ['08:00', '20:00']],
    ['1-1-1', 'THREE_TIMES_DAILY', ['08:00', '14:00', '20:00']],
    ['0-0-1', 'CUSTOM', ['20:00']],
    ['toutes les 8 heures', 'THREE_TIMES_DAILY', ['08:00', '14:00', '20:00']],
    ['every 6 hours', 'FOUR_TIMES_DAILY', ['08:00', '12:00', '16:00', '20:00']],
    ['matin et soir', 'TWICE_DAILY', ['08:00', '20:00']],
    ['au coucher', 'CUSTOM', ['22:00']],
  ])('%s', (text, frequency, times) => {
    expect(parsePosology(text)).toEqual({ frequency, times, confident: true });
  });

  it('as needed has no times', () => {
    expect(parsePosology('si douleur, max 3/j')).toMatchObject({ frequency: 'AS_NEEDED', times: [] });
  });

  it('flags unknown text for review', () => {
    expect(parsePosology('selon avis médical').confident).toBe(false);
    expect(parsePosology('').confident).toBe(false);
  });
});

describe('treatmentDays', () => {
  it('uses durationDays first, then qsp', () => {
    expect(treatmentDays(7, 'qsp 1 mois')).toBe(7);
    expect(treatmentDays(null, 'QSP 10 jours')).toBe(10);
    expect(treatmentDays(null, 'qsp 2 semaines')).toBe(14);
    expect(treatmentDays(null, '1 mois')).toBe(30);
    expect(treatmentDays(null, null)).toBeNull();
  });
});
