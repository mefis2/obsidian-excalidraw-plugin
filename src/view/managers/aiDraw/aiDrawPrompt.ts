/** Scene context, instructions and reply parsing for the Claude drawing bar. */
import { CLI_OPERATION_FIELDS } from "src/core/cli/cliApply";
import { CLI_SHAPES, CLI_STYLE_FIELDS } from "src/core/cli/cliElements";

export interface AiDrawReply {
  message: string;
  operations: Record<string, unknown>[];
  script: string;
  select: string[];
  zoom: "none" | "fit" | "result";
}

type SceneElement = Record<string, any>;

const MAX_ELEMENTS = 600;
const MAX_POINTS = 16;
const r = (value: number) => Math.round(value * 10) / 10;

function compact(el: SceneElement): Record<string, unknown> {
  const out: Record<string, unknown> = { id: el.id, type: el.type, x: r(el.x), y: r(el.y), w: r(el.width), h: r(el.height) };
  if (el.angle) out.angle = r(el.angle);
  if (el.strokeColor && el.strokeColor !== "#1e1e1e") out.strokeColor = el.strokeColor;
  if (el.backgroundColor && el.backgroundColor !== "transparent") {
    out.backgroundColor = el.backgroundColor;
    if (el.fillStyle !== "solid") out.fillStyle = el.fillStyle;
  }
  if (el.strokeWidth !== undefined && el.strokeWidth !== 2) out.strokeWidth = el.strokeWidth;
  if (el.strokeStyle && el.strokeStyle !== "solid") out.strokeStyle = el.strokeStyle;
  if (el.roughness !== undefined && el.roughness !== 1) out.roughness = el.roughness;
  if (el.opacity !== undefined && el.opacity !== 100) out.opacity = el.opacity;
  if (el.type === "text") {
    out.text = String(el.originalText ?? el.text ?? "").slice(0, 2000);
    out.fontSize = el.fontSize;
    if (el.fontFamily !== 5) out.fontFamily = el.fontFamily;
    if (el.textAlign !== "left") out.textAlign = el.textAlign;
    if (el.containerId) out.containerId = el.containerId;
  }
  if (el.name) out.name = el.name;
  if (el.groupIds?.length) out.groupIds = el.groupIds;
  if (el.frameId) out.frameId = el.frameId;
  if (el.locked) out.locked = true;
  if (el.link) out.link = el.link;
  if (el.type === "arrow" || el.type === "line") {
    if (el.startBinding?.elementId) out.startId = el.startBinding.elementId;
    if (el.endBinding?.elementId) out.endId = el.endBinding.elementId;
    if (Array.isArray(el.points) && el.points.length <= MAX_POINTS) out.points = el.points.map((p: number[]) => [r(p[0]), r(p[1])]);
    else if (Array.isArray(el.points)) out.pointCount = el.points.length;
    if (el.type === "arrow" && el.endArrowhead !== "arrow") out.endArrowhead = el.endArrowhead;
    if (el.startArrowhead) out.startArrowhead = el.startArrowhead;
  }
  if (el.type === "freedraw") out.pointCount = el.points?.length ?? 0;
  if (el.type === "image") out.fileId = el.fileId;
  return out;
}

const intersects = (el: SceneElement, v: { x: number; y: number; width: number; height: number }) =>
  el.x < v.x + v.width && el.x + el.width > v.x && el.y < v.y + v.height && el.y + el.height > v.y;

/** Compact, model-friendly description of the live scene. */
export function describeScene(elements: readonly SceneElement[], appState: Record<string, any>): { text: string; ids: Set<string> } {
  const zoom = appState.zoom?.value ?? 1;
  const viewport = {
    x: r(-appState.scrollX), y: r(-appState.scrollY),
    width: r(appState.width / zoom), height: r(appState.height / zoom),
  };
  const selected = Object.keys(appState.selectedElementIds ?? {}).filter(id => appState.selectedElementIds[id]);
  const live = elements.filter(el => !el.isDeleted);
  let shown = live;
  if (live.length > MAX_ELEMENTS) {
    const chosen = new Set(selected);
    const rest = live.filter(el => chosen.has(el.id) || intersects(el, viewport));
    shown = rest.slice(0, MAX_ELEMENTS);
  }
  const scene = {
    viewport,
    viewBackgroundColor: appState.viewBackgroundColor,
    theme: appState.theme,
    selectedIds: selected,
    totalElements: live.length,
    ...(shown.length < live.length ? { note: `Only ${shown.length} of ${live.length} elements are listed (selection and viewport first).` } : {}),
    elements: shown.map(compact),
  };
  return { text: JSON.stringify(scene), ids: new Set(live.map(el => el.id)) };
}

export function buildSystemPrompt(allowScripts: boolean): string {
  const ops = Object.entries(CLI_OPERATION_FIELDS).map(([op, fields]) => `- ${op}: ${fields.join(", ")}`).join("\n");
  return `You are a drawing assistant inside the Obsidian Excalidraw plugin. The user talks to you from a prompt bar on top of a live drawing; you create and manage everything on the canvas by replying with machine-readable actions. Reply in the user's language.

Each user turn contains the current scene as JSON (scene coordinates, the visible viewport, selected element ids) and may contain a screenshot of the canvas. The scene is always fresh; trust it over earlier turns.

REPLY FORMAT: exactly one fenced \`\`\`json block, nothing else:
{"message": "short reply to the user", "operations": [...], ${allowScripts ? '"script": "optional JavaScript", ' : ""}"select": ["ids to select afterwards"], "zoom": "none|fit|result"}
- Only "message" is required. For questions or chat, return no operations.
- "zoom": "result" scrolls to what you added/changed (use it when it may be off screen), "fit" shows the whole drawing.

OPERATIONS (validated and applied atomically in order; one undo step):
${ops}
- add.elements: skeletons. type ∈ ${CLI_SHAPES.join(", ")}. Style/geometry fields: ${CLI_STYLE_FIELDS.join(", ")}, plus id, roundness, label, points, start, end, startArrowhead, endArrowhead, children, name.
  - Give each new skeleton a short local "id" (e.g. "n1"). Local ids can be referenced inside the same batch (arrow start/end, frame children) and by later operations, select and script.
  - Shapes with text: {"type":"rectangle","id":"n1","x":0,"y":0,"width":180,"height":70,"label":{"text":"Start"}}. Labels also work on ellipse, diamond and arrow.
  - Text: {"type":"text","x":0,"y":0,"text":"Hello","fontSize":20}. x is the anchor for textAlign.
  - Arrows between NEW shapes of the same batch: {"type":"arrow","x":180,"y":35,"start":{"id":"n1"},"end":{"id":"n2"}} (bound; the geometry is recomputed). start/end can ONLY reference skeletons of the same add batch. To connect to an EXISTING element, or a new one to an existing one, use a separate "connect" operation after the add. Free arrows/lines use points relative to x,y: "points":[[0,0],[120,40]].
  - Every local id must be unique across the whole reply (skeletons, connect, lucide ids) and must not equal an existing element id.
  - Frame: {"type":"frame","id":"f1","x":..,"y":..,"width":..,"height":..,"name":"Title","children":["n1","n2"]}.
  - roundness {"type":3} gives rounded corners; null is sharp.
- update: {"op":"update","id":"<existing id>","set":{...style/geometry/text}}. To change a shape's label, update its bound text element (the text whose containerId is the shape).
- delete: {"op":"delete","ids":[...],"children":"delete|detach"}. Deleting a container deletes its label.
- connect: bind an arrow between two existing shapes: {"op":"connect","id":"a1","from":"<id>","to":"<id>","fromSide":"right","toSide":"left"} (sides optional).
- group / ungroup: {"op":"group","ids":[...]}; {"op":"ungroup","ids":[...],"groupId":"..."}.
- lucide: native icon: {"op":"lucide","id":"i1","icon":"database","x":0,"y":0,"size":96}. Use common Lucide names.
- image: {"op":"image","asset":"exact/vault/path.png","x":0,"y":0} only for files the user names.
- Moving an element = update x,y. Moving a shape also moves its label and bound arrows follow.

LAYOUT AND STYLE:
- Place new content inside the viewport unless asked otherwise, and don't overlap existing elements unless the user wants that. Keep 40–80 px gaps; align things on a grid.
- Typical sizes: boxes 160–220 × 60–90, fontSize 16–28 (titles 28–36).
- Excalidraw palette: stroke #1e1e1e #e03131 #2f9e44 #1971c2 #f08c00 #6741d9 #0c8599; fills #ffc9c9 #b2f2bb #a5d8ff #ffec99 #d0bfff #99e9f2 #ffd8a8 #e9ecef. fillStyle "solid" looks clean; "hachure" is sketchy.
- "this", "these", "seçili" etc. refer to selectedIds. If the user asks to change something without a selection, find the matching elements in the scene.
- Keep the drawing consistent with what is already there (colors, sizes, font).
${allowScripts ? `
SCRIPT (for anything operations can't do: mermaid diagrams, freedraw strokes, bulk math layouts, canvas settings, zoom, library tricks):
- "script" is the body of an async JavaScript function with (ea, api, view, lib, idMap). ea is ExcalidrawAutomate bound to this view, api is the Excalidraw imperative API, lib is the Excalidraw library, idMap maps your local ids to real ids after operations ran.
- Useful: ea.style.strokeColor/backgroundColor/fillStyle/strokeWidth/roughness/fontSize/fontFamily; ea.addRect(x,y,w,h); ea.addEllipse; ea.addDiamond; ea.addText(x,y,text,{box:true,width,textAlign}); ea.addLine(points); ea.addArrow(points,{startObjectId,endObjectId}); ea.connectObjects(idA,sideA,idB,sideB,{endArrowHead:"arrow"}); await ea.addMermaid(code); ea.addFrame(x,y,w,h,name); ea.getViewElements(); ea.getViewSelectedElements(); ea.copyViewElementsToEAforEditing(els) then ea.getElement(id) to edit copies; ea.deleteViewElements(els); commit with await ea.addElementsToView(false, true, true); api.updateScene({appState:{viewBackgroundColor:"#fff"}}); ea.viewZoomToElements(false, els).
- Freedraw via ea: ea.style.strokeWidth; use ea.addLine for smooth paths, or create {type:"freedraw"} with lib.convertToExcalidrawElements only if you are sure.
- Prefer operations when they can do the job; they are validated. Never touch files, the network or other notes from a script.` : `
Only the operations above are available; when a request needs more (e.g. mermaid, freehand strokes), approximate it with shapes, lines and arrows.`}

If an apply error is reported back to you, return a corrected full reply.`;
}

export function buildUserTurn(request: string, sceneText: string, hasImage: boolean): string {
  return `SCENE ${sceneText}\n${hasImage ? "(A screenshot of the visible canvas is attached.)\n" : ""}\nUSER: ${request}`;
}

export function parseReply(text: string): AiDrawReply {
  const fence = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map(m => m[1]).pop();
  let raw = (fence ?? text).trim();
  if (!raw.startsWith("{")) {
    const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
    raw = start >= 0 && end > start ? raw.slice(start, end + 1) : "";
  }
  if (!raw) return { message: text.trim(), operations: [], script: "", select: [], zoom: "none" };
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("Claude's reply is not valid JSON.");
  }
  return {
    message: typeof data.message === "string" ? data.message : "",
    operations: Array.isArray(data.operations) ? data.operations.filter((op: unknown) => op && typeof op === "object") : [],
    script: typeof data.script === "string" ? data.script : "",
    select: Array.isArray(data.select) ? data.select.filter((id: unknown) => typeof id === "string") : [],
    zoom: data.zoom === "fit" || data.zoom === "result" ? data.zoom : "none",
  };
}
