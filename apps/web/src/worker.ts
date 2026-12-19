const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_OVERHEAD_BYTES = 16 * 1024;

interface ImageBucket {
	list(options: {
		prefix: string;
		limit: number;
		cursor?: string;
		include: ("httpMetadata" | "customMetadata")[];
	}): Promise<{
		objects: R2ListObject[];
		truncated: boolean;
		cursor?: string;
	}>;
	get(key: string): Promise<R2ObjectBody | null>;
	put(
		key: string,
		value: ArrayBuffer | ReadableStream<Uint8Array>,
		options: {
			httpMetadata: ImageHTTPMetadata;
			customMetadata: { title: string; details: string };
		},
	): Promise<unknown>;
}

interface ImageHTTPMetadata {
	contentType?: string;
	contentLanguage?: string;
	contentDisposition?: string;
	contentEncoding?: string;
	cacheControl?: string;
	cacheExpiry?: Date;
}

interface R2ListObject {
	key: string;
	size: number;
	uploaded: Date;
	httpMetadata?: ImageHTTPMetadata;
	customMetadata?: Record<string, string>;
}

interface R2ObjectBody extends R2ListObject {
	body: ReadableStream<Uint8Array>;
}

export interface UploadEnvironment {
	R2_BUCKET?: ImageBucket;
	IMAGE_PUBLIC_BASE_URL?: string;
	UPLOAD_SECRET?: string;
	ASSETS?: { fetch(request: Request): Promise<Response> };
}

interface SupportedImage {
	contentType: "image/png" | "image/jpeg" | "image/webp";
	extension: "png" | "jpg" | "webp";
}

interface ImageItem {
	key: string;
	title: string;
	details: string;
	url: string;
	contentType: string;
	size: number;
	uploadedAt: string;
}

function jsonResponse(body: unknown, status: number): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": "no-store",
		},
	});
}

function detectImage(bytes: Uint8Array): SupportedImage | undefined {
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47 &&
		bytes[4] === 0x0d &&
		bytes[5] === 0x0a &&
		bytes[6] === 0x1a &&
		bytes[7] === 0x0a
	) {
		return { contentType: "image/png", extension: "png" };
	}

	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return { contentType: "image/jpeg", extension: "jpg" };
	}

	if (
		bytes.length >= 12 &&
		String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
		String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
	) {
		return { contentType: "image/webp", extension: "webp" };
	}
}

function publicImageBase(value: string | undefined): URL | undefined {
	if (!value) return undefined;
	try {
		const url = new URL(value);
		if (
			url.protocol !== "https:" ||
			url.username ||
			url.password ||
			url.search ||
			url.hash
		) {
			return undefined;
		}
		url.pathname = `${url.pathname.replace(/\/+$/, "")}/`;
		return url;
	} catch {
		return undefined;
	}
}

function contentTypeFromKey(key: string): string | undefined {
	switch (key.slice(key.lastIndexOf(".") + 1).toLowerCase()) {
		case "png":
			return "image/png";
		case "jpg":
		case "jpeg":
			return "image/jpeg";
		case "webp":
			return "image/webp";
		case "gif":
			return "image/gif";
		case "avif":
			return "image/avif";
		case "bmp":
			return "image/bmp";
		case "svg":
			return "image/svg+xml";
		case "tif":
		case "tiff":
			return "image/tiff";
		default:
			return undefined;
	}
}

function isSafeObjectKey(key: string): boolean {
	return (
		key.length > 0 &&
		key.length <= 1024 &&
		!key.includes("\\") &&
		!hasControlCharacters(key) &&
		key.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
	);
}

function isImageObject(object: R2ListObject): boolean {
	return (
		object.httpMetadata?.contentType?.toLowerCase().startsWith("image/") === true ||
		contentTypeFromKey(object.key) !== undefined
	);
}

function publicImageUrl(key: string, baseUrl: URL): string {
	const encodedKey = key.split("/").map(encodeURIComponent).join("/");
	return `${baseUrl.href.replace(/\/+$/, "")}/${encodedKey}`;
}

function imageItem(object: R2ListObject, baseUrl: URL): ImageItem {
	const fileName = object.key.slice(object.key.lastIndexOf("/") + 1);
	const fallbackTitle = fileName.replace(/\.[^.]+$/, "") || "Untitled image";
	return {
		key: object.key,
		title: (object.customMetadata?.title?.trim() || fallbackTitle).slice(0, 120),
		details: (object.customMetadata?.details ?? "").slice(0, 1000),
		url: publicImageUrl(object.key, baseUrl),
		contentType:
			(object.httpMetadata?.contentType?.toLowerCase().startsWith("image/")
				? object.httpMetadata.contentType
				: undefined) ??
			contentTypeFromKey(object.key) ??
			"application/octet-stream",
		size: object.size,
		uploadedAt: object.uploaded.toISOString(),
	};
}

function hasControlCharacters(value: string): boolean {
	return Array.from(value).some((character) => {
		const code = character.charCodeAt(0);
		return code <= 0x1f || code === 0x7f;
	});
}

function hasValidUploadSecret(
	authorization: string | null,
	expectedSecret: string,
): boolean {
	if (!authorization?.toLowerCase().startsWith("bearer ")) return false;
	const supplied = new TextEncoder().encode(authorization.slice(7));
	const expected = new TextEncoder().encode(expectedSecret);
	let difference = supplied.length ^ expected.length;
	for (let index = 0; index < Math.max(supplied.length, expected.length); index++) {
		difference |= (supplied[index] ?? 0) ^ (expected[index] ?? 0);
	}
	return difference === 0;
}

async function readBoundedBody(
	request: Request,
	maxBytes: number,
): Promise<ArrayBuffer | null | undefined> {
	if (!request.body) return null;

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > maxBytes) {
				await reader.cancel();
				return undefined;
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}

	const content = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		content.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return content.buffer;
}

async function parseMultipartForm(request: Request): Promise<FormData | Response> {
	const contentType = request.headers.get("Content-Type");
	if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) {
		return jsonResponse({ error: "Expected a multipart form with title and image fields." }, 400);
	}

	const contentLength = request.headers.get("Content-Length");
	if (
		contentLength !== null &&
		(!/^\d+$/.test(contentLength) ||
			Number(contentLength) > MAX_IMAGE_BYTES + MAX_MULTIPART_OVERHEAD_BYTES)
	) {
		return jsonResponse({ error: "The image must be 5 MB or smaller." }, 413);
	}

	let body: ArrayBuffer | null | undefined;
	try {
		body = await readBoundedBody(
			request,
			MAX_IMAGE_BYTES + MAX_MULTIPART_OVERHEAD_BYTES,
		);
	} catch {
		return jsonResponse({ error: "The upload body could not be read." }, 400);
	}
	if (body === undefined) {
		return jsonResponse({ error: "The image must be 5 MB or smaller." }, 413);
	}
	if (body === null || body.byteLength === 0) {
		return jsonResponse({ error: "The upload form is empty." }, 400);
	}

	try {
		return await new Request(request.url, {
			method: "POST",
			headers: { "Content-Type": contentType },
			body,
		}).formData();
	} catch {
		return jsonResponse({ error: "The upload form could not be read." }, 400);
	}
}

function imageMetadata(form: FormData): { title: string; details: string } | Response {
	const rawTitle = form.get("title");
	const rawDetails = form.get("details");
	if (
		typeof rawTitle !== "string" ||
		(rawDetails !== null && typeof rawDetails !== "string")
	) {
		return jsonResponse({ error: "Title and details must be text fields." }, 400);
	}
	const title = rawTitle.trim();
	const details = typeof rawDetails === "string" ? rawDetails.trim() : "";
	if (!title || title.length > 120 || hasControlCharacters(title)) {
		return jsonResponse({ error: "Title must be 1 to 120 characters." }, 400);
	}
	if (details.length > 1000) {
		return jsonResponse({ error: "Details must be 1000 characters or fewer." }, 400);
	}
	return { title, details };
}

async function saveNewImage(
	form: FormData,
	bucket: ImageBucket,
	baseUrl: URL,
): Promise<Response> {
	const metadata = imageMetadata(form);
	if (metadata instanceof Response) return metadata;
	const image = form.get("image");
	if (!(image instanceof File)) {
		return jsonResponse({ error: "An image file is required." }, 400);
	}
	if (image.size === 0 || image.size > MAX_IMAGE_BYTES) {
		return jsonResponse({ error: "The image must be between 1 byte and 5 MB." }, 413);
	}

	const content = await image.arrayBuffer();
	const detectedImage = detectImage(new Uint8Array(content));
	if (!detectedImage || image.type !== detectedImage.contentType) {
		return jsonResponse({ error: "Use a valid PNG, JPEG, or WebP image." }, 415);
	}

	const key = `images/${crypto.randomUUID()}.${detectedImage.extension}`;
	try {
		await bucket.put(key, content, {
			httpMetadata: { contentType: detectedImage.contentType },
			customMetadata: metadata,
		});
	} catch (error) {
		console.error("R2 image upload failed.", error);
		return jsonResponse({ error: "Image storage failed. Please try again." }, 500);
	}

	return jsonResponse({
		key,
		...metadata,
		url: publicImageUrl(key, baseUrl),
		contentType: detectedImage.contentType,
		size: content.byteLength,
		uploadedAt: new Date().toISOString(),
	}, 201);
}

async function listImages(
	request: Request,
	bucket: ImageBucket,
	baseUrl: URL,
): Promise<Response> {
	const cursor = new URL(request.url).searchParams.get("cursor") || undefined;
	if (cursor && (cursor.length > 2048 || hasControlCharacters(cursor))) {
		return jsonResponse({ error: "The page cursor is invalid." }, 400);
	}
	try {
		const page = await bucket.list({
			prefix: "",
			limit: 50,
			include: ["httpMetadata", "customMetadata"],
			...(cursor ? { cursor } : {}),
		});
		if (page.truncated && !page.cursor) {
			console.error("R2 image list omitted its continuation cursor.");
			return jsonResponse({ error: "Image listing could not be continued." }, 500);
		}
		return jsonResponse({
			items: page.objects
				.filter((object) => isSafeObjectKey(object.key) && isImageObject(object))
				.map((object) => imageItem(object, baseUrl)),
			cursor: page.truncated ? page.cursor : null,
		}, 200);
	} catch (error) {
		console.error("R2 image listing failed.", error);
		return jsonResponse({ error: "Image listing failed. Please try again." }, 500);
	}
}

async function updateImage(
	form: FormData,
	bucket: ImageBucket,
	baseUrl: URL,
): Promise<Response> {
	const key = form.get("key");
	if (typeof key !== "string" || !isSafeObjectKey(key)) {
		return jsonResponse({ error: "The image key is invalid." }, 400);
	}
	const metadata = imageMetadata(form);
	if (metadata instanceof Response) return metadata;

	const formImage = form.get("image");
	if (formImage !== null && !(formImage instanceof File)) {
		return jsonResponse({ error: "Replacement image must be a file." }, 400);
	}
	if (formImage instanceof File && (formImage.size === 0 || formImage.size > MAX_IMAGE_BYTES)) {
		return jsonResponse({ error: "The image must be between 1 byte and 5 MB." }, 413);
	}

	let existing: R2ObjectBody | null;
	try {
		existing = await bucket.get(key);
	} catch (error) {
		console.error("R2 image read failed.", error);
		return jsonResponse({ error: "Image could not be read. Please try again." }, 500);
	}
	if (!existing) {
		return jsonResponse({ error: "Image not found." }, 404);
	}

	let value: ArrayBuffer | ReadableStream<Uint8Array> = existing.body;
	let contentType =
		(existing.httpMetadata?.contentType?.toLowerCase().startsWith("image/")
			? existing.httpMetadata.contentType
			: undefined) ??
		contentTypeFromKey(key) ??
		"application/octet-stream";
	let httpMetadata: ImageHTTPMetadata = {
		...(existing.httpMetadata ?? {}),
		contentType,
	};
	if (!isImageObject(existing)) {
		return jsonResponse({ error: "The selected object is not an image." }, 415);
	}
	let size = existing.size;
	if (formImage instanceof File) {
		const content = await formImage.arrayBuffer();
		const detectedImage = detectImage(new Uint8Array(content));
		if (!detectedImage || formImage.type !== detectedImage.contentType) {
			return jsonResponse({ error: "Use a valid PNG, JPEG, or WebP image." }, 415);
		}
		value = content;
		contentType = detectedImage.contentType;
		httpMetadata = { contentType };
		size = content.byteLength;
	}

	try {
		await bucket.put(key, value, {
			httpMetadata,
			customMetadata: { ...(existing.customMetadata ?? {}), ...metadata },
		});
	} catch (error) {
		console.error("R2 image update failed.", error);
		return jsonResponse({ error: "Image update failed. Please try again." }, 500);
	}

	return jsonResponse({
		key,
		...metadata,
		url: publicImageUrl(key, baseUrl),
		contentType,
		size,
		uploadedAt: new Date().toISOString(),
	}, 200);
}

function authorizationError(request: Request, env: UploadEnvironment): Response | undefined {
	if (!env.UPLOAD_SECRET) {
		return jsonResponse({ error: "Upload authentication is not configured." }, 503);
	}
	if (!hasValidUploadSecret(request.headers.get("Authorization"), env.UPLOAD_SECRET)) {
		const response = jsonResponse({ error: "A valid upload secret is required." }, 401);
		response.headers.set("WWW-Authenticate", "Bearer");
		return response;
	}

	const origin = request.headers.get("Origin");
	if (
		(origin !== null && origin !== new URL(request.url).origin) ||
		(request.method !== "GET" && origin !== new URL(request.url).origin)
	) {
		return jsonResponse({ error: "Requests must come from this site." }, 403);
	}
}

export async function handleImages(
	request: Request,
	env: UploadEnvironment,
): Promise<Response> {
	if (!["GET", "POST", "PUT"].includes(request.method)) {
		const response = jsonResponse({ error: "Method not allowed." }, 405);
		response.headers.set("Allow", "GET, POST, PUT");
		return response;
	}

	const authError = authorizationError(request, env);
	if (authError) return authError;

	const baseUrl = publicImageBase(env.IMAGE_PUBLIC_BASE_URL);
	if (!env.R2_BUCKET || !baseUrl) {
		return jsonResponse({ error: "Image storage is not configured yet." }, 503);
	}

	if (request.method === "GET") {
		return listImages(request, env.R2_BUCKET, baseUrl);
	}

	const form = await parseMultipartForm(request);
	if (form instanceof Response) return form;
	if (request.method === "POST") {
		return saveNewImage(form, env.R2_BUCKET, baseUrl);
	}
	return updateImage(form, env.R2_BUCKET, baseUrl);
}

export default {
	async fetch(request: Request, env: UploadEnvironment): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === "/api/images") {
			return handleImages(request, env);
		}
		if (pathname.startsWith("/api/")) {
			return jsonResponse({ error: "Not found." }, 404);
		}
		if (!env.ASSETS) {
			return new Response("Static assets are not configured.", { status: 503 });
		}
		return env.ASSETS.fetch(request);
	},
};
