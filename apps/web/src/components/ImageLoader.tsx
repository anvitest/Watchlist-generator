type ImageLoaderProps = {
  src: string;
  alt: string;
};

const widths = [320, 640, 960];

function sizedUrl(source: string, width: number) {
  const url = new URL(source);
  url.searchParams.set("auto", "format");
  url.searchParams.set("fit", "crop");
  url.searchParams.set("w", String(width));
  url.searchParams.set("q", "75");
  return url.toString();
}

export function ImageLoader({ src, alt }: ImageLoaderProps) {
  return (
    <img
      className="poster"
      src={sizedUrl(src, widths[0])}
      srcSet={widths.map((width) => `${sizedUrl(src, width)} ${width}w`).join(", ")}
      sizes="(max-width: 600px) 45vw, (max-width: 1000px) 30vw, 220px"
      alt={alt}
      loading="lazy"
      decoding="async"
    />
  );
}