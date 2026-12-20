import { AwsClient } from "aws4fetch";
import { imageUrl } from "./catalogue.ts";
import type { Env, ImageContentType, UploadUrlResult } from "./types.ts";

const bucketName = "watchlist-images";
const extensions: Record<ImageContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function createUploadUrl(
  contentType: ImageContentType,
  env: Env,
): Promise<UploadUrlResult> {
  const key = `titles/${crypto.randomUUID()}.${extensions[contentType]}`;
  const objectUrl = new URL(
    `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucketName}/${key}`,
  );
  objectUrl.searchParams.set("X-Amz-Expires", "300");

  const signer = new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    region: "auto",
    service: "s3",
  });
  const signed = await signer.sign(
    new Request(objectUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
    }),
    { aws: { signQuery: true, allHeaders: true } },
  );

  return {
    uploadUrl: signed.url,
    key,
    imageUrl: imageUrl(env, key),
    expiresInSeconds: 300,
  };
}
