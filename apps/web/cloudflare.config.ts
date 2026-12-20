import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "watchlist-generator",
    entrypoint,
    compatibilityDate: "2026-12-19",
    workersDev: true,
    previewUrls: false,
    assets: { notFoundHandling: "single-page-application" },
    images: {
      urlTransformations: {
        enabled: true,
        // Limit image fetching to this R2 public bucket host.
        allowedOrigins: ["pub-df0bc8c42abf4fea8a963feffdf3dc5f.r2.dev"],
      },
    },
    env: {
      STAGING_BUCKET: bindings.r2({ name: "watchlist-staging" }),
      PUBLIC_BUCKET: bindings.r2({ name: "watchlist-images" }),
      IMAGE_PUBLIC_BASE_URL: bindings.secret(),
      ACCESS_TEAM_DOMAIN: bindings.secret(),
      ACCESS_AUD: bindings.secret(),
      ADMIN_EMAILS: bindings.secret(),
      LOCAL_ADMIN_BYPASS: bindings.text(mode === "development" ? "true" : "false"),
    },
  },
}));
