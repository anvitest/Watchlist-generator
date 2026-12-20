export interface Title {
  id: string;
  title: string;
  year: number;
  kind: "Movie" | "Series";
  overview: string;
  services: string[];
  imageKey: string;
  imageUrl: string;
  updatedAt: string;
}

export type TitleFields = Omit<
  Title,
  "id" | "imageKey" | "imageUrl" | "updatedAt"
>;

export type ImageContentType = "image/jpeg" | "image/png" | "image/webp";

export interface UploadUrlResult {
  uploadUrl: string;
  key: string;
  imageUrl: string;
  expiresInSeconds: number;
}

export interface Bucket {
  list(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{
    objects: Array<{ key: string; uploaded?: Date }>;
    truncated: boolean;
    cursor?: string;
  }>;
  get(
    key: string,
  ): Promise<{
    json<T>(): Promise<T>;
    arrayBuffer(): Promise<ArrayBuffer>;
  } | null>;
  put(
    key: string,
    value: string | ArrayBuffer,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
    },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  STAGING_BUCKET: Bucket;
  PUBLIC_BUCKET: Bucket;
  IMAGE_PUBLIC_BASE_URL: string;
  ACCESS_TEAM_DOMAIN: string;
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  AUD_TAG_FOR_ADMIN: string;
  AUD_TAG_FOR_API: string;
  ADMIN_EMAILS: string;
  LOCAL_ADMIN_BYPASS?: string;
}
