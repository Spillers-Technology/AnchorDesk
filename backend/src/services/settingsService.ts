/**
 * Integration settings store. Each integration ('smtp', 'connectwise',
 * 'tactical') is one row in the `settings` table (jsonb). Values are seeded
 * from env on first boot and become editable in Admin → Integrations; the DB
 * row wins afterward.
 *
 * Secret fields are write-only: never serialized back to clients (the public
 * view replaces them with `hasX` booleans), and an empty secret on update means
 * "keep the existing value".
 */
import { prisma } from "../db/prisma";
import { config } from "../config/config";
import { SyncAccountBusyError, withSyncAccountLock } from "./syncAccountLock";

// Keyed rows in the `settings` table. Mostly external-integration config, plus
// 'ui' which holds interface preferences (read by every authed user, not just
// admins — see routes/uiSettings.ts).
export type IntegrationKey =
  | "smtp"
  | "connectwise"
  | "jira"
  | "tactical"
  | "ninjaone"
  | "datto"
  | "storage"
  | "tickets"
  | "ui"
  | "portal"
  | "feedback";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  /** Validate the relay's TLS cert. False allows an internal Postfix's
   *  self-signed cert (STARTTLS would otherwise fail with ESOCKET). */
  tlsRejectUnauthorized: boolean;
}
export interface ConnectwiseConfig {
  server: string;
  company: string;
  publicKey: string;
  privateKey: string;
  clientId: string;
}
export interface JiraConfig {
  baseUrl: string;
  email: string;
  apiToken: string;
}
export interface TacticalConfig {
  apiUrl: string;
  apiKey: string;
}
export interface NinjaConfig {
  apiUrl: string;
  clientId: string;
  clientSecret: string;
  scope: string;
}
export interface DattoConfig {
  apiUrl: string;
  apiKey: string;
  apiSecretKey: string;
}
export interface StorageConfig {
  maxAttachmentMiB?: number;
  backend: "local" | "s3";
  localDir: string;
  s3Endpoint: string;
  s3Region: string;
  s3Bucket: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  s3ForcePathStyle: boolean;
}
export interface TicketsConfig {
  /** Minimum width (zero-padded) for generated ticket numbers, 4–6. */
  numberDigits: number;
}
/**
 * Customer-portal switch.
 *
 * Default OFF, deliberately. The portal and the knowledge base are both fully
 * built, but upgrading must never hand a shop a live customer-facing surface it
 * did not ask for: `requestMagicLink` would otherwise issue a sign-in link to
 * any uniquely-matching Contact in the CRM, and KB portal reads would answer
 * anonymously. Turning the portal on is a decision an admin makes.
 */
export interface PortalConfig {
  enabled: boolean;
  /**
   * 'own' (default) matches today's shipped behavior exactly, so upgrading
   * never silently widens what an existing requester can see — same reasoning
   * as `enabled` itself defaulting off. 'company' widens a requester's reads
   * to every ticket at their company (see portalRepository.requesterTicketWhere),
   * bounded by their PortalGrant's effectiveFrom unless they were personally
   * the requester on an older ticket.
   */
  ticketScope: "own" | "company";
  /** Settled per docs/roadmap-portal-v2.md: some shops sell "your engineer is
   *  Jess", others protect techs from direct contact. Defaults anonymous — the
   *  behaviour that ships today. Per-technician opt-in (UserPortalProfile)
   *  sits underneath this: the admin enables the *capability*, the technician
   *  controls what is *published about them*. */
  technicianIdentity: "anonymous" | "named";
  /** Some shops refuse inbound customer files outright. */
  allowAttachments: boolean;
  /** "Mark my case as solved" is not universally wanted. */
  allowSelfSolve: boolean;
}

/** CSAT. Off/on both default true — plenty of shops do not want to ask, or
 *  want to ask elsewhere, but that's a real disagreement, not a safety call. */
export interface FeedbackConfig {
  enabled: boolean;
  promptOnSolve: boolean;
}

export interface UiConfig {
  /** Show the legacy DataGrid table view in the ticket view switcher. Off by
   *  default — Board/Cards are the primary views; an admin opts the table in. */
  legacyTableView: boolean;
}

function normalizeTicketDigits(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed)
    ? Math.min(6, Math.max(4, Math.trunc(parsed)))
    : config.ticketNumberDigits;
}

// Which fields are secret per integration (omitted from public views).
const SECRET_FIELDS: Record<IntegrationKey, string[]> = {
  smtp: ["pass"],
  connectwise: ["privateKey", "clientId"],
  jira: ["apiToken"],
  tactical: ["apiKey"],
  ninjaone: ["clientSecret"],
  datto: ["apiSecretKey"],
  storage: ["s3SecretAccessKey"],
  tickets: [],
  ui: [],
  portal: [],
  feedback: [],
};

function envDefaults(key: IntegrationKey): Record<string, unknown> {
  switch (key) {
    case "smtp":
      return { ...config.smtp };
    case "connectwise":
      return { ...config.cwm };
    case "jira":
      return { ...config.jira };
    case "tactical":
      return { apiUrl: config.trmm.apiUrl, apiKey: config.trmm.apiKey };
    case "ninjaone":
      return { ...config.ninja };
    case "datto":
      return { ...config.datto };
    case "storage":
      return { ...config.storage, maxAttachmentMiB: 25 };
    case "tickets":
      return { numberDigits: config.ticketNumberDigits };
    case "ui":
      return { legacyTableView: false };
    case "portal":
      return { enabled: false, ticketScope: "own", technicianIdentity: "anonymous", allowAttachments: true, allowSelfSolve: true };
    case "feedback":
      return { enabled: true, promptOnSolve: true };
  }
}

const cache = new Map<IntegrationKey, Record<string, unknown>>();

export class IntegrationSettingValidationError extends Error {}
export class IntegrationSettingConflictError extends Error {}
export class IntegrationSettingBusyError extends Error {}

async function load(key: IntegrationKey): Promise<Record<string, unknown>> {
  // ConnectWise credentials drive remote tenant identity and may be rotated by
  // any backend replica. Never serve them from a process-local cache: each
  // account-locked operation must capture the current database snapshot.
  if (key !== "storage" && key !== "connectwise" && cache.has(key)) return cache.get(key)!;
  const row = await prisma.setting.findUnique({ where: { key } });
  const value = (row?.value as Record<string, unknown>) ?? envDefaults(key);
  if (key !== "storage" && key !== "connectwise") cache.set(key, value);
  return value;
}

/** Seed any missing integration rows from env (first boot). */
export async function seedSettings(): Promise<void> {
  for (const key of [
    "smtp",
    "connectwise",
    "jira",
    "tactical",
    "ninjaone",
    "datto",
    "storage",
    "tickets",
    "ui",
    "portal",
    "feedback",
  ] as IntegrationKey[]) {
    const existing = await prisma.setting.findUnique({ where: { key } });
    if (!existing) {
      await prisma.setting.create({
        data: { key, value: envDefaults(key) as object },
      });
    }
  }
  await applyRuntimeConfig();
}

/**
 * Push DB-backed ConnectWise/Tactical config into the in-memory `config` object
 * so the existing (synchronous) CW/Tactical services pick up Admin edits without
 * an async refactor. SMTP/IMAP read settings directly and don't need this.
 */
export async function applyRuntimeConfig(): Promise<void> {
  const cw = await getConnectwise();
  Object.assign(config.cwm, {
    company: cw.company,
    server: cw.server,
    publicKey: cw.publicKey,
    privateKey: cw.privateKey,
    clientId: cw.clientId,
  });
  const t = await getTactical();
  Object.assign(config.trmm, {
    apiUrl: t.apiUrl.replace(/\/$/, ""),
    apiKey: t.apiKey,
  });
  const j = await getJira();
  Object.assign(config.jira, {
    baseUrl: j.baseUrl.replace(/\/$/, ""),
    email: j.email,
    apiToken: j.apiToken,
  });
  const n = await getNinja();
  Object.assign(config.ninja, {
    apiUrl: n.apiUrl.replace(/\/$/, ""),
    clientId: n.clientId,
    clientSecret: n.clientSecret,
    scope: n.scope,
  });
  const d = await getDatto();
  Object.assign(config.datto, {
    apiUrl: d.apiUrl.replace(/\/$/, ""),
    apiKey: d.apiKey,
    apiSecretKey: d.apiSecretKey,
  });
}

export async function getSmtp(): Promise<SmtpConfig> {
  const v = await load("smtp");
  return {
    host: String(v.host ?? ""),
    port: Number(v.port ?? 587),
    secure: Boolean(v.secure ?? false),
    user: String(v.user ?? ""),
    pass: String(v.pass ?? ""),
    from: String(v.from ?? "anchordesk@localhost"),
    // Default true (validate). Only an explicit false disables validation, so an
    // older settings row missing the field stays secure.
    tlsRejectUnauthorized: v.tlsRejectUnauthorized !== false,
  };
}

export async function getConnectwise(): Promise<ConnectwiseConfig> {
  const v = await load("connectwise");
  return {
    server: String(v.server ?? ""),
    company: String(v.company ?? ""),
    publicKey: String(v.publicKey ?? ""),
    privateKey: String(v.privateKey ?? ""),
    clientId: String(v.clientId ?? ""),
  };
}

export async function getJira(): Promise<JiraConfig> {
  const v = await load("jira");
  return {
    baseUrl: String(v.baseUrl ?? ""),
    email: String(v.email ?? ""),
    apiToken: String(v.apiToken ?? ""),
  };
}

export async function getTactical(): Promise<TacticalConfig> {
  const v = await load("tactical");
  return { apiUrl: String(v.apiUrl ?? ""), apiKey: String(v.apiKey ?? "") };
}

export async function getNinja(): Promise<NinjaConfig> {
  const v = await load("ninjaone");
  return {
    apiUrl: String(v.apiUrl ?? ""),
    clientId: String(v.clientId ?? ""),
    clientSecret: String(v.clientSecret ?? ""),
    scope: String(v.scope ?? "monitoring management"),
  };
}

export async function getDatto(): Promise<DattoConfig> {
  const v = await load("datto");
  return {
    apiUrl: String(v.apiUrl ?? ""),
    apiKey: String(v.apiKey ?? ""),
    apiSecretKey: String(v.apiSecretKey ?? ""),
  };
}

export async function getStorage(): Promise<StorageConfig> {
  const v = await load("storage");
  const backend = v.backend === "s3" ? "s3" : "local";
  return {
    backend,
    maxAttachmentMiB: Number(v.maxAttachmentMiB ?? 25),
    localDir: String(v.localDir ?? "./data/attachments"),
    s3Endpoint: String(v.s3Endpoint ?? ""),
    s3Region: String(v.s3Region ?? "us-east-1"),
    s3Bucket: String(v.s3Bucket ?? ""),
    s3AccessKeyId: String(v.s3AccessKeyId ?? ""),
    s3SecretAccessKey: String(v.s3SecretAccessKey ?? ""),
    s3ForcePathStyle: Boolean(v.s3ForcePathStyle ?? false),
  };
}

export async function getTickets(): Promise<TicketsConfig> {
  const v = await load("tickets");
  // Clamp to the supported 4–6 range so an out-of-range DB/env value can't
  // produce nonsensical padding.
  return {
    numberDigits: normalizeTicketDigits(
      v.numberDigits ?? config.ticketNumberDigits,
    ),
  };
}

export async function getPortal(): Promise<PortalConfig> {
  const v = await load("portal");
  return {
    enabled: Boolean(v.enabled ?? false),
    ticketScope: v.ticketScope === "company" ? "company" : "own",
    technicianIdentity: v.technicianIdentity === "named" ? "named" : "anonymous",
    allowAttachments: Boolean(v.allowAttachments ?? true),
    allowSelfSolve: Boolean(v.allowSelfSolve ?? true),
  };
}

/** Cheap gate for hot paths (auth middleware runs this per request). `load`
 *  serves from a process-local cache that writes invalidate, so this is a map
 *  lookup after first read. */
export async function isPortalEnabled(): Promise<boolean> {
  return (await getPortal()).enabled;
}

export async function getFeedback(): Promise<FeedbackConfig> {
  const v = await load("feedback");
  return {
    enabled: Boolean(v.enabled ?? true),
    promptOnSolve: Boolean(v.promptOnSolve ?? true),
  };
}

export async function getUi(): Promise<UiConfig> {
  const v = await load("ui");
  return { legacyTableView: Boolean(v.legacyTableView ?? false) };
}

/** Merge a partial update; blank secret fields are dropped (keep existing). */
export async function updateSetting(
  key: IntegrationKey,
  patch: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (key === "storage" && "maxAttachmentMiB" in patch) {
    const limit = patch.maxAttachmentMiB;
    if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 2048) {
      throw new IntegrationSettingValidationError("Maximum attachment size must be a whole number from 1 to 2048 MiB.");
    }
  }
  if (key === "connectwise") return updateConnectwiseSetting(patch);
  const current = await load(key);
  const next = { ...current };
  for (const [k, val] of Object.entries(patch)) {
    if (SECRET_FIELDS[key].includes(k) && (val === "" || val == null)) continue; // keep existing secret
    next[k] =
      key === "tickets" && k === "numberDigits"
        ? normalizeTicketDigits(val)
        : val;
  }
  await prisma.setting.upsert({
    where: { key },
    update: { value: next as object },
    create: { key, value: next as object },
  });
  cache.set(key, next);
  // Jira/RMM services still read the in-memory config; refresh it on edit.
  if (
    key === "jira" ||
    key === "tactical" ||
    key === "ninjaone" ||
    key === "datto"
  ) {
    await applyRuntimeConfig();
  }
  return next;
}

const CONNECTWISE_FIELDS = [
  "server",
  "company",
  "publicKey",
  "privateKey",
  "clientId",
] as const;

async function updateConnectwiseSetting(
  patch: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const unknown = Object.keys(patch).filter(
    (field) =>
      !CONNECTWISE_FIELDS.includes(
        field as (typeof CONNECTWISE_FIELDS)[number],
      ),
  );
  if (unknown.length > 0) {
    throw new IntegrationSettingValidationError(
      `unknown ConnectWise field${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}`,
    );
  }

  try {
    const next = await withSyncAccountLock("connectwise:legacy-global", () =>
      prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT key FROM settings WHERE key = 'connectwise' FOR UPDATE
        `;
        const row = await tx.setting.findUnique({
          where: { key: "connectwise" },
        });
        const current = (row?.value ?? envDefaults("connectwise")) as Record<
          string,
          unknown
        >;
        const merged: Record<string, unknown> = {};
        for (const field of CONNECTWISE_FIELDS) {
          merged[field] = String(current[field] ?? "").trim();
        }
        for (const [field, value] of Object.entries(patch)) {
          if (
            SECRET_FIELDS.connectwise.includes(field) &&
            (value === "" || value == null)
          ) {
            continue;
          }
          if (typeof value !== "string") {
            throw new IntegrationSettingValidationError(
              `connectwise.${field} must be a string`,
            );
          }
          merged[field] = value.trim();
        }
        merged.server = String(merged.server ?? "").replace(/\/+$/, "");

        const identityChanged =
          String(current.server ?? "").replace(/\/+$/, "") !== merged.server ||
          String(current.company ?? "").trim() !== merged.company;
        if (identityChanged) {
          const [jobs, tickets] = await Promise.all([
            tx.syncProvider.count({ where: { type: "connectwise" } }),
            tx.ticket.count({ where: { externalProvider: "connectwise" } }),
          ]);
          if (jobs > 0 || tickets > 0) {
            throw new IntegrationSettingConflictError(
              "ConnectWise server/company identify the legacy tenant and cannot be changed while ConnectWise jobs or tickets exist; de-singleton ConnectWise or remove that synced state first",
            );
          }
        }

        const credentialsChanged = CONNECTWISE_FIELDS.some(
          (field) =>
            String(current[field] ?? "").trim() !== String(merged[field] ?? ""),
        );
        if (credentialsChanged) {
          // Defense for rolling upgrades: older builds do not hold the new
          // account advisory lock, but their durable running row still blocks a
          // credential swap.
          const running = await tx.syncRun.count({
            where: {
              status: "running",
              provider: { type: "connectwise" },
            },
          });
          if (running > 0) {
            throw new IntegrationSettingBusyError(
              "wait for the active ConnectWise sync run to finish before changing credentials",
            );
          }
        }

        await tx.setting.upsert({
          where: { key: "connectwise" },
          update: { value: merged as object },
          create: { key: "connectwise", value: merged as object },
        });
        if (credentialsChanged) {
          await tx.syncProvider.updateMany({
            where: { type: "connectwise" },
            data: {
              lastSyncedAt: null,
              configRevision: { increment: 1 },
            },
          });
        }
        return merged;
      }),
    );

    Object.assign(config.cwm, next);
    return next;
  } catch (err) {
    if (err instanceof SyncAccountBusyError) {
      throw new IntegrationSettingBusyError(
        "wait for the active ConnectWise operation to finish before changing credentials",
      );
    }
    throw err;
  }
}

/** Non-secret view for the Admin UI. Secrets become `hasX: boolean`. */
export function toPublic(key: IntegrationKey, value: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_FIELDS[key].includes(k)) {
      out[`has${k.charAt(0).toUpperCase()}${k.slice(1)}`] = !!v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function getPublic(key: IntegrationKey) {
  return toPublic(key, await load(key));
}

export function resetCache(key?: IntegrationKey) {
  if (key) cache.delete(key);
  else cache.clear();
}
