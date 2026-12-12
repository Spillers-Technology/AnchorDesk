export function isDecimal(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9][0-9]{0,199})$/.test(value);
}

export function compareDecimal(a: string, b: string): number {
  if (!isDecimal(a) || !isDecimal(b)) throw new Error('revision_invalid');
  const left = BigInt(a);
  const right = BigInt(b);
  return left < right ? -1 : left > right ? 1 : 0;
}

export function grantProjectionJson(issuer: string, subject: string, enabled: boolean, revision: string): string {
  if (!issuer || issuer.length > 1000 || !subject || subject.length > 255 || typeof enabled !== 'boolean' ||
      !isDecimal(revision) || BigInt(revision) <= 0n) throw new Error('grant_projection_invalid');
  return `{"issuer":${JSON.stringify(issuer)},"subject":${JSON.stringify(subject)},"enabled":${enabled},"revision":${revision}}`;
}
