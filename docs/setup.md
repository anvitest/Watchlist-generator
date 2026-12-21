# Owner setup checklist

## 1. Firebase Google sign-in and Firestore

1. Create or select a Firebase project and register a Web app.
2. Enable **Google** under Authentication → Sign-in method. Add your eventual `workers.dev` hostname under Authentication → Settings → Authorized domains.
3. Create the Firestore database and publish the repository's `firestore.rules`.
4. Copy `apps/web/.env.example` to `.env.local` and fill the Firebase web app values (`apiKey`, `authDomain`, `projectId`, and `appId`). These client values identify the Firebase project; they are not service-account secrets.
5. Start `pnpm dev`. Without the variables, public browsing still works. For a local app test against emulators, set `VITE_FIREBASE_PROJECT_ID=demo-watchlist` in `.env.local`, set `VITE_USE_FIREBASE_EMULATOR=true`, and run `pnpm firebase:emulators`; the Firebase emulator UI is at `http://127.0.0.1:4000`. Run `pnpm test:firestore` to launch the Firestore emulator and exercise the owner-only rules. The emulator requires Java.

## 2. R2 buckets

Create two R2 buckets in the account used by the Worker:

- `watchlist-staging`: private; do not enable `r2.dev`.
- `watchlist-images`: enable its public `r2.dev` endpoint for this POC and copy the exact URL, such as `https://pub-…r2.dev`.

Update the `allowedOrigins` host in `apps/web/cloudflare.config.ts` to the hostname from that URL. Configure the `IMAGE_PUBLIC_BASE_URL` Worker secret with the full URL including `https://`. The bucket binding names are already declared in the Worker config. The title-management UI uploads through Worker bindings, so those requests do not need bucket CORS. If a browser uses the optional presigned upload endpoint, configure bucket CORS to allow the web origin, `PUT`, and the `Content-Type` header.

For the optional presigned upload endpoint, create an R2 API token scoped to `watchlist-images` with object-write permission. Set its account ID, access key ID, and secret access key as Worker secrets; never store the values in source.

## 3. Cloudflare Access and Worker secrets

Configure Cloudflare Access applications/policies for the Worker hostname covering `/admin*` and `/api/admin/*`. Allow only your administrator identity. Set the corresponding Worker secrets:

- `ACCESS_TEAM_DOMAIN`: `https://<team-name>.cloudflareaccess.com`.
- `AUD_TAG_FOR_ADMIN`: the Access AUD tag for `/admin*`.
- `AUD_TAG_FOR_API`: the Access AUD tag for `/api/admin/*`.
- `ADMIN_EMAILS`: comma-separated lowercase admin email addresses.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`: scoped R2 API credentials for the presigned upload endpoint.

The Worker selects the audience tag by request path, validates the signed Access assertion, and checks the email allowlist. `ACCESS_AUD` is not required. `IMAGE_PUBLIC_BASE_URL` is configured with the R2 bucket in section 2. Do not add an admin bypass secret to production. In development mode, the Worker enables a local bypass only when the request host is localhost. Production builds set `LOCAL_ADMIN_BYPASS` to false.

## 4. Image transformations

`cloudflare.config.ts` enables URL transformations for this Worker and allowlists only the R2 host. The frontend uses fixed widths (320, 640, 960) to avoid uncontrolled transform variants. The first transformed response is processed and then cached by Cloudflare; test production behavior only after deployment. Direct `r2.dev` URLs are used as image sources, while the browser requests transformed images from the Worker hostname.

## 5. GitHub deployment

Keep the existing repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; the token needs permission to deploy Workers. The workflow builds and deploys only `apps/web` as `watchlist-generator`. Its production deploy uses the repository's generated Worker configuration as authoritative, replacing conflicting remote Worker configuration. During the build it reads `VITE_FIREBASE_API_KEY` from GitHub Actions secrets and `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID` from repository variables. These values are embedded in the public client bundle. Set them in GitHub with those exact names so the deployed app can connect to Firebase. Set the runtime Worker secrets in the Cloudflare dashboard; do not put their values in source or duplicate them as plaintext Worker variables. Do not create a second Worker deployment pipeline.

## 6. First end-to-end check

1. Run the site locally and confirm it shows the catalogue empty state.
2. Publish one sample title from `/admin` locally with the local-only bypass. Verify the R2 staging and published bindings are available to local development. Local simulated R2 is isolated from your Cloudflare account.
3. Sign in with a Google test account, save a rating/favourite, create a list, and verify records appear only under that user's UID in Firestore.
4. After configuring Cloudflare Access and Worker secrets, use `/admin` on the deployed hostname to publish a test poster. Confirm the public catalogue renders it and the browser requests transformed URLs on `watchlist-generator`.
5. Delete the test title and test user account when finished.
