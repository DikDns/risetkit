import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const DEFAULT_RISETKIT_URL = "http://localhost:3000";

const TOKEN_PATTERN = /\brsk_[0-9a-f]{40}\b/gi;
const BEARER_PATTERN = /(Authorization:\s*Bearer\s+)(\S+)/gi;
const RAW_BEARER_PATTERN = /\b(Bearer\s+)(rsk_[0-9a-f]+)\b/gi;

export type AgentConfig = {
  url: string;
  token: string;
  source: "env" | "file" | "mixed";
  configPath: string;
};

type StoredConfigFile = {
  url?: unknown;
  token?: unknown;
  apiUrl?: unknown;
  apiToken?: unknown;
};

export type LoadConfigOptions = {
  env?: NodeJS.ProcessEnv;
  configPath?: string;
};

export class AgentConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentConfigError";
  }
}

export function resolveConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const explicitPath = env.RISETKIT_CONFIG_PATH?.trim();
  if (explicitPath) {
    return explicitPath;
  }
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfigHome || join(homedir(), ".config");
  return join(baseDir, "risetkit", "config.json");
}

export function maskToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length === 0) return "<empty>";
  if (trimmed.startsWith("rsk_") && trimmed.length >= 10) {
    return `${trimmed.slice(0, 10)}…`;
  }
  if (trimmed.length <= 6) return "••••";
  return `${trimmed.slice(0, 4)}…`;
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(TOKEN_PATTERN, (match) => `${match.slice(0, 10)}…[redacted]`)
    .replace(RAW_BEARER_PATTERN, (_full, prefix: string, tok: string) => `${prefix}${maskToken(tok)}[redacted]`)
    .replace(BEARER_PATTERN, (_full, prefix: string, tok: string) => `${prefix}${maskToken(tok)}[redacted]`);
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AgentConfigError(
      `Invalid RisetKit URL "${redactSensitiveText(trimmed)}". Provide a valid http:// or https:// URL via RISETKIT_URL or ~/.config/risetkit/config.json.`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AgentConfigError(
      `Unsupported RisetKit URL protocol "${parsed.protocol}". Use http:// or https://.`,
    );
  }
  parsed.hash = "";
  parsed.search = "";
  return parsed.toString().replace(/\/+$/, "");
}

function readStoredConfig(configPath: string): { url?: string; token?: string } {
  if (!existsSync(configPath)) {
    return {};
  }

  let rawContent: string;
  try {
    rawContent = readFileSync(configPath, "utf8");
  } catch (error) {
    const reason = error instanceof Error ? redactSensitiveText(error.message) : "unknown error";
    throw new AgentConfigError(`Could not read RisetKit config at ${configPath}: ${reason}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch {
    throw new AgentConfigError(
      `Invalid JSON in RisetKit config file ${configPath}. Run "risetkit config init --url <url> --token <token>" to regenerate it.`,
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AgentConfigError(
      `RisetKit config file ${configPath} must contain a JSON object with "url" and "token".`,
    );
  }

  const record = parsed as StoredConfigFile;
  const rawUrl = typeof record.url === "string" ? record.url : typeof record.apiUrl === "string" ? record.apiUrl : undefined;
  const rawToken =
    typeof record.token === "string"
      ? record.token
      : typeof record.apiToken === "string"
        ? record.apiToken
        : undefined;

  return {
    url: rawUrl?.trim() || undefined,
    token: rawToken?.trim() || undefined,
  };
}

export function loadAgentConfig(options: LoadConfigOptions = {}): AgentConfig {
  const env = options.env ?? process.env;
  const configPath = options.configPath ?? resolveConfigPath(env);
  const stored = readStoredConfig(configPath);

  const envUrl = env.RISETKIT_URL?.trim() || env.RISETKIT_API_URL?.trim() || undefined;
  const envToken = env.RISETKIT_TOKEN?.trim() || env.RISETKIT_API_TOKEN?.trim() || undefined;

  const rawUrl = envUrl ?? stored.url ?? DEFAULT_RISETKIT_URL;
  const rawToken = envToken ?? stored.token;

  if (!rawToken) {
    throw new AgentConfigError(
      `Missing RisetKit API token. Set RISETKIT_TOKEN (and optionally RISETKIT_URL) in your environment, or run "risetkit config init --url <url> --token <token>" to save credentials to ${configPath}.`,
    );
  }

  const url = normalizeBaseUrl(rawUrl);
  const fromEnv = Boolean(envUrl || envToken);
  const fromFile = Boolean((!envUrl && stored.url) || (!envToken && stored.token));
  const source: AgentConfig["source"] = fromEnv && fromFile ? "mixed" : fromEnv ? "env" : "file";

  return {
    url,
    token: rawToken,
    source,
    configPath,
  };
}

export function saveAgentConfig(params: {
  url: string;
  token: string;
  configPath?: string;
}): { configPath: string; url: string; tokenPrefix: string } {
  const configPath = params.configPath ?? resolveConfigPath();
  const url = normalizeBaseUrl(params.url);
  const token = params.token.trim();

  if (!token) {
    throw new AgentConfigError("API token cannot be empty.");
  }

  const dir = dirname(configPath);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const payload = `${JSON.stringify({ url, token }, null, 2)}\n`;
  writeFileSync(configPath, payload, { encoding: "utf8", mode: 0o600 });
  try {
    chmodSync(configPath, 0o600);
  } catch {
    // Best-effort permission tightening on platforms that ignore chmod.
  }

  return {
    configPath,
    url,
    tokenPrefix: maskToken(token),
  };
}
