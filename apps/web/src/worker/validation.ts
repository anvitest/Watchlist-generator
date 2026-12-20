import type { ImageContentType, TitleFields } from "./types.ts";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const allowedImageTypes = new Set<string>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function isSafeTitleId(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}

export function isAllowedImageType(
  value: string,
): value is ImageContentType {
  return allowedImageTypes.has(value);
}

export function sniffImageType(bytes: Uint8Array): string | undefined {
  if (
    bytes.length >= 8 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }
}

export function validateTitle(
  value: unknown,
): TitleFields | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const overview =
    typeof input.overview === "string" ? input.overview.trim() : "";
  const year = Number(input.year);
  const kind = input.kind === "Series" ? "Series" : "Movie";
  const services = Array.isArray(input.services)
    ? input.services
        .filter((service): service is string => typeof service === "string")
        .slice(0, 10)
    : [];

  if (
    !title ||
    title.length > 120 ||
    !Number.isInteger(year) ||
    year < 1888 ||
    year > 2200 ||
    overview.length > 2000
  ) {
    return null;
  }

  return { title, year, kind, overview, services };
}
