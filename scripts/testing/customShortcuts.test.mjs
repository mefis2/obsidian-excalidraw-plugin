import assert from "node:assert/strict";
import test from "node:test";
import { sourceHarness } from "./sourceHarness.mjs";

const press = (key, code, mods = {}) => ({ key, code, mod: false, shift: false, alt: false, ...mods });

test("custom shortcuts translate new keys, free old ones, and report conflicts", async () => {
  const graph = sourceHarness();
  try {
    const { SHORTCUTS, resolveShortcut, findConflicts } = await graph.importModule("src/view/managers/customShortcuts.ts");
    assert.equal(new Set(SHORTCUTS.map(s => s.id)).size, SHORTCUTS.length);
    for (const isApple of [false, true]) {
      for (const shortcut of SHORTCUTS) {
        const [first] = shortcut.defaults(isApple);
        assert.deepEqual(findConflicts(shortcut.id, first, {}, isApple).map(s => s.id), [], `${shortcut.id} default is unique`);
      }
    }
    const custom = { "tool.rectangle": press("j", "KeyJ"), "tool.hand": null };
    assert.equal(resolveShortcut(press("j", "KeyJ"), custom, false, false).combo.key, "r");
    assert.equal(resolveShortcut(press("r", "KeyR"), custom, false, false).type, "block");
    assert.equal(resolveShortcut(press("2", "Digit2"), custom, false, false).type, "block");
    assert.equal(resolveShortcut(press("h", "KeyH"), custom, false, false).type, "block");
    assert.equal(resolveShortcut(press("d", "KeyD"), custom, false, false).type, "pass");
    assert.equal(resolveShortcut(press("j", "KeyJ"), custom, false, true).type, "pass", "typing is untouched");
    const swapped = { "tool.rectangle": press("d", "KeyD"), "tool.diamond": press("r", "KeyR") };
    assert.equal(resolveShortcut(press("d", "KeyD"), swapped, false, false).combo.key, "r");
    assert.equal(resolveShortcut(press("r", "KeyR"), swapped, false, false).combo.key, "d");
    assert.deepEqual(findConflicts("tool.rectangle", press("d", "KeyD"), {}, false).map(s => s.id), ["tool.diamond"]);
  } finally { graph.close(); }
});

test("the canvas handler sends the default key once and leaves inputs alone", async () => {
  const graph = sourceHarness();
  try {
    const { handleCustomShortcut: handle } = await graph.importModule("src/view/managers/customShortcuts.ts");
    const custom = { "tool.rectangle": press("j", "KeyJ") };
    const view = { containerEl: { contains: () => true }, isClosingOrMigrating: () => false };
    const sent = [];
    class FakeKeyboardEvent { constructor(type, init) { Object.assign(this, { type }, init); } }
    const target = {
      ownerDocument: { defaultView: { KeyboardEvent: FakeKeyboardEvent } },
      closest: selector => selector === ".excalidraw" ? {} : null,
      dispatchEvent: event => { sent.push(event); assert.equal(handle(view, event, custom, false), false, "no loop"); },
    };
    const event = extra => ({ key: "j", code: "KeyJ", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target,
      preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...extra });
    const e = event();
    assert.equal(handle(view, e, custom, false), true);
    assert.equal(e.prevented && e.stopped, true);
    assert.deepEqual([sent.length, sent[0].key, sent[0].code, sent[0].ctrlKey], [1, "r", "KeyR", false]);
    assert.equal(handle(view, event(), {}, false), false);
    target.closest = selector => selector.startsWith("textarea") ? null : {};
    assert.equal(handle(view, event(), custom, false), false);
    assert.equal(sent.length, 1);
    target.closest = selector => selector === ".excalidraw" || selector === "input[type=radio]" ? {} : null;
    assert.equal(handle(view, event(), custom, false), true, "a focused panel radio still translates");
  } finally { graph.close(); }
});
