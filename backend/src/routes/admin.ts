import { Hono } from 'hono';
import { z } from 'zod';
import { requireAdmin } from '../middlewares/auth';
import { requireNode } from '../services/drive';
import { allLinks } from '../services/external';
import { CAPS, effectiveByRole, getSetting, listRules, putSetting, setRule } from '../services/policy';
import { audit } from '../services/audit';
import { ok } from '../utils/response';
import { parseBody } from '../utils/validate';

export const adminRoutes = new Hono();
adminRoutes.use('/admin/*', requireAdmin);

/** Access rules for the organisation (no nodeId) or one item, with what each role ends up with. */
adminRoutes.get('/admin/rules', async (c) => {
  const nodeId = c.req.query('nodeId') || null;
  if (nodeId) await requireNode(nodeId, c.get('user')).catch(async () => undefined);
  const [list, eff] = await Promise.all([listRules(nodeId), effectiveByRole(nodeId)]);
  return ok(c, { rules: list, ...eff });
});

const ruleBody = z.object({
  nodeId: z.string().uuid().nullable(),
  subjectType: z.enum(['role', 'user']),
  subject: z.string().min(1).max(64),
  capability: z.enum(CAPS),
  allow: z.boolean().nullable(),
});
adminRoutes.put('/admin/rules', async (c) => {
  const b = await parseBody(c, ruleBody);
  await setRule(b, c.get('user'));
  await audit(c, 'policy_change', b.nodeId, { subjectType: b.subjectType, subject: b.subject, capability: b.capability, allow: b.allow });
  const [list, eff] = await Promise.all([listRules(b.nodeId), effectiveByRole(b.nodeId)]);
  return ok(c, { rules: list, ...eff });
});

adminRoutes.get('/admin/settings', async (c) => ok(c, { defaultQuotaMb: await getSetting<number | null>('default_quota_mb', null) }));
adminRoutes.put('/admin/settings', async (c) => {
  const b = await parseBody(c, z.object({ defaultQuotaMb: z.number().int().min(0).nullable() }));
  await putSetting('default_quota_mb', b.defaultQuotaMb || null);
  await audit(c, 'settings_change', null, b);
  return ok(c, { defaultQuotaMb: b.defaultQuotaMb || null });
});

adminRoutes.get('/admin/links', async (c) => ok(c, await allLinks()));
