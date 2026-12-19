import assert from "node:assert/strict";
import { test } from "node:test";
import { handleImages } from "../src/worker.ts";

const publicBaseUrl = "https://pub-df0bc8c42abf4fea8a963feffdf3dc5f.r2.dev";
const secret = "unit-test-secret";
const pngSignature = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const jpegSignature = Uint8Array.from([0xff, 0xd8, 0xff, 0x01]);

function formRequest({
	method = "POST",
	title = "Poster",
	details = "A film poster",
	bytes = pngSignature,
	type = "image/png",
	key,
	includeImage = true,
	origin = "https://watchlist.example",
	authorization = `Bearer ${secret}`,
} = {}) {
	const form = new FormData();
	form.set("title", title);
	form.set("details", details);
	if (key) form.set("key", key);
	if (includeImage) form.set("image", new Blob([bytes], { type }), "poster.png");
	return new Request("https://watchlist.example/api/images", {
		method,
		headers: { Origin: origin, Authorization: authorization },
		body: form,
	});
}

function listRequest({ cursor, authorization = `Bearer ${secret}` } = {}) {
	const url = new URL("https://watchlist.example/api/images");
	if (cursor) url.searchParams.set("cursor", cursor);
	return new Request(url, {
		headers: { Authorization: authorization },
	});
}

function legacyObject(key, data = jpegSignature) {
	const bytes = new Uint8Array(data);
	return {
		key,
		size: bytes.byteLength,
		uploaded: new Date("2026-01-01T00:00:00.000Z"),
		data: bytes.buffer,
	};
}

function testEnvironment(initialObjects = []) {
	const writes = [];
	const objects = new Map(initialObjects.map((object) => [object.key, object]));
	const bucket = {
		async put(key, value, options) {
			const data = value instanceof ArrayBuffer
				? new Uint8Array(value).slice()
				: new Uint8Array(await new Response(value).arrayBuffer());
			const stored = {
				key,
				data: data.buffer,
				size: data.byteLength,
				uploaded: new Date(),
				httpMetadata: options.httpMetadata,
				customMetadata: options.customMetadata,
			};
			writes.push({ key, value, options });
			objects.set(key, stored);
		},
		async get(key) {
			const object = objects.get(key);
			if (!object) return null;
			const data = new Uint8Array(object.data).slice();
			return {
				...object,
				body: new ReadableStream({
					start(controller) {
						controller.enqueue(data);
						controller.close();
					},
				}),
			};
		},
		async list(options) {
			assert.deepEqual(options.include, ["httpMetadata", "customMetadata"]);
			const { prefix, limit, cursor } = options;
			const all = [...objects.values()]
				.filter((object) => object.key.startsWith(prefix))
				.sort((left, right) => left.key.localeCompare(right.key));
			const offset = Number(cursor ?? 0);
			const page = all.slice(offset, offset + limit).map(
				({ key, size, uploaded, httpMetadata, customMetadata }) => ({
					key,
					size,
					uploaded,
					httpMetadata,
					customMetadata,
				}),
			);
			const truncated = offset + limit < all.length;
			return {
				objects: page,
				truncated,
				cursor: truncated ? String(offset + limit) : undefined,
			};
		},
	};

	return {
		writes,
		objects,
		env: {
			IMAGE_PUBLIC_BASE_URL: publicBaseUrl,
			UPLOAD_SECRET: secret,
			R2_BUCKET: bucket,
		},
	};
}

test("stores a validated image and returns its public URL", async () => {
	const { env, writes } = testEnvironment();
	const response = await handleImages(formRequest(), env);
	const body = await response.json();

	assert.equal(response.status, 201);
	assert.match(body.key, /^images\/[0-9a-f-]{36}\.png$/);
	assert.equal(body.url, `${publicBaseUrl}/${body.key}`);
	assert.equal(body.title, "Poster");
	assert.equal(body.details, "A film poster");
	assert.equal(writes.length, 1);
	assert.equal(writes[0].options.httpMetadata.contentType, "image/png");
	assert.deepEqual(writes[0].options.customMetadata, {
		title: "Poster",
		details: "A film poster",
	});
});

test("rejects cross-origin uploads", async () => {
	const { env, writes } = testEnvironment();
	const response = await handleImages(formRequest({ origin: "https://attacker.example" }), env);

	assert.equal(response.status, 403);
	assert.equal(writes.length, 0);
});

test("protects listing and editing with the Worker secret", async () => {
	const { env, writes } = testEnvironment();
	const listResponse = await handleImages(
		listRequest({ authorization: "Bearer not-the-secret" }),
		env,
	);
	const editResponse = await handleImages(
		formRequest({ method: "PUT", key: "images/legacy.jpg", authorization: "" }),
		env,
	);

	assert.equal(listResponse.status, 401);
	assert.equal(editResponse.status, 401);
	assert.equal(writes.length, 0);
});

test("rejects an image whose declared MIME type does not match its signature", async () => {
	const { env, writes } = testEnvironment();
	const response = await handleImages(formRequest({ type: "image/jpeg" }), env);

	assert.equal(response.status, 415);
	assert.equal(writes.length, 0);
});

test("rejects oversized requests before parsing multipart data", async () => {
	const { env, writes } = testEnvironment();
	const response = await handleImages(
		new Request("https://watchlist.example/api/images", {
			method: "POST",
			headers: {
				Origin: "https://watchlist.example",
				Authorization: `Bearer ${secret}`,
				"Content-Type": "multipart/form-data; boundary=unused",
				"Content-Length": String(5 * 1024 * 1024 + 16 * 1024 + 1),
			},
			body: "",
		}),
		env,
	);

	assert.equal(response.status, 413);
	assert.equal(writes.length, 0);
});

test("enforces the request size limit when Content-Length is absent", async () => {
	const { env, writes } = testEnvironment();
	const form = new FormData();
	form.set("title", "Poster");
	form.set("details", "");
	form.set(
		"image",
		new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: "image/png" }),
		"poster.png",
	);
	const request = new Request("https://watchlist.example/api/images", {
		method: "POST",
		headers: {
			Origin: "https://watchlist.example",
			Authorization: `Bearer ${secret}`,
		},
		body: form,
	});

	assert.equal(request.headers.get("Content-Length"), null);
	const response = await handleImages(request, env);
	assert.equal(response.status, 413);
	assert.equal(writes.length, 0);
});

test("lists images in bounded pages and falls back for missing metadata", async () => {
	const oldObjects = Array.from({ length: 52 }, (_, index) =>
		legacyObject(`legacy-${String(index).padStart(3, "0")}.jpg`),
	);
	const { env } = testEnvironment(oldObjects);
	const firstResponse = await handleImages(listRequest(), env);
	const firstPage = await firstResponse.json();
	const secondResponse = await handleImages(
		listRequest({ cursor: firstPage.cursor }),
		env,
	);
	const secondPage = await secondResponse.json();

	assert.equal(firstResponse.status, 200);
	assert.equal(firstPage.items.length, 50);
	assert.equal(firstPage.cursor, "50");
	assert.equal(firstPage.items[0].title, "legacy-000");
	assert.equal(firstPage.items[0].details, "");
	assert.equal(firstPage.items[0].contentType, "image/jpeg");
	assert.equal(secondPage.items.length, 2);
	assert.equal(secondPage.cursor, null);
});

test("updates metadata on a legacy object without replacing its image", async () => {
	const old = legacyObject("legacy-poster.jpg");
	const { env, objects, writes } = testEnvironment([old]);
	const response = await handleImages(
		formRequest({
			method: "PUT",
			key: old.key,
			title: "Updated poster",
			details: "Updated details",
			includeImage: false,
		}),
		env,
	);
	const body = await response.json();
	const stored = objects.get(old.key);

	assert.equal(response.status, 200);
	assert.equal(body.title, "Updated poster");
	assert.equal(body.details, "Updated details");
	assert.equal(body.contentType, "image/jpeg");
	assert.deepEqual(new Uint8Array(stored.data), new Uint8Array(old.data));
	assert.equal(writes.length, 1);
	assert.deepEqual(writes[0].options.customMetadata, {
		title: "Updated poster",
		details: "Updated details",
	});
});

test("preserves unrelated R2 metadata when updating an image", async () => {
	const old = {
		...legacyObject("legacy-preserved.jpg"),
		httpMetadata: {
			contentType: "image/jpeg",
			cacheControl: "public, max-age=3600",
		},
		customMetadata: { source: "legacy-import" },
	};
	const { env, objects } = testEnvironment([old]);
	const response = await handleImages(
		formRequest({
			method: "PUT",
			key: old.key,
			title: "Updated title",
			details: "Updated details",
			includeImage: false,
		}),
		env,
	);
	const stored = objects.get(old.key);

	assert.equal(response.status, 200);
	assert.equal(stored.httpMetadata.cacheControl, "public, max-age=3600");
	assert.deepEqual(stored.customMetadata, {
		source: "legacy-import",
		title: "Updated title",
		details: "Updated details",
	});
});

test("replaces an existing image while preserving its object key", async () => {
	const old = legacyObject("legacy-poster.jpg");
	const { env, objects } = testEnvironment([old]);
	const replacement = Uint8Array.from([0xff, 0xd8, 0xff, 0x02, 0x03]);
	const response = await handleImages(
		formRequest({
			method: "PUT",
			key: old.key,
			bytes: replacement,
			type: "image/jpeg",
		}),
		env,
	);
	const body = await response.json();
	const stored = objects.get(old.key);

	assert.equal(response.status, 200);
	assert.equal(body.key, old.key);
	assert.equal(body.size, replacement.byteLength);
	assert.deepEqual(new Uint8Array(stored.data), replacement);
});

test("fails closed when the bucket or Worker secret is not configured", async () => {
	const { env } = testEnvironment();
	const missingBucket = await handleImages(formRequest(), {
		IMAGE_PUBLIC_BASE_URL: publicBaseUrl,
		UPLOAD_SECRET: secret,
	});
	const missingSecret = await handleImages(formRequest(), {
		R2_BUCKET: env.R2_BUCKET,
		IMAGE_PUBLIC_BASE_URL: publicBaseUrl,
	});

	assert.equal(missingBucket.status, 503);
	assert.equal(missingSecret.status, 503);
});
