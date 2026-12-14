import { App, BaseComponent, Scope, Setting } from "obsidian";
import { DEVICE } from "src/constants/constants";
import { t } from "src/lang/helpers";
import type { ExcalidrawSettings } from "src/core/settingsDefaults";
import {
  bindingFromEvent,
  findConflicts,
  formatBinding,
  sameBinding,
  SHORTCUTS,
  ShortcutBinding,
  ShortcutCategory,
  ShortcutDefinition,
} from "src/view/managers/customShortcuts";

const CATEGORIES: { id: ShortcutCategory; name: () => string }[] = [
  { id: "tools", name: () => t("SHORTCUTS_CATEGORY_TOOLS") },
  { id: "edit", name: () => t("SHORTCUTS_CATEGORY_EDIT") },
  { id: "arrange", name: () => t("SHORTCUTS_CATEGORY_ARRANGE") },
  { id: "view", name: () => t("SHORTCUTS_CATEGORY_VIEW") },
  { id: "style", name: () => t("SHORTCUTS_CATEGORY_STYLE") },
];

/** Settings panel that rebinds the canvas shortcuts. */
export class ShortcutEditor extends BaseComponent {
  private containerEl: HTMLElement;
  private capturingId: string | null = null;
  private stopListening: (() => void) | null = null;
  public isDirty: boolean = false;

  constructor(
    private app: App,
    containerEl: HTMLElement,
    private settings: ExcalidrawSettings,
    private applySettingsUpdate: () => void,
  ) {
    super();
    this.containerEl = containerEl.createDiv();
  }

  onload(): void {
    this.render();
  }

  unload(): void {
    this.stopCapture();
  }

  private get isApple(): boolean {
    return DEVICE.isMacOS || DEVICE.isIOS;
  }

  private render(): void {
    this.containerEl.empty();
    new Setting(this.containerEl).addButton((button) =>
      button.setButtonText(t("SHORTCUTS_RESET_ALL")).onClick(() => {
        this.stopCapture();
        this.save({});
      }),
    );
    CATEGORIES.forEach((category) => {
      new Setting(this.containerEl).setName(category.name()).setHeading();
      SHORTCUTS.filter((shortcut) => shortcut.category === category.id)
        .forEach((shortcut) => this.renderRow(shortcut));
    });
  }

  private renderRow(shortcut: ShortcutDefinition): void {
    const { id } = shortcut;
    const custom = this.settings.customShortcuts[id];
    const active: ShortcutBinding[] = custom === undefined
      ? shortcut.defaults(this.isApple)
      : custom ? [custom] : [];
    // Numpad and alternate modifier variants would only repeat the same label.
    const keys = [...new Set(active
      .filter((binding) => !binding.code.startsWith("Numpad"))
      .map((binding) => formatBinding(binding, this.isApple)))].join(", ");

    const conflicts = custom
      ? findConflicts(id, custom, this.settings.customShortcuts, this.isApple)
      : [];
    const description = [
      this.capturingId === id ? t("SHORTCUTS_PRESS_KEYS") : keys || t("SHORTCUTS_DISABLED"),
      conflicts.length ? `⚠ ${t("SHORTCUTS_CONFLICT")} ${conflicts.map((other) => other.label).join(", ")}` : "",
    ].filter(Boolean).join(" · ");

    const setting = new Setting(this.containerEl)
      .setName(shortcut.label)
      .setDesc(description)
      .addButton((button) => {
        button
          .setButtonText(this.capturingId === id ? t("SHORTCUTS_CANCEL") : t("SHORTCUTS_CHANGE"))
          .onClick(() => {
            if (this.capturingId === id) {
              this.stopCapture();
              this.render();
              return;
            }
            this.startCapture(shortcut);
          });
        if (this.capturingId === id) button.setCta();
      })
      .addExtraButton((button) =>
        button.setIcon("ban").setTooltip(t("SHORTCUTS_DISABLE")).onClick(() => {
          this.stopCapture();
          this.save({ ...this.settings.customShortcuts, [id]: null });
        }),
      );
    setting.addExtraButton((button) =>
      button
        .setIcon("rotate-ccw")
        .setTooltip(t("SHORTCUTS_RESET"))
        .setDisabled(custom === undefined)
        .onClick(() => {
          this.stopCapture();
          const next = { ...this.settings.customShortcuts };
          delete next[id];
          this.save(next);
        }),
    );
  }

  private save(customShortcuts: ExcalidrawSettings["customShortcuts"]): void {
    this.settings.customShortcuts = customShortcuts;
    this.isDirty = true;
    this.applySettingsUpdate();
    this.render();
  }

  private startCapture(shortcut: ShortcutDefinition): void {
    this.stopCapture();
    this.capturingId = shortcut.id;
    this.render();

    const ownerWindow = this.containerEl.ownerDocument.defaultView;
    // An empty scope keeps Obsidian hotkeys (and Esc) quiet while recording.
    const scope = new Scope();
    this.app.keymap.pushScope(scope);
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const binding = bindingFromEvent(event, this.isApple);
      if (!binding) return;
      this.stopCapture();
      if (binding.code === "Escape" && !binding.mod && !binding.shift && !binding.alt) {
        this.render();
        return;
      }
      const next = { ...this.settings.customShortcuts, [shortcut.id]: binding };
      if (sameBinding(binding, shortcut.defaults(this.isApple)[0])) delete next[shortcut.id];
      this.save(next);
    };
    ownerWindow.addEventListener("keydown", onKeyDown, true);
    this.stopListening = () => {
      ownerWindow.removeEventListener("keydown", onKeyDown, true);
      this.app.keymap.popScope(scope);
    };
  }

  private stopCapture(): void {
    this.stopListening?.();
    this.stopListening = null;
    this.capturingId = null;
  }
}
