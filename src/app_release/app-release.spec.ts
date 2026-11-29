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

describe('AppReleaseService.createFromUrl', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { AppReleaseService } = require('./app-release.service');
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  function svc() {
    const s = new AppReleaseService({} as any, {} as any);
    const create = jest.spyOn(s, 'create').mockImplementation(async (file: any) => ({ ok: true, size: file.size }));
    return { s, create };
  }

  it('refuses links that are not EAS build links', async () => {
    const { s, create } = svc();
    global.fetch = jest.fn() as any;
    await expect(s.createFromUrl('http://expo.dev/a.apk', {})).rejects.toMatchObject({ response: { code: 'APP_RELEASE_URL_INVALID' } });
    await expect(s.createFromUrl('https://169.254.169.254/latest', {})).rejects.toMatchObject({ response: { code: 'APP_RELEASE_URL_INVALID' } });
    await expect(s.createFromUrl('https://evil.com/expo.dev.apk', {})).rejects.toMatchObject({ response: { code: 'APP_RELEASE_URL_INVALID' } });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a redirect that leaves the EAS hosts', async () => {
    const { s } = svc();
    global.fetch = jest.fn(async () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.5/internal' } })) as any;
    await expect(s.createFromUrl('https://expo.dev/artifacts/eas/x.apk', {})).rejects.toMatchObject({ response: { code: 'APP_RELEASE_URL_INVALID' } });
  });

  it('follows the redirect to storage, saves the file and hands it to create()', async () => {
    const { s, create } = svc();
    const apk = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(1000)]);
    global.fetch = jest.fn(async (u: string) =>
      u.startsWith('https://expo.dev/')
        ? new Response(null, { status: 302, headers: { location: 'https://storage.googleapis.com/eas/x.apk' } })
        : new Response(apk, { status: 200 }),
    ) as any;
    const res = await s.createFromUrl('https://expo.dev/artifacts/eas/x.apk', { versionName: '1.0.1', versionCode: 2 });
    expect(res).toEqual({ ok: true, size: apk.length });
    expect((create.mock.calls[0][0] as any).path).toMatch(/shiffa-apk-.*\.download$/);
  });
});
