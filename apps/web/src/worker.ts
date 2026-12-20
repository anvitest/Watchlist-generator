import { createRemoteJWKSet, jwtVerify } from "jose";

interface Title { id: string; title: string; year: number; kind: "Movie" | "Series"; overview: string; services: string[]; imageKey: string; imageUrl: string; updatedAt: string; }
interface Bucket {
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<{ objects: Array<{ key: string; uploaded: Date }>; truncated: boolean; cursor?: string }>;
  get(key: string): Promise<{ json<T>(): Promise<T>; arrayBuffer(): Promise<ArrayBuffer> } | null>;
  put(key: string, value: string | ArrayBuffer, options?: { httpMetadata?: { contentType?: string; cacheControl?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  STAGING_BUCKET: Bucket; PUBLIC_BUCKET: Bucket;
  IMAGE_PUBLIC_BASE_URL: string; ACCESS_TEAM_DOMAIN: string; ACCESS_AUD: string; ADMIN_EMAILS: string;
  LOCAL_ADMIN_BYPASS?: string;
}
const edgeCache = () => (globalThis.caches as unknown as { default: Cache }).default;
const MAX_BYTES = 5 * 1024 * 1024;
const types = new Set(["image/jpeg", "image/png", "image/webp"]);
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const safeId = (s: string) => /^[a-zA-Z0-9_-]{1,80}$/.test(s);

async function isAdmin(request: Request, env: Env): Promise<boolean> {
  if (env.LOCAL_ADMIN_BYPASS === "true" && new URL(request.url).hostname === "localhost") return true;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD || !env.ADMIN_EMAILS) return false;
  try {
    const issuer = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, "");
    const jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
    const { payload } = await jwtVerify(token, jwks, { issuer, audience: env.ACCESS_AUD });
    const email = String(payload.email ?? "").toLowerCase();
    return env.ADMIN_EMAILS.split(",").map((x) => x.trim().toLowerCase()).includes(email);
  } catch { return false; }
}
function imageUrl(env: Env, key: string) { return `${env.IMAGE_PUBLIC_BASE_URL.replace(/\/$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`; }
async function catalogue(env: Env) {
  const keys: string[] = []; let cursor: string | undefined;
  do {
    const page = await env.PUBLIC_BUCKET.list({ prefix: "catalogue/", limit: 1000, ...(cursor ? { cursor } : {}) });
    keys.push(...page.objects.filter((o) => o.key.endsWith(".json")).map((o) => o.key));
    if (page.truncated && !page.cursor) throw new Error("R2 catalogue listing omitted its continuation cursor");
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const rows = await Promise.all(keys.map(async (key) => {
    try { return await (await env.PUBLIC_BUCKET.get(key))?.json<Title>(); } catch { return undefined; }
  }));
  return rows.filter((x): x is Title => Boolean(x)).sort((a, b) => a.title.localeCompare(b.title));
}
function sniff(bytes: Uint8Array): string | undefined {
  if (bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
}
function validTitle(value: unknown): Omit<Title, "id" | "imageKey" | "imageUrl" | "updatedAt"> | null {
  if (!value || typeof value !== "object") return null;
  const x = value as Record<string, unknown>;
  const title = typeof x.title === "string" ? x.title.trim() : "";
  const overview = typeof x.overview === "string" ? x.overview.trim() : "";
  const year = Number(x.year); const kind = x.kind === "Series" ? "Series" : "Movie";
  const services = Array.isArray(x.services) ? x.services.filter((s): s is string => typeof s === "string").slice(0, 10) : [];
  if (!title || title.length > 120 || !Number.isInteger(year) || year < 1888 || year > 2200 || overview.length > 2000) return null;
  return { title, year, kind, overview, services };
}
async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url); const path = url.pathname;
  if (path === "/api/catalogue" && request.method === "GET") {
    const cache = edgeCache(); const cacheKey = new Request(new URL("/api/catalogue", url.origin));
    const hit = await cache.match(cacheKey); if (hit) return hit;
    const response = Response.json({ items: await catalogue(env) }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60" } });
    await cache.put(cacheKey, response.clone()); return response;
  }
  if (!path.startsWith("/api/admin/")) return json({ error: "Not found" }, 404);
  if (!(await isAdmin(request, env))) return json({ error: "Admin access required" }, 403);
  if (path === "/api/admin/titles" && request.method === "GET") return json({ items: await catalogue(env) });
  if (path === "/api/admin/titles" && request.method === "POST") {
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength > MAX_BYTES + 128 * 1024) return json({ error: "Image must be 5 MB or smaller." }, 413);
    const form = await request.formData(); const fields = validTitle({ title: form.get("title"), year: form.get("year"), kind: form.get("kind"), overview: form.get("overview"), services: String(form.get("services") ?? "").split(",").map((s) => s.trim()).filter(Boolean) });
    const image = form.get("image");
    if (!fields || !(image instanceof File) || !types.has(image.type) || image.size < 1 || image.size > MAX_BYTES) return json({ error: "Enter valid title details and a JPEG, PNG, or WebP image up to 5 MB." }, 400);
    const id = crypto.randomUUID(); const ext = image.type === "image/jpeg" ? "jpg" : image.type.slice(6); const stageKey = `pending/${id}.${ext}`; const imageKey = `images/${id}.${ext}`;
    const body = await image.arrayBuffer(); const detected = sniff(new Uint8Array(body));
    if (detected !== image.type) return json({ error: "The file content does not match its image type." }, 415);
    try {
      await env.STAGING_BUCKET.put(stageKey, body, { httpMetadata: { contentType: detected } });
      const staged = await env.STAGING_BUCKET.get(stageKey); if (!staged) throw new Error("Staged image missing");
      const verified = await staged.arrayBuffer(); if (verified.byteLength > MAX_BYTES || sniff(new Uint8Array(verified)) !== detected) throw new Error("Staged image validation failed");
      await env.PUBLIC_BUCKET.put(imageKey, verified, { httpMetadata: { contentType: detected, cacheControl: "public, max-age=31536000, immutable" } });
      const item: Title = { id, ...fields, imageKey, imageUrl: imageUrl(env, imageKey), updatedAt: new Date().toISOString() };
      await env.PUBLIC_BUCKET.put(`catalogue/${id}.json`, JSON.stringify(item), { httpMetadata: { contentType: "application/json", cacheControl: "public, max-age=60" } });
      await env.STAGING_BUCKET.delete(stageKey);
      await edgeCache().delete(new Request(new URL("/api/catalogue", url.origin)));
      return json({ item }, 201);
    } catch (e) { await Promise.allSettled([env.STAGING_BUCKET.delete(stageKey), env.PUBLIC_BUCKET.delete(imageKey)]); console.error("catalogue publish failed", e); return json({ error: "Could not publish this title. Check the R2 bindings and try again." }, 500); }
  }
  const match = path.match(/^\/api\/admin\/titles\/([\w-]+)$/);
  if (match && !safeId(match[1])) return json({ error: "Invalid title ID" }, 400);
  if (match && request.method === "PUT") {
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength > MAX_BYTES + 128 * 1024) return json({ error: "Image must be 5 MB or smaller." }, 413);
    const contentType = request.headers.get("content-type") ?? "";
    let raw: unknown; let replacement: File | null = null;
    if (contentType.toLowerCase().startsWith("multipart/form-data")) {
      const form = await request.formData();
      raw = { title: form.get("title"), year: form.get("year"), kind: form.get("kind"), overview: form.get("overview"), services: String(form.get("services") ?? "").split(",").map((service) => service.trim()).filter(Boolean) };
      const image = form.get("image"); if (image instanceof File && image.size > 0) replacement = image;
    } else raw = await request.json().catch(() => null);
    const fields = validTitle(raw); if (!fields) return json({ error: "Invalid title details" }, 400);
    if (replacement && (replacement.size > MAX_BYTES || !types.has(replacement.type))) return json({ error: "Use a JPEG, PNG, or WebP image up to 5 MB." }, 400);
    const key = `catalogue/${match[1]}.json`; const found = await env.PUBLIC_BUCKET.get(key); if (!found) return json({ error: "Title not found" }, 404);
    const old = await found.json<Title>(); let nextImageKey = old.imageKey; let stageKey: string | undefined; let replacementPublished = false;
    try {
      if (replacement) {
        const body = await replacement.arrayBuffer(); const detected = sniff(new Uint8Array(body));
        if (detected !== replacement.type) return json({ error: "The file content does not match its image type." }, 415);
        const id = crypto.randomUUID(); const ext = detected === "image/jpeg" ? "jpg" : detected.slice(6);
        stageKey = `pending/${id}.${ext}`; nextImageKey = `images/${id}.${ext}`;
        await env.STAGING_BUCKET.put(stageKey, body, { httpMetadata: { contentType: detected } });
        const staged = await env.STAGING_BUCKET.get(stageKey); if (!staged) throw new Error("Staged replacement image missing");
        const verified = await staged.arrayBuffer();
        if (verified.byteLength > MAX_BYTES || sniff(new Uint8Array(verified)) !== detected) throw new Error("Staged replacement image validation failed");
        await env.PUBLIC_BUCKET.put(nextImageKey, verified, { httpMetadata: { contentType: detected, cacheControl: "public, max-age=31536000, immutable" } });
        replacementPublished = true;
      }
      const item: Title = { ...old, ...fields, imageKey: nextImageKey, imageUrl: imageUrl(env, nextImageKey), updatedAt: new Date().toISOString() };
      await env.PUBLIC_BUCKET.put(key, JSON.stringify(item), { httpMetadata: { contentType: "application/json", cacheControl: "public, max-age=60" } });
      if (replacement && old.imageKey !== nextImageKey) await env.PUBLIC_BUCKET.delete(old.imageKey).catch((error) => console.warn("Old image cleanup failed", error));
      if (stageKey) await env.STAGING_BUCKET.delete(stageKey);
      await edgeCache().delete(new Request(new URL("/api/catalogue", url.origin))); return json({ item });
    } catch (error) {
      if (stageKey) await env.STAGING_BUCKET.delete(stageKey).catch(() => {});
      if (replacementPublished) await env.PUBLIC_BUCKET.delete(nextImageKey).catch(() => {});
      throw error;
    }
  }
  if (match && request.method === "DELETE") {
    const key = `catalogue/${match[1]}.json`; const found = await env.PUBLIC_BUCKET.get(key); if (!found) return json({ error: "Title not found" }, 404);
    const item = await found.json<Title>(); await env.PUBLIC_BUCKET.delete(key); await env.PUBLIC_BUCKET.delete(item.imageKey); await edgeCache().delete(new Request(new URL("/api/catalogue", url.origin))); return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
}
export default { async fetch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) { try { return await handleApi(request, env); } catch (e) { console.error("API request failed", e); return json({ error: "Request could not be completed" }, 500); } }
  return env.ASSETS.fetch(request);
} };
