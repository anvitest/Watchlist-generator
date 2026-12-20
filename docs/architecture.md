# POC architecture

## One Worker and deployment

`apps/web` builds the static React experience and the `watchlist-generator` Worker. It serves assets, the public catalogue endpoint, `/api/admin/*`, and `/admin` portal requests. Cloudflare Access protects the admin surface; the Worker verifies the Access JWT against `AUD_TAG_FOR_ADMIN` on `/admin*` and `AUD_TAG_FOR_API` on `/api/admin/*`, then checks the email against `ADMIN_EMAILS`.

The Worker entrypoint is `apps/web/src/worker.ts`. Its `src/worker/` modules separate Access authentication, validation, catalogue operations, image/R2 storage, and route handling. Admin image uploads go through the Worker so it can validate file bytes and size before publishing images.

`POST /api/admin/upload-url` also returns a five-minute presigned URL for direct uploads to `watchlist-images`. Its size check uses the caller-reported size and does not enforce a maximum at R2. The current title-management UI continues to upload through the Worker’s byte-validation and staging flow; do not treat the presigned endpoint's size check as an upload limit.

## Web catalogue and image lifecycle

The `apps/web` Worker accepts title images into the private `watchlist-staging` R2 bucket. It validates the MIME type, actual size, and file signature, reads the staged bytes back, checks them again, and writes a versioned image key into `watchlist-images`. The public bucket stores title JSON and image binaries. The public `GET /api/catalogue` reads published JSON objects; no title data is compiled into the page. An empty bucket produces an explicit empty state.

Images render through fixed Cloudflare URL transformation widths (320, 640, 960), with the R2 public host allowlisted in the Worker config. Published image keys are immutable so browsers and Cloudflare can cache them. The catalogue API is briefly cached to reduce repeated R2 listing reads; admin changes invalidate the current edge cache and other locations refresh within the short TTL.

## User accounts and private data

Firebase Google Authentication identifies public users. Name, email, and profile image come from the Google profile; country is optional and entered by the user. Firestore stores `users/{uid}`, `users/{uid}/titleStates/{titleId}`, and `users/{uid}/lists/{listId}/items/{titleId}`. Rules require the matching Firebase UID. User streaming-service selections are preferences only, not proof of access. The app never asks for OTT passwords. Account deletion removes app data and then deletes the Firebase account; Firebase may request a fresh Google login first.

## Security boundaries

- R2 staging is private. Only the Worker can write published images and catalogue records.
- Public poster URLs are intentionally readable. Do not upload images that must remain private.
- Cloudflare Access is only the admin perimeter; it is not a Firebase user identity.
- The browser has Firebase's public web configuration but no service-account credentials or R2 credentials.
- Firestore rules are the authorization boundary for all personal data.
- There is no video streaming, image scraping, or OTT account integration in this POC.
