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

export type WidthKind = "pen" | "shape";

/**
 * The editor keeps one numeric stroke width for the pen and the shapes, whose
 * scales differ. Once a gesture has set a width, remember one per kind.
 */
export class WidthMemory {
  private widths: Record<WidthKind, number | undefined>;

  constructor(private kind: WidthKind, private current: number | undefined) {
    this.widths = { pen: current, shape: current };
  }

  static kindOf(tool: string): WidthKind | null {
    if (tool === "freedraw") return "pen";
    return ["rectangle", "diamond", "ellipse", "arrow", "line"].includes(tool) ? "shape" : null;
  }

  /** A gesture set the width for this kind. */
  choose(kind: WidthKind, width: number): void {
    if (kind !== this.kind) this.widths[this.kind] = this.current;
    this.kind = kind;
    this.current = this.widths[kind] = width;
  }

  /** Returns the width to restore when the tool changes kind, else null. */
  update(tool: string, width: number | undefined): { width: number | undefined } | null {
    const kind = WidthMemory.kindOf(tool);
    if (!kind) return null;
    const changedKind = kind !== this.kind;
    // A width that changed together with the tool was chosen by a custom pen.
    const restore = changedKind && width === this.current && this.widths[kind] !== width;
    if (changedKind) this.widths[this.kind] = this.current;
    this.kind = kind;
    this.current = restore ? this.widths[kind] : width;
    return restore ? { width: this.current } : null;
  }
}
