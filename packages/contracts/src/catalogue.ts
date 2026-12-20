/** Public, safe-to-share catalogue record. Never place user-specific state here. */
export type CatalogueTitle = {
  id: string;
  title: string;
  year: number;
  kind: "Movie" | "Series";
  overview: string;
  services: string[];
  imageUrl: string;
};
