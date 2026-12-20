import { getCachedCatalogue } from "../catalogue.ts";
import { jsonResponse } from "../http.ts";
import type { Env } from "../types.ts";

export async function handlePublicCatalogue(
  requestUrl: URL,
  env: Env,
): Promise<Response> {
  if (requestUrl.pathname === "/api/catalogue") {
    return getCachedCatalogue(requestUrl, env);
  }
  return jsonResponse({ error: "Not found" }, 404);
}
