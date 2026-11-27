import { sql } from 'drizzle-orm';
import { bigint, boolean, index, pgTable, primaryKey, text, timestamp, uuid, type AnyPgColumn } from 'drizzle-orm/pg-core';

/** People who can use the drive. Created on their first MDS sign-in (or added by an admin). */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  mdsUserId: text('mds_user_id').unique(),
  phone: text('phone').unique(),
  name: text('name').notNull().default(''),
  email: text('email'),
  /** 'admin' | 'user' */
  role: text('role').notNull().default('user'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

/** Folders and files. parent_id null = top of the owner's "My drive". */
export const nodes = pgTable(
  'nodes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').notNull().references(() => users.id),
    parentId: uuid('parent_id').references((): AnyPgColumn => nodes.id, { onDelete: 'cascade' }),
    /** 'folder' | 'file' | 'link' (a saved web address) */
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

export type User = typeof users.$inferSelect;
export type Node = typeof nodes.$inferSelect;
