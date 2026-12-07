// Applies pending database migrations. Runs when the container starts, before
// the server (see Dockerfile). Uses the same journal and bookkeeping table as
// `npm run db:migrate`, so both can be used on the same database.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.error("migrate: DATABASE_URL is not set");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

try {
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  console.log("migrate: database is up to date");
} catch (error) {
  // Exit non-zero so the server does not start on a half-migrated database.
  console.error("migrate: failed, server will not start");
  console.error(error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
