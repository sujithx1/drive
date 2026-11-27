import { and, eq, isNull, sql as dsql } from 'drizzle-orm';
import { db, pg } from '../db';
import { rules, settings, type User } from '../db/schema';

/**
 * What a person may do with an item.
 *
 *   role      — from ownership and sharing (owner > editor > viewer), as before.
 *   caps      — edit, download, print, share, link (external view link).
 *
 * Caps start from the built-in values for the role, then rules are applied in order:
 * organisation (role, then person), then each folder from the top down to the item itself
 * (role, then person). The last rule that says something wins, so a rule on a folder beats
 * the organisation default, and a rule for one person beats the rule for their role.
 * On a personal device everything except viewing is off.
 */
export const CAPS = ['edit', 'download', 'print', 'share', 'link'] as const;
export type Cap = (typeof CAPS)[number];
export type Caps = Record<Cap, boolean>;
export type RoleName = 'viewer' | 'editor' | 'owner';
export const ROLE_NAMES: RoleName[] = ['viewer', 'editor', 'owner'];

export const BUILT_IN: Record<RoleName, Caps> = {
  owner: { edit: true, download: true, print: true, share: true, link: false },
  editor: { edit: true, download: false, print: false, share: false, link: false },
  viewer: { edit: false, download: false, print: false, share: false, link: false },
};

const NONE: Caps = { edit: false, download: false, print: false, share: false, link: false };
export const roleNameOf = (r: number): RoleName | null => (r >= 3 ? 'owner' : r === 2 ? 'editor' : r === 1 ? 'viewer' : null);

type Rule = { nodeId: string | null; subjectType: string; subject: string; capability: string; allow: boolean };

function apply(caps: Caps, list: Rule[], role: RoleName, userId: string) {
  for (const type of ['role', 'user'] as const) {
    for (const r of list) {
      if (r.subjectType !== type) continue;
      if (type === 'role' ? r.subject !== role : r.subject !== userId) continue;
      if ((CAPS as readonly string[]).includes(r.capability)) caps[r.capability as Cap] = r.allow;
    }
  }
}

/** Caps for a role with a chain of folders (top first) and the rules that apply. */
export function evaluate(role: RoleName, userId: string, chain: string[], all: Rule[], personal = false): Caps {
  const caps = { ...BUILT_IN[role] };
  apply(caps, all.filter((r) => r.nodeId === null), role, userId);
  for (const id of chain) apply(caps, all.filter((r) => r.nodeId === id), role, userId);
  if (role === 'viewer') caps.edit = false; // a rule cannot make a viewer an editor
  if (personal) return { ...NONE };
  return caps;
}

export interface Access {
  role: number;
  roleName: RoleName | null;
  caps: Caps;
}

/** Role and caps for many items at once (3 queries, whatever the number of items). */
/** A personal-device sign-in (set by the auth middleware on the user object). */
export const isPersonal = (u: User) => (u as User & { personal?: boolean }).personal === true;

export async function accessForMany(nodeIds: string[], user: User, personal = isPersonal(user)): Promise<Map<string, Access>> {
  const out = new Map<string, Access>();
  if (!nodeIds.length) return out;
  const chains = await pg<{ nodeId: string; ancId: string; ownerId: string; depth: number }[]>`
    with recursive chain as (
      select n.id as node_id, n.id as anc_id, n.parent_id, n.owner_id, 0 as depth from nodes n where n.id in ${pg(nodeIds)}
      union all
      select c.node_id, p.id, p.parent_id, p.owner_id, c.depth + 1 from nodes p join chain c on p.id = c.parent_id
    ) select node_id as "nodeId", anc_id as "ancId", owner_id as "ownerId", depth from chain`;
  const ancIds = [...new Set(chains.map((c) => c.ancId))];
  const [myShares, allRules] = await Promise.all([
    pg<{ nodeId: string; role: string }[]>`select node_id as "nodeId", role from shares where user_id = ${user.id} and node_id in ${pg(ancIds)}`,
    pg<Rule[]>`select node_id as "nodeId", subject_type as "subjectType", subject, capability, allow from rules
      where node_id is null or node_id in ${pg(ancIds)}`,
  ]);
  const shareOf = new Map(myShares.map((s) => [s.nodeId, s.role === 'editor' ? 2 : 1]));
  type Link = { nodeId: string; ancId: string; ownerId: string; depth: number };
  const byNode = new Map<string, Link[]>();
  for (const c of chains) byNode.set(c.nodeId, [...(byNode.get(c.nodeId) ?? []), c]);
  for (const id of nodeIds) {
    const chain = (byNode.get(id) ?? []).sort((a, b) => b.depth - a.depth); // top first
    let role = 0;
    for (const c of chain) role = Math.max(role, c.ownerId === user.id ? 3 : 0, shareOf.get(c.ancId) ?? 0);
    const roleName = roleNameOf(role);
    out.set(id, { role, roleName, caps: roleName ? evaluate(roleName, user.id, chain.map((c) => c.ancId), allRules, personal) : { ...NONE } });
  }
  return out;
}

export async function accessFor(nodeId: string, user: User, personal = isPersonal(user)): Promise<Access> {
  return (await accessForMany([nodeId], user, personal)).get(nodeId)!;
}

// ---------- rules, for the admin screens ----------

export async function listRules(nodeId: string | null) {
  return db
    .select()
    .from(rules)
    .where(nodeId ? eq(rules.nodeId, nodeId) : isNull(rules.nodeId))
    .orderBy(rules.subjectType, rules.subject, rules.capability);
}

/** Sets or clears one rule. allow: true / false, or null to remove it (inherit). */
export async function setRule(input: { nodeId: string | null; subjectType: 'role' | 'user'; subject: string; capability: Cap; allow: boolean | null }, by: User) {
  const where = and(
    input.nodeId ? eq(rules.nodeId, input.nodeId) : isNull(rules.nodeId),
    eq(rules.subjectType, input.subjectType),
    eq(rules.subject, input.subject),
    eq(rules.capability, input.capability),
  );
  await db.delete(rules).where(where);
  if (input.allow !== null) {
    await db.insert(rules).values({ nodeId: input.nodeId, subjectType: input.subjectType, subject: input.subject, capability: input.capability, allow: input.allow, createdBy: by.id });
  }
}

/** What each role ends up with on an item (or organisation-wide), for the rules preview. */
export async function effectiveByRole(nodeId: string | null) {
  const chain = nodeId
    ? (
        await pg<{ id: string }[]>`
          with recursive chain as (
            select id, parent_id, 0 as depth from nodes where id = ${nodeId}
            union all
            select p.id, p.parent_id, c.depth + 1 from nodes p join chain c on p.id = c.parent_id
          ) select id from chain order by depth desc`
      ).map((r) => r.id)
    : [];
  const all = await pg<Rule[]>`select node_id as "nodeId", subject_type as "subjectType", subject, capability, allow from rules
    where node_id is null ${chain.length ? pg`or node_id in ${pg(chain)}` : pg``}`;
  const result = {} as Record<RoleName, Caps>;
  for (const role of ROLE_NAMES) result[role] = evaluate(role, '', chain, all.filter((r) => r.subjectType === 'role'));
  // Rules set on folders above this item, shown as "inherited".
  const inherited = all.filter((r) => r.nodeId !== null && r.nodeId !== nodeId);
  return { effective: result, inherited };
}

// ---------- settings ----------

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return row ? (row.value as T) : fallback;
}

export async function putSetting(key: string, value: unknown) {
  // No value = back to the built-in default: the row goes (the column cannot hold null).
  if (value === null || value === undefined) {
    await db.delete(settings).where(eq(settings.key, key));
    return;
  }
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: dsql`now()` } });
}
