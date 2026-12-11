import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().default(4800),
  NODE_ENV: z.string().default('development'),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required (see .env.example)')
    .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must look like postgres://user:password@host:5432/drive'),

  /** MDS auth API base including /api/v1. */
  MDS_AUTH_URL: z.string().default('https://dev-api.mgdh.in/order/api/v1/auth'),
  AUTH_CLIENT_ID: z.string().default('drive'),
  /** The API's public address behind a proxy (e.g. https://dev-api.mgdh.in/drive). Empty = from the proxy's headers. */
  PUBLIC_API_URL: z.string().default(''),
  BOOTSTRAP_ADMIN_PHONES: z.string().default(''),
  /** A validated MDS session is trusted this long before asking MDS again. */
  SESSION_CACHE_SECONDS: z.coerce.number().default(300),
  /** If MDS can't be reached, sessions validated within this window keep working. */
  SESSION_GRACE_MINUTES: z.coerce.number().default(30),
  /** Redis for the MDS sign-in cache. Empty host = memory (one container, lost on restart). */
  REDIS_HOST: z.string().default(''),
  REDIS_PORT: z.coerce.number().default(6379),
  REDIS_PASSWORD: z.string().default(''),

  /** Empty = files are kept on this computer in LOCAL_STORAGE_DIR. */
  S3_ENDPOINT: z.string().default(''),
  S3_BUCKET: z.string().default('drive'),
  S3_ACCESS_KEY: z.string().default(''),
  S3_SECRET_KEY: z.string().default(''),
  S3_REGION: z.string().default('us-east-1'),
  LOCAL_STORAGE_DIR: z.string().default('./data/files'),

  MAX_UPLOAD_MB: z.coerce.number().default(1536),
  /** Pieces of big uploads wait here until the last one arrives. */
  UPLOAD_TEMP_DIR: z.string().default('./data/uploads'),
  /** ClamAV (docker-container/clamav). Empty host = uploads are not scanned. */
  CLAMAV_HOST: z.string().default(''),
  CLAMAV_PORT: z.coerce.number().default(3310),
  /** Files larger than this are not sent to the scanner (marked "not scanned: too large"). */
  CLAMAV_MAX_MB: z.coerce.number().default(100),
  TRASH_DAYS: z.coerce.number().default(30),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Bad settings in .env:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
