/**
 * Prompt bar on top of a drawing: the user writes what to draw or change,
 * Claude (through the local Claude Code CLI) answers with validated CLI
 * operations and optional EA scripts, which are applied to the live view.
 */
import { Notice, setIcon } from "obsidian";
import { exportToBlob } from "src/constants/constants";
import { getEA } from "src/core";
import { t } from "src/lang/helpers";
import type ExcalidrawView from "../../ExcalidrawView";
import { ClaudeCliSession, isClaudeCliAvailable } from "./claudeCli";
import { buildSystemPrompt, buildUserTurn, describeScene, parseReply, type AiDrawReply } from "./aiDrawPrompt";

const MODELS: [string, string][] = [["haiku", "Haiku"], ["sonnet", "Sonnet"], ["opus", "Opus"]];
const MAX_FIXES = 2;
const bars = new WeakMap<ExcalidrawView, AiDrawBar>();

export function toggleAiDrawBar(view: ExcalidrawView): void {
  let bar = bars.get(view);
  if (!bar) {
    bar = new AiDrawBar(view);
    bars.set(view, bar);
    view.register(() => { bar?.destroy(); bars.delete(view); });
  }
  bar.toggle();
}

/** Floating canvas button, visible even when the tab header is hidden. */
export function addAiDrawButton(view: ExcalidrawView): void {
  view.containerEl.addClass("excalidraw-ai-host");
  const btn = view.containerEl.createEl("button", { cls: "excalidraw-ai-fab", attr: { "aria-label": t("AI_DRAW_TITLE") } });
  setIcon(btn, "sparkles");
  btn.addEventListener("pointerdown", (event) => event.stopPropagation());
  btn.onclick = () => toggleAiDrawBar(view);
  view.register(() => btn.remove());
}

type Entry = { role: "user" | "ai" | "error" | "info"; text: string };

class AiDrawBar {
  private root: HTMLElement;
  private log: HTMLElement;
  private input: HTMLTextAreaElement;
  private status: HTMLElement;
  private sendBtn: HTMLElement;
  private modelBtn: HTMLElement;
  private imageBtn: HTMLElement;
  private session: ClaudeCliSession;
  private entries: Entry[] = [];
  private running = false;
  private timer: number | null = null;
  private visible = false;

  constructor(private readonly view: ExcalidrawView) {
    const settings = view.plugin.settings;
    this.session = new ClaudeCliSession(() => settings.aiDrawCliPath, () => settings.aiDrawModel);
    view.contentEl.addClass("excalidraw-ai-host");
    this.root = view.contentEl.createDiv({ cls: "excalidraw-ai-bar is-hidden" });
    this.log = this.root.createDiv({ cls: "excalidraw-ai-log" });
    const card = this.root.createDiv({ cls: "excalidraw-ai-card" });
    this.input = card.createEl("textarea", {
      cls: "excalidraw-ai-input",
      attr: { rows: "2", placeholder: t("AI_DRAW_PLACEHOLDER"), spellcheck: "false" },
    });
    const footer = card.createDiv({ cls: "excalidraw-ai-footer" });
    const left = footer.createDiv({ cls: "excalidraw-ai-tools" });

    const spark = left.createSpan({ cls: "excalidraw-ai-badge" });
    setIcon(spark.createSpan(), "sparkles");
    spark.createSpan({ text: "Claude" });

    this.modelBtn = left.createEl("button", { cls: "excalidraw-ai-pill", attr: { "aria-label": t("AI_DRAW_MODEL") } });
    this.modelBtn.onclick = () => this.cycleModel();
    this.imageBtn = left.createEl("button", { cls: "excalidraw-ai-icon", attr: { "aria-label": t("AI_DRAW_IMAGE") } });
    setIcon(this.imageBtn, "image");
    this.imageBtn.onclick = () => this.toggleImage();
    const resetBtn = left.createEl("button", { cls: "excalidraw-ai-icon", attr: { "aria-label": t("AI_DRAW_NEW_CHAT") } });
    setIcon(resetBtn, "rotate-ccw");
    resetBtn.onclick = () => this.newChat();

    this.status = footer.createDiv({ cls: "excalidraw-ai-status" });
    const right = footer.createDiv({ cls: "excalidraw-ai-tools" });
    const closeBtn = right.createEl("button", { cls: "excalidraw-ai-icon", attr: { "aria-label": t("AI_DRAW_CLOSE") } });
    setIcon(closeBtn, "x");
    closeBtn.onclick = () => this.hide();
    this.sendBtn = right.createEl("button", { cls: "excalidraw-ai-send", attr: { "aria-label": t("AI_DRAW_SEND") } });
    setIcon(this.sendBtn, "arrow-up");
    this.sendBtn.onclick = () => (this.running ? this.session.cancel() : void this.submit());

    this.input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        void this.submit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        if (this.running) this.session.cancel();
        else this.hide();
      }
    });
    this.input.addEventListener("input", () => this.autosize());
    // Keep pointer and wheel events out of the canvas underneath.
    for (const type of ["pointerdown", "wheel", "contextmenu", "keyup"]) {
      this.root.addEventListener(type, (event) => event.stopPropagation());
    }
    this.refreshTools();
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }

  show(): void {
    if (!isClaudeCliAvailable()) {
      new Notice(t("AI_DRAW_DESKTOP_ONLY"));
      return;
    }
    this.visible = true;
    this.root.removeClass("is-hidden");
    this.view.ownerWindow.setTimeout(() => this.input.focus(), 30);
  }

  hide(): void {
    this.visible = false;
    this.root.addClass("is-hidden");
  }

  destroy(): void {
    this.session.reset();
    if (this.timer) window.clearInterval(this.timer);
    this.root.remove();
  }

  private autosize(): void {
    this.input.style.height = "auto";
    this.input.style.height = `${Math.min(this.input.scrollHeight, 180)}px`;
  }

  private refreshTools(): void {
    const settings = this.view.plugin.settings;
    this.modelBtn.setText(MODELS.find(([id]) => id === settings.aiDrawModel)?.[1] ?? settings.aiDrawModel);
    this.imageBtn.toggleClass("is-active", settings.aiDrawSendImage);
    this.sendBtn.empty();
    setIcon(this.sendBtn, this.running ? "square" : "arrow-up");
    this.sendBtn.toggleClass("is-running", this.running);
    this.root.toggleClass("is-running", this.running);
  }

  private async cycleModel(): Promise<void> {
    const settings = this.view.plugin.settings;
    const index = MODELS.findIndex(([id]) => id === settings.aiDrawModel);
    settings.aiDrawModel = MODELS[(index + 1) % MODELS.length][0];
    await this.view.plugin.saveSettings();
    // A different model can't resume the other model's conversation cache cleanly.
    if (this.session.hasHistory) this.newChat(true);
    this.refreshTools();
  }

  private async toggleImage(): Promise<void> {
    const settings = this.view.plugin.settings;
    settings.aiDrawSendImage = !settings.aiDrawSendImage;
    await this.view.plugin.saveSettings();
    this.refreshTools();
  }

  private newChat(silent = false): void {
    if (this.running) this.session.cancel();
    this.session.reset();
    this.entries = [];
    this.renderLog();
    if (!silent) this.push({ role: "info", text: t("AI_DRAW_NEW_CHAT_DONE") });
  }

  private push(entry: Entry): void {
    this.entries.push(entry);
    if (this.entries.length > 40) this.entries.splice(0, this.entries.length - 40);
    this.renderLog();
  }

  private renderLog(): void {
    this.log.empty();
    for (const entry of this.entries.slice(-8)) {
      this.log.createDiv({ cls: `excalidraw-ai-msg is-${entry.role}`, text: entry.text });
    }
    this.log.toggleClass("is-empty", this.entries.length === 0);
    this.log.scrollTop = this.log.scrollHeight;
  }

  private setRunning(running: boolean, label = ""): void {
    this.running = running;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
    if (running) {
      const started = Date.now();
      const tick = () => this.status.setText(`${label} ${Math.round((Date.now() - started) / 1000)}s`);
      tick();
      this.timer = window.setInterval(tick, 1000);
    } else {
      this.status.setText("");
    }
    this.refreshTools();
  }

  private async snapshot(): Promise<string | undefined> {
    const api = this.view.excalidrawAPI;
    if (!api || !this.view.plugin.settings.aiDrawSendImage) return undefined;
    const elements = api.getSceneElements().filter(el => !el.isDeleted);
    if (!elements.length) return undefined;
    try {
      const appState = api.getAppState();
      const blob = await exportToBlob({
        elements,
        files: api.getFiles(),
        appState: { ...appState, exportBackground: true, exportWithDarkMode: false, viewBackgroundColor: appState.viewBackgroundColor || "#ffffff" },
        mimeType: "image/png",
        exportPadding: 20,
        getDimensions: (width: number, height: number) => {
          const scale = Math.min(2, 1400 / Math.max(width, height, 1));
          return { width: width * scale, height: height * scale, scale };
        },
      } as any);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    } catch {
      return undefined;
    }
  }

  private async submit(): Promise<void> {
    const request = this.input.value.trim();
    if (!request || this.running) return;
    const api = this.view.excalidrawAPI;
    if (!api || !this.view.file) return;
    this.input.value = "";
    this.autosize();
    this.push({ role: "user", text: request });
    this.setRunning(true, t("AI_DRAW_THINKING"));
    try {
      const system = buildSystemPrompt(true);
      const image = await this.snapshot();
      const scene = describeScene(api.getSceneElements() as any, api.getAppState() as any);
      let reply = parseReply((await this.session.send(system, { text: buildUserTurn(request, scene.text, !!image), image })).text);
      for (let attempt = 0; ; attempt++) {
        const failure = await this.apply(reply);
        if (!failure) break;
        if (attempt >= MAX_FIXES) throw new Error(failure);
        this.push({ role: "info", text: `${t("AI_DRAW_RETRYING")} (${failure.slice(0, 160)})` });
        this.setRunning(true, t("AI_DRAW_FIXING"));
        const fresh = describeScene(this.view.excalidrawAPI.getSceneElements() as any, this.view.excalidrawAPI.getAppState() as any);
        reply = parseReply((await this.session.send(system, {
          text: `Your previous reply failed: ${failure}\nNothing from the failed step was applied, except what the current scene shows. Return a corrected full reply.\nSCENE ${fresh.text}`,
        })).text);
      }
    } catch (error) {
      this.push({ role: "error", text: error instanceof Error ? error.message : String(error) });
    } finally {
      this.setRunning(false);
      if (this.visible) this.input.focus();
    }
  }

  /** Applies one reply; returns an error description for Claude to fix, or null. */
  private async apply(reply: AiDrawReply): Promise<string | null> {
    const view = this.view, plugin = view.plugin, file = view.file;
    let idMap: Record<string, string> = {};
    const touched: string[] = [];
    if (reply.operations.length) {
      const read = await plugin.executeCLI({ apiVersion: 1, command: "read", path: file.path, view: view.id, source: "live", detail: "summary" } as any);
      if (!read.ok) return `read failed: ${read.error?.message}`;
      const result = await plugin.executeCLI({
        apiVersion: 1, command: "apply", path: file.path, view: view.id,
        requestId: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        expectedRevision: (read as any).data.revision,
        operations: reply.operations,
      } as any);
      if (!result.ok) {
        const e = result.error;
        // A save problem after publishing is not something Claude can fix.
        if (result.mutation === "applied" || result.mutation === "unknown") {
          this.push({ role: "error", text: e?.message ?? "Save failed" });
        } else {
          return `${e?.code}: ${e?.message}${e?.field ? ` (field: ${e.field})` : ""}`;
        }
      } else {
        const data = (result as any).data ?? {};
        idMap = data.idMap ?? {};
        touched.push(...(data.createdIds ?? []));
        for (const op of reply.operations) if (op.op === "update" && typeof op.id === "string") touched.push(op.id);
      }
    }
    if (reply.script) {
      const ran = await this.runScript(reply.script, idMap);
      if (ran) return ran;
    }
    const api = view.excalidrawAPI;
    const resolve = (id: string) => idMap[id] ?? id;
    const live = new Map(api.getSceneElements().filter(el => !el.isDeleted).map(el => [el.id, el]));
    if (reply.select.length) {
      const ids = reply.select.map(resolve).filter(id => live.has(id));
      if (ids.length) {
        const ea = getEA(view);
        ea.selectElementsInView(ids);
        ea.destroy?.();
      }
    }
    const zoomTo = reply.zoom === "fit" ? [...live.values()] : reply.zoom === "result" ? touched.map(id => live.get(id)).filter(Boolean) : [];
    if (zoomTo.length) {
      const ea = getEA(view);
      ea.viewZoomToElements(false, zoomTo as any, 0.1);
      ea.destroy?.();
    }
    const summary = reply.message || (reply.operations.length || reply.script ? t("AI_DRAW_DONE") : "");
    if (summary) this.push({ role: "ai", text: summary });
    return null;
  }

  private async runScript(code: string, idMap: Record<string, string>): Promise<string | null> {
    const settings = this.view.plugin.settings;
    if (!settings.aiDrawAutoRunScripts && !(await this.confirmScript(code))) {
      this.push({ role: "info", text: t("AI_DRAW_SCRIPT_SKIPPED") });
      return null;
    }
    const ea = getEA(this.view);
    if (!ea) return "ExcalidrawAutomate is not available";
    try {
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
      const fn = new AsyncFunction("ea", "api", "view", "lib", "idMap", code);
      await fn(ea, this.view.excalidrawAPI, this.view, (window as any).ExcalidrawLib ?? ea.obsidian, idMap);
      return null;
    } catch (error) {
      return `script error: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      ea.destroy?.();
    }
  }

  private confirmScript(code: string): Promise<boolean> {
    return new Promise((resolve) => {
      const box = this.log.createDiv({ cls: "excalidraw-ai-msg is-script" });
      this.log.removeClass("is-empty");
      box.createDiv({ cls: "excalidraw-ai-script-title", text: t("AI_DRAW_SCRIPT_ASK") });
      box.createEl("pre", { cls: "excalidraw-ai-code", text: code.length > 4000 ? `${code.slice(0, 4000)}\n…` : code });
      const row = box.createDiv({ cls: "excalidraw-ai-script-actions" });
      const done = (ok: boolean) => { box.remove(); resolve(ok); };
      row.createEl("button", { cls: "mod-cta", text: t("AI_DRAW_SCRIPT_RUN") }).onclick = () => done(true);
      row.createEl("button", { text: t("AI_DRAW_SCRIPT_CANCEL") }).onclick = () => done(false);
      const always = row.createEl("button", { text: t("AI_DRAW_SCRIPT_ALWAYS") });
      always.onclick = async () => {
        this.view.plugin.settings.aiDrawAutoRunScripts = true;
        await this.view.plugin.saveSettings();
        done(true);
      };
      this.log.scrollTop = this.log.scrollHeight;
    });
  }
}
