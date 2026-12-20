// Responsibility: provide a generic image preview element; next, add reusable accessibility defaults.
import type { ImgHTMLAttributes } from "react";

type ImagePreviewProps = ImgHTMLAttributes<HTMLImageElement>;

export function ImagePreview(props: ImagePreviewProps) {
  return <img {...props} />;
}
