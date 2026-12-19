import { defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "stream-discovery-media-api",
    entrypoint,
    compatibilityDate: "2026-12-19",
  },
});