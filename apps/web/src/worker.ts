import { isAdmin } from "./worker/access-auth.ts";
import { jsonResponse } from "./worker/http.ts";
import { handleAdminCatalogue } from "./worker/routes/admin-catalogue.ts";
import {
  handleCreateUploadUrl,
  uploadUrlPath,
} from "./worker/routes/create-upload-url.ts";
import { handlePublicCatalogue } from "./worker/routes/public-catalogue.ts";
import type { Env } from "./worker/types.ts";

async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/catalogue" && request.method === "GET") {
    return handlePublicCatalogue(url, env);
  }
  if (url.pathname === uploadUrlPath) {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Not found" }, 404);
    }
    return handleCreateUploadUrl(request, env);
  }
  if (!url.pathname.startsWith("/api/admin/")) {
    return jsonResponse({ error: "Not found" }, 404);
  }
  return handleAdminCatalogue(request, env);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env);
      } catch (error) {
        console.error("API request failed", error);
        return jsonResponse(
          { error: "Request could not be completed" },
          500,
        );
      }
    }

    if (
      (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) &&
      !(await isAdmin(request, env, url.pathname))
    ) {
      return jsonResponse({ error: "Admin access required" }, 403);
    }

    return env.ASSETS.fetch(request);
  },
};
