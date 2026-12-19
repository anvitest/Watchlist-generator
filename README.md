# Watchlist-generator

A watchlist designer for discovering and planning what to watch.

## Development

This repository uses pnpm workspaces. Install dependencies from the repository root:

```sh
pnpm install
```

Run the web app with `pnpm dev`, or start every app in parallel with `pnpm dev:all`.
The media API can be started independently with `pnpm dev:media-api`.

## Workspace commands

- `pnpm build` builds every workspace app that defines a build script.
- `pnpm lint` lints the web app.
- `pnpm deploy:web` deploys the web app.
- `pnpm deploy:media-api` deploys the media API.

## Architecture and AI guidance

- [Product and architecture](./docs/architecture.md) describes the planned
  public app, admin app, Firebase/R2 responsibilities, and workspace boundaries.
- [AI agent guidance](./AGENTS.md) and
  [Copilot instructions](./.github/copilot-instructions.md) provide reusable
  repository conventions for AI-assisted changes.
