import assert from "node:assert/strict";
import test from "node:test";
import { sourceHarness } from "./sourceHarness.mjs";

test("dragging changes the tool size and stays within limits", async () => {
  const graph = sourceHarness();
  try {
    const { dragSize } = await graph.importModule("src/view/managers/brushSize.ts");
    assert.equal(dragSize(1, 85, false, true, 1), 21);
    assert.equal(dragSize(2, 40, false, false, 1), 6);
    assert.equal(dragSize(20, 40, true, false, 2), 30);
    assert.equal(dragSize(2, -1000, false, false, 1), 0.25);
    assert.equal(dragSize(2, 9999, false, false, 1), 100);
    assert.equal(dragSize(20, -1000, true, false, 1), 4);
  } finally { graph.close(); }
});

test("pen and shape widths stay separate, custom pen widths win", async () => {
  const graph = sourceHarness();
  try {
    const { WidthMemory } = await graph.importModule("src/view/managers/brushSize.ts");
    const memory = new WidthMemory("pen", undefined);
    assert.equal(memory.update("freedraw", 21), null);
    assert.equal(memory.update("selection", 21), null);
    assert.deepEqual(memory.update("rectangle", 21), { width: undefined });
    assert.equal(memory.update("rectangle", 6), null);
    assert.deepEqual(memory.update("freedraw", 6), { width: 21 });
    assert.equal(memory.update("rectangle", 3), null, "explicit width is kept");
  } finally { graph.close(); }
});
