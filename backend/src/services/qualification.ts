import { z } from 'zod';
import { prisma } from '../db/prisma';
import * as audit from '../repositories/auditRepository';

const label = z.string().trim().min(1).max(80);
function unique(names: string[]) {
  return new Set(names.map(n => n.toLowerCase())).size === names.length;
}
const choices = z.array(label).max(50).refine(unique, 'Duplicate choice');
const branch = z.object({ category: label, subcategory: label, items: choices }).strict();
export const policySchema = z.object({
  paths: z.array(branch).min(1).max(250).refine(
    rows => unique(rows.map(row => JSON.stringify([row.category, row.subcategory]))),
    'Duplicate category and subcategory',
  ).refine(rows => unique([...new Set(rows.map(row => row.category))]), 'Use consistent category capitalization'),
  types: z.array(label).min(1).max(30).refine(unique, 'Duplicate type'),
  resolutions: z.array(label).min(1).max(50).refine(unique, 'Duplicate resolution'),
  requireOnResolve: z.boolean(),
}).strict().refine(value => JSON.stringify(value).length <= 32000, 'Classification list is too large');
export type Policy = z.infer<typeof policySchema>;
const key = 'ticketQualification';
export const defaults: Policy = {
  types: ['Incident', 'Service request', 'Problem', 'Change', 'Task'],
  resolutions: ['Fixed', 'Fulfilled', 'Workaround', 'Duplicate', 'Cancelled', 'No fault found'],
  requireOnResolve: false,
  paths: [
    { category: 'Access', subcategory: 'Sign-in', items: ['Single sign-on', 'MFA', 'Password'] },
    { category: 'Access', subcategory: 'Permissions', items: ['Role', 'Group', 'Sharing'] },
    { category: 'Applications', subcategory: 'Configuration', items: [] },
    { category: 'Applications', subcategory: 'Feature request', items: [] },
    { category: 'Applications', subcategory: 'Bug', items: [] },
    { category: 'Devices', subcategory: 'Computer', items: ['macOS', 'Windows', 'Linux'] },
    { category: 'Devices', subcategory: 'Mobile', items: ['iOS', 'Android'] },
    { category: 'Infrastructure', subcategory: 'Network', items: ['DNS', 'VPN', 'Wi-Fi'] },
    { category: 'Infrastructure', subcategory: 'Storage', items: ['Backup', 'Restore', 'Sync', 'Capacity'] },
    { category: 'Infrastructure', subcategory: 'Hosting', items: ['Deployment', 'Availability', 'Performance'] },
    { category: 'Security', subcategory: 'Email', items: ['DMARC', 'Spam', 'Phishing'] },
    { category: 'Security', subcategory: 'Updates', items: ['Patch', 'Advisory'] },
  ],
};
export async function readPolicy(db: Pick<typeof prisma, 'setting'> = prisma): Promise<Policy> {
  const row = await db.setting.findUnique({ where: { key } });
  return row ? policySchema.parse(row.value) : defaults;
}
export function savePolicy(value: Policy, changedBy: string) {
  return prisma.$transaction(async tx => {
    const oldValue = await readPolicy(tx);
    await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    await audit.record({ entityType: 'qualification', entityId: 1, action: 'update', changedBy, oldValue, newValue: value }, tx);
    return value;
  }, { isolationLevel: 'Serializable' });
}

const labels = {
  ad_type: 'Ticket type', ad_category: 'Category', ad_subcategory: 'Subcategory', ad_item: 'Item',
  ad_impact: 'Impact', ad_urgency: 'Urgency', ad_resolution: 'Resolution code',
};
export const isManaged = (field: string) => Object.prototype.hasOwnProperty.call(labels, field);
// Existing saved views, automation rules and typed ticket filters use the same keys.
export function definitions(policy: Policy) {
  const levels = ['Low', 'Medium', 'High'];
  const options = {
    ad_type: policy.types, ad_category: policy.paths.map(p => p.category),
    ad_subcategory: policy.paths.map(p => p.subcategory), ad_item: policy.paths.flatMap(p => p.items),
    ad_impact: levels, ad_urgency: levels, ad_resolution: policy.resolutions,
  };
  return (Object.keys(labels) as (keyof typeof labels)[]).map((field, i) => ({
    id: -1 - i, key: field, label: labels[field], type: 'select' as const, required: false,
    options: [...new Set(options[field])], sortOrder: i - 7, archived: false, managed: true,
    ...(field === 'ad_category' ? { qualification: policy } : {}),
  }));
}

type Fields = Record<string, unknown>;
export function cascade(existing: Fields, patch: Fields, policy: Policy): string | undefined {
  if (!['ad_category', 'ad_subcategory', 'ad_item'].some(k => k in patch)) return;
  const changed = (k: string) => k in patch && existing[k] !== patch[k];
  if (changed('ad_category')) patch.ad_subcategory ??= null;
  if (changed('ad_category') || changed('ad_subcategory')) patch.ad_item ??= null;
  const { ad_category, ad_subcategory, ad_item } = { ...existing, ...patch };
  const path = policy.paths.find(p => p.category === ad_category && p.subcategory === ad_subcategory);
  if (ad_subcategory && !path) return 'Select a subcategory belonging to this category';
  if (ad_item && !path?.items.includes(String(ad_item))) return 'Select an item belonging to this subcategory';
}

export function resolutionMissing(fields: unknown, policy: Policy) {
  if (!policy.requireOnResolve) return false;
  const f = (fields ?? {}) as Fields;
  return !policy.paths.some(p => p.category === f.ad_category && p.subcategory === f.ad_subcategory)
    || !policy.resolutions.includes(String(f.ad_resolution ?? ''));
}

export function breakdown() {
  return prisma.$queryRaw<Array<{category: string | null; subcategory: string | null; resolution: string | null; total: number}>>`
    SELECT custom_fields->>'ad_category' AS category, custom_fields->>'ad_subcategory' AS subcategory,
           custom_fields->>'ad_resolution' AS resolution, count(*)::int AS total
      FROM tickets WHERE status <> 'Deleted' AND merged_into_id IS NULL
      GROUP BY 1,2,3 ORDER BY total DESC, 1,2,3`;
}
