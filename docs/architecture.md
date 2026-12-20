# POC architecture

## One deployable Worker

`apps/web` builds the static React experience and the `watchlist-generator` Worker. The Worker serves assets, the public catalogue endpoint, and `/api/admin/*`. The same Worker handles `/admin` portal requests. Cloudflare Access protects `/admin*` and `/api/admin/*`; the Worker independently verifies the Access JWT and checks the email against `ADMIN_EMAILS`.

## Catalogue and image lifecycle

The private `watchlist-staging` R2 bucket receives each new image. The Worker validates the declared MIME type, size, and file signature, reads the staged bytes back, checks them again, and writes a versioned image key into `watchlist-images`. The public bucket stores title JSON and image binaries. The public `GET /api/catalogue` reads published JSON objects; no title data is compiled into the page. An empty bucket produces an explicit empty state.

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
