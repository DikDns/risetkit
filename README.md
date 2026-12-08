# RisetKit

RisetKit is a self-hosted private research workspace for tracking research projects, papers, State-of-the-Art (SOTA) tables, Zotero references, advising notes, and local coding-agent context.

## What's included

- **Research & Papers (`/dashboard`, `/research/[slug]`):** Pin a Primary Focus project, store metadata, Markdown abstracts, artifacts, local workspace/repo paths, and linked papers (`thesis`, `proposal`, `journal_article`, `conference_paper`, `presentation`, `other`).
- **SOTA Studio & Zotero Sync (`/research/[slug]/papers/[paperId]`):** Sync Zotero collections incrementally, track read/verification/citation status, edit per-paper SOTA matrices with custom columns and a Proposed Research row, and protect local edits against concurrent overwrites.
- **Reference Library (`/library`):** Search cached references across papers, import from or push to Zotero, and merge duplicate records transactionally.
- **Advising & Actions:** Record meeting notes with Markdown recaps, decision tags, and standalone or note-linked action items (`open`, `in_progress`, `done`).
- **Security & Privacy (`/login`, `/settings`):** Single-owner `scrypt` sign-in with per-IP rate limiting, AES-256-GCM field encryption with key rotation (`pnpm reencrypt`), configurable idle auto-lock, scoped `rsk_` API tokens, and a 500-row access audit log.
- **Agent Bridge (`agent/`):** Standalone typed CLI and 29-tool stdio MCP server for Claude Code, Codex, and Antigravity. Destructive and security mutations remain web-session only.

## Local setup

1. Install Node.js 24+ and the `pnpm` version declared in [package.json](package.json).
2. Install dependencies and create your local environment file:

   ```bash
   pnpm install
   cp .env.example .env
   ```

3. Generate `AUTH_SECRET` and `DATA_ENCRYPTION_KEY`, then paste them into `.env`:

   ```bash
   pnpm generate-keys
   ```

   Keep `TURSO_DATABASE_URL=file:local.db` for local SQLite, or point it to a Turso database with `TURSO_AUTH_TOKEN`.

4. Apply migrations and create the owner account:

   ```bash
   pnpm db:migrate
   pnpm seed-owner
   ```

5. Start the dev server and sign in at [http://localhost:3000/login](http://localhost:3000/login):

   ```bash
   pnpm dev
   ```

Enable `TRUST_PROXY=true` only when a trusted proxy sets the client IP, strips client-supplied forwarding headers, and is the sole public entry point. Without a trusted proxy, all sign-in attempts share one rate-limit bucket.

## Local agent CLI & MCP

1. Build the standalone agent bundles:

   ```bash
   pnpm build:agent
   ```

2. Create an API token in `/settings`, then configure the CLI:

   ```bash
   node dist/agent/cli/index.js config init \
     --url "http://localhost:3000" \
     --token "<YOUR_RISETKIT_TOKEN>"
   node dist/agent/cli/index.js context
   ```

3. For MCP clients (Claude Code, Codex, Antigravity), point a stdio server at `node ./dist/agent/mcp/index.js` with `RISETKIT_URL` and `RISETKIT_TOKEN` set (copy-ready snippets are shown in `/settings`). See [agent/skill/SKILL.md](agent/skill/SKILL.md) for the full 29-tool reference.

## Production deployment (Vercel + Turso)

1. Provision a Turso database and set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `AUTH_SECRET`, and `DATA_ENCRYPTION_KEY` in Vercel project environment variables.
2. Run migrations and seed the owner account against your production Turso URL:

   ```bash
   pnpm db:migrate
   pnpm seed-owner
   ```

3. Deploy with Vercel (`pnpm build`). To rotate `DATA_ENCRYPTION_KEY`, move the old key to `DATA_ENCRYPTION_KEY_PREV`, set the new `DATA_ENCRYPTION_KEY`, and run `pnpm reencrypt`.

## Checks

```bash
pnpm build:agent
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm build
```

## Contributing & License

See [CONTRIBUTING.md](CONTRIBUTING.md). RisetKit is MIT licensed; see [LICENSE](LICENSE).
