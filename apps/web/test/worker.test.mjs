import assert from "node:assert/strict";
import { test } from "node:test";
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
function env(publicSeed = []) { return { PUBLIC_BUCKET: makeBucket(publicSeed), STAGING_BUCKET: makeBucket(), IMAGE_PUBLIC_BASE_URL: "https://pub-example.r2.dev", ASSETS: { async fetch() { return new Response("web asset"); } } }; }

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

test("non-API routes are served from the static app", async () => {
  const response = await worker.fetch(new Request("https://watchlist-generator.workers.dev/admin"), env());
  assert.equal(await response.text(), "web asset");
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
