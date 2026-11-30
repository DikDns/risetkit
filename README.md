# RisetKit

RisetKit is a private research workspace. Slice S0 provides owner sign-in and a dashboard shell.

## Local setup

1. Install Node.js 24 and the pnpm version in `package.json`.
2. Run `pnpm install` and copy `.env.example` to `.env`.
3. Run `pnpm generate-keys` and add the generated values to `.env`. Keep the default `file:local.db` for local SQLite, or configure your Turso URL and token.
4. Run `pnpm db:migrate`, then `pnpm seed-owner` to set your sign-in credentials.
5. Run `pnpm dev` and open [the local sign-in page](http://localhost:3000/login).

Enable `TRUST_PROXY=true` only when a trusted proxy supplies the client IP, strips client-supplied forwarding headers, and is the only public entry point. Requests without a trusted client IP share one sign-in rate limit.

## Checks

Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build`.

RisetKit is MIT licensed. See [LICENSE](LICENSE).
