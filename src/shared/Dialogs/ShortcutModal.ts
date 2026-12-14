import { Modal } from "obsidian";
import type ExcalidrawPlugin from "src/core/main";
import { t } from "src/lang/helpers";
import { ShortcutEditor } from "./ShortcutEditor";

/** The shortcut panel, reachable without leaving the drawing. */
export class ShortcutModal extends Modal {
  private editor: ShortcutEditor | null = null;

  constructor(private plugin: ExcalidrawPlugin) {
    super(plugin.app);
  }

  onOpen(): void {
    this.titleEl.setText(t("CUSTOM_SHORTCUTS_HEAD"));
    this.contentEl.createDiv({ text: t("CUSTOM_SHORTCUTS_DESC") });
    this.editor = new ShortcutEditor(
      this.app,
      this.contentEl,
      this.plugin.settings,
      () => void this.plugin.saveSettings(),
    );
    this.editor.onload();
  }

  onClose(): void {
    this.editor?.unload();
    if (this.editor?.isDirty) this.plugin.registerHotkeyOverrides();
    this.editor = null;
    this.contentEl.empty();
  }
}
