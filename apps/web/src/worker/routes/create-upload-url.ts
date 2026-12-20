import { isAdmin } from "../access-auth.ts";
import { jsonResponse } from "../http.ts";
import { createUploadUrl } from "../r2-presign.ts";
import type { Env } from "../types.ts";
import { isAllowedImageType } from "../validation.ts";

export const uploadUrlPath = "/api/admin/upload-url";
const maxDeclaredFileSize = 10 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function handleCreateUploadUrl(
  request: Request,
  env: Env,
): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  if (!(await isAdmin(request, env, pathname))) {
    return jsonResponse({ error: "Admin access required" }, 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  if (!isRecord(body)) {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const { contentType, size } = body;
  if (
    typeof contentType !== "string" ||
    !isAllowedImageType(contentType)
  ) {
    return jsonResponse({ error: "Use JPEG, PNG, or WebP" }, 400);
  }

  if (
    typeof size !== "number" ||
    !Number.isFinite(size) ||
    size < 1 ||
    size > maxDeclaredFileSize
  ) {
    return jsonResponse(
      { error: "Image must be 10 MB or smaller" },
      400,
    );
  }

  return jsonResponse(await createUploadUrl(contentType, env));
}
