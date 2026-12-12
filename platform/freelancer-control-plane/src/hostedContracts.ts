// Resolve the feed from the registry UUID only. The public origin is a browser
// link, never a destination for a tenant credential.
const workspacePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function revision(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(value) && BigInt(value) <= 9223372036854775807n;
}

export function feedUrl(id: string, cursor: string): URL {
  if (!workspacePattern.test(id) || !revision(cursor)) throw new Error('invalid_feed_address');
  return new URL(`http://backend.freelancer-${id}.svc.cluster.local:8060/internal/hosted/v1/support-grants?after=${cursor}&limit=100`);
}

type Grant = { issuer: string; subject: string; enabled: boolean; revision: string };
type Page = { items: Grant[]; next_cursor: string; has_more: boolean };

export function parseGrantPage(data: unknown, workspace: { id: string; ownerIssuer: string }, cursor: string): Page {
  const page = data as Record<string, unknown> | null;
  if (!revision(cursor) || !page || page.workspace_id !== workspace.id || !Array.isArray(page.items) ||
      page.items.length > 100 || typeof page.has_more !== 'boolean' || (page.has_more && !page.items.length)) {
    throw new Error('grant_feed_contract_invalid');
  }
  const items: Grant[] = [];
  let last = cursor;
  for (const entry of page.items) {
    if (!entry || entry.issuer !== workspace.ownerIssuer || typeof entry.subject !== 'string' ||
        !entry.subject.trim() || entry.subject.length > 255 || typeof entry.enabled !== 'boolean' ||
        !revision(entry.revision) || BigInt(entry.revision) <= BigInt(last)) throw new Error('grant_feed_item_invalid');
    const { issuer, subject, enabled, revision: number } = entry;
    // Never spread a remote row into a Prisma write, even from a private feed.
    items.push({ issuer, subject, enabled, revision: number });
    last = number;
  }
  if (page.next_cursor !== last) throw new Error('grant_feed_cursor_invalid');
  return { items, next_cursor: last, has_more: page.has_more };
}

export async function requireNoContent(response: Response): Promise<void> {
  if (response.status !== 204) throw new Error(`projection_http_${response.status}`);
}

export function grantBody({ issuer, subject, enabled, revision: value }: Grant): string {
  if (!revision(value) || value === '0') throw new Error('grant_revision_invalid');
  // Flyw8t accepts a signed 64-bit integer and JSON.stringify loses JS precision.
  return `{"issuer":${JSON.stringify(issuer)},"subject":${JSON.stringify(subject)},"enabled":${enabled},"revision":${value}}`;
}
