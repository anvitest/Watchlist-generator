# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Admin image uploads

The `/admin` page manages image objects throughout the `R2_BUCKET` binding; newly uploaded objects use the `images/` prefix. `GET /api/images` returns up to 50 entries per page with a continuation cursor; `POST /api/images` adds an image using `title`, `details`, and `image` multipart fields; `PUT /api/images` updates an existing `key` and its `title`/`details`, with an optional replacement `image`. Replacing a file validates PNG, JPEG, or WebP content and enforces a 5 MB limit. Metadata-only edits preserve the existing object bytes. Older objects without title/details metadata use the filename as the title and an empty details value. Public image URLs use the `IMAGE_PUBLIC_BASE_URL` variable; the supplied `r2.dev` address is for public reads only.

Listing, uploading, and editing all require the Worker-side `UPLOAD_SECRET` binding and an `Authorization: Bearer …` header. Set a high-entropy temporary value out of band as a Cloudflare Worker secret (for example, `wrangler secret put UPLOAD_SECRET`); never put it in `vars`, `.env`, or Vite client configuration, and remove or rotate it when uploads are finished. The admin form keeps the value in page memory only and sends it only in the request header. The admin page is reachable on the account's `workers.dev` hostname, but API operations fail closed unless the secret is configured and matches. `workers_dev` is enabled and preview URLs remain disabled. No Cloudflare resources or secrets are provisioned by this repository.

Before deploying, verify that the `watchlist-images` bucket and supplied public-read `r2.dev` URL are ready. In the Cloudflare dashboard, `R2_BUCKET` must be an R2 bucket binding targeting `watchlist-images`, not a plain text variable; remove/replace any plain `R2_BUCKET` variable that was created.

The currently deployed Worker may still show Cloudflare's Hello World starter until this repository's Worker is deployed; these source changes do not update a live deployment.

Focused Worker tests: `pnpm test:worker`.
