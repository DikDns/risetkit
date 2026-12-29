import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { env } from "@/env";
import * as schema from "@/server/db/schema";

export const client = createClient({
  url: env.TURSO_DATABASE_URL,
  authToken: env.TURSO_AUTH_TOKEN,
});

// Remote Turso enables foreign keys natively and HTTP streams are stateless;
// skip the wasted cold-start network round-trip for remote libsql:// URLs.
if (env.TURSO_DATABASE_URL.startsWith("file:")) {
  await client.execute("PRAGMA foreign_keys = ON");
}

export const db = drizzle(client, { schema });
