/**
 * Talks to Claude through the locally installed Claude Code CLI, so the
 * user's subscription is used and no MCP server is needed. One instance keeps
 * one conversation: the first call starts a session, later calls resume it.
 */

export interface ClaudeTurn {
  text: string;
  /** Base64 PNG shown to the model next to the text. */
  image?: string;
}

export interface ClaudeReply {
  text: string;
  costUsd?: number;
}

type NodeRequire = (id: string) => any;
const nodeRequire = (): NodeRequire | null =>
  typeof window !== "undefined" && typeof (window as any).require === "function" ? (window as any).require : null;

export const isClaudeCliAvailable = (): boolean => !!nodeRequire();

export class ClaudeCliSession {
  private sessionId: string | null = null;
  private child: any = null;
  private cancelled = false;

  constructor(
    private readonly cliPath: () => string,
    private readonly model: () => string,
  ) {}

  get hasHistory(): boolean {
    return !!this.sessionId;
  }

  get busy(): boolean {
    return !!this.child;
  }

  reset(): void {
    this.cancel();
    this.sessionId = null;
  }

  cancel(): void {
    const child = this.child;
    if (!child) return;
    this.cancelled = true;
    const req = nodeRequire();
    try {
      if (process.platform === "win32" && child.pid && req) {
        // shell:true starts cmd.exe; kill the whole tree or claude keeps running.
        req("child_process").exec(`taskkill /pid ${child.pid} /T /F`);
      } else {
        child.kill();
      }
    } catch {
      /* already gone */
    }
  }

  async send(systemPrompt: string, turn: ClaudeTurn, timeoutMs = 240_000): Promise<ClaudeReply> {
    const req = nodeRequire();
    if (!req) throw new Error("Claude CLI needs the desktop app.");
    if (this.child) throw new Error("Claude is still answering.");
    const cp = req("child_process"), fs = req("fs"), os = req("os"), path = req("path");
    const win = process.platform === "win32";
    const dir = path.join(os.tmpdir(), "excalidraw-claude");
    fs.mkdirSync(dir, { recursive: true });
    const sysFile = path.join(dir, `system-${Date.now()}-${Math.random().toString(36).slice(2)}.md`);
    fs.writeFileSync(sysFile, systemPrompt, "utf8");
    const quote = (value: string) => (win ? `"${value}"` : value);

    const args = [
      "-p", "--model", this.model(),
      // Skip the user's global hooks and settings; they don't belong in drawing chats.
      "--setting-sources", "local",
      "--tools", win ? '""' : "",
      "--strict-mcp-config",
      "--max-turns", "1",
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      "--verbose",
      "--system-prompt-file", quote(sysFile),
    ];
    if (this.sessionId) args.push("--resume", this.sessionId);

    const content: unknown[] = [];
    if (turn.image) content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: turn.image } });
    content.push({ type: "text", text: turn.text });
    const input = JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";

    this.cancelled = false;
    return new Promise<ClaudeReply>((resolve, reject) => {
      let child: any;
      try {
        child = cp.spawn(quote(this.cliPath() || "claude"), args, { shell: win, windowsHide: true, cwd: dir });
      } catch (error) {
        reject(error);
        return;
      }
      this.child = child;
      let out = "", err = "", settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.child = null;
        try { fs.unlinkSync(sysFile); } catch { /* ignore */ }
        fn();
      };
      const timer = setTimeout(() => {
        this.cancel();
        finish(() => reject(new Error("Claude did not answer in time.")));
      }, timeoutMs);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => (out += chunk));
      child.stderr.on("data", (chunk: string) => (err += chunk));
      child.on("error", (error: Error) => finish(() => reject(new Error(
        /ENOENT/.test(error.message) ? "Claude CLI not found. Install Claude Code or set its path." : error.message,
      ))));
      child.on("close", (code: number) => finish(() => {
        if (this.cancelled) return reject(new Error("Stopped."));
        let result: any = null;
        for (const line of out.split(/\r?\n/)) {
          if (!line.trim().startsWith("{")) continue;
          try {
            const event = JSON.parse(line);
            if (event.type === "result") result = event;
          } catch { /* partial line */ }
        }
        if (!result) {
          const reason = (err || out).trim().split(/\r?\n/).slice(-3).join(" ").slice(0, 400);
          return reject(new Error(reason || `Claude CLI exited with code ${code}.`));
        }
        if (result.session_id) this.sessionId = result.session_id;
        if (result.is_error) return reject(new Error(String(result.result || result.subtype || "Claude error")));
        resolve({ text: String(result.result ?? ""), costUsd: result.total_cost_usd });
      }));
      child.stdin.on("error", () => { /* reported by close */ });
      child.stdin.end(input, "utf8");
    });
  }
}
