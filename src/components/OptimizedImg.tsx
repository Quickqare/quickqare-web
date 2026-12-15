import { useState, type ImgHTMLAttributes, type SyntheticEvent } from "react";
import { variantFor } from "../lib/imageVariants";
import { useHeadCollector } from "../seo/Seo";

/** Card/tile images in the 2/3/4-column grids. */
export const SIZES_GRID = "(min-width: 1024px) 280px, (min-width: 640px) 31vw, 47vw";
export const SIZES_THUMB = "56px";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "srcSet" | "src" | "width" | "height"> & {
  src: string;
  alt: string;
  /** true for the picture that is the page's Largest Contentful Paint candidate: loaded eagerly, high priority, never lazy. */
  priority?: boolean;
};

/**
 * <img> that uses the build-time WebP copy (right-sized, srcset, explicit width/height, long-cache, same origin)
 * when one exists, and falls back to the original URL otherwise — also if the optimised file fails to load.
 * Below-the-fold pictures are lazy and decoded off the main thread.
 */
export default function OptimizedImg({ src, alt, priority, sizes = SIZES_GRID, onError, loading, ...rest }: Props) {
  const [useOriginal, setUseOriginal] = useState(false);
  const v = useOriginal ? null : variantFor(src);
  const collector = useHeadCollector();
  if (priority && collector && !collector.lcp) {
    collector.lcp = v ? { href: v.src, srcSet: v.srcSet, sizes } : { href: src };
  }
  const handleError = (e: SyntheticEvent<HTMLImageElement>) => {
    if (v) setUseOriginal(true);
    else onError?.(e);
  };
  const common = {
    alt,
    decoding: "async" as const,
    loading: priority ? ("eager" as const) : (loading ?? ("lazy" as const)),
    onError: handleError,
    ...(priority ? ({ fetchpriority: "high" } as object) : {}),
    ...rest,
  };
  if (!v) return <img src={src} {...common} />;
  return <img src={v.src} srcSet={v.srcSet} sizes={sizes} width={v.width} height={v.height} {...common} />;
}
