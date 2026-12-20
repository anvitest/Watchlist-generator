# Repository guidance for AI agents

Read [README.md](./README.md) and [docs/architecture.md](./docs/architecture.md)
before making product or architecture changes.

## Product boundaries

- Distinguish implemented code from planned architecture. Do not claim Firebase,
  an admin app, or shared packages exist until they are added.
- Keep public-user data in Firestore scoped to the authenticated Firebase UID.
  Pair data-model changes with appropriate Firestore Security Rules and focused
  tests; client-side checks are not authorization.
- Cloudflare Access protects the admin surface and media API, but is not a
  Firebase identity. Do not expose service credentials or enable admin writes
  without a trusted, server-validated path.
- R2 holds image binaries; Firestore holds catalogue metadata and image
  references. Do not treat the media API's client-reported file size as an
  enforced upload limit.

## Workspace boundaries

- Deployable apps belong under `apps/`; shared code belongs in workspace
  packages under `packages/`.
- Keep app-specific UI, routing, Firebase initialization, and platform bindings
  in the app that owns them.
- Shared packages must expose an intentional public API and must not import
  application internals. Use workspace package imports rather than relative
  imports from one app into another.
- Keep shared packages extractable: avoid coupling them to app configuration,
  environment variables, deployment tooling, or private app paths.

## Change workflow

- Make the smallest change that satisfies the request and follow existing
  package and formatting conventions.
- Do not scaffold planned apps, Firebase resources, schemas, or packages unless
  the user asks for implementation.
- Never add credentials, tokens, or real user data. Keep local secrets in
  ignored environment files and document required variable names without
  values.
- For Firestore changes, review both access rules and affected call sites.
  Validate invalid and unauthorized cases as well as successful behavior.
- Run the narrowest relevant check, then report commands and results. Do not
  run deployment commands unless explicitly requested.
- Do not silently change a decision listed as open in
  `docs/architecture.md`; ask the user or document the selected assumption in
  the change.
