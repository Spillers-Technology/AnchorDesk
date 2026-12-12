const required = (key: string): string => {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`Missing required environment variable ${key}`);
  return value;
};
const credentialKey = required('REGISTRY_CREDENTIAL_ENCRYPTION_KEY');
if (!/^[a-f0-9]{64}$/i.test(credentialKey)) throw new Error('REGISTRY_CREDENTIAL_ENCRYPTION_KEY must be 32 bytes in hex');

export const workerConfig = {
  databaseUrl: required('WORKER_REGISTRY_DATABASE_URL'),
  deployerUrl: required('DEPLOYER_URL').replace(/\/$/, ''),
  deployerToken: required('DEPLOYER_API_TOKEN'),
  flyw8tApiUrl: required('FLYW8T_HOSTED_API_URL').replace(/\/$/, ''),
  flyw8tProvisioningToken: required('FLYW8T_HOSTED_PROVISIONING_TOKEN'),
  credentialEncryptionKey: credentialKey,
  intervalMs: Number.parseInt(process.env.WORKER_INTERVAL_MS ?? '5000', 10),
};
