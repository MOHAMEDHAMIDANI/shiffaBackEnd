/**
 * Rows of a raw `dataSource.query()` / `manager.query()`.
 *
 * TypeORM's Postgres driver returns the rows for SELECT / INSERT, but
 * `[rows, affectedCount]` for UPDATE and DELETE (also with RETURNING). Reading
 * that pair as rows is a silent bug: `const [row] = …` gets the rows ARRAY
 * (truthy even when nothing matched) and `row.some_id` is undefined, which
 * `findOne({ where: { id: undefined } })` then turns into "the first row of the
 * table". Always read UPDATE/DELETE … RETURNING results through this.
 */
export function queryRows<T = any>(result: unknown): T[] {
  if (Array.isArray(result) && result.length === 2 && Array.isArray(result[0]) && typeof result[1] === 'number') {
    return result[0] as T[];
  }
  return Array.isArray(result) ? (result as T[]) : [];
}
