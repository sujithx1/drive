// Applies the Drizzle migrations in ./drizzle. Creates the database first when it is missing.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { dbFailureHint, describeDb } from '../src/db/describe';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set (see .env.example)');
  process.exit(1);
}

async function ensureDatabase(target: string) {
  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return; // the connection below reports the bad address
  }
  const name = decodeURIComponent(u.pathname.slice(1));
  if (!name || !/^[\w-]+$/.test(name)) return;
  u.pathname = '/postgres';
  const admin = postgres(u.toString(), { max: 1, onnotice: () => {}, connect_timeout: 15 });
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

if (!/^postgres(ql)?:\/\//.test(url)) {
  console.error('Database not connected: DATABASE_URL must look like postgres://user:password@host:5432/drive');
  process.exit(1);
}
await ensureDatabase(url);
const client = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 15 });
try {
  await client`select 1`;
} catch (e) {
  console.error(`Database not connected (${describeDb(url)}): ${dbFailureHint(url, e)}`);
  await client.end({ timeout: 1 }).catch(() => {});
  process.exit(1);
}
await migrate(drizzle(client), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
await client.end();
console.log('Database migrations up to date');
