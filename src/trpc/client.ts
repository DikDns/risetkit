import { createTRPCClient, httpBatchLink, httpLink, splitLink } from "@trpc/client";
import superjson from "superjson";
import type { AppRouter } from "@/server/api/root";

export const api = createTRPCClient<AppRouter>({
  links: [
    splitLink({
      condition: (op) => op.path === "auth.logout",
      true: httpLink({
        url: "/api/trpc",
        transformer: superjson,
        fetch(url, options) {
          return fetch(url, { ...options, keepalive: true });
        },
      }),
      false: httpBatchLink({
        url: "/api/trpc",
        transformer: superjson,
      }),
    }),
  ],
});
