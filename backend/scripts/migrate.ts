// Applies the Drizzle migrations in ./drizzle. Creates the database first when it is missing.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set (see .env.example)');
  process.exit(1);
}

async function ensureDatabase(target: string) {
  const u = new URL(target);
  const name = decodeURIComponent(u.pathname.slice(1));
  if (!name || !/^[\w-]+$/.test(name)) return;
  u.pathname = '/postgres';
  const admin = postgres(u.toString(), { max: 1, onnotice: () => {} });
  try {
    const rows = await admin`select 1 from pg_database where datname = ${name}`;
    if (rows.length === 0) {
      await admin.unsafe(`create database "${name}"`);
      console.log(`Created database ${name}`);
    }
  } catch {
    // No rights on the postgres database: assume the target exists.
  } finally {
    await admin.end();
  }
}

await ensureDatabase(url);
const client = postgres(url, { max: 1, onnotice: () => {} });
await migrate(drizzle(client), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
await client.end();
console.log('Database is up to date');
