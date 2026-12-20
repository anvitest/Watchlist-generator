# POC delivery plan

The requested phases are implemented in this source bundle; production setup and deployment are still owner-operated.

1. **Public web:** React assets and the Worker deploy together as `watchlist-generator`.
2. **Media management:** `/admin` and `/api/admin/*` are served by the same Worker. Cloudflare Access gates both paths and the API also validates the Access JWT and admin email.
3. **Dynamic catalogue:** Worker reads title JSON from the public R2 bucket. Admin uploads are checked, staged privately, validated from stored bytes, then published as immutable image keys plus title metadata.
4. **Image delivery:** UI uses fixed Cloudflare transformation widths through the Worker hostname. The R2 public origin is allowlisted; see setup notes for enabling the URL transformation feature and confirming the bucket's `r2.dev` endpoint.
5. **User data:** Google sign-in, user profile, optional country, OTT preference checkboxes, ratings, favourites, watched/planned status, custom lists, Firestore rules, and account-data deletion are included.

## Existing deployment ownership

`.github/workflows/deploy.yml` remains the only deployment workflow. It builds and deploys `apps/web` on pushes to `main`. The Worker name is defined in `apps/web/cloudflare.config.ts`. Do not configure an additional Cloudflare Workers Builds pipeline for the same project.

The source bundle does not deploy or change Cloudflare resources. Follow [setup.md](./setup.md) to create the two buckets, set Worker secrets, configure Access and Firebase, then push after you are ready.
