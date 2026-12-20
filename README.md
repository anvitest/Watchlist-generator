# Watchlist Generator POC

A single Cloudflare Worker serves the React discovery site, the Access-protected catalogue portal, and the API. R2 stores published poster images and title records. Firebase Authentication and Firestore store each signed-in user's private profile and watch data.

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

- `apps/web`: React app, one Worker entrypoint, public catalogue and Access-gated title management API.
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

No deployment is performed by these local commands. Push to `main` deploys through the existing GitHub Actions workflow once its Cloudflare secrets are configured.
