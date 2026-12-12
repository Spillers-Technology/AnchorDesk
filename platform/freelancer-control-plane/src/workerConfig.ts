const required = (key: string): string => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${key}`);
  return value;
};
const credentialKey = required('REGISTRY_CREDENTIAL_ENCRYPTION_KEY');
if (!/^[a-f0-9]{64}$/i.test(credentialKey)) throw new Error('REGISTRY_CREDENTIAL_ENCRYPTION_KEY must be 32 bytes in hex');

const deployerUrl = required('DEPLOYER_URL').replace(/\/$/, '');
const workspaceHostSuffix = required('WORKSPACE_HOST_SUFFIX').replace(/^\.|\.$/g, '').toLowerCase();
if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(workspaceHostSuffix)) throw new Error('WORKSPACE_HOST_SUFFIX is invalid');
const flyw8tApiUrl = required('FLYW8T_HOSTED_API_URL').replace(/\/$/, '');
for (const endpoint of [deployerUrl, flyw8tApiUrl]) {
  const parsed = new URL(endpoint);
  if (parsed.username || parsed.password || parsed.origin !== endpoint || (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && parsed.hostname.endsWith('.svc.cluster.local')))) throw new Error('Worker tokens may only target HTTPS or private cluster services');
}
const deployerToken = required('DEPLOYER_API_TOKEN');
const intervalMs = Number.parseInt(process.env.WORKER_INTERVAL_MS ?? '5000', 10);
if (!Number.isSafeInteger(intervalMs) || intervalMs < 1000 || intervalMs > 60_000) throw new Error('WORKER_INTERVAL_MS must be between 1000 and 60000');
if (Buffer.byteLength(deployerToken) < 32) throw new Error('DEPLOYER_API_TOKEN must contain at least 32 bytes');

export const workerConfig = {
  databaseUrl: required('WORKER_REGISTRY_DATABASE_URL'),
  deployerUrl,
  deployerToken,
  flyw8tApiUrl,
  workspaceHostSuffix,
  flyw8tProvisioningToken: required('FLYW8T_HOSTED_PROVISIONING_TOKEN'),
  credentialEncryptionKey: credentialKey,
  intervalMs,
};
