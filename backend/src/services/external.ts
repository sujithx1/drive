import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { externalLinks, nodes, users, type User } from '../db/schema';
import { AppError, badRequest, forbidden, notFound } from '../utils/response';
import { requireCap } from './drive';

/**
 * External view links: someone outside the company can look at one file in the browser,
 * without an account, until the link expires. Only PDFs, images and text files. The address
 * is shown once (only its hash is stored). Every open is counted.
 */
const VIEWABLE = /^(application\/pdf|image\/(png|jpe?g|gif|webp|avif|bmp)|text\/plain|text\/markdown)$/;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function viewableExternally(mime: string | null) {
  return VIEWABLE.test(mime ?? '');
}

export async function createLink(nodeId: string, input: { label: string; days: number; maxOpens: number | null; emails: string[] }, user: User) {
  const { node } = await requireCap(nodeId, user, 'link');
  if (node.type !== 'file' || !viewableExternally(node.mimeType)) throw badRequest('Only PDFs, images and text files can be shared with a link');
  if (node.scanStatus === 'infected') throw badRequest('This file was blocked by the virus scanner');
  if (node.vaultId) throw badRequest('Vault files are encrypted and cannot be shared with a link');
  const token = randomBytes(24).toString('base64url');
  const emails = [...new Set(input.emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')))];
  const [row] = await db
    .insert(externalLinks)
    .values({
      nodeId,
      createdBy: user.id,
      tokenHash: hash(token),
      label: input.label.trim().slice(0, 100),
      expiresAt: new Date(Date.now() + input.days * 86400_000),
      maxOpens: input.maxOpens,
      allowedEmails: emails,
    })
    .returning();
  return { link: shape(row!), token };
}

const shape = (l: typeof externalLinks.$inferSelect) => {
  const status = l.revokedAt ? 'revoked' : l.expiresAt < new Date() ? 'expired' : l.maxOpens !== null && l.opens >= l.maxOpens ? 'used up' : 'active';
  return { id: l.id, nodeId: l.nodeId, label: l.label, expiresAt: l.expiresAt, maxOpens: l.maxOpens, opens: l.opens, allowedEmails: l.allowedEmails, createdAt: l.createdAt, lastOpenedAt: l.lastOpenedAt, revokedAt: l.revokedAt, status };
};

export async function listLinks(nodeId: string, user: User) {
  await requireCap(nodeId, user, 'link');
  const rows = await db.select().from(externalLinks).where(eq(externalLinks.nodeId, nodeId)).orderBy(desc(externalLinks.createdAt));
  return rows.map(shape);
}

/** Every link in the organisation (admins). */
export async function allLinks() {
  const rows = await db
    .select({ link: externalLinks, fileName: nodes.name, creator: users.name })
    .from(externalLinks)
    .innerJoin(nodes, eq(nodes.id, externalLinks.nodeId))
    .innerJoin(users, eq(users.id, externalLinks.createdBy))
    .orderBy(desc(externalLinks.createdAt))
    .limit(500);
  return rows.map((r) => ({ ...shape(r.link), fileName: r.fileName, createdByName: r.creator }));
}

export async function revokeLink(linkId: string, user: User) {
  const [l] = await db.select().from(externalLinks).where(eq(externalLinks.id, linkId));
  if (!l) throw notFound('Link');
  if (user.role !== 'admin' && l.createdBy !== user.id) await requireCap(l.nodeId, user, 'link');
  await db.update(externalLinks).set({ revokedAt: new Date() }).where(eq(externalLinks.id, linkId));
  return l;
}

/** A visitor opens the link. Counts the open; returns what the viewer page needs. */
export async function openLink(token: string, email: string | undefined) {
  const [l] = await db.select().from(externalLinks).where(eq(externalLinks.tokenHash, hash(token)));
  const unavailable = (reason: string) => new AppError(410, 'LINK_UNAVAILABLE', reason);
  if (!l) throw unavailable('This link does not exist. Check that you copied all of it.');
  if (l.revokedAt) throw unavailable('The person who shared this link has turned it off.');
  if (l.expiresAt < new Date()) throw unavailable('This link has expired.');
  if (l.maxOpens !== null && l.opens >= l.maxOpens) throw unavailable('This link has been opened as many times as allowed.');
  const [node] = await db.select().from(nodes).where(and(eq(nodes.id, l.nodeId), sql`${nodes.trashedAt} is null`));
  if (!node?.storageKey || node.scanStatus === 'infected') throw unavailable('The file is no longer available.');
  if (l.allowedEmails.length) {
    if (!email) throw new AppError(401, 'EMAIL_REQUIRED', 'Enter your email address to open this file.');
    if (!l.allowedEmails.includes(email.trim().toLowerCase())) throw forbidden('This link was not shared with that email address.');
  }
  const [updated] = await db
    .update(externalLinks)
    .set({ opens: sql`${externalLinks.opens} + 1`, lastOpenedAt: new Date() })
    .where(and(eq(externalLinks.id, l.id), l.maxOpens === null ? sql`true` : sql`${externalLinks.opens} < ${l.maxOpens}`))
    .returning();
  if (!updated) throw unavailable('This link has been opened as many times as allowed.');
  return { link: l, node };
}
