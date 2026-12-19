import { AwsClient } from "aws4fetch";
import { createRemoteJWKSet, jwtVerify } from "jose";

interface Env {
  // Add these in this Worker’s Settings → Variables and Secrets.
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;

  // Cloudflare Access settings for protecting your admin app/API.
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ADMIN_EMAILS: string;

  // Example: http://localhost:5173 during local development.
  ALLOWED_ORIGIN: string;

  // The exact public URL shown in R2, e.g. https://pub-abc123.r2.dev
  IMAGE_PUBLIC_BASE_URL: string;
}

const bucketName = "watchlist-images";
const maxFileSize = 10 * 1024 * 1024;
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

function response(data: unknown, status: number, origin: string): Response {
  return Response.json(data, {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
      "Cache-Control": "no-store",
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";

    if (origin !== env.ALLOWED_ORIGIN) {
      return new Response("Origin not allowed", { status: 403 });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Credentials": "true",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "3600",
          "Vary": "Origin",
        },
      });
    }

    const url = new URL(request.url);
    if (url.pathname !== "/api/admin/upload-url" || request.method !== "POST") {
      return response({ error: "Not found" }, 404, origin);
    }

    // Validate that Cloudflare Access authenticated this request.
    const token = request.headers.get("Cf-Access-Jwt-Assertion");
    if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
      return response({ error: "Unauthorized" }, 401, origin);
    }

    try {
      const jwks = createRemoteJWKSet(
        new URL(`${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`),
      );

      const { payload } = await jwtVerify(token, jwks, {
        issuer: env.ACCESS_TEAM_DOMAIN,
        audience: env.ACCESS_AUD,
      });

      const email = String(payload.email ?? "").toLowerCase();
      const admins = env.ADMIN_EMAILS
        .split(",")
        .map((value) => value.trim().toLowerCase());

      if (!email || !admins.includes(email)) {
        return response({ error: "Admin access required" }, 403, origin);
      }
    } catch {
      return response({ error: "Invalid Access token" }, 401, origin);
    }

    let input: { contentType?: string; size?: number };

    try {
      input = await request.json();
    } catch {
      return response({ error: "Invalid JSON" }, 400, origin);
    }

    if (!input.contentType || !allowedTypes.has(input.contentType)) {
      return response({ error: "Use JPEG, PNG, or WebP" }, 400, origin);
    }

    if (!input.size || input.size < 1 || input.size > maxFileSize) {
      return response({ error: "Image must be 10 MB or smaller" }, 400, origin);
    }

    const extension: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };

    const key = `titles/${crypto.randomUUID()}.${extension[input.contentType]}`;

    const objectUrl = new URL(
      `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucketName}/${key}`,
    );
    objectUrl.searchParams.set("X-Amz-Expires", "300");

    const r2Signer = new AwsClient({
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      region: "auto",
      service: "s3",
    });

    const signed = await r2Signer.sign(
      new Request(objectUrl, {
        method: "PUT",
        headers: { "Content-Type": input.contentType },
      }),
      { aws: { signQuery: true, allHeaders: true } },
    );

    return response(
      {
        uploadUrl: signed.url,
        key,
        imageUrl: `${env.IMAGE_PUBLIC_BASE_URL}/${key}`,
        expiresInSeconds: 300,
      },
      200,
      origin,
    );
  },
};