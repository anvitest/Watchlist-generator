type Props = { src: string; alt: string; className?: string };
const variants = [320, 640, 960] as const;
function transform(src: string, width: number) {
  const path = `/cdn-cgi/image/width=${width},quality=75,format=auto/`;
  return `${path}${src}`;
}
export function ImageLoader({ src, alt, className = "poster" }: Props) {
  return <img className={className} src={transform(src, variants[0])} srcSet={variants.map((w) => `${transform(src, w)} ${w}w`).join(", ")} sizes="(max-width: 620px) 45vw, (max-width: 1000px) 30vw, 220px" alt={alt} loading="lazy" decoding="async" />;
}
