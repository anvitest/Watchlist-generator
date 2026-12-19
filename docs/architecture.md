# Product and architecture

This document records the intended product shape and the boundaries for future
work. The public web app and media API exist today; the admin app, Firebase
integration, and shared packages are planned, not implemented.

## Product surfaces

- **Public app (`apps/web`)**: a browser-based watchlist creator. Users will
  manage their own titles, watchlists, preferences, and profile through
  Firebase. Keep private user data scoped to the signed-in user's Firebase UID.
- **Admin app (`apps/admin`, planned)**: manage catalogue title details and
  images. Protect the app with Cloudflare Access. The app must not contain
  Cloudflare or Firebase service credentials.
- **Media API (`apps/media-api`)**: Cloudflare Worker for privileged media
  operations. It currently issues short-lived R2 upload URLs after validating
  a Cloudflare Access JWT and an administrator allowlist.

## Data ownership and access

- Use **Cloud Firestore** for user profiles, preferences, watchlists, and
  catalogue metadata. Use Firebase Authentication to identify public users;
  the authentication provider and sign-in experience remain to be selected.
- A starting schema to evaluate is `users/{uid}` for profile/preferences,
  `users/{uid}/watchlists/{watchlistId}` for each list, and
  `users/{uid}/watchlists/{watchlistId}/items/{itemId}` for entries.
  Catalogue records can live at `titles/{titleId}`. Treat this as a proposal,
  not a migration or a finalized schema.
- Enforce user ownership in Firestore Security Rules; hiding UI controls is not
  authorization. Keep catalogue writes unavailable until a trusted admin write
  path and corresponding authorization rules exist.
- Cloudflare Access is the outer gate for admin pages and the media API. It
  does not create a Firebase identity or replace Firestore Security Rules.
  Never let a static admin app bypass Firestore rules with embedded service
  credentials. Before enabling admin catalogue writes, choose and implement a
  trusted server-side write path that validates Access identity.
- If watchlists become shareable, publish a deliberate read-only projection;
  do not make a user's private profile or all watchlists public by default.

## Images and uploads

- Store image binaries in Cloudflare R2; store title metadata and the stable
  object key/public image URL in Firestore.
- The intended browser upload flow is: an Access-protected admin requests a
  short-lived upload URL from `apps/media-api`, uploads directly to R2, then
  saves the resulting image reference with the title metadata.
- The current API checks the requested content type and client-reported size
  before signing a PUT URL. A client-reported size is not an enforced upload
  limit. Do not treat the 10 MB check as a production guarantee; enforce size
  at the upload boundary before relying on it.
- Keep R2 credentials and Access verification server-side. Do not log access
  tokens or return them to browser code.

## Workspace and package boundaries

- Keep deployable applications under `apps/`; pnpm discovers them through the
  root workspace configuration.
- Put shared, framework-independent types, validation, and domain functions in
  a future package such as `packages/shared`. Give it an explicit package name
  and exports; apps should import it by package name, not by relative paths
  across app directories.
- Add shared UI components to a separate package only when more than one app
  actually needs them. Keep app-specific pages, routing, Firebase setup, and
  Cloudflare bindings inside their app.
- Keep shared packages independent of app internals so they can be extracted
  into a separate repository later. Avoid app-to-app imports and avoid making
  a shared package a dumping ground for unrelated code.
- Add package dependencies at the package that imports them. Prefer explicit
  workspace dependencies and public exports over reaching into another
  package's source tree.

## Current root commands

- `pnpm dev`: run the public web app.
- `pnpm dev:all`: run apps with a `dev` script in parallel.
- `pnpm dev:media-api`: run the media API.
- `pnpm build`: build workspace apps that define a build script.
- `pnpm lint`: lint the public web app.
- `pnpm deploy:web` / `pnpm deploy:media-api`: deploy the respective app.

Deployment commands can affect live services; run them only when explicitly
requested.

## Decisions still open

- Public-user sign-in providers and whether anonymous browsing is supported.
- The trusted admin-to-Firestore write path and its authorization model.
- Whether catalogue records are public, and whether users can share lists.
- Final Firestore schema, indexes, retention, and data migration strategy.
- Whether shared UI warrants its own package, in addition to shared domain code.
