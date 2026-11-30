# Contributing

Use the pnpm version pinned in `package.json`. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` before submitting a pull request.

Write each commit as one short [Conventional Commit](https://www.conventionalcommits.org/en/v1.0.0/) subject, for example `fix(auth): reject expired sessions`. Omit commit bodies and trailers.

Use synthetic research data in examples, screenshots, and tests. Keep local databases, credentials, and research materials out of Git.

Await `requireWebSession()` before rendering a private page or fetching its data. Keep the same guard in the app layout for the workspace shell.
