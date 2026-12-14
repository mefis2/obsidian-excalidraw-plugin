/**
 * Photoshop-like canvas gestures: Alt + right drag changes the size of the
 * current tool, Alt + right click opens a color popup above the cursor.
 */
import { CaptureUpdateAction, DEVICE } from "src/constants/constants";
import { t } from "src/lang/helpers";
import { getViewColorPalette } from "src/utils/excalidrawViewUtils";
import type ExcalidrawView from "../ExcalidrawView";
import { clampSize, dragSize, WidthMemory } from "./brushSize";

const SIZE_TOOLS = ["freedraw", "rectangle", "diamond", "ellipse", "arrow", "line", "text"];
const COLOR_TOOLS = [...SIZE_TOOLS, "stickynote", "frame"];
const BACKGROUND_TOOLS = ["rectangle", "diamond", "ellipse", "line", "stickynote", "freedraw"];
/** Editor widths behind the named stroke width keys. */
const STROKE_WIDTHS: Record<string, number> = { extraThin: 0.5, thin: 1, medium: 2, bold: 4, extraBold: 8 };
const DRAG_THRESHOLD = 4;

type Api = NonNullable<ExcalidrawView["excalidrawAPI"]>;
type Element = ReturnType<Api["getSceneElements"]>[number];

const widthMemories = new WeakMap<ExcalidrawView, WidthMemory>();

/** Called on every editor change: swaps pen and shape widths with the tool. */
export function syncToolWidth(view: ExcalidrawView, tool: string, width: number | undefined): void {
  const restore = widthMemories.get(view)?.update(tool, width);
  if (!restore) return;
  view.ownerWindow.setTimeout(() => view.excalidrawAPI?.updateScene({
    appState: { currentItemStrokeWidth: restore.width },
    captureUpdate: CaptureUpdateAction.NEVER,
  }));
}

export function registerBrushGesture(view: ExcalidrawView): void {
  let closePopup: (() => void) | null = null;
  let endDrag: (() => void) | null = null;
  view.register(() => {
    closePopup?.();
    endDrag?.();
  });

  // Alt + right click belongs to the gesture, whenever the platform reports it.
  view.registerDomEvent(view.containerEl, "contextmenu", (event) => {
    if (!event.altKey || (event.target as HTMLElement).tagName !== "CANVAS") return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true });

  view.registerDomEvent(view.containerEl, "pointerdown", (event) => {
    closePopup?.();
    if (event.button !== 2 || !event.altKey) return;
    const api = view.excalidrawAPI;
    const target = event.target as HTMLElement;
    if (!api || view.isClosingOrMigrating() || target.tagName !== "CANVAS" || !target.closest(".excalidraw")) return;
    const state = api.getAppState();
    if (state.viewModeEnabled) return;

    const tool = state.activeTool.type;
    const selected = api.getSceneElements().filter((el) => state.selectedElementIds[el.id]);
    // With nothing to act on (selection, hand, eraser) the gesture sets up the pen.
    const type = COLOR_TOOLS.includes(tool) ? tool : selected[0]?.type ?? "freedraw";

    event.preventDefault();
    event.stopImmediatePropagation();
    endDrag?.();

    const doc = view.ownerDocument;
    const win = view.ownerWindow;
    const isText = type === "text";
    const freedraw = type === "freedraw";
    // With the selection tool and a selection, only the selected elements change.
    const drawing = COLOR_TOOLS.includes(tool) || !selected.length;
    const startSize = isText
      ? state.currentItemFontSize
      : (!drawing && selected[0].strokeWidth) || state.currentItemStrokeWidth ||
        (STROKE_WIDTHS[state.currentItemStrokeWidthKey] ?? 2) * (freedraw ? 0.5 : 1);
    // The size of already written text is not changed by dragging.
    const canResize = SIZE_TOOLS.includes(type) && (drawing || !isText);
    const { clientX: x, clientY: y, pointerId } = event;
    let size = startSize;
    let dragging = false;
    let preview: HTMLElement | null = null;

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId) return;
      // The release can get lost, e.g. after switching windows.
      if (!(move.buttons & 2)) {
        finish();
        return;
      }
      move.preventDefault();
      move.stopImmediatePropagation();
      const dx = move.clientX - x;
      if (!canResize || (!dragging && Math.abs(dx) < DRAG_THRESHOLD)) return;
      dragging = true;
      const zoom = state.zoom.value;
      size = dragSize(startSize, dx, isText, freedraw, zoom);
      const captureUpdate = CaptureUpdateAction.NEVER;
      if (drawing && isText) api.updateScene({ appState: { currentItemFontSize: size }, captureUpdate });
      else if (drawing) {
        const kind = WidthMemory.kindOf(type);
        if (kind) {
          const memory = widthMemories.get(view) ?? new WidthMemory(kind, state.currentItemStrokeWidth);
          widthMemories.set(view, memory);
          memory.choose(kind, size);
        }
        api.updateScene({ appState: { currentItemStrokeWidth: size }, captureUpdate });
      }
      preview ??= doc.body.createDiv({ cls: "excalidraw-brush-preview" });
      // Rendered pen lines are about 4.25 times wider than their stroke width.
      const diameter = Math.max(2, size * (freedraw ? 4.25 : 1) * zoom);
      preview.style.left = `${x}px`;
      preview.style.top = `${y}px`;
      preview.style.width = preview.style.height = isText ? "auto" : `${diameter}px`;
      preview.style.fontSize = isText ? `${size * zoom}px` : "";
      preview.toggleClass("is-text", isText);
      preview.setText(isText ? `Aa ${size}` : "");
      preview.dataset.size = String(size);
    };

    const finish = () => {
      win.removeEventListener("pointermove", onMove, true);
      win.removeEventListener("pointerup", onUp, true);
      win.removeEventListener("pointercancel", onCancel, true);
      win.removeEventListener("blur", onCancel);
      preview?.remove();
      endDrag = null;
    };

    const onUp = (up: PointerEvent) => {
      if (up.pointerId !== pointerId) return;
      up.preventDefault();
      up.stopImmediatePropagation();
      finish();
      if (!dragging) {
        closePopup = openColorPopup(view, type, x, y, () => (closePopup = null));
      } else if (!isText && selected.length) {
        // Pen widths are on half the scale of shape widths.
        updateElements(api, selected, "strokeWidth", (el) => clampSize(
          size * (freedraw === (el.type === "freedraw") ? 1 : freedraw ? 2 : 0.5), false,
        ));
      }
    };
    const onCancel = () => finish();

    win.addEventListener("pointermove", onMove, true);
    win.addEventListener("pointerup", onUp, true);
    win.addEventListener("pointercancel", onCancel, true);
    win.addEventListener("blur", onCancel);
    endDrag = finish;
  }, { capture: true });
}

function updateElements(api: Api, selected: readonly Element[], prop: string, value: (el: Element) => string | number): void {
  const ids = new Set(selected.map((el) => el.id));
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map((el) => {
      // A container's label follows its stroke color, as in the editor panel.
      const applies = ids.has(el.id) ||
        (prop === "strokeColor" && el.type === "text" && ids.has(el.containerId));
      if (!applies || el.isDeleted) return el;
      return {
        ...el,
        [prop]: value(el as Element),
        version: el.version + 1,
        versionNonce: Math.floor(Math.random() * 2 ** 31),
        updated: Date.now(),
      };
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

function openColorPopup(
  view: ExcalidrawView,
  type: string,
  x: number,
  y: number,
  onClose: () => void,
): () => void {
  const api = view.excalidrawAPI;
  const doc = view.ownerDocument;
  const popup = doc.body.createDiv({ cls: "excalidraw-color-popup" });
  popup.toggleClass("is-dark", api.getAppState().theme === "dark");

  const close = () => {
    doc.removeEventListener("pointerdown", onOutside, true);
    doc.removeEventListener("keydown", onEscape, true);
    popup.remove();
    onClose();
  };
  const onOutside = (event: PointerEvent) => {
    if (!popup.contains(event.target as Node)) close();
  };
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  };

  const apply = (prop: "strokeColor" | "backgroundColor", color: string) => {
    const state = api.getAppState();
    const captureUpdate = CaptureUpdateAction.NEVER;
    if (prop === "strokeColor") api.updateScene({ appState: { currentItemStrokeColor: color }, captureUpdate });
    else api.updateScene({ appState: { currentItemBackgroundColor: color }, captureUpdate });
    const selected = api.getSceneElements().filter((el) => state.selectedElementIds[el.id]);
    if (selected.length) updateElements(api, selected, prop, () => color);
  };

  const addSection = (
    title: string,
    prop: "strokeColor" | "backgroundColor",
    palette: "elementStroke" | "elementBackground",
  ) => {
    popup.createDiv({ cls: "excalidraw-color-popup__title", text: title });
    const grid = popup.createDiv({ cls: "excalidraw-color-popup__grid" });
    const entries = getViewColorPalette(palette, view);
    const addSwatch = (parent: HTMLElement, color: string) => {
      const swatch = parent.createEl("button", { cls: "excalidraw-color-popup__swatch", title: color });
      swatch.toggleClass("is-transparent", color === "transparent");
      if (color !== "transparent") swatch.style.backgroundColor = color;
      swatch.addEventListener("click", () => {
        apply(prop, color);
        close();
        view.containerEl.querySelector<HTMLElement>(".excalidraw")?.focus();
      });
    };
    const singles = grid.createDiv({ cls: "excalidraw-color-popup__column" });
    entries.forEach((entry) => {
      if (typeof entry === "string") {
        addSwatch(singles, entry);
        return;
      }
      const column = grid.createDiv({ cls: "excalidraw-color-popup__column" });
      entry.forEach((color) => addSwatch(column, color));
    });
    const custom = singles.createEl("input", { type: "color", cls: "excalidraw-color-popup__swatch" });
    custom.addEventListener("change", () => apply(prop, custom.value));
  };

  addSection(t("GESTURE_STROKE"), "strokeColor", "elementStroke");
  if (BACKGROUND_TOOLS.includes(type)) {
    addSection(t("GESTURE_BACKGROUND"), "backgroundColor", "elementBackground");
  }

  // Above the cursor; below it when there is no room, and always on screen.
  const { offsetWidth: width, offsetHeight: height } = popup;
  const { innerWidth, innerHeight } = view.ownerWindow;
  const margin = DEVICE.isMobile ? 4 : 8;
  const top = y - height - 12 >= margin ? y - height - 12 : y + 12;
  popup.style.left = `${Math.max(margin, Math.min(x - width / 2, innerWidth - width - margin))}px`;
  popup.style.top = `${Math.max(margin, Math.min(top, innerHeight - height - margin))}px`;

  doc.addEventListener("pointerdown", onOutside, true);
  doc.addEventListener("keydown", onEscape, true);
  return close;
}
