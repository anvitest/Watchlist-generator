import type { Env, Title } from "./types.ts";

interface WorkerCacheStorage extends CacheStorage {
  default: Cache;
}

function edgeCache(): Cache {
  return (globalThis.caches as WorkerCacheStorage).default;
}

export function imageUrl(env: Env, key: string): string {
  return `${env.IMAGE_PUBLIC_BASE_URL.replace(/\/$/, "")}/${key
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

export async function listCatalogue(env: Env): Promise<Title[]> {
  const keys: string[] = [];
  let cursor: string | undefined;

  do {
    const page = await env.PUBLIC_BUCKET.list({
      prefix: "catalogue/",
      limit: 1000,
      ...(cursor ? { cursor } : {}),
    });
    keys.push(
      ...page.objects
        .filter((object) => object.key.endsWith(".json"))
        .map((object) => object.key),
    );
    if (page.truncated && !page.cursor) {
      throw new Error("R2 catalogue listing omitted its continuation cursor");
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const rows = await Promise.all(
    keys.map(async (key) => {
      try {
        return await (await env.PUBLIC_BUCKET.get(key))?.json<Title>();
      } catch {
        return undefined;
      }
    }),
  );
  return rows
    .filter((item): item is Title => Boolean(item))
    .sort((left, right) => left.title.localeCompare(right.title));
}

export async function getTitle(
  env: Env,
  id: string,
): Promise<Title | null> {
  const object = await env.PUBLIC_BUCKET.get(`catalogue/${id}.json`);
  return object ? object.json<Title>() : null;
}

export async function saveTitle(env: Env, title: Title): Promise<void> {
  await env.PUBLIC_BUCKET.put(
    `catalogue/${title.id}.json`,
    JSON.stringify(title),
    {
      httpMetadata: {
        contentType: "application/json",
        cacheControl: "public, max-age=60",
      },
    },
  );
}

export async function deleteTitleRecord(
  env: Env,
  id: string,
): Promise<void> {
  await env.PUBLIC_BUCKET.delete(`catalogue/${id}.json`);
}

export async function invalidateCatalogueCache(
  requestUrl: URL,
): Promise<void> {
  const cache = edgeCache();
  await cache.delete(
    new Request(new URL("/api/catalogue", requestUrl.origin)),
  );
}

export async function getCachedCatalogue(
  requestUrl: URL,
  env: Env,
): Promise<Response> {
  const cache = edgeCache();
  const cacheKey = new Request(new URL("/api/catalogue", requestUrl.origin));
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const response = Response.json(
    { items: await listCatalogue(env) },
    {
      headers: {
        "Cache-Control":
          "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
      },
    },
  );
  await cache.put(cacheKey, response.clone());
  return response;
}
