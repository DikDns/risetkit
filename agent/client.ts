import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "@/server/api/root";
import { loadAgentConfig, redactSensitiveText, type AgentConfig } from "./config";

export type RisetKitClient = ReturnType<typeof createRisetKitClient>;

export function createRisetKitClient(config?: AgentConfig) {
  const resolved = config ?? loadAgentConfig();
  const endpoint = `${resolved.url.replace(/\/+$/, "")}/api/trpc`;

  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: endpoint,
        transformer: superjson,
        headers() {
          return {
            Authorization: `Bearer ${resolved.token}`,
          };
        },
      }),
    ],
  });
}

export async function resolveResearchId(
  client: RisetKitClient,
  target: { researchId?: string; slug?: string } = {},
): Promise<string> {
  if (target.researchId) {
    return target.researchId;
  }

  if (target.slug) {
    const research = await client.research.getBySlug.query({ slug: target.slug });
    return research.id;
  }

  const list = await client.research.list.query({ status: "active" });
  const primary = list.items.find((item) => item.isPrimaryFocus);
  if (!primary) {
    throw new Error(
      "No Primary Focus research project is set. Pass --research <slug> / --research-id <id> or set a primary focus project first.",
    );
  }
  return primary.id;
}

export function formatClientError(error: unknown): string {
  if (error instanceof TRPCClientError) {
    const code = (error.data as { code?: string } | undefined)?.code;
    const message = redactSensitiveText(error.message || "Request failed.");
    return code ? `[${code}] ${message}` : message;
  }
  if (error instanceof Error) {
    return redactSensitiveText(error.message);
  }
  return redactSensitiveText(String(error));
}
