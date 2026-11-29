import { cleanNotes, looksLikeApk, toPublicRelease } from './app-release.service';
import { isBearerOnlyRequest } from 'src/common/middleware/csrf.middleware';

describe('app release helpers', () => {
  it('recognises the ZIP header of an APK', () => {
    expect(looksLikeApk(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]))).toBe(true);
    expect(looksLikeApk(Buffer.from('%PDF-1.7'))).toBe(false);
    expect(looksLikeApk(Buffer.from([0x50, 0x4b]))).toBe(false);
  });

  it('keeps only fr/en/ar notes, a plain string becomes French', () => {
    expect(cleanNotes('Corrections')).toEqual({ fr: 'Corrections' });
    expect(cleanNotes(JSON.stringify({ fr: ' a ', en: 'b', de: 'x', ar: '' }))).toEqual({ fr: 'a', en: 'b' });
    expect(cleanNotes({ ar: 'ج' })).toEqual({ ar: 'ج' });
    expect(cleanNotes(undefined)).toEqual({});
  });

  it('public view never exposes the storage key', () => {
    const pub = toPublicRelease({
      id: 'r1',
      platform: 'android',
      versionName: '1.0.0',
      versionCode: 1,
      minSupportedVersionCode: 0,
      notes: {},
      fileKey: 'android/secret.apk',
      sizeBytes: '123',
      sha256: 'abc',
      isActive: true,
      downloadCount: 0,
      createdBy: null,
      createdAt: new Date(0),
    });
    expect(pub).not.toHaveProperty('fileKey');
    expect(pub.sizeBytes).toBe(123);
    expect(pub.downloadUrl).toBe('/public/app/download/r1');
  });
});

describe('CSRF bearer-only exemption', () => {
  const req = (authorization?: string, cookies: Record<string, string> = {}) =>
    ({ headers: authorization ? { authorization } : {}, cookies }) as any;

  it('exempts a bearer request without session cookies (mobile app)', () => {
    expect(isBearerOnlyRequest(req('Bearer abc.def'))).toBe(true);
  });

  it('never exempts a request carrying the cookie session (browser)', () => {
    expect(isBearerOnlyRequest(req('Bearer abc', { access_token: 'x' }))).toBe(false);
    expect(isBearerOnlyRequest(req('Bearer abc', { refresh_token: 'y' }))).toBe(false);
    expect(isBearerOnlyRequest(req(undefined, { access_token: 'x' }))).toBe(false);
    expect(isBearerOnlyRequest(req('Basic abc'))).toBe(false);
    expect(isBearerOnlyRequest(req('Bearer '))).toBe(false);
  });
});
