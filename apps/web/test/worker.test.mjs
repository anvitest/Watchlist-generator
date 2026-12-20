import assert from "node:assert/strict";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import worker from "../src/worker.ts";

function makeBucket(seed = []) {
  const objects = new Map(seed.map(([key, value]) => [key, value]));
  return {
    objects,
    async put(key, value, options = {}) { objects.set(key, { body: typeof value === "string" ? value : new Uint8Array(value), options }); },
    async get(key) {
      const item = objects.get(key); if (!item) return null;
      return { async json() { return JSON.parse(String(item.body)); }, async arrayBuffer() { const b = item.body; return typeof b === "string" ? new TextEncoder().encode(b).buffer : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } };
    },
    async list({ prefix = "", limit = 1000 } = {}) { return { objects: [...objects.keys()].filter((key) => key.startsWith(prefix)).slice(0, limit).map((key) => ({ key })), truncated: false }; },
    async delete(key) { objects.delete(key); },
  };
}
const cacheStore = new Map();
globalThis.caches = { default: { async match(req) { return cacheStore.get(new URL(req.url).pathname)?.clone(); }, async put(req, response) { cacheStore.set(new URL(req.url).pathname, response.clone()); }, async delete(req) { return cacheStore.delete(new URL(req.url).pathname); } } };
function env(publicSeed = []) { return { PUBLIC_BUCKET: makeBucket(publicSeed), STAGING_BUCKET: makeBucket(), IMAGE_PUBLIC_BASE_URL: "https://pub-example.r2.dev", ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com", R2_ACCOUNT_ID: "test-account", R2_ACCESS_KEY_ID: "test-access-key", R2_SECRET_ACCESS_KEY: "test-secret-key", AUD_TAG_FOR_ADMIN: "admin-audience", AUD_TAG_FOR_API: "api-audience", ADMIN_EMAILS: "admin@example.com", ASSETS: { async fetch() { return new Response("web asset"); } } }; }

test("public catalogue reads only published title JSON and caches it briefly", async () => {
  cacheStore.clear();
  const item = { id: "one", title: "Example", year: 2024, imageUrl: "https://pub-example.r2.dev/images/one.jpg" };
  const e = env([["catalogue/one.json", { body: JSON.stringify(item) }]]);
  const response = await worker.fetch(new Request("https://watchlist-generator.workers.dev/api/catalogue"), e);
  const body = await response.json();
  assert.equal(response.status, 200); assert.equal(body.items.length, 1); assert.equal(body.items[0].title, "Example");
  assert.match(response.headers.get("cache-control"), /max-age=30/);
});

test("an empty R2 catalogue returns a valid empty collection", async () => {
  cacheStore.clear(); const response = await worker.fetch(new Request("https://watchlist-generator.workers.dev/api/catalogue"), env());
  assert.deepEqual(await response.json(), { items: [] });
});

test("admin API rejects requests without a Cloudflare Access identity", async () => {
  const response = await worker.fetch(new Request("https://watchlist-generator.workers.dev/api/admin/titles"), env());
  assert.equal(response.status, 403); assert.equal((await response.json()).error, "Admin access required");
});

test("public non-API routes are served from the static app", async () => {
  const response = await worker.fetch(new Request("https://watchlist-generator.workers.dev/"), env());
  assert.equal(await response.text(), "web asset");
});

test("admin routes require the audience configured for their path", async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  Object.assign(jwk, { kid: "test-key", alg: "RS256", use: "sig" });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "https://team.cloudflareaccess.com/cdn-cgi/access/certs") {
      return Response.json({ keys: [jwk] });
    }
    return originalFetch(input, init);
  };

  try {
    async function tokenFor(audience) {
      return new SignJWT({ email: "admin@example.com" })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer("https://team.cloudflareaccess.com")
        .setAudience(audience)
        .setExpirationTime("2m")
        .sign(privateKey);
    }

    const adminToken = await tokenFor("admin-audience");
    const adminPage = await worker.fetch(new Request(
      "https://watchlist-generator.workers.dev/admin",
      { headers: { "Cf-Access-Jwt-Assertion": adminToken } },
    ), env());
    const deniedApi = await worker.fetch(new Request(
      "https://watchlist-generator.workers.dev/api/admin/titles",
      { headers: { "Cf-Access-Jwt-Assertion": adminToken } },
    ), env());
    const apiToken = await tokenFor("api-audience");
    const adminApi = await worker.fetch(new Request(
      "https://watchlist-generator.workers.dev/api/admin/titles",
      { headers: { "Cf-Access-Jwt-Assertion": apiToken } },
    ), env());
    const deniedPage = await worker.fetch(new Request(
      "https://watchlist-generator.workers.dev/admin",
      { headers: { "Cf-Access-Jwt-Assertion": apiToken } },
    ), env());

    assert.equal(adminPage.status, 200);
    assert.equal(deniedApi.status, 403);
    assert.equal(adminApi.status, 200);
    assert.equal(deniedPage.status, 403);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the media API creates short-lived upload URLs on the web Worker", async () => {
  const e = env();
  e.LOCAL_ADMIN_BYPASS = "true";
  const response = await worker.fetch(
    new Request("http://localhost:5173/api/admin/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentType: "image/png", size: 1024 }),
    }),
    e,
  );
  const result = await response.json();
  const uploadUrl = new URL(result.uploadUrl);

  assert.equal(response.status, 200);
  assert.match(result.key, /^titles\/[0-9a-f-]+\.png$/);
  assert.equal(uploadUrl.hostname, "test-account.r2.cloudflarestorage.com");
  assert.equal(uploadUrl.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(result.expiresInSeconds, 300);
});

test("the media API rejects an invalid declared upload size", async () => {
  const e = env();
  e.LOCAL_ADMIN_BYPASS = "true";
  const response = await worker.fetch(
    new Request("http://localhost:5173/api/admin/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contentType: "image/png",
        size: 10 * 1024 * 1024 + 1,
      }),
    }),
    e,
  );

  assert.equal(response.status, 400);
});

test("the media upload URL route only accepts POST", async () => {
  const response = await worker.fetch(
    new Request("https://watchlist-generator.workers.dev/api/admin/upload-url"),
    env(),
  );

  assert.equal(response.status, 404);
});

test("admin upload stages, validates, and publishes the image and title", async () => {
  cacheStore.clear(); const e = env(); e.LOCAL_ADMIN_BYPASS = "true";
  const form = new FormData(); form.set("title", "Pilot Feature"); form.set("year", "2025"); form.set("kind", "Movie"); form.set("overview", "A sample description"); form.set("services", "Netflix, Prime Video");
  form.set("image", new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" }), "poster.png");
  const response = await worker.fetch(new Request("http://localhost:5173/api/admin/titles", { method: "POST", body: form }), e);
  const { item } = await response.json();
  assert.equal(response.status, 201); assert.equal(item.title, "Pilot Feature");
  assert.equal(e.STAGING_BUCKET.objects.size, 0);
  assert.ok(e.PUBLIC_BUCKET.objects.has(item.imageKey));
  assert.ok(e.PUBLIC_BUCKET.objects.has(`catalogue/${item.id}.json`));
  const oldImageKey = item.imageKey;
  const replacement = new FormData(); replacement.set("title", item.title); replacement.set("year", String(item.year)); replacement.set("kind", item.kind); replacement.set("overview", item.overview); replacement.set("services", item.services.join(", "));
  replacement.set("image", new Blob([Uint8Array.from([255, 216, 255, 1])], { type: "image/jpeg" }), "replacement.jpg");
  const update = await worker.fetch(new Request(`http://localhost:5173/api/admin/titles/${item.id}`, { method: "PUT", body: replacement }), e);
  const updated = (await update.json()).item;
  assert.equal(update.status, 200); assert.notEqual(updated.imageKey, oldImageKey);
  assert.equal(e.PUBLIC_BUCKET.objects.has(oldImageKey), false); assert.ok(e.PUBLIC_BUCKET.objects.has(updated.imageKey));
  assert.equal(e.STAGING_BUCKET.objects.size, 0);
  const read = await worker.fetch(new Request("http://localhost:5173/api/catalogue"), e);
  assert.equal((await read.json()).items[0].id, item.id);
});

test("admin upload rejects bytes that do not match the declared image type", async () => {
  const e = env(); e.LOCAL_ADMIN_BYPASS = "true";
  const form = new FormData(); form.set("title", "Bad image"); form.set("year", "2025"); form.set("kind", "Movie"); form.set("image", new Blob(["not an image"], { type: "image/png" }), "fake.png");
  const response = await worker.fetch(new Request("http://localhost:5173/api/admin/titles", { method: "POST", body: form }), e);
  assert.equal(response.status, 415); assert.equal(e.PUBLIC_BUCKET.objects.size, 0); assert.equal(e.STAGING_BUCKET.objects.size, 0);
});
