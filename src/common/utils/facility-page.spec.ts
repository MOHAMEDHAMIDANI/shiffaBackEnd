import { existsSync, readdirSync } from 'fs';
import { RESERVED_SUBDOMAINS } from './reserved-subdomains';
import { facilityPagePath } from './facility-page';
import { isOpenNow } from './open-now';

describe('public page of a facility', () => {
  it('a department opens its own page under its parent, whatever the parent is', () => {
    const dept = { clinicId: 'lab-1', branchId: 'b-1', subdomain: 'internal-abc', parentClinicId: 'p', parentSubdomain: 'chu-alger' };
    expect(facilityPagePath(dept)).toBe('/chu-alger/departments/lab-1');
  });

  it('a facility opens its branch; an internal address never leaks', () => {
    expect(facilityPagePath({ clinicId: 'c', branchId: 'b', subdomain: 'cardio' })).toBe('/cardio/branches/b');
    expect(facilityPagePath({ clinicId: 'c', branchId: 'b', subdomain: 'internal-1' })).toBeNull();
    expect(facilityPagePath({ clinicId: 'c', subdomain: 'internal-1', parentClinicId: 'p', parentSubdomain: 'internal-2' })).toBeNull();
  });

  it('an address that is also a page of the site goes through /f/', () => {
    expect(facilityPagePath({ clinicId: 'c', branchId: 'b', subdomain: 'radiology' })).toBe('/f/radiology/branches/b');
    expect(facilityPagePath({ clinicId: 'd', parentClinicId: 'c', parentSubdomain: 'Radiology' })).toBe('/f/Radiology/departments/d');
  });

  // The site is a separate project: checked when it is next to this one.
  const pages = `${process.cwd()}/../shiffaFront/app/pages`;
  (existsSync(pages) ? it : it.skip)('every page of the site is a forbidden address', () => {
    const names = readdirSync(pages).filter((f) => !f.startsWith('[')).map((f) => f.replace(/\.vue$/, '').toLowerCase()).filter((f) => f !== 'index');
    expect(names.filter((n) => !RESERVED_SUBDOMAINS.includes(n))).toEqual([]);
  });
});

describe('open now', () => {
  const day = { openingTime: '08:00:00', closingTime: '17:00:00', openDays: ['dim', 'lun', 'mar', 'mer', 'jeu'] };
  // 2026-12-27 is a Sunday; Algeria is UTC+1
  const at = (iso: string) => new Date(iso);

  it('follows the opening days and hours of Algeria', () => {
    expect(isOpenNow(day, at('2026-12-27T07:00:00Z'))).toBe(true);
    expect(isOpenNow(day, at('2026-12-27T06:59:00Z'))).toBe(false);
    expect(isOpenNow(day, at('2026-12-27T16:00:00Z'))).toBe(false);
    expect(isOpenNow(day, at('2026-12-25T10:00:00Z'))).toBe(false); // Friday
  });

  it('closed by hand wins; no days filled in = hours only', () => {
    expect(isOpenNow({ ...day, openState: false }, at('2026-12-27T10:00:00Z'))).toBe(false);
    expect(isOpenNow({ ...day, openDays: [] }, at('2026-12-25T10:00:00Z'))).toBe(true);
  });

  it('night hours continue after midnight', () => {
    const night = { openingTime: '20:00', closingTime: '06:00', openDays: ['jeu'] };
    expect(isOpenNow(night, at('2026-12-24T22:00:00Z'))).toBe(true);
    expect(isOpenNow(night, at('2026-12-25T03:00:00Z'))).toBe(true); // Friday 04:00
    expect(isOpenNow(night, at('2026-12-25T22:00:00Z'))).toBe(false);
  });
});
