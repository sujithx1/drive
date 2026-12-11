import { sql } from 'drizzle-orm';
import { bigint, boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';

/** New ids are UUIDv7 (time-ordered, so new rows sit together in indexes). Needs Postgres 18. */
const uuidv7 = sql`uuidv7()`;

/** People who can use the drive. Created on their first MDS sign-in (or added by an admin). */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().default(uuidv7),
  mdsUserId: text('mds_user_id').unique(),
  phone: text('phone').unique(),
  name: text('name').notNull().default(''),
  email: text('email'),
  /** 'admin' | 'user' */
  role: text('role').notNull().default('user'),
  active: boolean('active').notNull().default(true),
  /** Storage limit in MB; null = the organisation default (settings.default_quota_mb). */
  quotaMb: integer('quota_mb'),
  /** Mapped drive (WebDAV) allowed for this person (admins turn it on). */
  webdavEnabled: boolean('webdav_enabled').notNull().default(false),
  /** Removed for good: personal details wiped, the row kept so the audit log still points somewhere. */
  removedAt: timestamp('removed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

/** Folders and files. parent_id null = top of the owner's "My drive". */
export const nodes = pgTable(
  'nodes',
  {
    id: uuid('id').primaryKey().default(uuidv7),
    ownerId: uuid('owner_id').notNull().references(() => users.id),
    parentId: uuid('parent_id').references((): AnyPgColumn => nodes.id, { onDelete: 'cascade' }),
    /** 'folder' | 'file' | 'link' (a saved web address) | 'doc' (document) | 'sheet' (spreadsheet) */
    type: text('type').notNull(),
    name: text('name').notNull(),
    /** The web address of a 'link'. */
    url: text('url'),
    mimeType: text('mime_type'),
    size: bigint('size', { mode: 'number' }).notNull().default(0),
    /** Where the bytes are in storage (files only). */
    storageKey: text('storage_key'),
    /** Virus scan: null = not scanned (scanner off), 'pending', 'clean', 'infected', 'skipped' (too big), 'error'. */
    scanStatus: text('scan_status'),
    scanResult: text('scan_result'),
    /** Storage pool holding the bytes (files), or where new uploads go (folders). null = main. */
    poolId: text('pool_id'),
    /** The vault folder this item belongs to (the vault folder itself, or a file inside it). */
    vaultId: uuid('vault_id'),
    /** Folder colour picked by people (a name from a fixed palette), null = default. */
    color: text('color'),
    trashedAt: timestamp('trashed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('nodes_children_idx').on(t.parentId).where(sql`${t.trashedAt} is null`),
    index('nodes_owner_idx').on(t.ownerId, t.updatedAt),
  ],
);

/** Sharing a folder shares everything inside it. role: 'viewer' | 'editor'. */
export const shares = pgTable(
  'shares',
  {
    nodeId: uuid('node_id').notNull().references(() => nodes.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('viewer'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.nodeId, t.userId] }), index('shares_user_idx').on(t.userId)],
);

export const stars = pgTable(
  'stars',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    nodeId: uuid('node_id').notNull().references(() => nodes.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.nodeId] })],
);

/** When a person last opened (or downloaded) an item: feeds Recent. One row per person and item. */
export const nodeOpens = pgTable(
  'node_opens',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    nodeId: uuid('node_id').notNull().references(() => nodes.id, { onDelete: 'cascade' }),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.nodeId] }), index('node_opens_recent_idx').on(t.userId, t.openedAt)],
);

/**
 * Access rules: what a role (or one person) may do. node_id null = the whole organisation;
 * otherwise the item and everything inside it. The rule closest to the item wins.
 * capability: edit | download | print | share | link. allow: true = allow, false = deny.
 */
export const rules = pgTable(
  'rules',
  {
    id: uuid('id').primaryKey().default(uuidv7),
    nodeId: uuid('node_id').references(() => nodes.id, { onDelete: 'cascade' }),
    /** 'role' (subject = viewer | editor | owner) or 'user' (subject = user id). */
    subjectType: text('subject_type').notNull(),
    subject: text('subject').notNull(),
    capability: text('capability').notNull(),
    allow: boolean('allow').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('rules_unique').on(sql`coalesce(${t.nodeId}, '00000000-0000-0000-0000-000000000000'::uuid)`, t.subjectType, t.subject, t.capability),
    index('rules_node_idx').on(t.nodeId),
  ],
);

/** Sign-ins: one row per MDS session (by hash). Personal device, last seen, signed out. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().default(uuidv7),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    sessionHash: text('session_hash').notNull().unique(),
    personal: boolean('personal').notNull().default(false),
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /** When an admin last confirmed access on this sign-in (risky admin actions need it within 15 minutes). */
    adminVerifiedAt: timestamp('admin_verified_at', { withTimezone: true }),
  },
  (t) => [index('sessions_user_idx').on(t.userId, t.lastSeenAt)],
);

/** View links for people outside the company: one file, no sign-in, until it expires. */
export const externalLinks = pgTable(
  'external_links',
  {
    id: uuid('id').primaryKey().default(uuidv7),
    nodeId: uuid('node_id').notNull().references(() => nodes.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').notNull().references(() => users.id),
    tokenHash: text('token_hash').notNull().unique(),
    label: text('label').notNull().default(''),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    maxOpens: integer('max_opens'),
    opens: integer('opens').notNull().default(0),
    /** Lower-case email addresses; empty = anyone with the link. */
    allowedEmails: text('allowed_emails').array().notNull().default(sql`'{}'::text[]`),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastOpenedAt: timestamp('last_opened_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('external_links_node_idx').on(t.nodeId)],
);

/** Organisation settings an admin changes in the app (key → JSON value). */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Who did what, when: views, downloads, prints, shares, changes, sign-ins, denied attempts. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().default(uuidv7),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: text('actor_name'),
    action: text('action').notNull(),
    targetId: uuid('target_id'),
    targetName: text('target_name'),
    details: jsonb('details'),
    ip: text('ip'),
  },
  (t) => [index('audit_at_idx').on(t.at), index('audit_actor_idx').on(t.actorId, t.at), index('audit_target_idx').on(t.targetId, t.at), index('audit_action_idx').on(t.action, t.at)],
);

/** Vault folders: the vault key, wrapped with a key made from the passphrase in the browser. */
export const vaults = pgTable('vaults', {
  id: uuid('id').primaryKey().references(() => nodes.id, { onDelete: 'cascade' }),
  salt: text('salt').notNull(),
  iterations: integer('iterations').notNull(),
  wrappedKey: text('wrapped_key').notNull(),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** App passwords for the mapped drive (WebDAV): one per device, shown once. */
export const appPasswords = pgTable('app_passwords', {
  id: uuid('id').primaryKey().default(uuidv7),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  hash: text('hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

/** API keys for other systems: a key acts as the person who made it. */
export const apiKeys = pgTable('api_keys', {
  id: uuid('id').primaryKey().default(uuidv7),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  prefix: text('prefix').notNull(),
  hash: text('hash').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

/** Webhooks: Drive calls these addresses when things happen (signed with the secret). */
export const webhooks = pgTable('webhooks', {
  id: uuid('id').primaryKey().default(uuidv7),
  url: text('url').notNull(),
  secret: text('secret').notNull(),
  events: text('events').array().notNull(),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid('id').primaryKey().default(uuidv7),
    webhookId: uuid('webhook_id').notNull().references(() => webhooks.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    payload: jsonb('payload').notNull(),
    /** pending | delivered | failed (gave up) */
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    responseCode: integer('response_code'),
    error: text('error'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  },
  (t) => [index('webhook_deliveries_due_idx').on(t.status, t.nextAttemptAt), index('webhook_deliveries_hook_idx').on(t.webhookId, t.createdAt)],
);

/** Extra places to keep file bytes (besides the main storage from .env). */
export const storagePools = pgTable('storage_pools', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** 'local' (config: { dir }) or 's3' (config: { endpoint, bucket, region, accessKey, secretKey }). */
  kind: text('kind').notNull(),
  config: jsonb('config').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The contents of documents and spreadsheets (JSON from the editor). version goes up by one on
 * every save, so a save based on an older version is refused instead of overwriting someone.
 */
export const contents = pgTable('contents', {
  nodeId: uuid('node_id').primaryKey().references(() => nodes.id, { onDelete: 'cascade' }),
  data: jsonb('data').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Saved versions of documents and spreadsheets (File › Save version, and before each restore). */
export const contentVersions = pgTable(
  'content_versions',
  {
    id: uuid('id').primaryKey().default(uuidv7),
    nodeId: uuid('node_id').notNull().references(() => nodes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    data: jsonb('data').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('content_versions_node_idx').on(t.nodeId, t.createdAt)],
);

export type User = typeof users.$inferSelect;
export type Node = typeof nodes.$inferSelect;
