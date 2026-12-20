# Watchlist Generator POC

The `apps/web` Cloudflare Worker serves the React discovery site, catalogue API, and Access-protected title portal. The title-management UI uploads images through the Worker for byte validation and staging; the Worker also exposes an authenticated `/api/admin/upload-url` endpoint for direct R2 uploads. Firebase Authentication and Firestore store each signed-in user's private profile and watch data.

## Local setup

Requirements: Node.js 26.15.1 or newer and pnpm 12.30.1.

```sh
pnpm install
cp apps/web/.env.example apps/web/.env.local
cp apps/web/.dev.vars.example apps/web/.dev.vars
pnpm dev
```

The site starts at `http://localhost:5173`. The public catalogue is empty until an admin publishes records. Local admin API requests are enabled only in Vite development mode and only when the request host is localhost. Local R2 bindings are emulated by the Cloudflare development server.

Set up Firebase to enable Google sign-in and saved preferences; without Firebase values, catalogue browsing still works. See [docs/setup.md](docs/setup.md) for Firebase, R2, Cloudflare Access, image transformations, and GitHub Actions configuration.

## Workspace layout

- `apps/web`: React app and the single `watchlist-generator` Worker.
- `apps/web/src/worker.ts`: Worker entrypoint; `apps/web/src/worker/` separates Access authentication, request routing, validation, catalogue operations, and R2 image storage.
- `packages/ui`: reusable React UI package imported by the app.
- `packages/contracts`: shared public catalogue contract.
- `firestore.rules`: owner-only rules for user profile, title state, and lists.
- `.github/workflows/deploy.yml`: existing single deployment pipeline for the Worker named `watchlist-generator`.

## Useful commands

```sh
pnpm dev
pnpm build
pnpm lint
pnpm test
pnpm test:firestore
pnpm firebase:emulators
```

The root `pnpm build` command builds the web app and its Worker. Pushes to `main` deploy the same `watchlist-generator` Worker through the existing GitHub Actions workflow.
