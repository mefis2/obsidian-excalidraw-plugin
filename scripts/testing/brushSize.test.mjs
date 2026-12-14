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
