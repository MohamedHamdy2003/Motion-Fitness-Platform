import db from './data-source';
import { seedLookups } from './seeds/seed-runner';
async function main() {
  await db.initialize();
  const runner = db.createQueryRunner();
  await runner.connect();
  let locked = false;
  try {
    await runner.query(`SELECT pg_advisory_lock(83002026)`);
    locked = true;
    await db.runMigrations();
    await seedLookups(db);
  } finally {
    if (locked) {
      await runner
        .query(`SELECT pg_advisory_unlock(83002026)`)
        .catch(() => undefined);
    }
    await runner.release();
    await db.destroy();
  }
}
void main().catch((error: unknown) => {
  const msg = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Explicit deployment migration failed: ${msg}\n`);
  process.exitCode = 1;
});
