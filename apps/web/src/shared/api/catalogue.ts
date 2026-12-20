import type { CatalogueTitle } from "@watchlist/contracts";
export type Title = CatalogueTitle;
export async function getCatalogue(): Promise<Title[]> {
  const response = await fetch("/api/catalogue");
  if (!response.ok) throw new Error("Catalogue could not be loaded.");
  const payload = await response.json() as { items?: Title[] };
  return payload.items ?? [];
}
