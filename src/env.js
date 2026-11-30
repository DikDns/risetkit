import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

const encryptionKey = z.string().refine((key) => {
  if (/^[\da-f]{64}$/i.test(key)) return true;
  if (!/^[A-Za-z0-9+/]{43}=?$/.test(key)) return false;
  const bytes = atob(key);
  return bytes.length === 32 && btoa(bytes).slice(0, -1) === key.slice(0, 43);
}, "Expected a 32-byte key encoded as base64 or hex");

export const env = createEnv({
  server: {
    TURSO_DATABASE_URL: z.url().refine((url) => {
      if (!URL.canParse(url)) return false;
      const parsed = new URL(url);
      return parsed.protocol === "file:" ? Boolean(parsed.pathname) :
        parsed.protocol === "libsql:" && Boolean(parsed.hostname);
    }, "Expected a local file: or libsql: URL"),
    TURSO_AUTH_TOKEN: z.string().optional(),
    AUTH_SECRET: z.string().min(32),
    DATA_ENCRYPTION_KEY: encryptionKey,
    DATA_ENCRYPTION_KEY_PREV: encryptionKey.optional(),
    TRUST_PROXY: z.enum(["true", "false"]).default("false"),
    PUBLIC_LANDING_ENABLED: z.enum(["true", "false"]).default("true"),
  },
  client: {
    NEXT_PUBLIC_SITE_URL: z.url({ protocol: /^https?$/ }).refine((url) => {
      if (!URL.canParse(url)) return false;
      const { pathname, search, hash, username, password } = new URL(url);
      return pathname === "/" && !search && !hash && !username && !password;
    }, "Expected an HTTP or HTTPS origin").optional(),
  },
  runtimeEnv: {
    TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL,
    TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN,
    AUTH_SECRET: process.env.AUTH_SECRET,
    DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY,
    DATA_ENCRYPTION_KEY_PREV: process.env.DATA_ENCRYPTION_KEY_PREV,
    TRUST_PROXY: process.env.TRUST_PROXY,
    PUBLIC_LANDING_ENABLED: process.env.PUBLIC_LANDING_ENABLED,
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  },
  emptyStringAsUndefined: true,
});
