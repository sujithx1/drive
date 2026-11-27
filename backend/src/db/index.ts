import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../config/env';
import * as schema from './schema';

/** The raw Postgres client, for the few recursive queries that read better as plain SQL. */
export const pg = postgres(env.DATABASE_URL, { max: 10, idle_timeout: 30, onnotice: () => {} });
export const db = drizzle(pg, { schema });
export type Db = typeof db;
