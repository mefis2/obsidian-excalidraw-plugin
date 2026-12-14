/** Size math of the Alt + right drag gesture; kept free of imports for tests. */
export function clampSize(size: number, isText: boolean): number {
  return isText
    ? Math.round(Math.min(500, Math.max(4, size)))
    : Math.round(Math.min(100, Math.max(0.25, size)) * 4) / 4;
}

/** Pen and shape outlines grow by about one screen pixel per dragged pixel. */
export function dragSize(start: number, dx: number, isText: boolean, freedraw: boolean, zoom: number): number {
  const perPixel = isText ? 0.5 / zoom : freedraw ? 1 / (4.25 * zoom) : 0.1;
  return clampSize(start + dx * perPixel, isText);
}
