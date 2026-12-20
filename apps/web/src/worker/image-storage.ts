import type { Env } from "./types.ts";
import { MAX_IMAGE_BYTES, sniffImageType } from "./validation.ts";

function extensionFor(contentType: string): string {
  return contentType === "image/jpeg" ? "jpg" : contentType.slice(6);
}

export async function publishImage(
  env: Env,
  id: string,
  image: File,
): Promise<string | null> {
  const body = await image.arrayBuffer();
  const detected = sniffImageType(new Uint8Array(body));
  if (detected !== image.type) return null;

  const extension = extensionFor(detected);
  const stageKey = `pending/${id}.${extension}`;
  const imageKey = `images/${id}.${extension}`;

  try {
    await env.STAGING_BUCKET.put(stageKey, body, {
      httpMetadata: { contentType: detected },
    });
    const staged = await env.STAGING_BUCKET.get(stageKey);
    if (!staged) throw new Error("Staged image missing");

    const verified = await staged.arrayBuffer();
    if (
      verified.byteLength > MAX_IMAGE_BYTES ||
      sniffImageType(new Uint8Array(verified)) !== detected
    ) {
      throw new Error("Staged image validation failed");
    }

    await env.PUBLIC_BUCKET.put(imageKey, verified, {
      httpMetadata: {
        contentType: detected,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
    await env.STAGING_BUCKET.delete(stageKey);
    return imageKey;
  } catch (error) {
    await Promise.allSettled([
      env.STAGING_BUCKET.delete(stageKey),
      env.PUBLIC_BUCKET.delete(imageKey),
    ]);
    throw error;
  }
}

export async function deleteImage(env: Env, key: string): Promise<void> {
  await env.PUBLIC_BUCKET.delete(key);
}
