import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { errorCodeFor } from './error-catalog';

/**
 * Guard: every user-facing error must be explainable in the user's language. A new
 * `throw new BadRequestException('Some sentence')` fails this test until the sentence is in
 * error-catalog.ts (with its fr/en/ar text in the site's apiErrors.codes), or until it is thrown
 * as `{ code: 'SOME_CODE', message }` directly.
 *
 * Not checked: NotFound ("X not found" is translated by the apps' sentence rules), 5xx, and
 * developer-only sentences about request parameters (camelCase ids, query params).
 */
const ROOT = join(__dirname, '..', '..');
const EXC = '(?:BadRequest|Conflict|Forbidden|UnprocessableEntity|Unauthorized|Gone|PayloadTooLarge|NotAcceptable|PreconditionFailed)';
const THROW = new RegExp(`new\\s+${EXC}Exception\\(\\s*(?:\\{[^{}]*?message:\\s*)?'((?:\\\\.|[^'\\\\])*)'`, 'g');
const DEV_ONLY = /not found$|\b[a-z]+[A-Z][A-Za-z]*\b.*(required|must|invalid)|query param|x-[a-z-]+/;

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'node_modules' || name === 'migrations') continue;
    if (statSync(p).isDirectory()) files(p, out);
    else if (name.endsWith('.ts') && !name.endsWith('.spec.ts')) out.push(p);
  }
  return out;
}

describe('error catalog guard', () => {
  it('every plain-sentence error has a code', () => {
    const missing: string[] = [];
    for (const f of files(ROOT)) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(THROW)) {
        if (/code\s*:/.test(m[0])) continue;
        const text = m[1].replace(/\\(.)/g, '$1');
        if (!text.trim() || DEV_ONLY.test(text)) continue;
        if (!errorCodeFor(text)) missing.push(`${relative(ROOT, f)}: ${text}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
