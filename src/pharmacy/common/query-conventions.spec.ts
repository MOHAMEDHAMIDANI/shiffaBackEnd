import * as fs from 'fs';
import * as path from 'path';

/**
 * Regression guard: TypeORM crashes ("Cannot read properties of undefined
 * (reading 'databaseName')") when a paginated query with joins is ordered by a
 * raw column name (`created_at`) instead of the entity property (`createdAt`).
 * Any pharmacy query builder that joins and paginates must order by properties.
 */
describe('pharmacy query conventions', () => {
  const root = path.join(__dirname, '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.service.ts')) files.push(p);
    }
  };
  walk(root);

  it('paginated queries with joins order by entity properties, not snake_case columns', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      if (!/leftJoin/.test(src) || !/getManyAndCount/.test(src)) continue;
      for (const m of src.matchAll(/\.(?:orderBy|addOrderBy)\(\s*'([a-z]+)\.([a-z]+_[a-z_]+)'/g)) {
        offenders.push(`${path.basename(file)}: ${m[1]}.${m[2]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
