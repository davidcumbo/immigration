import { DatabaseSync } from 'node:sqlite';

/**
 * Test-only: a DurableObjectState backed by a real SQLite database (node:sqlite), so the SQL
 * under test is the SQL that runs in production — only the binding API is emulated.
 */
export function sqliteState(): DurableObjectState {
  let db = new DatabaseSync(':memory:');
  const storage = {
    sql: {
      exec(query: string, ...bindings: unknown[]) {
        const statement = db.prepare(query);
        const rows = statement.columns().length > 0
          ? statement.all(...(bindings as never[]))
          : (statement.run(...(bindings as never[])), []);
        return { toArray: () => rows };
      },
    },
    transactionSync<T>(closure: () => T): T {
      db.exec('BEGIN');
      try {
        const result = closure();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async deleteAll() {
      db.close();
      db = new DatabaseSync(':memory:');
    },
  };
  return { storage } as unknown as DurableObjectState;
}
