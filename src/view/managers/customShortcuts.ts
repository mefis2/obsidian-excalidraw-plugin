/**
 * User-defined Excalidraw shortcuts.
 *
 * The bundled editor has no keymap API, so the plugin translates keys: a
 * user's combination is swallowed and the editor's default combination is sent
 * in its place. The default of a rebound shortcut is swallowed too.
 *
 * This module must stay free of Obsidian imports so tests can load it.
 */

export type ShortcutBinding = {
  /** KeyboardEvent.code (physical key); used for matching */
  code: string;
  /** KeyboardEvent.key at capture time; used for display and Obsidian scope */
  key: string;
  /** Cmd on Apple devices, Ctrl elsewhere */
  mod: boolean;
  shift: boolean;
  alt: boolean;
};

/** id -> binding. null disables the shortcut; a missing id keeps the default. */
export type CustomShortcuts = Record<string, ShortcutBinding | null>;

export type DefaultCombo = ShortcutBinding & {
  /** The editor tests this shortcut against event.code instead of event.key */
  byCode?: boolean;
};

export type ShortcutCategory = "tools" | "edit" | "arrange" | "view" | "style";

export type ShortcutDefinition = {
  id: string;
  label: string;
  category: ShortcutCategory;
  /** The first combination is the one sent to the editor */
  defaults: (isApple: boolean) => DefaultCombo[];
  /** Also applies while typing in the canvas text editor */
  inTextEditor?: boolean;
};

type Mods = { mod?: boolean; shift?: boolean; alt?: boolean };

const combo = (key: string, code: string, mods: Mods = {}, byCode = false): DefaultCombo => ({
  key, code, byCode, mod: !!mods.mod, shift: !!mods.shift, alt: !!mods.alt,
});

const letter = (char: string, mods: Mods = {}): DefaultCombo =>
  combo(mods.shift ? char.toUpperCase() : char, `Key${char.toUpperCase()}`, mods);

const digit = (n: number): DefaultCombo => combo(String(n), `Digit${n}`);

const coded = (code: string, key: string, mods: Mods = {}): DefaultCombo =>
  combo(key, code, mods, true);

const codedLetter = (char: string, mods: Mods = {}): DefaultCombo =>
  coded(`Key${char.toUpperCase()}`, mods.shift ? char.toUpperCase() : char, mods);

const define = (
  category: ShortcutCategory,
  id: string,
  label: string,
  defaults: DefaultCombo[] | ((isApple: boolean) => DefaultCombo[]),
  inTextEditor = false,
): ShortcutDefinition => ({
  id,
  label,
  category,
  defaults: typeof defaults === "function" ? defaults : () => defaults,
  inTextEditor,
});

const zoom = (code: string, key: string, numpad: string): DefaultCombo[] => [
  coded(code, key, { mod: true }),
  coded(numpad, key, { mod: true }),
  coded(code, key, { shift: true }),
  coded(numpad, key, { shift: true }),
];

export const SHORTCUTS: ShortcutDefinition[] = [
  define("tools", "tool.hand", "Hand (panning)", [letter("h")]),
  define("tools", "tool.selection", "Selection", [letter("v"), digit(1)]),
  define("tools", "tool.rectangle", "Rectangle", [letter("r"), digit(2)]),
  define("tools", "tool.diamond", "Diamond", [letter("d"), digit(3)]),
  define("tools", "tool.ellipse", "Ellipse", [letter("o"), digit(4)]),
  define("tools", "tool.arrow", "Arrow", [letter("a"), digit(5)]),
  define("tools", "tool.line", "Line", [letter("l"), digit(6)]),
  define("tools", "tool.freedraw", "Draw (pen)", [letter("p"), letter("x"), digit(7)]),
  define("tools", "tool.text", "Text", [letter("t"), digit(8)]),
  define("tools", "tool.stickyNote", "Sticky note", [letter("n")]),
  define("tools", "tool.image", "Insert image", [digit(9)]),
  define("tools", "tool.eraser", "Eraser", [letter("e"), digit(0)]),
  define("tools", "tool.frame", "Frame", [letter("f")]),
  define("tools", "tool.autoshape", "Draw shape", [letter("x", { shift: true })]),
  define("tools", "tool.laser", "Laser pointer", [letter("k")]),
  define("tools", "tool.bucket", "Bucket fill", [letter("b")]),
  define("tools", "tool.lock", "Keep selected tool active", [letter("q")]),

  define("edit", "edit.undo", "Undo", [letter("z", { mod: true })]),
  define("edit", "edit.redo", "Redo", [letter("z", { mod: true, shift: true }), letter("y", { mod: true })]),
  define("edit", "edit.cut", "Cut", [letter("x", { mod: true })]),
  define("edit", "edit.selectAll", "Select all", [letter("a", { mod: true })]),
  define("edit", "edit.duplicate", "Duplicate", [letter("d", { mod: true })]),
  define("edit", "edit.delete", "Delete", [combo("Delete", "Delete"), combo("Backspace", "Backspace")]),
  define("edit", "edit.clearCanvas", "Clear canvas", [
    combo("Delete", "Delete", { mod: true }),
    combo("Backspace", "Backspace", { mod: true }),
  ]),
  define("edit", "edit.copyPng", "Copy as PNG", [codedLetter("c", { shift: true, alt: true })]),
  define("edit", "edit.link", "Add or edit link", [letter("k", { mod: true })]),
  define("edit", "edit.lock", "Lock or unlock elements", [letter("l", { mod: true, shift: true })]),
  define("edit", "edit.wrapText", "Wrap text in container", [letter("w")]),
  define("edit", "edit.textAutoResize", "Toggle text auto-resize", [letter("w", { alt: true })], true),

  define("arrange", "arrange.group", "Group", [letter("g", { mod: true })]),
  define("arrange", "arrange.ungroup", "Ungroup", [letter("g", { mod: true, shift: true })]),
  define("arrange", "arrange.sendBackward", "Send backward", [coded("BracketLeft", "[", { mod: true })]),
  define("arrange", "arrange.bringForward", "Bring forward", [coded("BracketRight", "]", { mod: true })]),
  define("arrange", "arrange.sendToBack", "Send to back", (isApple) => [
    coded("BracketLeft", "[", isApple ? { mod: true, alt: true } : { mod: true, shift: true }),
  ]),
  define("arrange", "arrange.bringToFront", "Bring to front", (isApple) => [
    coded("BracketRight", "]", isApple ? { mod: true, alt: true } : { mod: true, shift: true }),
  ]),
  define("arrange", "arrange.flipHorizontal", "Flip horizontal", [codedLetter("h", { shift: true })]),
  define("arrange", "arrange.flipVertical", "Flip vertical", [codedLetter("v", { shift: true })]),
  define("arrange", "arrange.alignTop", "Align top", [combo("ArrowUp", "ArrowUp", { mod: true, shift: true })]),
  define("arrange", "arrange.alignBottom", "Align bottom", [combo("ArrowDown", "ArrowDown", { mod: true, shift: true })]),
  define("arrange", "arrange.alignLeft", "Align left", [combo("ArrowLeft", "ArrowLeft", { mod: true, shift: true })]),
  define("arrange", "arrange.alignRight", "Align right", [combo("ArrowRight", "ArrowRight", { mod: true, shift: true })]),
  define("arrange", "arrange.distributeHorizontal", "Distribute horizontally", [codedLetter("h", { alt: true })]),
  define("arrange", "arrange.distributeVertical", "Distribute vertically", [codedLetter("v", { alt: true })]),

  define("view", "view.zoomIn", "Zoom in", zoom("Equal", "=", "NumpadAdd"), true),
  define("view", "view.zoomOut", "Zoom out", zoom("Minus", "-", "NumpadSubtract"), true),
  define("view", "view.zoomReset", "Reset zoom", zoom("Digit0", "0", "Numpad0"), true),
  define("view", "view.zoomToFit", "Zoom to fit all elements", [coded("Digit1", "!", { shift: true })]),
  define("view", "view.zoomToSelectionViewport", "Zoom to selection, keeping it in view", [coded("Digit2", "@", { shift: true })]),
  define("view", "view.zoomToSelection", "Zoom to selection", [coded("Digit3", "#", { shift: true })]),
  define("view", "view.theme", "Toggle light or dark theme", [codedLetter("d", { shift: true, alt: true })]),
  define("view", "view.grid", "Toggle grid", [coded("Quote", "'", { mod: true })]),
  define("view", "view.zen", "Zen mode", [letter("z", { alt: true })]),
  define("view", "view.viewMode", "View mode", [codedLetter("r", { alt: true })]),
  define("view", "view.objectSnap", "Snap to objects", [codedLetter("s", { alt: true })]),
  define("view", "view.stats", "Stats", [coded("Slash", "/", { alt: true })]),
  define("view", "view.search", "Find on canvas", [letter("f", { mod: true })]),
  define("view", "view.help", "Help", [combo("?", "Slash", { shift: true })]),
  define("view", "view.contextMenu", "Open context menu", [letter("m")]),
  define("view", "view.exportImage", "Export image", [letter("e", { mod: true, shift: true })]),

  define("style", "style.strokeColor", "Stroke color picker", [letter("s")]),
  define("style", "style.backgroundColor", "Background color picker", [letter("g")]),
  define("style", "style.fontPicker", "Font picker", [letter("f", { shift: true })]),
  define("style", "style.eyedropperStroke", "Eyedropper for stroke color", [letter("s", { shift: true })]),
  define("style", "style.eyedropperBackground", "Eyedropper for background color", [letter("i"), letter("g", { shift: true })]),
  define("style", "style.copyStyles", "Copy styles", [codedLetter("c", { mod: true, alt: true })]),
  define("style", "style.pasteStyles", "Paste styles", [codedLetter("v", { mod: true, alt: true })]),
  define("style", "style.fontSizeDown", "Decrease font size", [
    combo("<", "Comma", { mod: true, shift: true }),
  ], true),
  define("style", "style.fontSizeUp", "Increase font size", [
    combo(">", "Period", { mod: true, shift: true }),
  ], true),
];

const MODIFIER_KEYS = ["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock"];

type KeyEventLike = {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

/** Returns null for a modifier alone, or for Ctrl on Apple / Meta elsewhere. */
export function bindingFromEvent(event: KeyEventLike, isApple: boolean): ShortcutBinding | null {
  if (!event.code || MODIFIER_KEYS.includes(event.key)) return null;
  if (isApple ? event.ctrlKey : event.metaKey) return null;
  return {
    code: event.code,
    key: event.key,
    mod: isApple ? event.metaKey : event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
  };
}

const sameModifiers = (a: ShortcutBinding, b: ShortcutBinding) =>
  a.mod === b.mod && a.shift === b.shift && a.alt === b.alt;

export const sameBinding = (a: ShortcutBinding, b: ShortcutBinding) =>
  a.code === b.code && sameModifiers(a, b);

/** Mirrors how the editor itself recognizes a default combination. */
function matchesDefault(pressed: ShortcutBinding, expected: DefaultCombo): boolean {
  if (!sameModifiers(pressed, expected)) return false;
  if (expected.byCode) return pressed.code === expected.code;
  if (pressed.key.toLowerCase() === expected.key.toLowerCase()) return true;
  // Non-Latin layouts: the editor falls back to the physical key for these.
  return ["KeyZ", "KeyY", "KeyW"].includes(expected.code) &&
    pressed.code === expected.code && !/^[ -~]/.test(pressed.key);
}

export type ShortcutResolution =
  | { type: "pass" }
  | { type: "block" }
  | { type: "send"; combo: DefaultCombo };

export function resolveShortcut(
  pressed: ShortcutBinding,
  custom: CustomShortcuts,
  isApple: boolean,
  inTextEditor: boolean,
): ShortcutResolution {
  const rebound = SHORTCUTS.filter(
    (shortcut) => custom[shortcut.id] !== undefined && (!inTextEditor || shortcut.inTextEditor),
  );
  for (const shortcut of rebound) {
    const binding = custom[shortcut.id];
    if (binding && sameBinding(pressed, binding)) {
      return { type: "send", combo: shortcut.defaults(isApple)[0] };
    }
  }
  const replaced = rebound.some(
    (shortcut) => shortcut.defaults(isApple).some((expected) => matchesDefault(pressed, expected)),
  );
  return replaced ? { type: "block" } : { type: "pass" };
}

/** Other shortcuts that currently answer to the same keys as `id`. */
export function findConflicts(
  id: string,
  binding: ShortcutBinding,
  custom: CustomShortcuts,
  isApple: boolean,
): ShortcutDefinition[] {
  return SHORTCUTS.filter((other) => {
    if (other.id === id) return false;
    const override = custom[other.id];
    if (override === null) return false;
    return override
      ? sameBinding(binding, override)
      : other.defaults(isApple).some((expected) => matchesDefault(binding, expected));
  });
}

const CODE_LABELS: Record<string, string> = {
  Space: "Space", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Quote: "'", Semicolon: ";",
  BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`",
};

export function formatBinding(binding: ShortcutBinding, isApple: boolean): string {
  const { code, key } = binding;
  // Alt and Shift change event.key, so prefer the unmodified character.
  const name = /^Digit\d$/.test(code) ? code.slice(5)
    : /^Numpad/.test(code) ? `Num ${code.slice(6)}`
      : /^Key[A-Z]$/.test(code) && (binding.alt || !key.trim()) ? code.slice(3)
        : CODE_LABELS[code] ?? (key.length === 1 ? key.toUpperCase() : key);
  return [
    binding.mod ? (isApple ? "Cmd" : "Ctrl") : "",
    binding.alt ? (isApple ? "Option" : "Alt") : "",
    binding.shift ? "Shift" : "",
    name,
  ].filter(Boolean).join(" + ");
}

/** Events created here, so that they are not translated a second time. */
const sentEvents = new WeakSet<KeyboardEvent>();

type CanvasView = {
  containerEl: HTMLElement;
  isClosingOrMigrating: () => boolean;
};

/** Capture-phase keydown handler for the canvas view. */
export function handleCustomShortcut(
  view: CanvasView,
  event: KeyboardEvent,
  custom: CustomShortcuts | undefined,
  isApple: boolean,
): boolean {
  if (!custom || Object.keys(custom).length === 0) return false;
  if (sentEvents.has(event) || event.defaultPrevented || event.isComposing) return false;
  const target = event.target as HTMLElement | null;
  if (!target?.closest?.(".excalidraw") || !view.containerEl.contains(target) || view.isClosingOrMigrating()) return false;
  if (target.closest("[role=dialog], [role=menu], .excalidraw__embeddable-container")) return false;
  const inTextEditor = !!target.closest("textarea.excalidraw-wysiwyg");
  // Same rule as the editor: panel radios and sliders must not swallow shortcuts.
  if (!inTextEditor && target.closest(
    "textarea, select, [contenteditable], input[type=text], input[type=number], input[type=password], input[type=search]",
  )) return false;

  const pressed = bindingFromEvent(event, isApple);
  if (!pressed) return false;
  const resolution = resolveShortcut(pressed, custom, isApple, inTextEditor);
  if (resolution.type === "pass") return false;

  event.preventDefault();
  event.stopImmediatePropagation();
  if (resolution.type === "block") return true;

  const { combo: next } = resolution;
  const KeyboardEventConstructor = target.ownerDocument.defaultView.KeyboardEvent;
  const sent = new KeyboardEventConstructor("keydown", {
    key: next.key,
    code: next.code,
    ctrlKey: next.mod && !isApple,
    metaKey: next.mod && isApple,
    shiftKey: next.shift,
    altKey: next.alt,
    repeat: event.repeat,
    bubbles: true,
    cancelable: true,
  });
  sentEvents.add(sent);
  target.dispatchEvent(sent);
  return true;
}
