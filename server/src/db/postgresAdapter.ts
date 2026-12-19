/**
 * PostgreSQL Migration Blueprint Adapter
 *
 * The application uses standard parameterized SQL and an isolated DatabaseAdapter
 * interface across all repositories/services. To migrate to PostgreSQL:
 * 1. Install `pg` and `@types/pg` in `server/`
 * 2. Convert synchronous repository calls to async/await with pg.Pool
 * 3. Translate `?` placeholders to `$1, $2, ...` via `toPostgresPlaceholders`
 * 4. Apply `server/src/db/schema.sql` against PostgreSQL
 */

export function toPostgresPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => {
    index += 1;
    return `$${index}`;
  });
}
