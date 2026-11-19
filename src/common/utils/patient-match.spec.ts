import { isFullNameQuery, matchesFullName, matchesPhone, phoneKey } from './patient-match';

describe('patient-match (desk search on encrypted patients)', () => {
  it('phone: every Algerian format of one number is the same', () => {
    expect(phoneKey('0555 12 34 56')).toBe('555123456');
    expect(matchesPhone('+213 555-12-34-56', '0555123456')).toBe(true);
    expect(matchesPhone('00213555123456', '0555 12 34 56')).toBe(true);
    expect(matchesPhone('0555123457', '0555123456')).toBe(false);
    expect(matchesPhone('1234', '1234')).toBe(false); // too short to identify someone
  });

  it('full name: 2+ words, any order, case and accents ignored', () => {
    expect(isFullNameQuery('Amina')).toBe(false);
    expect(isFullNameQuery('amina zerrouki')).toBe(true);
    expect(matchesFullName('zerrouki amina', 'Amina', 'Zerrouki')).toBe(true);
    expect(matchesFullName('helene benali', 'Hélène', 'Benali')).toBe(true);
    expect(matchesFullName('amin zerr', 'Amina', 'Zerrouki')).toBe(true); // word starts
    expect(matchesFullName('amina', 'Amina', 'Zerrouki')).toBe(false); // one word never lists strangers
    expect(matchesFullName('amina kaci', 'Amina', 'Zerrouki')).toBe(false);
  });

  it('arabic names: hamza / alef / taa marbuta variants match', () => {
    expect(matchesFullName('امينة زروقي', 'أمينة', 'زروقي')).toBe(true);
    expect(matchesFullName('فاطمه بن علي', 'فاطمة', 'بن علي')).toBe(true);
    expect(matchesFullName('امينة قاسي', 'أمينة', 'زروقي')).toBe(false);
  });
});
