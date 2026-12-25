import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

/**
 * Nest matches routes in the order they are written: `@Get(':id')` above `@Get('booking-mode')`
 * swallows it (the page then gets "appointment not found" or a 500).
 */
const controllers = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? controllers(join(dir, e.name)) : e.name.endsWith('.controller.ts') ? [join(dir, e.name)] : [],
  );

export function hiddenRoutes(source: string): string[] {
  const out: string[] = [];
  let seen: { verb: string; path: string }[] = [];
  for (const m of source.matchAll(/^\s*@(Controller|Get|Post|Patch|Put|Delete)\(\s*(?:['"]([^'"]*)['"])?/gm)) {
    if (m[1] === 'Controller') { seen = []; continue; }
    const path = (m[2] ?? '').replace(/^\/|\/$/g, '');
    const parts = path.split('/');
    for (const s of seen) {
      const before = s.path.split('/');
      if (path && s.verb === m[1] && s.path !== path && before.length === parts.length
        && before.every((b, i) => b.startsWith(':') || b === parts[i])
        && before.some((b, i) => b.startsWith(':') && !parts[i].startsWith(':'))) out.push(`${m[1]} ${path} is hidden by ${s.path}`);
    }
    seen.push({ verb: m[1], path });
  }
  return out;
}

describe('route order', () => {
  it('sees a fixed route written after a parameter', () => {
    expect(hiddenRoutes("@Controller('a')\n  @Get(':id')\n  @Get('mode')")).toEqual(['Get mode is hidden by :id']);
    expect(hiddenRoutes("@Controller('a')\n  @Get('mode')\n  @Get(':id')\n  @Post('x')")).toEqual([]);
  });

  it('no controller hides one of its own routes', () => {
    const src = join(__dirname, '..');
    const found = controllers(src).flatMap((f) => hiddenRoutes(readFileSync(f, 'utf8')).map((x) => `${f.slice(src.length + 1)}: ${x}`));
    expect(found).toEqual([]);
  });
});
