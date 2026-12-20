// Responsibility: provide a generic shared content container; next, add agreed presentation variants.
import type { HTMLAttributes } from "react";

type CardProps = HTMLAttributes<HTMLDivElement>;

export function Card(props: CardProps) {
  return <div {...props} />;
}
