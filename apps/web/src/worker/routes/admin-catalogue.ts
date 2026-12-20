import {
  deleteTitleRecord,
  getTitle,
  imageUrl,
  invalidateCatalogueCache,
  listCatalogue,
  saveTitle,
} from "../catalogue.ts";
import { isAdmin } from "../access-auth.ts";
import { jsonResponse } from "../http.ts";
import { deleteImage, publishImage } from "../image-storage.ts";
import type { Env, Title } from "../types.ts";
import {
  isAllowedImageType,
  isSafeTitleId,
  MAX_IMAGE_BYTES,
  validateTitle,
} from "../validation.ts";

function toTitle(
  env: Env,
  id: string,
  fields: Omit<Title, "id" | "imageKey" | "imageUrl" | "updatedAt">,
  imageKey: string,
): Title {
  return {
    id,
    ...fields,
    imageKey,
    imageUrl: imageUrl(env, imageKey),
    updatedAt: new Date().toISOString(),
  };
}

function validImageFile(image: FormDataEntryValue | null): image is File {
  return (
    image instanceof File &&
    isAllowedImageType(image.type) &&
    image.size >= 1 &&
    image.size <= MAX_IMAGE_BYTES
  );
}

function titleFieldsFromForm(form: FormData) {
  return validateTitle({
    title: form.get("title"),
    year: form.get("year"),
    kind: form.get("kind"),
    overview: form.get("overview"),
    services: String(form.get("services") ?? "")
      .split(",")
      .map((service) => service.trim())
      .filter(Boolean),
  });
}

async function createTitle(
  request: Request,
  requestUrl: URL,
  env: Env,
): Promise<Response> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_IMAGE_BYTES + 128 * 1024) {
    return jsonResponse({ error: "Image must be 5 MB or smaller." }, 413);
  }

  const form = await request.formData();
  const fields = titleFieldsFromForm(form);
  const image = form.get("image");
  if (!fields || !validImageFile(image)) {
    return jsonResponse(
      {
        error:
          "Enter valid title details and a JPEG, PNG, or WebP image up to 5 MB.",
      },
      400,
    );
  }

  const id = crypto.randomUUID();
  let imageKey: string | null = null;
  try {
    imageKey = await publishImage(env, id, image);
    if (!imageKey) {
      return jsonResponse(
        { error: "The file content does not match its image type." },
        415,
      );
    }

    const item = toTitle(env, id, fields, imageKey);
    await saveTitle(env, item);
    await invalidateCatalogueCache(requestUrl);
    return jsonResponse({ item }, 201);
  } catch (error) {
    if (imageKey) await Promise.allSettled([deleteImage(env, imageKey)]);
    console.error("catalogue publish failed", error);
    return jsonResponse(
      {
        error:
          "Could not publish this title. Check the R2 bindings and try again.",
      },
      500,
    );
  }
}

async function updateTitle(
  request: Request,
  requestUrl: URL,
  env: Env,
  id: string,
): Promise<Response> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_IMAGE_BYTES + 128 * 1024) {
    return jsonResponse({ error: "Image must be 5 MB or smaller." }, 413);
  }

  const contentType = request.headers.get("content-type") ?? "";
  let raw: unknown;
  let replacement: File | null = null;
  if (contentType.toLowerCase().startsWith("multipart/form-data")) {
    const form = await request.formData();
    raw = {
      title: form.get("title"),
      year: form.get("year"),
      kind: form.get("kind"),
      overview: form.get("overview"),
      services: String(form.get("services") ?? "")
        .split(",")
        .map((service) => service.trim())
        .filter(Boolean),
    };
    const image = form.get("image");
    if (image instanceof File && image.size > 0) replacement = image;
  } else {
    raw = await request.json().catch(() => null);
  }

  const fields = validateTitle(raw);
  if (!fields) return jsonResponse({ error: "Invalid title details" }, 400);
  if (
    replacement &&
    (replacement.size > MAX_IMAGE_BYTES ||
      !isAllowedImageType(replacement.type))
  ) {
    return jsonResponse(
      { error: "Use a JPEG, PNG, or WebP image up to 5 MB." },
      400,
    );
  }

  const old = await getTitle(env, id);
  if (!old) return jsonResponse({ error: "Title not found" }, 404);

  let nextImageKey = old.imageKey;
  if (replacement) {
    const replacementId = crypto.randomUUID();
    const publishedKey = await publishImage(env, replacementId, replacement);
    if (!publishedKey) {
      return jsonResponse(
        { error: "The file content does not match its image type." },
        415,
      );
    }
    nextImageKey = publishedKey;
  }

  const item = toTitle(env, old.id, fields, nextImageKey);
  try {
    await saveTitle(env, item);
    if (replacement && old.imageKey !== nextImageKey) {
      await deleteImage(env, old.imageKey).catch((error: unknown) =>
        console.warn("Old image cleanup failed", error),
      );
    }
    await invalidateCatalogueCache(requestUrl);
    return jsonResponse({ item });
  } catch (error) {
    if (replacement && nextImageKey !== old.imageKey) {
      await Promise.allSettled([deleteImage(env, nextImageKey)]);
    }
    throw error;
  }
}

async function removeTitle(
  requestUrl: URL,
  env: Env,
  id: string,
): Promise<Response> {
  const item = await getTitle(env, id);
  if (!item) return jsonResponse({ error: "Title not found" }, 404);

  await deleteTitleRecord(env, id);
  await deleteImage(env, item.imageKey);
  await invalidateCatalogueCache(requestUrl);
  return jsonResponse({ ok: true });
}

export async function handleAdminCatalogue(
  request: Request,
  env: Env,
): Promise<Response> {
  const requestUrl = new URL(request.url);
  const path = requestUrl.pathname;
  if (!(await isAdmin(request, env, path))) {
    return jsonResponse({ error: "Admin access required" }, 403);
  }

  if (path === "/api/admin/titles" && request.method === "GET") {
    return jsonResponse({ items: await listCatalogue(env) });
  }
  if (path === "/api/admin/titles" && request.method === "POST") {
    return createTitle(request, requestUrl, env);
  }

  const match = path.match(/^\/api\/admin\/titles\/([\w-]+)$/);
  if (match && !isSafeTitleId(match[1])) {
    return jsonResponse({ error: "Invalid title ID" }, 400);
  }
  if (!match) return jsonResponse({ error: "Not found" }, 404);

  if (request.method === "PUT") {
    return updateTitle(request, requestUrl, env, match[1]);
  }
  if (request.method === "DELETE") {
    return removeTitle(requestUrl, env, match[1]);
  }
  return jsonResponse({ error: "Not found" }, 404);
}
