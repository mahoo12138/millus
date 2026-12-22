/**
 * Step-by-Step Explainer Compiler, Patch Resolver, Fixed-Canvas Fitter & Scene Differ
 *
 * Pure functional model inspired by Remotion:
 *   Scene(n) = fitToFixedCanvas(compileIllustration(resolveStepSpec(baseSpec, n)))
 *
 * Features:
 *  - Declarative `enterAt` / `exitAt` element & connection lifecycles (half-open [enterAt, exitAt))
 *  - Cumulative `steps[]` patches: `add` (nodes/children/connections), `remove`, `update` (nodes, edges, sub-anchors)
 *  - Configurable `focus` & `highlight` persistence (global `playback` default + per-step override + explicit clear)
 *  - Per-step independent re-layout with fixed outer canvas (auto max-envelope or explicit dimensions)
 *  - Pure `computeStepDiff()` for Magic Move (`morph`) transitions across nodes, keyed array items/pointers, and edges
 */

import {
  coerceFiniteNumber,
  hasStepsSpec,
  MAX_ILLUSTRATION_STEPS,
  resolveConnectionIds,
  VALID_CANVAS_ALIGNS,
  VALID_STEP_PERSISTENCE_MODES,
  VALID_STEP_TIMING_CURVES,
  VALID_STEP_TRANSITION_TYPES,
  type ArrayElementSpec,
  type ArrayItemSpec,
  type BitfieldElementSpec,
  type CanvasAlign,
  type CodeBlockElementSpec,
  type ConnectionSpec,
  type ElementSpec,
  type IllustrationSpec,
  type PrimitiveDecoration,
  type ResolvedThemeTokens,
  type SceneEdge,
  type SceneGraph,
  type SceneNode,
  type SemanticTone,
  type SequenceElementSpec,
  type StateRecord,
  type StepAddElementSpec,
  type StepDeltaOpSpec,
  type StepEffectSpec,
  type StepPersistenceMode,
  type StepSceneMeta,
  type StepSpec,
  type StepTimingCurve,
  type StepTransitionType,
  type SurfaceVariant,
  type TableCellInput,
  type TableElementSpec,
  type TerminalElementSpec,
} from "../schema/spec.ts";
import { evaluateReactiveSpec } from "../dsl/expr.ts";
import { TextMeasurer } from "../runtime/text-measurer.ts";
import { compileIllustration, translateSceneGraph } from "./index.ts";
import type { LayoutOptions } from "./layout-solver.ts";

export interface ResolvedStepResult {
  spec: IllustrationSpec;
  meta: StepSceneMeta;
}

export interface CompiledSteppedIllustration {
  totalSteps: number;
  posterIndex: number;
  width: number;
  height: number;
  scenes: SceneGraph[];
  stepsMeta: StepSceneMeta[];
}

export interface MorphPartInfo {
  morphId: string;
  ownerId: string;
  absX: number;
  absY: number;
  width: number;
  height: number;
  signature: string;
}

export interface PersistingNodeDiff {
  id: string;
  prev: SceneNode;
  next: SceneNode;
  dx: number;
  dy: number;
  resized: boolean;
  contentChanged: boolean;
}

export interface PersistingMorphPartDiff {
  morphId: string;
  ownerId: string;
  prev: MorphPartInfo;
  next: MorphPartInfo;
  dx: number;
  dy: number;
  contentChanged: boolean;
}

export interface PersistingEdgeDiff {
  id: string;
  prev: SceneEdge;
  next: SceneEdge;
  pathChanged: boolean;
  canInterpolatePoints: boolean;
  labelChanged: boolean;
}

export interface StepSceneDiff {
  enteringNodes: SceneNode[];
  exitingNodes: SceneNode[];
  persistingNodes: PersistingNodeDiff[];
  enteringMorphParts: MorphPartInfo[];
  exitingMorphParts: MorphPartInfo[];
  persistingMorphParts: PersistingMorphPartDiff[];
  enteringEdges: SceneEdge[];
  exitingEdges: SceneEdge[];
  persistingEdges: PersistingEdgeDiff[];
}

function deepClone<T>(val: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(val);
    } catch {
      // Fallback for reactive Proxy objects (e.g. Vue 3 ref / MobX / Immer)
    }
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === "object" && !Array.isArray(v));
}

function isConnectionItem(item: unknown): item is ConnectionSpec {
  return Boolean(
    isPlainObject(item) &&
      typeof item.from === "string" &&
      typeof item.to === "string" &&
      item.type === undefined
  );
}

/**
 * Computes total number of steps defined by an IllustrationSpec.
 * Returns 1 for static specs without `steps` or `enterAt` / `exitAt`.
 */
export function getStepCount(spec: IllustrationSpec): number {
  if (!hasStepsSpec(spec)) return 1;

  let maxIdx =
    Array.isArray(spec.steps) && spec.steps.length > 0
      ? spec.steps.length - 1
      : 0;

  const scanElements = (els: ElementSpec[] | undefined) => {
    if (!els) return;
    for (const el of els) {
      if (typeof el.enterAt === "number" && Number.isInteger(el.enterAt) && el.enterAt >= 0) {
        maxIdx = Math.max(maxIdx, el.enterAt);
      }
      if (typeof el.exitAt === "number" && Number.isInteger(el.exitAt) && el.exitAt >= 0) {
        maxIdx = Math.max(maxIdx, el.exitAt);
      }
      if ("children" in el && Array.isArray(el.children)) {
        scanElements(el.children);
      }
    }
  };
  scanElements(spec.elements);

  if (spec.connections) {
    for (const conn of spec.connections) {
      if (typeof conn.enterAt === "number" && Number.isInteger(conn.enterAt) && conn.enterAt >= 0) {
        maxIdx = Math.max(maxIdx, conn.enterAt);
      }
      if (typeof conn.exitAt === "number" && Number.isInteger(conn.exitAt) && conn.exitAt >= 0) {
        maxIdx = Math.max(maxIdx, conn.exitAt);
      }
    }
  }

  return Math.min(MAX_ILLUSTRATION_STEPS, Math.max(1, maxIdx + 1));
}

/**
 * Resolves the poster step index (`"last" | "first" | number`) clamped to `[0, totalSteps - 1]`.
 */
export function resolvePosterStepIndex(
  spec: IllustrationSpec,
  totalSteps = getStepCount(spec),
  overridePoster?: "last" | "first" | number
): number {
  const safeTotal = Math.max(1, totalSteps);
  const raw = overridePoster ?? spec.playback?.poster ?? "last";
  if (raw === "first") return 0;
  if (raw === "last") return safeTotal - 1;
  const num = coerceFiniteNumber(raw);
  if (num !== undefined && Number.isInteger(num)) {
    return Math.max(0, Math.min(safeTotal - 1, num));
  }
  return safeTotal - 1;
}

function findElementById(
  elements: ElementSpec[],
  targetId: string
): ElementSpec | undefined {
  for (const el of elements) {
    if (el.id === targetId) return el;
    if ("children" in el && Array.isArray(el.children)) {
      const found = findElementById(el.children, targetId);
      if (found) return found;
    }
  }
  return undefined;
}

function removeElementById(elements: ElementSpec[], targetId: string): boolean {
  let removed = false;
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.id === targetId) {
      elements.splice(i, 1);
      removed = true;
      continue;
    }
    if ("children" in el && Array.isArray(el.children)) {
      if (removeElementById(el.children, targetId)) {
        removed = true;
      }
    }
  }
  return removed;
}

function mergeElementPatch(
  target: Record<string, unknown>,
  patch: Record<string, unknown>,
  isElementTarget = false
): void {
  const nestedMergeKeys = new Set(["style", "place", "layout", "animation"]);
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (isElementTarget && (k === "tone" || k === "variant")) {
      if (!isPlainObject(target.style)) target.style = {};
      const st = target.style as Record<string, unknown>;
      if (v === null) delete st[k];
      else st[k] = v as SemanticTone | SurfaceVariant;
      continue;
    }
    if (nestedMergeKeys.has(k) && isPlainObject(v) && isPlainObject(target[k])) {
      target[k] = { ...(target[k] as Record<string, unknown>), ...deepClone(v) };
    } else if (v === null && nestedMergeKeys.has(k)) {
      delete target[k];
    } else {
      target[k] = deepClone(v);
    }
  }
}

function applyDeltaOp(elements: ElementSpec[], op: StepDeltaOpSpec): void {
  const owner = findElementById(elements, op.target);
  if (!owner) return;

  switch (op.op) {
    case "push":
    case "unshift": {
      if (owner.type !== "array") return;
      const arr = owner as ArrayElementSpec;
      if (!Array.isArray(arr.items)) arr.items = [];
      const cloned = deepClone(op.item);
      if (op.op === "push") arr.items.push(cloned);
      else arr.items.unshift(cloned);
      return;
    }
    case "pop":
    case "shift":
    case "clear": {
      if (owner.type === "array") {
        const arr = owner as ArrayElementSpec;
        if (!Array.isArray(arr.items)) return;
        if (op.op === "pop") arr.items.pop();
        else if (op.op === "shift") arr.items.shift();
        else arr.items = [];
      } else if (owner.type === "table" && op.op === "clear") {
        (owner as TableElementSpec).rows = [];
      } else if (owner.type === "terminal" && op.op === "clear") {
        (owner as TerminalElementSpec).lines = [];
      }
      return;
    }
    case "removeItem": {
      if (owner.type !== "array") return;
      const arr = owner as ArrayElementSpec;
      if (!Array.isArray(arr.items)) return;
      const idx = arr.items.findIndex((it, i) =>
        typeof it === "string" ? String(i) === op.key : it.key === op.key
      );
      if (idx >= 0) arr.items.splice(idx, 1);
      return;
    }
    case "swap": {
      if (owner.type !== "array") return;
      const arr = owner as ArrayElementSpec;
      if (!Array.isArray(arr.items)) return;
      const idxA = arr.items.findIndex((it, i) =>
        typeof it === "string" ? String(i) === op.keyA : it.key === op.keyA
      );
      const idxB = arr.items.findIndex((it, i) =>
        typeof it === "string" ? String(i) === op.keyB : it.key === op.keyB
      );
      if (idxA >= 0 && idxB >= 0 && idxA !== idxB) {
        const tmp = arr.items[idxA];
        arr.items[idxA] = arr.items[idxB];
        arr.items[idxB] = tmp;
      }
      return;
    }
    case "resetItems": {
      if (owner.type !== "array") return;
      const arr = owner as ArrayElementSpec;
      if (!Array.isArray(arr.items)) return;
      arr.items = arr.items.map((it, idx) => {
        const base: ArrayItemSpec =
          typeof it === "string" ? { key: String(idx), value: it } : { ...it };
        if (op.patch.active !== undefined) base.active = op.patch.active;
        if (op.patch.dimmed !== undefined) base.dimmed = op.patch.dimmed;
        if (op.patch.tone !== undefined) base.tone = op.patch.tone;
        return base;
      });
      return;
    }
    case "setPointer": {
      if (owner.type !== "array") return;
      const arr = owner as ArrayElementSpec;
      if (!Array.isArray(arr.pointers)) arr.pointers = [];
      const cloned = deepClone(op.pointer);
      const existingIdx = arr.pointers.findIndex((p) => p.name === cloned.name);
      if (existingIdx >= 0) {
        arr.pointers[existingIdx] = { ...arr.pointers[existingIdx], ...cloned };
      } else {
        arr.pointers.push(cloned);
      }
      return;
    }
    case "removePointer": {
      if (owner.type !== "array") return;
      const arr = owner as ArrayElementSpec;
      if (!Array.isArray(arr.pointers)) return;
      arr.pointers = arr.pointers.filter((p) => p.name !== op.name);
      return;
    }
    case "appendRow": {
      if (owner.type !== "table") return;
      const tbl = owner as TableElementSpec;
      if (!Array.isArray(tbl.rows)) tbl.rows = [];
      tbl.rows.push(deepClone(op.row));
      return;
    }
    case "removeRow": {
      if (owner.type !== "table") return;
      const tbl = owner as TableElementSpec;
      if (!Array.isArray(tbl.rows) || tbl.rows.length === 0) return;
      const idx =
        op.index !== undefined
          ? op.index < 0
            ? tbl.rows.length + op.index
            : op.index
          : tbl.rows.length - 1;
      if (idx >= 0 && idx < tbl.rows.length) {
        tbl.rows.splice(idx, 1);
      }
      return;
    }
    case "appendLine": {
      if (owner.type !== "terminal") return;
      const term = owner as TerminalElementSpec;
      if (!Array.isArray(term.lines)) term.lines = [];
      term.lines.push(deepClone(op.line));
      return;
    }
    case "appendMessage": {
      if (owner.type !== "sequence") return;
      const seq = owner as SequenceElementSpec;
      if (!Array.isArray(seq.messages)) seq.messages = [];
      seq.messages.push(deepClone(op.message));
      return;
    }
  }
}

function applySubAnchorUpdate(
  elements: ElementSpec[],
  rawKey: string,
  patch: Record<string, unknown>
): boolean {
  const dotIdx = rawKey.indexOf(".");
  if (dotIdx <= 0) return false;
  const ownerId = rawKey.slice(0, dotIdx);
  const subKey = rawKey.slice(dotIdx + 1);
  const owner = findElementById(elements, ownerId);
  if (!owner) return false;

  // Table cell: tbl.cell_R_C
  const cellMatch = /^cell_(\d+)_(\d+)$/.exec(subKey);
  if (cellMatch && owner.type === "table") {
    const tbl = owner as TableElementSpec;
    const r = Number(cellMatch[1]);
    const c = Number(cellMatch[2]);
    if (Array.isArray(tbl.rows) && Array.isArray(tbl.rows[r]) && c < tbl.rows[r].length) {
      const existing = tbl.rows[r][c];
      const baseCell: Exclude<TableCellInput, string> =
        typeof existing === "string" ? { text: existing } : { ...existing };
      if (typeof patch.text === "string") baseCell.text = patch.text;
      if (typeof patch.tone === "string") baseCell.tone = patch.tone as Exclude<TableCellInput, string>["tone"];
      if (patch.tone === null) delete baseCell.tone;
      if (typeof patch.mono === "boolean") baseCell.mono = patch.mono;
      tbl.rows[r][c] = baseCell;
      return true;
    }
    return false;
  }

  // Code-block line: code1.line_N
  const lineMatch = /^line_(\d+)$/.exec(subKey);
  if (lineMatch && owner.type === "code-block") {
    const cb = owner as CodeBlockElementSpec;
    const lineNum = Number(lineMatch[1]);
    if (typeof patch.highlight === "boolean") {
      const set = new Set<number>(cb.highlightLines || []);
      if (patch.highlight) set.add(lineNum);
      else set.delete(lineNum);
      cb.highlightLines = Array.from(set).sort((a, b) => a - b);
    }
    if (typeof patch.text === "string") {
      const lines = cb.code.split("\n");
      if (lineNum >= 1 && lineNum <= lines.length) {
        lines[lineNum - 1] = patch.text;
        cb.code = lines.join("\n");
      }
    }
    return true;
  }

  // Bitfield field: pkt.field_N
  const fieldMatch = /^field_(\d+)$/.exec(subKey);
  if (fieldMatch && owner.type === "bitfield") {
    const bf = owner as BitfieldElementSpec;
    const idx = Number(fieldMatch[1]);
    if (Array.isArray(bf.fields) && bf.fields[idx]) {
      Object.assign(bf.fields[idx], deepClone(patch));
      return true;
    }
    return false;
  }

  // Sequence message: seq.msg_N (1-indexed)
  const msgMatch = /^msg_(\d+)$/.exec(subKey);
  if (msgMatch && owner.type === "sequence") {
    const seq = owner as SequenceElementSpec;
    const idx = Number(msgMatch[1]) - 1;
    if (Array.isArray(seq.messages) && seq.messages[idx]) {
      Object.assign(seq.messages[idx], deepClone(patch));
      return true;
    }
    return false;
  }

  // Array item: arr.item_<key>
  const itemMatch = /^item_(.+)$/.exec(subKey);
  if (itemMatch && owner.type === "array") {
    const arr = owner as ArrayElementSpec;
    const key = itemMatch[1];
    if (Array.isArray(arr.items)) {
      const idx = arr.items.findIndex((it, i) =>
        typeof it === "string" ? String(i) === key : it.key === key
      );
      if (idx >= 0) {
        const prev = arr.items[idx];
        const baseItem: ArrayItemSpec =
          typeof prev === "string"
            ? { key: String(idx), value: prev }
            : { ...prev };
        Object.assign(baseItem, deepClone(patch));
        arr.items[idx] = baseItem;
        return true;
      }
    }
    return false;
  }

  return false;
}

function collectPresentElementIds(elements: ElementSpec[], out: Set<string>): void {
  for (const el of elements) {
    if (el.id) out.add(el.id);
    if ("children" in el && Array.isArray(el.children)) {
      collectPresentElementIds(el.children, out);
    }
  }
}

function filterElementsByLifecycle(
  elements: ElementSpec[],
  stepIndex: number
): ElementSpec[] {
  const result: ElementSpec[] = [];
  for (const el of elements) {
    const enterAt =
      typeof el.enterAt === "number" && Number.isInteger(el.enterAt)
        ? el.enterAt
        : 0;
    const exitAt =
      typeof el.exitAt === "number" && Number.isInteger(el.exitAt)
        ? el.exitAt
        : undefined;

    if (stepIndex < enterAt) continue;
    if (exitAt !== undefined && stepIndex >= exitAt) continue;

    if ("children" in el && Array.isArray(el.children)) {
      el.children = filterElementsByLifecycle(el.children, stepIndex);
    }
    result.push(el);
  }
  return result;
}

function pruneOrphanCallouts(
  elements: ElementSpec[],
  presentIds: ReadonlySet<string>
): ElementSpec[] {
  const result: ElementSpec[] = [];
  for (const el of elements) {
    if (el.type === "callout" && el.target) {
      const baseTarget = el.target.split("@")[0].split(".")[0].trim();
      if (!presentIds.has(baseTarget)) {
        continue;
      }
    }
    if ("children" in el && Array.isArray(el.children)) {
      el.children = pruneOrphanCallouts(el.children, presentIds);
    }
    result.push(el);
  }
  return result;
}

/**
 * Pure function: resolves the concrete IllustrationSpec and step metadata for `stepIndex`.
 * Applies cumulative `steps[0..stepIndex]` patches and evaluates `enterAt` / `exitAt` lifecycles.
 */
export function resolveStepSpec(
  rawBaseSpec: IllustrationSpec,
  stepIndex: number,
  state?: Readonly<StateRecord>
): ResolvedStepResult {
  const { spec: baseSpec } = evaluateReactiveSpec(rawBaseSpec, state);
  const total = getStepCount(baseSpec);
  const clampedIdx = Math.max(0, Math.min(total - 1, Math.floor(stepIndex)));

  const playback = baseSpec.playback || {};
  const defaultTransition: StepTransitionType =
    playback.transition && VALID_STEP_TRANSITION_TYPES.has(playback.transition)
      ? playback.transition
      : "morph";
  const defaultTransitionDuration = Math.max(
    0,
    coerceFiniteNumber(playback.transitionDuration) ?? 480
  );
  const defaultStepDuration = Math.max(
    200,
    coerceFiniteNumber(playback.stepDuration) ?? 2400
  );
  const globalFocusPersistence: StepPersistenceMode =
    playback.focusPersistence &&
    VALID_STEP_PERSISTENCE_MODES.has(playback.focusPersistence)
      ? playback.focusPersistence
      : "step";
  const globalHighlightPersistence: StepPersistenceMode =
    playback.highlightPersistence &&
    VALID_STEP_PERSISTENCE_MODES.has(playback.highlightPersistence)
      ? playback.highlightPersistence
      : "step";

  const elements = deepClone(baseSpec.elements || []);
  const connections = deepClone(baseSpec.connections || []);
  const steps = Array.isArray(baseSpec.steps) ? baseSpec.steps : [];

  let activeFocus: string[] = [];
  let focusSticky = false;
  let activeHighlight: string[] = [];
  let highlightSticky = false;

  for (let s = 0; s <= clampedIdx; s++) {
    const st: StepSpec | undefined = steps[s];
    if (!st) {
      if (!focusSticky) activeFocus = [];
      if (!highlightSticky) activeHighlight = [];
      continue;
    }

    // 1. Remove elements / connections
    if (Array.isArray(st.remove) && st.remove.length > 0) {
      const removeSet = new Set(st.remove.map((r) => String(r).trim()).filter(Boolean));
      for (const rid of removeSet) {
        removeElementById(elements, rid);
      }
      if (connections.length > 0) {
        const edgeIds = resolveConnectionIds(connections);
        for (let i = connections.length - 1; i >= 0; i--) {
          if (removeSet.has(edgeIds[i])) {
            connections.splice(i, 1);
          }
        }
      }
    }

    // 2. Add elements / connections
    if (Array.isArray(st.add) && st.add.length > 0) {
      for (const rawItem of st.add) {
        if (isConnectionItem(rawItem)) {
          connections.push(deepClone(rawItem));
          continue;
        }
        const addEl = deepClone(rawItem) as StepAddElementSpec;
        const parentId = addEl.parent;
        const insertIdx = addEl.index;
        delete addEl.parent;
        delete addEl.index;

        if (parentId) {
          const parentEl = findElementById(elements, parentId);
          if (parentEl && ("children" in parentEl)) {
            const pWithChildren = parentEl as ElementSpec & { children?: ElementSpec[] };
            if (!Array.isArray(pWithChildren.children)) {
              pWithChildren.children = [];
            }
            if (
              typeof insertIdx === "number" &&
              Number.isInteger(insertIdx) &&
              insertIdx >= 0 &&
              insertIdx <= pWithChildren.children.length
            ) {
              pWithChildren.children.splice(insertIdx, 0, addEl);
            } else {
              pWithChildren.children.push(addEl);
            }
            continue;
          }
        }
        if (
          typeof insertIdx === "number" &&
          Number.isInteger(insertIdx) &&
          insertIdx >= 0 &&
          insertIdx <= elements.length
        ) {
          elements.splice(insertIdx, 0, addEl);
        } else {
          elements.push(addEl);
        }
      }
    }

    // 2b. Apply collection delta operations (`ops`)
    if (Array.isArray(st.ops) && st.ops.length > 0) {
      for (const op of st.ops) {
        applyDeltaOp(elements, op);
      }
    }

    // 3. Update elements / connections / sub-anchors
    if (isPlainObject(st.update)) {
      const edgeIds = resolveConnectionIds(connections);
      for (const [rawKey, rawPatch] of Object.entries(st.update)) {
        if (!isPlainObject(rawPatch)) continue;
        const key = rawKey.trim();

        // Check connection ID match first (includes `a->b` auto IDs and explicit edge IDs)
        const edgeIdx = edgeIds.indexOf(key);
        if (edgeIdx >= 0) {
          mergeElementPatch(
            connections[edgeIdx] as unknown as Record<string, unknown>,
            rawPatch,
            false
          );
          continue;
        }

        // Check element ID match
        const el = findElementById(elements, key);
        if (el) {
          mergeElementPatch(
            el as unknown as Record<string, unknown>,
            rawPatch,
            true
          );
          continue;
        }

        // Check sub-anchor update (table cell, code line, bitfield field, sequence msg, array item)
        applySubAnchorUpdate(elements, key, rawPatch);
      }
    }

    // 4. Configurable focus persistence
    if (st.focus !== undefined) {
      if (st.focus === null || st.focus.length === 0) {
        activeFocus = [];
        focusSticky = false;
      } else {
        activeFocus = st.focus.map((t) => String(t).trim()).filter(Boolean);
        const effMode =
          st.focusPersistence && VALID_STEP_PERSISTENCE_MODES.has(st.focusPersistence)
            ? st.focusPersistence
            : globalFocusPersistence;
        focusSticky = effMode === "persist";
      }
    } else if (!focusSticky || st.focusPersistence === "step") {
      activeFocus = [];
      focusSticky = false;
    }

    // 5. Configurable highlight persistence
    if (st.highlight !== undefined) {
      if (st.highlight === null || st.highlight.length === 0) {
        activeHighlight = [];
        highlightSticky = false;
      } else {
        activeHighlight = st.highlight.map((t) => String(t).trim()).filter(Boolean);
        const effMode =
          st.highlightPersistence &&
          VALID_STEP_PERSISTENCE_MODES.has(st.highlightPersistence)
            ? st.highlightPersistence
            : globalHighlightPersistence;
        highlightSticky = effMode === "persist";
      }
    } else if (!highlightSticky || st.highlightPersistence === "step") {
      activeHighlight = [];
      highlightSticky = false;
    }
  }

  // Lifecycle filtering (`enterAt` / `exitAt`) so hidden items do NOT occupy layout space
  let activeElements = filterElementsByLifecycle(elements, clampedIdx);
  const presentIds = new Set<string>();
  collectPresentElementIds(activeElements, presentIds);
  activeElements = pruneOrphanCallouts(activeElements, presentIds);

  // Re-collect in case a callout itself was pruned
  presentIds.clear();
  collectPresentElementIds(activeElements, presentIds);

  const activeConnections = connections.filter((conn) => {
    const enterAt =
      typeof conn.enterAt === "number" && Number.isInteger(conn.enterAt)
        ? conn.enterAt
        : 0;
    const exitAt =
      typeof conn.exitAt === "number" && Number.isInteger(conn.exitAt)
        ? conn.exitAt
        : undefined;
    if (clampedIdx < enterAt) return false;
    if (exitAt !== undefined && clampedIdx >= exitAt) return false;

    const fromBase = conn.from.split("@")[0].split(".")[0].trim();
    const toBase = conn.to.split("@")[0].split(".")[0].trim();
    return presentIds.has(fromBase) && presentIds.has(toBase);
  });

  const currentStep = steps[clampedIdx];
  const transition: StepTransitionType =
    currentStep?.transition && VALID_STEP_TRANSITION_TYPES.has(currentStep.transition)
      ? currentStep.transition
      : defaultTransition;

  const timingType: StepTimingCurve =
    currentStep?.timing?.type && VALID_STEP_TIMING_CURVES.has(currentStep.timing.type)
      ? currentStep.timing.type
      : transition === "morph"
      ? "spring"
      : "ease";

  const timingDurationMs = Math.max(
    0,
    coerceFiniteNumber(currentStep?.timing?.duration) ??
      (transition === "cut" ? 0 : defaultTransitionDuration)
  );

  const durationMs = Math.max(
    200,
    coerceFiniteNumber(currentStep?.duration) ?? defaultStepDuration
  );

  const meta: StepSceneMeta = {
    index: clampedIdx,
    total,
    id: currentStep?.id || `step_${clampedIdx + 1}`,
    title: currentStep?.title,
    chapter: currentStep?.chapter,
    caption: currentStep?.caption,
    durationMs,
    transition,
    timing: {
      type: timingType,
      durationMs: timingDurationMs,
    },
    focus: activeFocus,
    highlight: activeHighlight,
    effects: Array.isArray(currentStep?.effects)
      ? (deepClone(currentStep.effects) as StepEffectSpec[])
      : [],
  };

  const resolvedSpec: IllustrationSpec = {
    version: baseSpec.version,
    title: baseSpec.title,
    canvas: baseSpec.canvas ? deepClone(baseSpec.canvas) : undefined,
    style: baseSpec.style ? deepClone(baseSpec.style) : undefined,
    elements: activeElements,
    connections: activeConnections,
  };

  return { spec: resolvedSpec, meta };
}

/**
 * Aligns a single compiled SceneGraph into a fixed outer canvas `(fixedWidth, fixedHeight)`
 * according to `align` ("center" | "top" | "top-left").
 * If content exceeds explicit fixed dimensions, expands `viewBox` proportionally (`contain`)
 * so nothing is clipped while preserving exact outer aspect ratio (Zero-CLS).
 */
export function fitSceneToFixedCanvas(
  scene: SceneGraph,
  fixedWidth: number,
  fixedHeight: number,
  align: CanvasAlign = "center"
): SceneGraph {
  const safeAlign: CanvasAlign = VALID_CANVAS_ALIGNS.has(align) ? align : "center";
  const targetW = Math.max(1, Math.ceil(fixedWidth));
  const targetH = Math.max(1, Math.ceil(fixedHeight));

  if (scene.width <= targetW && scene.height <= targetH) {
    let dx = 0;
    let dy = 0;
    if (safeAlign === "center") {
      dx = Math.round((targetW - scene.width) / 2);
      dy = Math.round((targetH - scene.height) / 2);
    } else if (safeAlign === "top") {
      dx = Math.round((targetW - scene.width) / 2);
      dy = 0;
    }
    translateSceneGraph(scene, dx, dy);
    scene.width = targetW;
    scene.height = targetH;
    scene.viewBox = [0, 0, targetW, targetH];
    return scene;
  }

  // Content overflows explicit fixed dimensions: contain via proportional viewBox
  const scale = Math.max(scene.width / targetW, scene.height / targetH);
  const vbW = Math.ceil(targetW * scale);
  const vbH = Math.ceil(targetH * scale);
  let dx = 0;
  let dy = 0;
  if (safeAlign === "center") {
    dx = Math.round((vbW - scene.width) / 2);
    dy = Math.round((vbH - scene.height) / 2);
  } else if (safeAlign === "top") {
    dx = Math.round((vbW - scene.width) / 2);
  }
  translateSceneGraph(scene, dx, dy);
  scene.width = targetW;
  scene.height = targetH;
  scene.viewBox = [0, 0, vbW, vbH];
  return scene;
}

/**
 * Compiles all steps of an IllustrationSpec into fixed-canvas SceneGraphs.
 * Every step is independently laid out and routed, then aligned into the unified fixed canvas.
 */
export function compileSteppedIllustration(
  rawSpec: IllustrationSpec,
  theme: ResolvedThemeTokens,
  options: LayoutOptions = {},
  measurer = new TextMeasurer()
): CompiledSteppedIllustration {
  const { spec } = evaluateReactiveSpec(rawSpec, options.state);
  const totalSteps = getStepCount(spec);
  const posterIndex = resolvePosterStepIndex(spec, totalSteps);
  const rawAlign = spec.canvas?.align;
  const align: CanvasAlign =
    rawAlign && VALID_CANVAS_ALIGNS.has(rawAlign) ? rawAlign : "center";

  const rawScenes: SceneGraph[] = [];
  const stepsMeta: StepSceneMeta[] = [];
  const innerLayoutOpts: LayoutOptions = {
    compactViewport: options.compactViewport,
  };

  for (let i = 0; i < totalSteps; i++) {
    const resolved = resolveStepSpec(spec, i);
    // Measure each step's natural content bounds first so fitSceneToFixedCanvas can
    // accurately center smaller steps or proportionally contain overflowing steps.
    const naturalSpec: IllustrationSpec = {
      ...resolved.spec,
      canvas: {
        ...(resolved.spec.canvas || {}),
        width: "auto",
        height: "auto",
      },
    };
    const scene = compileIllustration(
      naturalSpec,
      theme,
      innerLayoutOpts,
      measurer
    );
    scene.step = resolved.meta;
    rawScenes.push(scene);
    stepsMeta.push(resolved.meta);
  }

  const explicitW = coerceFiniteNumber(spec.canvas?.width);
  const explicitH = coerceFiniteNumber(spec.canvas?.height);

  const fixedWidth =
    explicitW !== undefined && explicitW > 0
      ? Math.ceil(explicitW)
      : rawScenes.reduce((m, s) => Math.max(m, s.width), 320);
  const fixedHeight =
    explicitH !== undefined && explicitH > 0
      ? Math.ceil(explicitH)
      : rawScenes.reduce((m, s) => Math.max(m, s.height), 180);

  const scenes = rawScenes.map((s) =>
    fitSceneToFixedCanvas(s, fixedWidth, fixedHeight, align)
  );

  return {
    totalSteps,
    posterIndex,
    width: fixedWidth,
    height: fixedHeight,
    scenes,
    stepsMeta,
  };
}

// ============================================================================
// Pure Step Differ for Magic Move (`morph`) Transitions
// ============================================================================

function flattenNodes(nodes: SceneNode[], out: Map<string, SceneNode>): void {
  for (const n of nodes) {
    out.set(n.id, n);
    if (n.children.length > 0) {
      flattenNodes(n.children, out);
    }
  }
}

function hashDecorations(decs: PrimitiveDecoration[]): string {
  let acc = "";
  for (const d of decs) {
    acc += `${d.kind}:${d.text ?? ""}:${d.fill ?? ""}:${d.stroke ?? ""}:${d.anchorId ?? ""}:${d.morphId ?? ""}:${d.opacity ?? ""};`;
    if (d.tokens) {
      for (const tok of d.tokens) acc += tok.text;
    }
    if (d.children) {
      acc += `{${hashDecorations(d.children)}}`;
    }
  }
  return acc;
}

function nodeContentSignature(node: SceneNode): string {
  return [
    node.type,
    node.shape,
    node.style.tone,
    node.style.variant,
    node.style.fill,
    node.style.stroke,
    Math.round(node.width),
    Math.round(node.height),
    hashDecorations(node.decorations),
  ].join("|");
}

function collectMorphParts(
  nodes: SceneNode[],
  out: Map<string, MorphPartInfo>
): void {
  const walkDecs = (
    ownerId: string,
    originX: number,
    originY: number,
    decs: PrimitiveDecoration[]
  ) => {
    for (const d of decs) {
      if (d.kind === "group" && d.morphId) {
        const absX = originX + d.x;
        const absY = originY + d.y;
        out.set(d.morphId, {
          morphId: d.morphId,
          ownerId,
          absX,
          absY,
          width: d.width ?? 0,
          height: d.height ?? 0,
          signature: d.children ? hashDecorations(d.children) : "",
        });
      }
      if (d.children) {
        walkDecs(ownerId, originX + d.x, originY + d.y, d.children);
      }
    }
  };

  for (const n of nodes) {
    walkDecs(n.id, n.x, n.y, n.decorations);
    if (n.children.length > 0) {
      collectMorphParts(n.children, out);
    }
  }
}

/**
 * Pure structural diff between two adjacent SceneGraphs for Magic Move choreography.
 */
export function computeStepDiff(
  prev: SceneGraph,
  next: SceneGraph
): StepSceneDiff {
  const prevNodes = new Map<string, SceneNode>();
  const nextNodes = new Map<string, SceneNode>();
  flattenNodes(prev.nodes, prevNodes);
  flattenNodes(next.nodes, nextNodes);

  const enteringNodes: SceneNode[] = [];
  const exitingNodes: SceneNode[] = [];
  const persistingNodes: PersistingNodeDiff[] = [];

  for (const [id, n] of nextNodes) {
    const p = prevNodes.get(id);
    if (!p) {
      enteringNodes.push(n);
    } else {
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      const resized =
        Math.abs(n.width - p.width) > 1 || Math.abs(n.height - p.height) > 1;
      const contentChanged = nodeContentSignature(p) !== nodeContentSignature(n);
      persistingNodes.push({ id, prev: p, next: n, dx, dy, resized, contentChanged });
    }
  }
  for (const [id, p] of prevNodes) {
    if (!nextNodes.has(id)) {
      exitingNodes.push(p);
    }
  }

  // Keyed sub-parts (array items, pointers, etc.)
  const prevParts = new Map<string, MorphPartInfo>();
  const nextParts = new Map<string, MorphPartInfo>();
  collectMorphParts(prev.nodes, prevParts);
  collectMorphParts(next.nodes, nextParts);

  const enteringMorphParts: MorphPartInfo[] = [];
  const exitingMorphParts: MorphPartInfo[] = [];
  const persistingMorphParts: PersistingMorphPartDiff[] = [];

  for (const [mid, nPart] of nextParts) {
    const pPart = prevParts.get(mid);
    if (!pPart) {
      enteringMorphParts.push(nPart);
    } else {
      persistingMorphParts.push({
        morphId: mid,
        ownerId: nPart.ownerId,
        prev: pPart,
        next: nPart,
        dx: nPart.absX - pPart.absX,
        dy: nPart.absY - pPart.absY,
        contentChanged: pPart.signature !== nPart.signature,
      });
    }
  }
  for (const [mid, pPart] of prevParts) {
    if (!nextParts.has(mid)) {
      exitingMorphParts.push(pPart);
    }
  }

  // Edges matched by stable ID
  const prevEdges = new Map<string, SceneEdge>();
  const nextEdges = new Map<string, SceneEdge>();
  for (const e of prev.edges) prevEdges.set(e.id, e);
  for (const e of next.edges) nextEdges.set(e.id, e);

  const enteringEdges: SceneEdge[] = [];
  const exitingEdges: SceneEdge[] = [];
  const persistingEdges: PersistingEdgeDiff[] = [];

  for (const [id, ne] of nextEdges) {
    const pe = prevEdges.get(id);
    if (!pe) {
      enteringEdges.push(ne);
    } else {
      const pathChanged = pe.pathD !== ne.pathD;
      const canInterpolatePoints =
        pathChanged &&
        pe.points.length >= 2 &&
        pe.points.length === ne.points.length &&
        !pe.pathD.includes("C ") &&
        !ne.pathD.includes("C ");
      const labelChanged =
        pe.label !== ne.label ||
        pe.labelBox?.x !== ne.labelBox?.x ||
        pe.labelBox?.y !== ne.labelBox?.y;
      persistingEdges.push({
        id,
        prev: pe,
        next: ne,
        pathChanged,
        canInterpolatePoints,
        labelChanged,
      });
    }
  }
  for (const [id, pe] of prevEdges) {
    if (!nextEdges.has(id)) {
      exitingEdges.push(pe);
    }
  }

  return {
    enteringNodes,
    exitingNodes,
    persistingNodes,
    enteringMorphParts,
    exitingMorphParts,
    persistingMorphParts,
    enteringEdges,
    exitingEdges,
    persistingEdges,
  };
}
