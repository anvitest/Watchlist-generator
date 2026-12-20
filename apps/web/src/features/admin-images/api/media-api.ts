import type { Title } from "../../../shared/api/catalogue";

interface TitleResponse {
  item: Title;
}

interface TitlesResponse {
  items: Title[];
}

interface UpdateTitleInput {
  title: string;
  year: number;
  kind: Title["kind"];
  overview: string;
  services: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  fallbackError: string,
): Promise<T> {
  const response = await fetch(path, init);
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) throw new Error(fallbackError);
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok) {
    const error =
      isRecord(payload) && typeof payload.error === "string"
        ? payload.error
        : fallbackError;
    throw new Error(error);
  }

  return payload as T;
}

export async function getAdminTitles(): Promise<Title[]> {
  const response = await requestJson<TitlesResponse>(
    "/api/admin/titles",
    { method: "GET" },
    "Could not load titles.",
  );
  return response.items;
}

export async function createAdminTitle(form: FormData): Promise<void> {
  await requestJson<TitleResponse>(
    "/api/admin/titles",
    { method: "POST", body: form },
    "Upload failed",
  );
}

export async function updateAdminTitle(
  id: string,
  input: FormData | UpdateTitleInput,
  fallbackError = "Update failed.",
): Promise<Title> {
  const init: RequestInit =
    input instanceof FormData
      ? { method: "PUT", body: input }
      : {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        };
  const response = await requestJson<TitleResponse>(
    `/api/admin/titles/${encodeURIComponent(id)}`,
    init,
    fallbackError,
  );
  return response.item;
}

export async function deleteAdminTitle(id: string): Promise<void> {
  await requestJson<{ ok: boolean }>(
    `/api/admin/titles/${encodeURIComponent(id)}`,
    { method: "DELETE" },
    "Delete failed.",
  );
}
