import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/worker.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "watchlist-generator",
		compatibilityDate: "2026-12-19",
		entrypoint,
		workersDev: true,
		previewUrls: false,
		env: {
			R2_BUCKET: bindings.r2({ name: "watchlist-images" }),
			UPLOAD_SECRET: bindings.secret(),
			IMAGE_PUBLIC_BASE_URL: bindings.text(
				"https://pub-df0bc8c42abf4fea8a963feffdf3dc5f.r2.dev"
			),
		},
		assets: {
			notFoundHandling: "single-page-application",
		},
	},
});
