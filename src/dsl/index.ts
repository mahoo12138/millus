/**
 * millus/dsl — Line-Oriented Streaming DSL Parser, Incremental Stream Engine & Formatter
 *
 * Replaces verbose, brace-locked JSON specs with a high-density, D2/Mermaid-inspired
 * topological & block syntax where every newline is an atomic semantic commit.
 */

import {
  VALID_ANIMATION_SPEEDS,
  VALID_ANIMATION_TYPES,
  VALID_CALLOUT_SIDES,
  VALID_CANVAS_ALIGNS,
  VALID_CANVAS_BACKGROUNDS,
  VALID_ELEMENT_TYPES,
  VALID_ELEVATION_LEVELS,
  VALID_LABEL_SIDES,
  VALID_MARKER_TYPES,
  VALID_PRESET_STYLES,
  VALID_ROUTING_MODES,
  VALID_SEMANTIC_TONES,
  VALID_SEQUENCE_MESSAGE_TYPES,
  VALID_STEP_PERSISTENCE_MODES,
  VALID_STEP_TIMING_CURVES,
  VALID_STEP_TRANSITION_TYPES,
  VALID_STROKE_STYLES,
  VALID_STROKE_WIDTHS,
  VALID_SURFACE_VARIANTS,
  type ActionControlSpec,
  type ArrayElementSpec,
  type ArrayItemSpec,
  type ArrayPointerSpec,
  type BadgeElementSpec,
  type BaseElementSpec,
  type BitfieldElementSpec,
  type BitfieldSegmentSpec,
  type CalloutElementSpec,
  type CardElementSpec,
  type CodeBlockElementSpec,
  type ConnectionAnimationSpec,
  type ConnectionSpec,
  type ControlOptionSpec,
  type ControlSpec,
  type ElementSpec,
  type GroupElementSpec,
  type IconElementSpec,
  type IllustrationSpec,
  type LayoutConfig,
  type NodeActionSpec,
  type PathElementSpec,
  type PlaceSpec,
  type PlaybackSpec,
  type PolygonElementSpec,
  type PresetStyle,
  type RectElementSpec,
  type SemanticStyleSpec,
  type SemanticTone,
  type SequenceActorSpec,
  type SequenceElementSpec,
  type SequenceMessageSpec,
  type SliderControlSpec,
  type StateValue,
  type StepAddItemSpec,
  type StepDeltaOpSpec,
  type StepEffectSpec,
  type StepPersistenceMode,
  type StepSpec,
  type StepTimingCurve,
  type StepTransitionType,
  type SurfaceVariant,
  type TableCellInput,
  type TableElementSpec,
  type TabsControlSpec,
  type TerminalElementSpec,
  type TerminalLineSpec,
  type TextElementSpec,
  type ToggleControlSpec,
} from "../schema/spec.ts";

const IDENT_RE = /^[A-Za-z_][\w-]*$/;

const ELEMENT_TYPE_ALIASES: Record<string, ElementSpec["type"]> = {
  code: "code-block",
  "code-block": "code-block",
  codeblock: "code-block",
  rect: "rect",
  diamond: "diamond",
  circle: "circle",
  ellipse: "ellipse",
  cylinder: "cylinder",
  db: "cylinder",
  queue: "queue",
  polygon: "polygon",
  path: "path",
  text: "text",
  icon: "icon",
  group: "group",
  window: "window",
  card: "card",
  terminal: "terminal",
  table: "table",
  badge: "badge",
  callout: "callout",
  bitfield: "bitfield",
  sequence: "sequence",
  array: "array",
};

const ARROW_OPERATORS = [
  "<>->",
  "o--o",
  "<->",
  "<--",
  "-->",
  "->>",
  "o->",
  "->",
  "<-",
  "--",
] as const;

type ArrowOp = (typeof ARROW_OPERATORS)[number];

/**
 * Detects whether a non-JSON spec string is written in Millus DSL rather than legacy YAML.
 * Legacy YAML always requires a top-level `elements:` mapping key, whereas Millus DSL
 * declares directives and elements directly without a root `elements:` key.
 */
export function isMillusDslText(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return false;
  }
  const lines = trimmed.split(/\r?\n/);
  let inFence: string | null = null;
  for (const rawLine of lines) {
    const t = rawLine.trim();
    if (!t || t.startsWith("#") || t.startsWith("//")) continue;
    const fenceMatch = /^(`{3,}|~{3,})/.exec(t);
    if (fenceMatch) {
      const marker = fenceMatch[1].slice(0, 3);
      if (!inFence) inFence = marker;
      else if (t.startsWith(inFence)) inFence = null;
      continue;
    }
    if (inFence) continue;

    // Top-level column-0 legacy YAML keys (`elements:`, `connections:`, `steps:`, `version:`)
    if (/^(elements|version)\s*:(?:\s|$)/.test(rawLine)) {
      return false;
    }
  }
  return true;
}

// ============================================================================
// Single-Line Lexical Scanner
// ============================================================================

type DslToken =
  | { kind: "string"; value: string; attrsRaw?: string }
  | { kind: "word"; value: string }
  | { kind: "kv"; key: string; valToken: DslValueToken }
  | { kind: "decorator"; name: "rightOf" | "leftOf" | "below" | "above"; argsRaw: string }
  | { kind: "brackets"; open: "[" | "{"; raw: string }
  | { kind: "call"; callee: string; argsRaw: string }
  | { kind: "arrow"; op: ArrowOp }
  | { kind: "colon" }
  | { kind: "comma" }
  | { kind: "eq" }
  | { kind: "lbrace" }
  | { kind: "rbrace" };

type DslValueToken =
  | { kind: "string"; value: string }
  | { kind: "brackets"; open: "[" | "{"; raw: string }
  | { kind: "call"; callee: string; argsRaw: string }
  | { kind: "word"; value: string };

function readQuotedString(
  src: string,
  startIdx: number
): { value: string; nextIdx: number; closed: boolean } {
  const quote = src[startIdx];
  let i = startIdx + 1;
  let val = "";
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      const esc = src[i + 1];
      if (esc === "n") val += "\n";
      else if (esc === "r") val += "\r";
      else if (esc === "t") val += "\t";
      else val += esc;
      i += 2;
      continue;
    }
    if (ch === quote) {
      return { value: val, nextIdx: i + 1, closed: true };
    }
    val += ch;
    i++;
  }
  return { value: val, nextIdx: i, closed: false };
}

function readBalancedGroup(
  src: string,
  openIdx: number,
  openChar: "(" | "[" | "{",
  closeChar: ")" | "]" | "}"
): { inner: string; raw: string; nextIdx: number; closed: boolean } {
  let i = openIdx + 1;
  let depth = 1;
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const q = readQuotedString(src, i);
      i = q.nextIdx;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) depth--;
    i++;
  }
  const closed = depth === 0;
  const inner = closed ? src.slice(openIdx + 1, i - 1) : src.slice(openIdx + 1, i);
  const raw = src.slice(openIdx, i);
  return { inner, raw, nextIdx: i, closed };
}

function tokenizeDslLine(line: string): DslToken[] {
  const rawTokens: DslToken[] = [];
  let i = 0;
  const n = line.length;

  while (i < n) {
    const ch = line[i];
    if (ch === " " || ch === "\t") {
      i++;
      continue;
    }

    // Comments (# or //) outside quotes
    if (ch === "#" || (ch === "/" && line[i + 1] === "/")) {
      break;
    }

    // Quoted string (with optional styled suffix `"text"(tone=success, mono)`)
    if (ch === '"' || ch === "'") {
      const q = readQuotedString(line, i);
      i = q.nextIdx;
      if (i < n && line[i] === "(") {
        const grp = readBalancedGroup(line, i, "(", ")");
        i = grp.nextIdx;
        rawTokens.push({ kind: "string", value: q.value, attrsRaw: grp.inner });
      } else {
        rawTokens.push({ kind: "string", value: q.value });
      }
      continue;
    }

    // Placement decorators `@rightOf(...)`, `@leftOf(...)`, `@below(...)`, `@above(...)`
    if (ch === "@") {
      const decMatch = /^@(rightOf|leftOf|below|above)\s*\(/.exec(line.slice(i));
      if (decMatch) {
        const name = decMatch[1] as "rightOf" | "leftOf" | "below" | "above";
        const openParenIdx = i + decMatch[0].length - 1;
        const grp = readBalancedGroup(line, openParenIdx, "(", ")");
        i = grp.nextIdx;
        rawTokens.push({ kind: "decorator", name, argsRaw: grp.inner });
        continue;
      }
    }

    // Bracketed arrays or objects
    if (ch === "[" || ch === "{") {
      // Standalone `{` at end of line is a block opener `lbrace`
      if (ch === "{") {
        const rest = line.slice(i + 1).trim();
        if (!rest || rest.startsWith("#") || rest.startsWith("//")) {
          rawTokens.push({ kind: "lbrace" });
          i++;
          continue;
        }
      }
      const closeChar = ch === "[" ? "]" : "}";
      const grp = readBalancedGroup(line, i, ch, closeChar);
      i = grp.nextIdx;
      rawTokens.push({ kind: "brackets", open: ch, raw: grp.raw });
      continue;
    }

    if (ch === "}") {
      rawTokens.push({ kind: "rbrace" });
      i++;
      continue;
    }

    if (ch === ",") {
      rawTokens.push({ kind: "comma" });
      i++;
      continue;
    }

    if (ch === ":") {
      rawTokens.push({ kind: "colon" });
      i++;
      continue;
    }

    if (ch === "=") {
      rawTokens.push({ kind: "eq" });
      i++;
      continue;
    }

    // Standalone arrow operators
    let matchedArrow: ArrowOp | undefined;
    for (const op of ARROW_OPERATORS) {
      if (line.startsWith(op, i)) {
        const after = line[i + op.length];
        if (!after || /[\s"'\[{,:]/.test(after) || op !== "--") {
          matchedArrow = op;
          break;
        }
      }
    }
    if (matchedArrow) {
      rawTokens.push({ kind: "arrow", op: matchedArrow });
      i += matchedArrow.length;
      continue;
    }

    // Word, callee(...), or endpoint token
    const start = i;
    while (i < n) {
      const c = line[i];
      if (
        c === " " ||
        c === "\t" ||
        c === "," ||
        c === "=" ||
        c === '"' ||
        c === "'" ||
        c === "[" ||
        c === "{" ||
        c === "}" ||
        c === "("
      ) {
        break;
      }
      if (c === "#" && i > start && /\s/.test(line[i - 1])) {
        break;
      }
      if (c === "/" && line[i + 1] === "/" && i > start && /\s/.test(line[i - 1])) {
        break;
      }
      // Trailing colon (not `@right:30%` port ratio!) splits as colon token
      if (c === ":") {
        const nextC = line[i + 1];
        if (!nextC || nextC === " " || nextC === "\t") {
          break;
        }
      }
      // Stop before standalone arrow operator ONLY if not inside `patch/focus/highlight/travel/draw/remove` target?
      // Wait: if someone writes `a->b: "label"` without spaces, splitting at `->` lets connection parser see `a`, `->`, `b`!
      // And in `focus/patch/travel`, we can re-join `a` + `->` + `b` seamlessly!
      let hitArrow = false;
      for (const op of ARROW_OPERATORS) {
        if (op === "--") continue; // `--` can appear inside kebab-case identifiers if double hyphen, keep safe
        if (line.startsWith(op, i)) {
          hitArrow = true;
          break;
        }
      }
      if (hitArrow) break;
      i++;
    }

    const word = line.slice(start, i);
    if (i < n && line[i] === "(" && word.length > 0) {
      const grp = readBalancedGroup(line, i, "(", ")");
      i = grp.nextIdx;
      rawTokens.push({ kind: "call", callee: word, argsRaw: grp.inner });
      continue;
    }

    if (word.length > 0) {
      rawTokens.push({ kind: "word", value: word });
    } else {
      // Safety progress guard
      i++;
    }
  }

  // Merge `word` + `eq` + `valueToken` into `{ kind: "kv", key, valToken }`
  // ONLY when `word` is not a control assignment `control x = ...` (handled before or by checking key)
  const merged: DslToken[] = [];
  for (let k = 0; k < rawTokens.length; k++) {
    const cur = rawTokens[k];
    const eqTok = rawTokens[k + 1];
    const valTok = rawTokens[k + 2];
    if (
      cur.kind === "word" &&
      eqTok?.kind === "eq" &&
      valTok &&
      (valTok.kind === "string" ||
        valTok.kind === "brackets" ||
        valTok.kind === "call" ||
        valTok.kind === "word")
    ) {
      // Don't collapse `control <id> = ...` at token index 1 when token 0 is `control`
      const isControlBinding =
        k === 1 &&
        merged.length === 1 &&
        merged[0].kind === "word" &&
        merged[0].value === "control";
      if (!isControlBinding) {
        merged.push({
          kind: "kv",
          key: cur.value,
          valToken:
            valTok.kind === "string"
              ? { kind: "string", value: valTok.value }
              : valTok,
        });
        k += 2;
        continue;
      }
    }
    merged.push(cur);
  }

  return merged;
}

// ============================================================================
// Scalar, Array & Modifier Parsers
// ============================================================================

function parseDurationMs(raw: string): number | undefined {
  const s = raw.trim();
  if (/^-?\d+(?:\.\d+)?ms$/i.test(s)) {
    return Math.round(Number(s.slice(0, -2)));
  }
  if (/^-?\d+(?:\.\d+)?s$/i.test(s)) {
    return Math.round(Number(s.slice(0, -1)) * 1000);
  }
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    return Number(s);
  }
  return undefined;
}

function parseScalarAtom(raw: string): unknown {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return s;
}

function splitTopLevelCommas(inner: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let i = 0;
  let depth = 0;
  while (i < inner.length) {
    const ch = inner[i];
    if (ch === '"' || ch === "'") {
      const q = readQuotedString(inner, i);
      cur += inner.slice(i, q.nextIdx);
      i = q.nextIdx;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      depth++;
      cur += ch;
      i++;
      continue;
    }
    if (ch === ")" || ch === "]" || ch === "}") {
      depth = Math.max(0, depth - 1);
      cur += ch;
      i++;
      continue;
    }
    if (ch === "," && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = "";
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseNumberTuple(raw: string): number[] | undefined {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return undefined;
  const parts = splitTopLevelCommas(trimmed.slice(1, -1));
  const nums: number[] = [];
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isFinite(n)) return undefined;
    nums.push(n);
  }
  return nums;
}

function parseValueTokenToJs(tok: DslValueToken): unknown {
  if (tok.kind === "string") return tok.value;
  if (tok.kind === "word") return parseScalarAtom(tok.value);
  if (tok.kind === "brackets") {
    const inner = tok.raw.slice(1, -1).trim();
    if (tok.open === "[") {
      if (!inner) return [];
      return splitTopLevelCommas(inner).map((item) => {
        const sub = tokenizeDslLine(item);
        if (sub.length === 1) {
          const s0 = sub[0];
          if (s0.kind === "string") return s0.value;
          if (s0.kind === "word") return parseScalarAtom(s0.value);
          if (s0.kind === "brackets") return parseValueTokenToJs(s0);
        }
        return parseScalarAtom(item);
      });
    }
    // `{ k: v, ... }` or `{ k=v, ... }`
    const obj: Record<string, unknown> = {};
    if (!inner) return obj;
    for (const part of splitTopLevelCommas(inner)) {
      const colonIdx = part.indexOf(":");
      const eqIdx = part.indexOf("=");
      const splitIdx =
        colonIdx >= 0 && (eqIdx < 0 || colonIdx < eqIdx) ? colonIdx : eqIdx;
      if (splitIdx > 0) {
        const k = part
          .slice(0, splitIdx)
          .trim()
          .replace(/^["']|["']$/g, "");
        const vStr = part.slice(splitIdx + 1).trim();
        const vToks = tokenizeDslLine(vStr);
        if (vToks.length === 1) {
          const vt = vToks[0];
          if (vt.kind === "string") obj[k] = vt.value;
          else if (vt.kind === "word") obj[k] = parseScalarAtom(vt.value);
          else if (vt.kind === "brackets") obj[k] = parseValueTokenToJs(vt);
        } else {
          obj[k] = parseScalarAtom(vStr);
        }
      }
    }
    return obj;
  }
  return tok.callee;
}

function applyToneSlashShorthand(
  raw: string,
  style: SemanticStyleSpec
): boolean {
  const parts = raw.split("/");
  if (parts.length === 2) {
    const [t, v] = parts;
    if (VALID_SEMANTIC_TONES.has(t) && VALID_SURFACE_VARIANTS.has(v)) {
      style.tone = t as SemanticTone;
      style.variant = v as SurfaceVariant;
      return true;
    }
  }
  if (VALID_SEMANTIC_TONES.has(raw)) {
    style.tone = raw as SemanticTone;
    return true;
  }
  if (VALID_SURFACE_VARIANTS.has(raw)) {
    style.variant = raw as SurfaceVariant;
    return true;
  }
  return false;
}

function parseDecoratorToPlace(
  name: "rightOf" | "leftOf" | "below" | "above",
  argsRaw: string
): PlaceSpec {
  const place: PlaceSpec = {};
  const parts = splitTopLevelCommas(argsRaw);
  for (let idx = 0; idx < parts.length; idx++) {
    const p = parts[idx];
    const toks = tokenizeDslLine(p);
    if (toks.length === 1 && toks[0].kind === "kv") {
      const kv = toks[0];
      const val = parseValueTokenToJs(kv.valToken);
      if (kv.key === "gap" && typeof val === "number") place.gap = val;
      else if (
        kv.key === "align" &&
        (val === "start" || val === "center" || val === "end")
      ) {
        place.align = val;
      } else if (
        kv.key === "offset" &&
        Array.isArray(val) &&
        val.length === 2 &&
        typeof val[0] === "number" &&
        typeof val[1] === "number"
      ) {
        place.offset = [val[0], val[1]];
      }
      continue;
    }
    const clean = p.replace(/^["']|["']$/g, "").trim();
    if (idx === 0) {
      place[name] = clean;
    } else if (idx === 1 && /^-?\d+(?:\.\d+)?$/.test(clean)) {
      place.gap = Number(clean);
    } else if (clean === "start" || clean === "center" || clean === "end") {
      place.align = clean;
    } else {
      const tup = parseNumberTuple(p);
      if (tup && tup.length === 2) {
        place.offset = [tup[0], tup[1]];
      }
    }
  }
  return place;
}

function parseLayoutShorthand(
  valToken: DslValueToken,
  existing?: LayoutConfig
): LayoutConfig {
  const base: LayoutConfig = existing || { type: "flex" };
  if (valToken.kind === "call" && valToken.callee === "grid") {
    const cols = Number(valToken.argsRaw.trim());
    base.type = "grid";
    if (Number.isInteger(cols) && cols >= 1) base.columns = cols;
    return base;
  }
  if (valToken.kind === "brackets" && valToken.open === "{") {
    const obj = parseValueTokenToJs(valToken) as Record<string, unknown>;
    if (obj.type === "flex" || obj.type === "grid" || obj.type === "free") {
      base.type = obj.type;
    }
    if (obj.direction === "row" || obj.direction === "column") {
      base.direction = obj.direction;
    }
    if (typeof obj.gap === "number") base.gap = obj.gap;
    if (typeof obj.columns === "number") base.columns = obj.columns;
    if (
      obj.align === "start" ||
      obj.align === "center" ||
      obj.align === "end" ||
      obj.align === "stretch"
    ) {
      base.align = obj.align;
    }
    if (
      obj.justify === "start" ||
      obj.justify === "center" ||
      obj.justify === "end" ||
      obj.justify === "space-between"
    ) {
      base.justify = obj.justify;
    }
    return base;
  }
  const raw =
    valToken.kind === "string" || valToken.kind === "word"
      ? valToken.value.trim()
      : "";
  if (raw === "row" || raw === "flex-row" || raw === "flex") {
    base.type = "flex";
    base.direction = "row";
  } else if (raw === "col" || raw === "column" || raw === "flex-col" || raw === "flex-column") {
    base.type = "flex";
    base.direction = "column";
  } else if (raw === "grid") {
    base.type = "grid";
  } else if (raw === "free") {
    base.type = "free";
  }
  return base;
}

function applyBaseElementModifier(
  el: BaseElementSpec & Record<string, unknown>,
  tok: DslToken
): boolean {
  const ensureStyle = (): SemanticStyleSpec => {
    if (!el.style) el.style = {};
    return el.style;
  };
  const ensureLayout = (): LayoutConfig => {
    if (!el.layout) el.layout = { type: "flex" };
    return el.layout;
  };

  if (tok.kind === "decorator") {
    el.place = { ...(el.place || {}), ...parseDecoratorToPlace(tok.name, tok.argsRaw) };
    return true;
  }

  if (tok.kind === "word") {
    if (tok.value === "rough") {
      ensureStyle().rough = true;
      return true;
    }
    if (tok.value.includes("/") && applyToneSlashShorthand(tok.value, ensureStyle())) {
      return true;
    }
    return false;
  }

  if (tok.kind !== "kv") return false;
  const { key, valToken } = tok;
  const jsVal = parseValueTokenToJs(valToken);

  switch (key) {
    case "tone":
      if (typeof jsVal === "string") {
        applyToneSlashShorthand(jsVal, ensureStyle());
      }
      return true;
    case "variant":
      if (typeof jsVal === "string" && VALID_SURFACE_VARIANTS.has(jsVal)) {
        ensureStyle().variant = jsVal as SurfaceVariant;
      }
      return true;
    case "elevation":
    case "shadow":
      if (typeof jsVal === "string" && VALID_ELEVATION_LEVELS.has(jsVal)) {
        ensureStyle().elevation = jsVal as "none" | "sm" | "md";
      }
      return true;
    case "radius":
      if (
        typeof jsVal === "number" ||
        (typeof jsVal === "string" &&
          ["none", "sm", "md", "lg", "full"].includes(jsVal))
      ) {
        ensureStyle().radius = jsVal as SemanticStyleSpec["radius"];
      }
      return true;
    case "opacity":
      if (typeof jsVal === "number") ensureStyle().opacity = jsVal;
      return true;
    case "rough":
      if (typeof jsVal === "boolean") ensureStyle().rough = jsVal;
      return true;
    case "w":
    case "width":
      if (typeof jsVal === "number" || jsVal === "auto") el.width = jsVal;
      return true;
    case "h":
    case "height":
      if (typeof jsVal === "number" || jsVal === "auto") el.height = jsVal;
      return true;
    case "size":
      if (typeof jsVal === "string" && /^\d+x\d+$/i.test(jsVal)) {
        const [w, h] = jsVal.toLowerCase().split("x").map(Number);
        el.width = w;
        el.height = h;
        return true;
      }
      return false; // allow `text` / `icon` to handle `size`
    case "pad":
    case "padding":
      if (typeof jsVal === "number") {
        el.padding = jsVal;
      } else if (
        Array.isArray(jsVal) &&
        (jsVal.length === 2 || jsVal.length === 4) &&
        jsVal.every((n) => typeof n === "number")
      ) {
        el.padding = jsVal as [number, number] | [number, number, number, number];
      }
      return true;
    case "x":
      if (typeof jsVal === "number") el.x = jsVal;
      return true;
    case "y":
      if (typeof jsVal === "number") el.y = jsVal;
      return true;
    case "at":
      if (
        Array.isArray(jsVal) &&
        jsVal.length === 2 &&
        typeof jsVal[0] === "number" &&
        typeof jsVal[1] === "number"
      ) {
        el.x = jsVal[0];
        el.y = jsVal[1];
        return true;
      }
      return false;
    case "layout":
      el.layout = parseLayoutShorthand(valToken, el.layout);
      return true;
    case "gap":
      if (typeof jsVal === "number") ensureLayout().gap = jsVal;
      return true;
    case "columns":
    case "cols":
      if (typeof jsVal === "number") {
        const lay = ensureLayout();
        lay.type = "grid";
        lay.columns = jsVal;
      }
      return true;
    case "justify":
      if (
        jsVal === "start" ||
        jsVal === "center" ||
        jsVal === "end" ||
        jsVal === "space-between"
      ) {
        ensureLayout().justify = jsVal;
      }
      return true;
    case "enter":
    case "enterAt":
      if (typeof jsVal === "number") el.enterAt = jsVal;
      return true;
    case "exit":
    case "exitAt":
      if (typeof jsVal === "number") el.exitAt = jsVal;
      return true;
    case "when":
      if (typeof jsVal === "string") el.when = jsVal;
      return true;
    default:
      return false;
  }
}

// ============================================================================
// Interactive Action & Control Parsers
// ============================================================================

function parseActionClauseList(raw: string): NodeActionSpec {
  const action: NodeActionSpec = {};
  const parts = splitTopLevelCommas(raw);

  for (const p of parts) {
    const toks = tokenizeDslLine(p);
    if (toks.length === 0) continue;
    const head = toks[0];

    if (head.kind === "call") {
      const fn = head.callee;
      const inner = head.argsRaw.trim();
      if (fn === "toggle" && inner) {
        action.toggle = inner.replace(/^["']|["']$/g, "");
      } else if (fn === "goto" || fn === "gotoStep") {
        const v = parseScalarAtom(inner.replace(/^["']|["']$/g, ""));
        if (typeof v === "number" || typeof v === "string") {
          action.gotoStep = v;
        }
      } else if (fn === "emit" && inner) {
        action.emit = inner.replace(/^["']|["']$/g, "");
      } else if (fn === "set") {
        if (!action.set) action.set = {};
        for (const assign of splitTopLevelCommas(inner)) {
          const aToks = tokenizeDslLine(assign);
          if (aToks.length === 1 && aToks[0].kind === "kv") {
            const val = parseValueTokenToJs(aToks[0].valToken);
            if (
              typeof val === "string" ||
              typeof val === "number" ||
              typeof val === "boolean"
            ) {
              action.set[aToks[0].key] = val;
            }
          }
        }
      } else if (fn === "travel" || fn === "pulse" || fn === "draw") {
        if (!action.effects) action.effects = [];
        const eff = parseEffectFromCallArgs(fn, inner);
        if (eff) action.effects.push(eff);
      }
    } else if (head.kind === "kv") {
      const val = parseValueTokenToJs(head.valToken);
      if (
        typeof val === "string" ||
        typeof val === "number" ||
        typeof val === "boolean"
      ) {
        if (!action.set) action.set = {};
        action.set[head.key] = val;
      }
    }
  }

  return action;
}

function joinTargetWithPossibleArrows(
  tokens: DslToken[],
  startIdx: number
): { target: string; nextIdx: number } {
  let idx = startIdx;
  let acc = "";
  while (idx < tokens.length) {
    const t = tokens[idx];
    if (t.kind === "word" && acc === "") {
      acc += t.value;
      idx++;
      continue;
    }
    if (t.kind === "arrow" && acc !== "") {
      acc += t.op;
      idx++;
      if (idx < tokens.length && tokens[idx].kind === "word") {
        acc += (tokens[idx] as { value: string }).value;
        idx++;
      }
      continue;
    }
    if (t.kind === "string" && acc === "") {
      return { target: t.value, nextIdx: idx + 1 };
    }
    break;
  }
  return { target: acc, nextIdx: idx };
}

function parseEffectFromCallArgs(
  kind: "travel" | "pulse" | "draw",
  argsRaw: string
): StepEffectSpec | null {
  const parts = splitTopLevelCommas(argsRaw);
  if (parts.length === 0) return null;
  const target = parts[0].replace(/^["']|["']$/g, "").trim();
  if (!target) return null;

  let label: string | undefined;
  let tone: SemanticTone | undefined;
  let delay: number | undefined;
  let duration: number | undefined;

  for (let i = 1; i < parts.length; i++) {
    const toks = tokenizeDslLine(parts[i]);
    if (toks.length === 1 && toks[0].kind === "kv") {
      const kv = toks[0];
      const v = parseValueTokenToJs(kv.valToken);
      if (kv.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
        tone = v as SemanticTone;
      } else if (kv.key === "label" && typeof v === "string") {
        label = v;
      } else if (kv.key === "delay" && typeof kv.valToken === "object") {
        delay =
          typeof v === "number"
            ? v
            : typeof v === "string"
            ? parseDurationMs(v)
            : undefined;
      } else if (kv.key === "duration") {
        duration =
          typeof v === "number"
            ? v
            : typeof v === "string"
            ? parseDurationMs(v)
            : undefined;
      }
    } else if (toks.length === 1 && toks[0].kind === "string") {
      label = toks[0].value;
    } else if (
      toks.length === 1 &&
      toks[0].kind === "word" &&
      VALID_SEMANTIC_TONES.has(toks[0].value)
    ) {
      tone = toks[0].value as SemanticTone;
    }
  }

  if (kind === "travel") {
    const eff: StepEffectSpec = { travel: target };
    if (label !== undefined || tone !== undefined) {
      eff.token = { label, tone };
    }
    if (delay !== undefined) eff.delay = delay;
    if (duration !== undefined) eff.duration = duration;
    return eff;
  }
  if (kind === "pulse") {
    const eff: StepEffectSpec = { pulse: target };
    if (tone !== undefined) eff.tone = tone;
    if (delay !== undefined) eff.delay = delay;
    if (duration !== undefined) eff.duration = duration;
    return eff;
  }
  const eff: StepEffectSpec = { draw: target };
  if (delay !== undefined) eff.delay = delay;
  if (duration !== undefined) eff.duration = duration;
  return eff;
}

function parseControlLine(tokens: DslToken[], rawLine: string): ControlSpec | null {
  // Syntax: `control <id> = tabs(...) | select(...) | slider(...) | toggle(...) | action(...) [modifiers...] [-> actions...]`
  if (tokens.length < 4) return null;
  const idTok = tokens[1];
  if (idTok.kind !== "word" || !IDENT_RE.test(idTok.value)) return null;
  const id = idTok.value;

  let exprIdx = 2;
  if (tokens[exprIdx]?.kind === "eq") exprIdx++;
  const exprTok = tokens[exprIdx];
  if (!exprTok || exprTok.kind !== "call") return null;

  const kind = exprTok.callee;
  const restTokens = tokens.slice(exprIdx + 1);

  let label: string | undefined;
  let defaultVal: unknown;
  let stepNum: number | undefined;
  let unit: string | undefined;
  let tone: SemanticTone | undefined;

  // Check if `->` action clause exists for `action(...)` controls
  const arrowIdx = rawLine.indexOf("->");
  let actionClause: NodeActionSpec | undefined;
  if (kind === "action" && arrowIdx > 0) {
    actionClause = parseActionClauseList(rawLine.slice(arrowIdx + 2));
  }

  for (const t of restTokens) {
    if (t.kind === "arrow") break;
    if (t.kind === "kv") {
      const v = parseValueTokenToJs(t.valToken);
      if (t.key === "label" && typeof v === "string") label = v;
      else if (t.key === "default") defaultVal = v;
      else if (t.key === "step" && typeof v === "number") stepNum = v;
      else if (t.key === "unit" && typeof v === "string") unit = v;
      else if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
        tone = v as SemanticTone;
      }
    }
  }

  if (kind === "tabs" || kind === "select") {
    const rawOpts = splitTopLevelCommas(exprTok.argsRaw);
    const options: Array<string | ControlOptionSpec> = rawOpts.map((part) => {
      const pToks = tokenizeDslLine(part);
      const colonPos = pToks.findIndex((pt) => pt.kind === "colon");
      if (colonPos > 0 && colonPos < pToks.length - 1) {
        const lTok = pToks[0];
        const vTok = pToks[colonPos + 1];
        const optLabel =
          lTok.kind === "string" || lTok.kind === "word" ? lTok.value : part;
        const optVal =
          vTok.kind === "string" || vTok.kind === "word" ? vTok.value : optLabel;
        return { label: optLabel, value: optVal };
      }
      if (pToks.length === 1 && (pToks[0].kind === "string" || pToks[0].kind === "word")) {
        return pToks[0].value;
      }
      return part.replace(/^["']|["']$/g, "");
    });
    const ctrl: TabsControlSpec = {
      id,
      type: kind,
      options,
    };
    if (label !== undefined) ctrl.label = label;
    if (typeof defaultVal === "string") ctrl.default = defaultVal;
    return ctrl;
  }

  if (kind === "slider") {
    const parts = splitTopLevelCommas(exprTok.argsRaw);
    let min = 0;
    let max = 10;
    if (parts[0]) {
      const rangeMatch = /^(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)$/.exec(
        parts[0].trim()
      );
      if (rangeMatch) {
        min = Number(rangeMatch[1]);
        max = Number(rangeMatch[2]);
      } else if (parts.length >= 2) {
        min = Number(parts[0]);
        max = Number(parts[1]);
      }
    }
    const posDef =
      parts[0]?.includes("..") && parts[1] !== undefined
        ? Number(parts[1])
        : parts.length >= 3
        ? Number(parts[2])
        : undefined;
    const ctrl: SliderControlSpec = {
      id,
      type: "slider",
      min: Number.isFinite(min) ? min : 0,
      max: Number.isFinite(max) ? max : 10,
    };
    if (typeof defaultVal === "number") ctrl.default = defaultVal;
    else if (posDef !== undefined && Number.isFinite(posDef)) ctrl.default = posDef;
    if (stepNum !== undefined) ctrl.step = stepNum;
    if (label !== undefined) ctrl.label = label;
    if (unit !== undefined) ctrl.unit = unit;
    return ctrl;
  }

  if (kind === "toggle") {
    const arg = exprTok.argsRaw.trim();
    const initBool =
      typeof defaultVal === "boolean"
        ? defaultVal
        : arg === "true"
        ? true
        : false;
    const ctrl: ToggleControlSpec = {
      id,
      type: "toggle",
      default: initBool,
    };
    if (label !== undefined) ctrl.label = label;
    return ctrl;
  }

  if (kind === "action") {
    const actToks = tokenizeDslLine(exprTok.argsRaw);
    const btnLabel =
      actToks[0] && (actToks[0].kind === "string" || actToks[0].kind === "word")
        ? actToks[0].value
        : label || id;
    const ctrl: ActionControlSpec = {
      id,
      type: "action",
      label: btnLabel,
      ...(actionClause || {}),
    };
    if (tone !== undefined) ctrl.tone = tone;
    return ctrl;
  }

  return null;
}

// ============================================================================
// Connection, Element & Step Line Parsers
// ============================================================================

function markersForArrowOp(op: ArrowOp): {
  startMarker?: ConnectionSpec["startMarker"];
  endMarker?: ConnectionSpec["endMarker"];
} {
  switch (op) {
    case "->":
    case "->>":
    case "-->":
      return {};
    case "<->":
      return { startMarker: "arrow", endMarker: "arrow" };
    case "<-":
    case "<--":
      return { startMarker: "arrow", endMarker: "none" };
    case "--":
      return { startMarker: "none", endMarker: "none" };
    case "o->":
      return { startMarker: "dot", endMarker: "arrow" };
    case "o--o":
      return { startMarker: "dot", endMarker: "dot" };
    case "<>->":
      return { startMarker: "diamond", endMarker: "arrow" };
  }
}

function tryParseConnectionTokens(tokens: DslToken[]): ConnectionSpec | null {
  if (tokens.length < 3) return null;

  // Must NOT start with a known keyword/element type unless followed by `:` as an explicit edge ID!
  let idx = 0;
  let explicitId: string | undefined;

  if (
    tokens[0].kind === "word" &&
    tokens[1]?.kind === "colon" &&
    tokens[2]?.kind === "word" &&
    tokens[3]?.kind === "arrow"
  ) {
    explicitId = tokens[0].value;
    idx = 2;
  }

  const fromTok = tokens[idx];
  const arrowTok = tokens[idx + 1];
  const toTok = tokens[idx + 2];

  if (
    !fromTok ||
    fromTok.kind !== "word" ||
    !arrowTok ||
    arrowTok.kind !== "arrow" ||
    !toTok ||
    toTok.kind !== "word"
  ) {
    return null;
  }

  const conn: ConnectionSpec = {
    from: fromTok.value,
    to: toTok.value,
    ...markersForArrowOp(arrowTok.op),
  };
  if (explicitId) conn.id = explicitId;
  if (arrowTok.op === "-->" || arrowTok.op === "<--") {
    conn.strokeStyle = "dashed";
  }

  let k = idx + 3;
  if (tokens[k]?.kind === "colon") k++;
  if (tokens[k]?.kind === "string") {
    conn.label = (tokens[k] as { value: string }).value;
    k++;
  }

  for (; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.kind === "word") {
      const w = t.value;
      if (VALID_ROUTING_MODES.has(w)) {
        conn.routing = w as ConnectionSpec["routing"];
      } else if (VALID_STROKE_STYLES.has(w)) {
        conn.strokeStyle = w as ConnectionSpec["strokeStyle"];
      } else if (VALID_STROKE_WIDTHS.has(w)) {
        conn.strokeWidth = w as ConnectionSpec["strokeWidth"];
      } else if (VALID_SEMANTIC_TONES.has(w)) {
        conn.tone = w as SemanticTone;
      } else if (VALID_ANIMATION_TYPES.has(w)) {
        conn.animation = { type: w as ConnectionAnimationSpec["type"] };
      }
      continue;
    }
    if (t.kind === "kv") {
      const val = parseValueTokenToJs(t.valToken);
      switch (t.key) {
        case "id":
          if (typeof val === "string") conn.id = val;
          break;
        case "label":
          if (typeof val === "string") conn.label = val;
          break;
        case "routing":
          if (typeof val === "string" && VALID_ROUTING_MODES.has(val)) {
            conn.routing = val as ConnectionSpec["routing"];
          }
          break;
        case "tone":
          if (typeof val === "string" && VALID_SEMANTIC_TONES.has(val)) {
            conn.tone = val as SemanticTone;
          }
          break;
        case "stroke":
        case "strokeStyle":
          if (typeof val === "string" && VALID_STROKE_STYLES.has(val)) {
            conn.strokeStyle = val as ConnectionSpec["strokeStyle"];
          }
          break;
        case "width":
        case "strokeWidth":
          if (typeof val === "string" && VALID_STROKE_WIDTHS.has(val)) {
            conn.strokeWidth = val as ConnectionSpec["strokeWidth"];
          }
          break;
        case "start":
        case "startMarker":
          if (typeof val === "string" && VALID_MARKER_TYPES.has(val)) {
            conn.startMarker = val as ConnectionSpec["startMarker"];
          }
          break;
        case "end":
        case "endMarker":
          if (typeof val === "string" && VALID_MARKER_TYPES.has(val)) {
            conn.endMarker = val as ConnectionSpec["endMarker"];
          }
          break;
        case "anim":
        case "animation":
          if (typeof val === "boolean") {
            conn.animation = val;
          } else if (typeof val === "string") {
            const [aType, aSpeed] = val.split("/");
            if (VALID_ANIMATION_TYPES.has(aType)) {
              const animObj: ConnectionAnimationSpec = {
                type: aType as ConnectionAnimationSpec["type"],
              };
              if (aSpeed && VALID_ANIMATION_SPEEDS.has(aSpeed)) {
                animObj.speed = aSpeed as ConnectionAnimationSpec["speed"];
              }
              conn.animation = animObj;
            }
          } else if (val && typeof val === "object" && !Array.isArray(val)) {
            conn.animation = val as ConnectionAnimationSpec;
          }
          break;
        case "labelPos":
        case "labelPosition":
          if (
            typeof val === "number" ||
            val === "start" ||
            val === "center" ||
            val === "end"
          ) {
            conn.labelPosition = val;
          }
          break;
        case "labelSide":
          if (typeof val === "string" && VALID_LABEL_SIDES.has(val)) {
            conn.labelSide = val as ConnectionSpec["labelSide"];
          }
          break;
        case "labelOffset":
          if (
            Array.isArray(val) &&
            val.length === 2 &&
            typeof val[0] === "number" &&
            typeof val[1] === "number"
          ) {
            conn.labelOffset = [val[0], val[1]];
          }
          break;
        case "curve":
        case "curveOffset":
          if (typeof val === "number") conn.curveOffset = val;
          break;
        case "cornerRadius":
        case "radius":
          if (typeof val === "number") conn.cornerRadius = val;
          break;
        case "stub":
          if (typeof val === "number") conn.stub = val;
          break;
        case "enter":
        case "enterAt":
          if (typeof val === "number") conn.enterAt = val;
          break;
        case "exit":
        case "exitAt":
          if (typeof val === "number") conn.exitAt = val;
          break;
        case "when":
          if (typeof val === "string") conn.when = val;
          break;
      }
    }
  }

  return conn;
}

function parseTableCellsFromBracketRaw(bracketRaw: string): TableCellInput[] {
  const trimmed = bracketRaw.trim();
  const inner =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  if (!inner.trim()) return [];
  const parts = splitTopLevelCommas(inner);
  return parts.map((part): TableCellInput => {
    const toks = tokenizeDslLine(part);
    if (toks.length === 1 && toks[0].kind === "string") {
      const st = toks[0];
      if (!st.attrsRaw) return st.value;
      const cellObj: { text: string; tone?: SemanticTone; mono?: boolean } = {
        text: st.value,
      };
      for (const attrPart of splitTopLevelCommas(st.attrsRaw)) {
        const aToks = tokenizeDslLine(attrPart);
        if (aToks.length === 1 && aToks[0].kind === "word") {
          const w = aToks[0].value;
          if (w === "mono") cellObj.mono = true;
          else if (VALID_SEMANTIC_TONES.has(w)) cellObj.tone = w as SemanticTone;
        } else if (aToks.length === 1 && aToks[0].kind === "kv") {
          const kv = aToks[0];
          const v = parseValueTokenToJs(kv.valToken);
          if (kv.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
            cellObj.tone = v as SemanticTone;
          } else if (kv.key === "mono" && typeof v === "boolean") {
            cellObj.mono = v;
          }
        }
      }
      return cellObj;
    }
    if (toks.length === 1 && toks[0].kind === "brackets" && toks[0].open === "{") {
      const obj = parseValueTokenToJs(toks[0]) as Record<string, unknown>;
      if (typeof obj.text === "string") {
        const cellObj: { text: string; tone?: SemanticTone; mono?: boolean } = {
          text: obj.text,
        };
        if (typeof obj.tone === "string" && VALID_SEMANTIC_TONES.has(obj.tone)) {
          cellObj.tone = obj.tone as SemanticTone;
        }
        if (typeof obj.mono === "boolean") cellObj.mono = obj.mono;
        return cellObj;
      }
    }
    if (toks.length === 1 && toks[0].kind === "word") {
      return toks[0].value;
    }
    return part.replace(/^["']|["']$/g, "");
  });
}

function parseArrayItemTokens(tokens: DslToken[], startIdx: number): string | ArrayItemSpec | null {
  const rest = tokens.slice(startIdx);
  if (rest.length === 0) return null;

  // `raw "value"` or single `"value"` without key
  if (rest[0].kind === "word" && rest[0].value === "raw" && rest[1]?.kind === "string") {
    return rest[1].value;
  }
  if (rest.length === 1 && rest[0].kind === "string") {
    return rest[0].value;
  }

  let idx = 0;
  let key = "";
  let value = "";

  if (rest[idx].kind === "word" || rest[idx].kind === "string") {
    key = (rest[idx] as { value: string }).value;
    idx++;
  }
  if (rest[idx]?.kind === "colon") idx++;
  if (rest[idx] && (rest[idx].kind === "string" || rest[idx].kind === "word")) {
    value = (rest[idx] as { value: string }).value;
    idx++;
  } else {
    value = key;
  }

  const item: ArrayItemSpec = { key, value };
  for (; idx < rest.length; idx++) {
    const t = rest[idx];
    if (t.kind === "word") {
      if (t.value === "active") item.active = true;
      else if (t.value === "dimmed") item.dimmed = true;
      else if (VALID_SEMANTIC_TONES.has(t.value)) item.tone = t.value as SemanticTone;
    } else if (t.kind === "kv") {
      const v = parseValueTokenToJs(t.valToken);
      if (t.key === "label" && typeof v === "string") item.label = v;
      else if (t.key === "value" && typeof v === "string") item.value = v;
      else if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
        item.tone = v as SemanticTone;
      } else if (t.key === "active" && typeof v === "boolean") item.active = v;
      else if (t.key === "dimmed" && typeof v === "boolean") item.dimmed = v;
      else if (t.key === "activeWhen" && typeof v === "string") item.activeWhen = v;
      else if (t.key === "dimmedWhen" && typeof v === "string") item.dimmedWhen = v;
    }
  }
  return item;
}

function parseArrayPointerTokens(tokens: DslToken[], startIdx: number): ArrayPointerSpec | null {
  const rest = tokens.slice(startIdx);
  if (rest.length === 0) return null;

  let idx = 0;
  const first = rest[idx];
  if (first.kind !== "word" && first.kind !== "string") return null;
  const name = first.value;
  idx++;

  if (rest[idx]?.kind === "arrow") idx++;
  let at: string | number = 0;
  if (rest[idx] && (rest[idx].kind === "word" || rest[idx].kind === "string")) {
    const rawAt = (rest[idx] as { value: string }).value;
    at = rest[idx].kind === "word" && /^\d+$/.test(rawAt) ? Number(rawAt) : rawAt;
    idx++;
  }

  const ptr: ArrayPointerSpec = { name, at };
  for (; idx < rest.length; idx++) {
    const t = rest[idx];
    if (t.kind === "word") {
      if (VALID_CALLOUT_SIDES.has(t.value)) {
        ptr.side = t.value as ArrayPointerSpec["side"];
      } else if (VALID_SEMANTIC_TONES.has(t.value)) {
        ptr.tone = t.value as SemanticTone;
      }
    } else if (t.kind === "kv") {
      const v = parseValueTokenToJs(t.valToken);
      if (t.key === "at" && (typeof v === "string" || typeof v === "number")) {
        ptr.at = v;
      } else if (t.key === "side" && typeof v === "string" && VALID_CALLOUT_SIDES.has(v)) {
        ptr.side = v as ArrayPointerSpec["side"];
      } else if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
        ptr.tone = v as SemanticTone;
      }
    }
  }
  return ptr;
}

interface ParsedElementLine {
  element: ElementSpec;
  opensBlock: boolean;
  braceBlock: boolean;
}

function parseElementLine(tokens: DslToken[]): ParsedElementLine | null {
  if (tokens.length === 0 || tokens[0].kind !== "word") return null;
  const mappedType = ELEMENT_TYPE_ALIASES[tokens[0].value];
  if (!mappedType || !VALID_ELEMENT_TYPES.has(mappedType)) return null;

  let endIdx = tokens.length;
  let opensBlock = false;
  let braceBlock = false;

  const lastTok = tokens[endIdx - 1];
  if (lastTok?.kind === "colon") {
    opensBlock = true;
    endIdx--;
  } else if (lastTok?.kind === "lbrace") {
    opensBlock = true;
    braceBlock = true;
    endIdx--;
  }

  let idx = 1;
  let id: string | undefined;
  if (
    idx < endIdx &&
    tokens[idx].kind === "word" &&
    IDENT_RE.test((tokens[idx] as { value: string }).value)
  ) {
    // Check for `icon <iconName>` without id vs `icon <id> <iconName>`
    if (mappedType === "icon") {
      const nextAfter = tokens[idx + 1];
      if (
        nextAfter &&
        nextAfter.kind === "word" &&
        !VALID_SEMANTIC_TONES.has(nextAfter.value) &&
        !nextAfter.value.includes("/")
      ) {
        id = (tokens[idx] as { value: string }).value;
        idx++;
      }
    } else if (
      mappedType === "array" &&
      ((tokens[idx] as { value: string }).value === "horizontal" ||
        (tokens[idx] as { value: string }).value === "vertical")
    ) {
      // Orientation keyword, not an id
    } else {
      id = (tokens[idx] as { value: string }).value;
      idx++;
    }
  }

  const base: BaseElementSpec = {};
  if (id) base.id = id;

  switch (mappedType) {
    case "rect":
    case "diamond":
    case "circle":
    case "ellipse":
    case "cylinder":
    case "queue": {
      const el: RectElementSpec = { ...base, type: mappedType };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.label = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "label" && typeof v === "string") el.label = v;
          else if ((t.key === "sub" || t.key === "sublabel") && typeof v === "string") {
            el.sublabel = v;
          } else if (t.key === "icon" && typeof v === "string") el.icon = v;
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "polygon": {
      const el: PolygonElementSpec = { ...base, type: "polygon" };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.label = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "sides" && typeof v === "number") el.sides = v;
          else if (t.key === "label" && typeof v === "string") el.label = v;
          else if (t.key === "points" && Array.isArray(v)) {
            el.points = v as [number, number][];
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "path": {
      const el: PathElementSpec = { ...base, type: "path", d: "" };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.d = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "word" && t.value === "closed") el.closed = true;
        else if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "d" && typeof v === "string") el.d = v;
          else if (t.key === "closed" && typeof v === "boolean") el.closed = v;
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "text": {
      const el: TextElementSpec = { ...base, type: "text", text: "" };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.text = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "word") {
          if (t.value === "mono") el.mono = true;
          else if (t.value === "normal" || t.value === "medium" || t.value === "bold") {
            el.fontWeight = t.value;
          }
        } else if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "text" && typeof v === "string") el.text = v;
          else if ((t.key === "maxW" || t.key === "maxWidth") && typeof v === "number") {
            el.maxWidth = v;
          } else if (
            t.key === "align" &&
            (v === "left" || v === "center" || v === "right")
          ) {
            el.align = v;
          } else if (
            (t.key === "fontSize" || t.key === "size") &&
            (typeof v === "number" ||
              (typeof v === "string" && ["xs", "sm", "md", "lg", "xl"].includes(v)))
          ) {
            el.fontSize = v as TextElementSpec["fontSize"];
          } else if (
            (t.key === "weight" || t.key === "fontWeight") &&
            (v === "normal" || v === "medium" || v === "bold")
          ) {
            el.fontWeight = v;
          } else if (t.key === "mono" && typeof v === "boolean") {
            el.mono = v;
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "icon": {
      let name = "cpu";
      if (idx < endIdx && (tokens[idx].kind === "word" || tokens[idx].kind === "string")) {
        name = (tokens[idx] as { value: string }).value;
        idx++;
      }
      const el: IconElementSpec = { ...base, type: "icon", name };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.label = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "name" && typeof v === "string") el.name = v;
          else if (t.key === "label" && typeof v === "string") el.label = v;
          else if ((t.key === "size" || t.key === "iconSize") && typeof v === "number") {
            el.size = v;
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "badge": {
      const el: BadgeElementSpec = { ...base, type: "badge", text: "" };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.text = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "text" && typeof v === "string") el.text = v;
          else if (t.key === "icon" && typeof v === "string") el.icon = v;
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "callout": {
      const el: CalloutElementSpec = { ...base, type: "callout", text: "" };
      while (idx < endIdx) {
        const t = tokens[idx];
        if (t.kind === "string" && !el.text) {
          el.text = t.value;
          idx++;
          continue;
        }
        if (t.kind === "arrow" && tokens[idx + 1]?.kind === "word") {
          el.target = (tokens[idx + 1] as { value: string }).value;
          idx += 2;
          continue;
        }
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          idx++;
          continue;
        }
        if (t.kind === "word" && VALID_CALLOUT_SIDES.has(t.value)) {
          el.side = t.value as CalloutElementSpec["side"];
        } else if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "text" && typeof v === "string") el.text = v;
          else if (t.key === "target" && typeof v === "string") el.target = v;
          else if (t.key === "side" && typeof v === "string" && VALID_CALLOUT_SIDES.has(v)) {
            el.side = v as CalloutElementSpec["side"];
          }
        }
        idx++;
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "group":
    case "window": {
      const el: GroupElementSpec = { ...base, type: mappedType, children: [] };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
          else if ((t.key === "sub" || t.key === "subtitle") && typeof v === "string") {
            el.subtitle = v;
          } else if (t.key === "url" && typeof v === "string") el.url = v;
          else if (t.key === "icon" && typeof v === "string") el.icon = v;
          else if (
            t.key === "align" &&
            (v === "start" || v === "center" || v === "end" || v === "stretch")
          ) {
            if (!el.layout) el.layout = { type: "flex" };
            el.layout.align = v;
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "card": {
      const el: CardElementSpec = { ...base, type: "card", title: id || "" };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
          else if ((t.key === "sub" || t.key === "subtitle") && typeof v === "string") {
            el.subtitle = v;
          } else if (t.key === "icon" && typeof v === "string") el.icon = v;
          else if (t.key === "badge" && typeof v === "string") el.badge = v;
          else if (t.key === "body" && typeof v === "string") el.body = v;
          else if (
            t.key === "align" &&
            (v === "start" || v === "center" || v === "end" || v === "stretch")
          ) {
            if (!el.layout) el.layout = { type: "flex" };
            el.layout.align = v;
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "code-block": {
      const el: CodeBlockElementSpec = { ...base, type: "code-block", code: "" };
      // Support optional lang word before title string: `code trap_code ts "trap.ts"` or `code trap_code "trap.ts" lang=ts`
      if (
        idx < endIdx &&
        tokens[idx].kind === "word" &&
        tokens[idx + 1]?.kind === "string"
      ) {
        el.lang = (tokens[idx] as { value: string }).value;
        idx++;
      }
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
          else if (t.key === "lang" && typeof v === "string") el.lang = v;
          else if (t.key === "code" && typeof v === "string") el.code = v;
          else if (
            (t.key === "highlight" || t.key === "highlightLines") &&
            Array.isArray(v)
          ) {
            el.highlightLines = v.filter((n): n is number => typeof n === "number");
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "terminal": {
      const el: TerminalElementSpec = { ...base, type: "terminal", lines: [] };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "table": {
      const el: TableElementSpec = { ...base, type: "table", rows: [] };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
          else if (t.key === "headers" && Array.isArray(v)) {
            el.headers = v.map(String);
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "bitfield": {
      const el: BitfieldElementSpec = { ...base, type: "bitfield", fields: [] };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
          else if ((t.key === "bits" || t.key === "totalBits") && typeof v === "number") {
            el.totalBits = v;
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "sequence": {
      const el: SequenceElementSpec = {
        ...base,
        type: "sequence",
        actors: [],
        messages: [],
      };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
        }
      }
      return { element: el, opensBlock, braceBlock };
    }

    case "array": {
      const el: ArrayElementSpec = { ...base, type: "array", items: [] };
      if (idx < endIdx && tokens[idx].kind === "string") {
        el.title = (tokens[idx] as { value: string }).value;
        idx++;
      }
      for (; idx < endIdx; idx++) {
        const t = tokens[idx];
        if (applyBaseElementModifier(el as unknown as BaseElementSpec & Record<string, unknown>, t)) {
          continue;
        }
        if (t.kind === "word") {
          if (t.value === "horizontal" || t.value === "vertical") {
            el.orientation = t.value;
          } else if (t.value === "index") {
            el.showIndex = true;
          }
        } else if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if (t.key === "title" && typeof v === "string") el.title = v;
          else if (
            t.key === "orientation" &&
            (v === "horizontal" || v === "vertical")
          ) {
            el.orientation = v;
          } else if ((t.key === "index" || t.key === "showIndex") && typeof v === "boolean") {
            el.showIndex = v;
          } else if ((t.key === "empty" || t.key === "emptyText") && typeof v === "string") {
            el.emptyText = v;
          } else if (t.key === "items" && Array.isArray(v)) {
            el.items = v.map(String);
          }
        }
      }
      return { element: el, opensBlock, braceBlock };
    }
  }
}

// ============================================================================
// Block Stack Streaming State Machine
// ============================================================================

type DslBlockFrame =
  | {
      kind: "container";
      indent: number;
      braceBlock: boolean;
      target: GroupElementSpec | CardElementSpec;
    }
  | {
      kind: "code";
      indent: number;
      braceBlock: boolean;
      target: CodeBlockElementSpec;
      inFence: string | null;
      fenceIndent: number;
      rawLines: string[];
      rawBaseIndent: number;
    }
  | {
      kind: "terminal";
      indent: number;
      braceBlock: boolean;
      target: TerminalElementSpec;
    }
  | {
      kind: "table";
      indent: number;
      braceBlock: boolean;
      target: TableElementSpec;
    }
  | {
      kind: "bitfield";
      indent: number;
      braceBlock: boolean;
      target: BitfieldElementSpec;
    }
  | {
      kind: "sequence";
      indent: number;
      braceBlock: boolean;
      target: SequenceElementSpec;
    }
  | {
      kind: "array";
      indent: number;
      braceBlock: boolean;
      target: ArrayElementSpec;
    }
  | {
      kind: "step";
      indent: number;
      braceBlock: boolean;
      target: StepSpec;
    }
  | {
      kind: "step_add";
      indent: number;
      braceBlock: boolean;
      step: StepSpec;
      parent?: string;
      index?: number;
    }
  | {
      kind: "step_patch";
      indent: number;
      braceBlock: boolean;
      step: StepSpec;
      targetId: string;
    };

export interface StreamingDslSnapshot {
  spec: IllustrationSpec;
  committedLines: number;
  isComplete: boolean;
}

export class StreamingDslParser {
  private spec: IllustrationSpec = { elements: [] };
  private stack: DslBlockFrame[] = [];
  private buffer = "";
  private committedLines = 0;

  public reset(): void {
    this.spec = { elements: [] };
    this.stack = [];
    this.buffer = "";
    this.committedLines = 0;
  }

  public getSpec(): IllustrationSpec {
    return this.spec;
  }

  public feed(chunk: string): StreamingDslSnapshot {
    if (!chunk) {
      return {
        spec: this.spec,
        committedLines: this.committedLines,
        isComplete: false,
      };
    }
    this.buffer += chunk;
    let nlIdx = this.buffer.indexOf("\n");
    while (nlIdx >= 0) {
      const rawLine = this.buffer.slice(0, nlIdx).replace(/\r$/, "");
      this.buffer = this.buffer.slice(nlIdx + 1);
      this.processLine(rawLine);
      this.committedLines++;
      nlIdx = this.buffer.indexOf("\n");
    }
    return {
      spec: this.spec,
      committedLines: this.committedLines,
      isComplete: false,
    };
  }

  public finish(): StreamingDslSnapshot {
    if (this.buffer.length > 0) {
      const trailing = this.buffer.replace(/\r$/, "");
      this.buffer = "";
      this.processLine(trailing);
      this.committedLines++;
    }
    while (this.stack.length > 0) {
      const popped = this.stack.pop()!;
      this.finalizeFrame(popped);
    }
    return {
      spec: this.spec,
      committedLines: this.committedLines,
      isComplete: true,
    };
  }

  private finalizeFrame(frame: DslBlockFrame): void {
    if (frame.kind === "code") {
      // Trim trailing blank lines in unfenced code blocks
      while (
        frame.rawLines.length > 0 &&
        frame.rawLines[frame.rawLines.length - 1] === ""
      ) {
        frame.rawLines.pop();
      }
      frame.target.code = frame.rawLines.join("\n");
    }
  }

  private countIndent(rawLine: string): number {
    let cols = 0;
    for (let i = 0; i < rawLine.length; i++) {
      if (rawLine[i] === " ") cols++;
      else if (rawLine[i] === "\t") cols += 2;
      else break;
    }
    return cols;
  }

  private ensureConnections(): ConnectionSpec[] {
    if (!this.spec.connections) this.spec.connections = [];
    return this.spec.connections;
  }

  private ensureControls(): ControlSpec[] {
    if (!this.spec.controls) this.spec.controls = [];
    return this.spec.controls;
  }

  private ensureSteps(): StepSpec[] {
    if (!this.spec.steps) this.spec.steps = [];
    return this.spec.steps;
  }

  private pushElementBlockFrame(
    el: ElementSpec,
    indent: number,
    braceBlock: boolean
  ): void {
    switch (el.type) {
      case "group":
      case "window":
      case "card":
        this.stack.push({ kind: "container", indent, braceBlock, target: el });
        break;
      case "code-block":
        this.stack.push({
          kind: "code",
          indent,
          braceBlock,
          target: el,
          inFence: null,
          fenceIndent: 0,
          rawLines: el.code ? el.code.split("\n") : [],
          rawBaseIndent: -1,
        });
        break;
      case "terminal":
        this.stack.push({ kind: "terminal", indent, braceBlock, target: el });
        break;
      case "table":
        this.stack.push({ kind: "table", indent, braceBlock, target: el });
        break;
      case "bitfield":
        this.stack.push({ kind: "bitfield", indent, braceBlock, target: el });
        break;
      case "sequence":
        this.stack.push({ kind: "sequence", indent, braceBlock, target: el });
        break;
      case "array":
        this.stack.push({ kind: "array", indent, braceBlock, target: el });
        break;
      default:
        // Allow `on click:` sub-block even on primitive shapes via generic container-like fallback
        this.stack.push({
          kind: "container",
          indent,
          braceBlock,
          target: el as unknown as CardElementSpec,
        });
        break;
    }
  }

  private processLine(rawLine: string): void {
    const top = this.stack[this.stack.length - 1];

    // 1. Inside an active fenced `code` block: capture verbatim lines until closing fence
    if (top && top.kind === "code" && top.inFence) {
      const trimmed = rawLine.trim();
      if (trimmed.startsWith(top.inFence)) {
        top.inFence = null;
        return;
      }
      const dedented = rawLine.slice(Math.min(rawLine.length, top.fenceIndent));
      top.rawLines.push(dedented);
      top.target.code = top.rawLines.join("\n");
      return;
    }

    const trimmed = rawLine.trim();

    // Strip outer markdown fence lines if someone piped fenced LLM output directly
    if (
      this.stack.length === 0 &&
      (trimmed.startsWith("```") || trimmed === "~~~")
    ) {
      return;
    }

    const indent = this.countIndent(rawLine);

    // Handle unfenced lines inside `code` block
    if (top && top.kind === "code" && !top.inFence) {
      if (!trimmed) {
        if (top.rawLines.length > 0) {
          top.rawLines.push("");
          top.target.code = top.rawLines.join("\n");
        }
        return;
      }
      if (trimmed === "}" && top.braceBlock) {
        this.finalizeFrame(this.stack.pop()!);
        return;
      }
      if (!top.braceBlock && indent <= top.indent) {
        this.finalizeFrame(this.stack.pop()!);
        // fall through to process this line in outer scope
      } else {
        const fenceOpen = /^(`{3,}|~{3,})([\w+-]*)$/.exec(trimmed);
        if (fenceOpen && top.rawLines.length === 0) {
          top.inFence = fenceOpen[1];
          top.fenceIndent = indent;
          if (fenceOpen[2] && !top.target.lang) {
            top.target.lang = fenceOpen[2];
          }
          return;
        }
        if (trimmed.startsWith("on click")) {
          const colonIdx = trimmed.indexOf(":");
          if (colonIdx > 0) {
            top.target.onClick = parseActionClauseList(trimmed.slice(colonIdx + 1));
            return;
          }
        }
        if (top.rawBaseIndent === -1) top.rawBaseIndent = indent;
        top.rawLines.push(rawLine.slice(Math.min(rawLine.length, top.rawBaseIndent)));
        top.target.code = top.rawLines.join("\n");
        return;
      }
    }

    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("//")) {
      return;
    }

    // Closing brace `}` pops the nearest brace-scoped frame
    if (trimmed === "}") {
      while (this.stack.length > 0) {
        const popped = this.stack.pop()!;
        this.finalizeFrame(popped);
        if (popped.braceBlock) break;
      }
      return;
    }

    // Pop indentation-scoped frames whose header indent >= current line indent
    while (this.stack.length > 0) {
      const cur = this.stack[this.stack.length - 1];
      if (!cur.braceBlock && indent <= cur.indent) {
        this.finalizeFrame(this.stack.pop()!);
      } else {
        break;
      }
    }

    const tokens = tokenizeDslLine(trimmed);
    if (tokens.length === 0) return;

    const activeFrame = this.stack[this.stack.length - 1];
    if (!activeFrame) {
      this.processRootStatement(tokens, trimmed, indent);
      return;
    }

    // Common `on click: ...` handler inside any element block
    if (
      activeFrame.kind !== "step" &&
      activeFrame.kind !== "step_add" &&
      activeFrame.kind !== "step_patch" &&
      tokens[0].kind === "word" &&
      tokens[0].value === "on" &&
      tokens[1]?.kind === "word" &&
      tokens[1].value === "click"
    ) {
      const colonIdx = trimmed.indexOf(":");
      const clause = colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : "";
      activeFrame.target.onClick = parseActionClauseList(clause);
      return;
    }

    switch (activeFrame.kind) {
      case "container":
        this.processContainerStatement(activeFrame.target, tokens, indent);
        break;
      case "terminal":
        this.processTerminalLine(activeFrame.target, tokens);
        break;
      case "table":
        this.processTableLine(activeFrame.target, tokens);
        break;
      case "bitfield":
        this.processBitfieldLine(activeFrame.target, tokens);
        break;
      case "sequence":
        this.processSequenceLine(activeFrame.target, tokens);
        break;
      case "array":
        this.processArrayLine(activeFrame.target, tokens);
        break;
      case "step":
        this.processStepBodyLine(activeFrame.target, tokens, trimmed, indent);
        break;
      case "step_add":
        this.processStepAddLine(activeFrame, tokens, indent);
        break;
      case "step_patch":
        this.processStepPatchSubLine(activeFrame, tokens);
        break;
    }
  }

  private processRootStatement(
    tokens: DslToken[],
    rawTrimmed: string,
    indent: number
  ): void {
    const head = tokens[0];

    if (head.kind === "word") {
      // 1. Document headers
      if (head.value === "title" && tokens[1]?.kind === "string") {
        this.spec.title = tokens[1].value;
        return;
      }
      if (head.value === "version" && tokens[1]?.kind === "string") {
        const v = tokens[1].value;
        if (v === "1.0" || v === "2.0") this.spec.version = v;
        return;
      }
      if (head.value === "canvas" && tokens[1]?.kind !== "arrow") {
        this.parseCanvasHeader(tokens.slice(1));
        return;
      }
      if (head.value === "style" && tokens[1]?.kind !== "arrow") {
        this.parseStyleHeader(tokens.slice(1));
        return;
      }
      if (head.value === "playback" && tokens[1]?.kind !== "arrow") {
        this.parsePlaybackHeader(tokens.slice(1));
        return;
      }
      if (head.value === "control") {
        const ctrl = parseControlLine(tokens, rawTrimmed);
        if (ctrl) this.ensureControls().push(ctrl);
        return;
      }
      if (head.value === "step") {
        const { step, opensBlock, braceBlock } = this.parseStepHeader(tokens);
        this.ensureSteps().push(step);
        if (opensBlock) {
          this.stack.push({ kind: "step", indent, braceBlock, target: step });
        }
        return;
      }
    }

    // 2. Connection line (check before element line so `e1: a -> b` or `card_node -> db` parses as edge)
    const conn = tryParseConnectionTokens(tokens);
    if (conn) {
      this.ensureConnections().push(conn);
      return;
    }

    // 3. Element declaration
    const parsedEl = parseElementLine(tokens);
    if (parsedEl) {
      this.spec.elements.push(parsedEl.element);
      if (parsedEl.opensBlock) {
        this.pushElementBlockFrame(
          parsedEl.element,
          indent,
          parsedEl.braceBlock
        );
      }
    }
  }

  private parseCanvasHeader(rest: DslToken[]): void {
    if (!this.spec.canvas) this.spec.canvas = {};
    const c = this.spec.canvas;

    for (const t of rest) {
      if (t.kind === "word") {
        if (VALID_CANVAS_BACKGROUNDS.has(t.value)) {
          c.background = t.value as NonNullable<IllustrationSpec["canvas"]>["background"];
        } else if (VALID_CANVAS_ALIGNS.has(t.value)) {
          c.align = t.value as NonNullable<IllustrationSpec["canvas"]>["align"];
        } else if (/^\d+x\d+$/i.test(t.value)) {
          const [w, h] = t.value.toLowerCase().split("x").map(Number);
          c.width = w;
          c.height = h;
        }
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        switch (t.key) {
          case "bg":
          case "background":
            if (typeof v === "string" && VALID_CANVAS_BACKGROUNDS.has(v)) {
              c.background = v as NonNullable<IllustrationSpec["canvas"]>["background"];
            }
            break;
          case "align":
            if (typeof v === "string" && VALID_CANVAS_ALIGNS.has(v)) {
              c.align = v as NonNullable<IllustrationSpec["canvas"]>["align"];
            }
            break;
          case "pad":
          case "padding":
            if (typeof v === "number") c.padding = v;
            else if (
              Array.isArray(v) &&
              v.length === 4 &&
              v.every((n) => typeof n === "number")
            ) {
              c.padding = v as [number, number, number, number];
            }
            break;
          case "w":
          case "width":
            if (typeof v === "number" || v === "auto") c.width = v;
            break;
          case "h":
          case "height":
            if (typeof v === "number" || v === "auto") c.height = v;
            break;
          case "size":
            if (typeof v === "string" && /^\d+x\d+$/i.test(v)) {
              const [w, h] = v.toLowerCase().split("x").map(Number);
              c.width = w;
              c.height = h;
            }
            break;
          case "layout":
            c.layout = parseLayoutShorthand(t.valToken, c.layout);
            break;
          case "gap":
            if (typeof v === "number") {
              if (!c.layout) c.layout = { type: "flex" };
              c.layout.gap = v;
            }
            break;
          case "justify":
            if (
              v === "start" ||
              v === "center" ||
              v === "end" ||
              v === "space-between"
            ) {
              if (!c.layout) c.layout = { type: "flex" };
              c.layout.justify = v;
            }
            break;
        }
      }
    }
  }

  private parseStyleHeader(rest: DslToken[]): void {
    if (!this.spec.style) this.spec.style = {};
    const s = this.spec.style;
    for (const t of rest) {
      if (t.kind === "word") {
        if (VALID_PRESET_STYLES.has(t.value)) {
          s.preset = t.value as PresetStyle;
        } else if (t.value === "sans" || t.value === "mono") {
          s.fontFamily = t.value;
        }
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        if (t.key === "preset" && typeof v === "string" && VALID_PRESET_STYLES.has(v)) {
          s.preset = v as PresetStyle;
        } else if (t.key === "roughness" && typeof v === "number") {
          s.roughness = v;
        } else if (
          (t.key === "font" || t.key === "fontFamily") &&
          (v === "sans" || v === "mono")
        ) {
          s.fontFamily = v;
        }
      }
    }
  }

  private parsePlaybackHeader(rest: DslToken[]): void {
    if (!this.spec.playback) this.spec.playback = {};
    const pb: PlaybackSpec = this.spec.playback;

    for (const t of rest) {
      if (t.kind === "word") {
        if (VALID_STEP_TRANSITION_TYPES.has(t.value)) {
          pb.transition = t.value as StepTransitionType;
        } else if (t.value === "loop") {
          pb.loop = true;
        } else if (t.value === "autoplay") {
          pb.autoplay = true;
        } else {
          const ms = parseDurationMs(t.value);
          if (ms !== undefined && pb.transitionDuration === undefined) {
            pb.transitionDuration = ms;
          }
        }
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        switch (t.key) {
          case "transition":
            if (typeof v === "string" && VALID_STEP_TRANSITION_TYPES.has(v)) {
              pb.transition = v as StepTransitionType;
            }
            break;
          case "duration":
          case "transitionDuration": {
            const ms =
              typeof v === "number"
                ? v
                : typeof v === "string"
                ? parseDurationMs(v)
                : undefined;
            if (ms !== undefined) pb.transitionDuration = ms;
            break;
          }
          case "stepDuration": {
            const ms =
              typeof v === "number"
                ? v
                : typeof v === "string"
                ? parseDurationMs(v)
                : undefined;
            if (ms !== undefined) pb.stepDuration = ms;
            break;
          }
          case "focus":
          case "focusPersistence":
            if (typeof v === "string" && VALID_STEP_PERSISTENCE_MODES.has(v)) {
              pb.focusPersistence = v as StepPersistenceMode;
            }
            break;
          case "highlight":
          case "highlightPersistence":
            if (typeof v === "string" && VALID_STEP_PERSISTENCE_MODES.has(v)) {
              pb.highlightPersistence = v as StepPersistenceMode;
            }
            break;
          case "poster":
            if (v === "last" || v === "first" || typeof v === "number") {
              pb.poster = v;
            }
            break;
          case "autoplay":
            if (typeof v === "boolean" || v === "inview") pb.autoplay = v;
            break;
          case "loop":
            if (typeof v === "boolean") pb.loop = v;
            break;
        }
      }
    }
  }

  private processContainerStatement(
    parent: GroupElementSpec | CardElementSpec,
    tokens: DslToken[],
    indent: number
  ): void {
    // Allow card property lines (`body "..."`, `sub "..."`, `badge "..."`)
    if (parent.type === "card" && tokens[0].kind === "word") {
      const kw = tokens[0].value;
      if (kw === "body" && tokens[1]?.kind === "string") {
        parent.body = tokens[1].value;
        return;
      }
      if ((kw === "sub" || kw === "subtitle") && tokens[1]?.kind === "string") {
        parent.subtitle = tokens[1].value;
        return;
      }
      if (kw === "badge" && tokens.length === 2 && tokens[1].kind === "string") {
        parent.badge = tokens[1].value;
        return;
      }
    }

    // Hoist connections written inside groups to root `connections`
    const conn = tryParseConnectionTokens(tokens);
    if (conn) {
      this.ensureConnections().push(conn);
      return;
    }

    const parsed = parseElementLine(tokens);
    if (parsed) {
      if (!parent.children) parent.children = [];
      parent.children.push(parsed.element);
      if (parsed.opensBlock) {
        this.pushElementBlockFrame(parsed.element, indent, parsed.braceBlock);
      }
    }
  }

  private processTerminalLine(
    term: TerminalElementSpec,
    tokens: DslToken[]
  ): void {
    if (tokens.length === 1 && tokens[0].kind === "string") {
      term.lines.push(tokens[0].value);
      return;
    }
    const lineSpec: TerminalLineSpec = {};
    let idx = 0;
    if (tokens[0].kind === "word" && (tokens[0].value === "$" || tokens[0].value === "cmd")) {
      idx = 1;
      if (tokens[idx]?.kind === "string") {
        lineSpec.cmd = (tokens[idx] as { value: string }).value;
        idx++;
      }
    } else if (
      tokens[0].kind === "word" &&
      (tokens[0].value === ">" || tokens[0].value === "out" || tokens[0].value === "output")
    ) {
      idx = 1;
      if (tokens[idx]?.kind === "string") {
        lineSpec.output = (tokens[idx] as { value: string }).value;
        idx++;
      }
    } else if (tokens[0].kind === "word" && tokens[0].value === "line") {
      idx = 1;
    }

    for (; idx < tokens.length; idx++) {
      const t = tokens[idx];
      if (t.kind === "word" && VALID_SEMANTIC_TONES.has(t.value)) {
        lineSpec.tone = t.value as SemanticTone;
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        if (t.key === "prompt" && typeof v === "string") lineSpec.prompt = v;
        else if (t.key === "cmd" && typeof v === "string") lineSpec.cmd = v;
        else if (t.key === "output" && typeof v === "string") lineSpec.output = v;
        else if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
          lineSpec.tone = v as SemanticTone;
        }
      }
    }

    if (Object.keys(lineSpec).length > 0) {
      term.lines.push(lineSpec);
    }
  }

  private processTableLine(tbl: TableElementSpec, tokens: DslToken[]): void {
    if (tokens[0].kind === "word") {
      const kw = tokens[0].value;
      if ((kw === "headers" || kw === "header") && tokens[1]?.kind === "brackets") {
        const cells = parseTableCellsFromBracketRaw(tokens[1].raw);
        tbl.headers = cells.map((c) => (typeof c === "string" ? c : c.text));
        return;
      }
      if (kw === "row" && tokens[1]?.kind === "brackets") {
        tbl.rows.push(parseTableCellsFromBracketRaw(tokens[1].raw));
        return;
      }
    }
    if (tokens[0].kind === "brackets" && tokens[0].open === "[") {
      tbl.rows.push(parseTableCellsFromBracketRaw(tokens[0].raw));
    }
  }

  private processBitfieldLine(
    bf: BitfieldElementSpec,
    tokens: DslToken[]
  ): void {
    let idx = 0;
    if (tokens[0].kind === "word" && tokens[0].value === "field") idx = 1;
    const nameTok = tokens[idx];
    const bitsTok = tokens[idx + 1];
    if (
      !nameTok ||
      (nameTok.kind !== "string" && nameTok.kind !== "word") ||
      !bitsTok ||
      (bitsTok.kind !== "word" && bitsTok.kind !== "string")
    ) {
      return;
    }
    const rawBits = bitsTok.value;
    const bits: number | string = /^\d+$/.test(rawBits) ? Number(rawBits) : rawBits;
    const seg: BitfieldSegmentSpec = { name: nameTok.value, bits };

    for (let k = idx + 2; k < tokens.length; k++) {
      const t = tokens[k];
      if (t.kind === "word" && VALID_SEMANTIC_TONES.has(t.value)) {
        seg.tone = t.value as SemanticTone;
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        if (t.key === "value" && typeof v === "string") seg.value = v;
        else if (t.key === "value" && typeof v === "number") seg.value = String(v);
        else if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
          seg.tone = v as SemanticTone;
        }
      }
    }
    bf.fields.push(seg);
  }

  private processSequenceLine(
    seq: SequenceElementSpec,
    tokens: DslToken[]
  ): void {
    if (tokens[0].kind === "word" && tokens[0].value === "actor") {
      const idTok = tokens[1];
      if (!idTok || idTok.kind !== "word") return;
      const labelTok = tokens[2];
      const actor: SequenceActorSpec = {
        id: idTok.value,
        label:
          labelTok && labelTok.kind === "string" ? labelTok.value : idTok.value,
      };
      const startK = labelTok && labelTok.kind === "string" ? 3 : 2;
      for (let k = startK; k < tokens.length; k++) {
        const t = tokens[k];
        if (t.kind === "word" && VALID_SEMANTIC_TONES.has(t.value)) {
          actor.tone = t.value as SemanticTone;
        } else if (t.kind === "kv") {
          const v = parseValueTokenToJs(t.valToken);
          if ((t.key === "sub" || t.key === "sublabel") && typeof v === "string") {
            actor.sublabel = v;
          } else if (t.key === "label" && typeof v === "string") {
            actor.label = v;
          } else if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
            actor.tone = v as SemanticTone;
          }
        }
      }
      seq.actors.push(actor);
      return;
    }

    // Message line: `<from> ->|->>|--> <to> [: "<label>" | "<label>"] [sync|async|reply] [tone=...] [note="..."]`
    let idx = 0;
    if (tokens[0].kind === "word" && tokens[0].value === "msg") idx = 1;
    const fromTok = tokens[idx];
    const arrowTok = tokens[idx + 1];
    const toTok = tokens[idx + 2];
    if (
      !fromTok ||
      fromTok.kind !== "word" ||
      !arrowTok ||
      arrowTok.kind !== "arrow" ||
      !toTok ||
      toTok.kind !== "word"
    ) {
      return;
    }

    let k = idx + 3;
    if (tokens[k]?.kind === "colon") k++;
    let label = "";
    if (tokens[k]?.kind === "string") {
      label = (tokens[k] as { value: string }).value;
      k++;
    }

    const msg: SequenceMessageSpec = {
      from: fromTok.value,
      to: toTok.value,
      label,
    };
    if (arrowTok.op === "->>") msg.type = "async";
    else if (arrowTok.op === "-->") msg.type = "reply";

    for (; k < tokens.length; k++) {
      const t = tokens[k];
      if (t.kind === "word") {
        if (VALID_SEQUENCE_MESSAGE_TYPES.has(t.value)) {
          msg.type = t.value as SequenceMessageSpec["type"];
        } else if (VALID_SEMANTIC_TONES.has(t.value)) {
          msg.tone = t.value as SemanticTone;
        }
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        if (t.key === "type" && typeof v === "string" && VALID_SEQUENCE_MESSAGE_TYPES.has(v)) {
          msg.type = v as SequenceMessageSpec["type"];
        } else if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
          msg.tone = v as SemanticTone;
        } else if (t.key === "note" && typeof v === "string") {
          msg.note = v;
        } else if (t.key === "label" && typeof v === "string") {
          msg.label = v;
        }
      }
    }
    seq.messages.push(msg);
  }

  private processArrayLine(arr: ArrayElementSpec, tokens: DslToken[]): void {
    if (tokens[0].kind === "word" && tokens[0].value === "item") {
      const it = parseArrayItemTokens(tokens, 1);
      if (it !== null) arr.items.push(it);
      return;
    }
    if (tokens[0].kind === "word" && (tokens[0].value === "ptr" || tokens[0].value === "pointer")) {
      const ptr = parseArrayPointerTokens(tokens, 1);
      if (ptr) {
        if (!arr.pointers) arr.pointers = [];
        arr.pointers.push(ptr);
      }
      return;
    }
    if (tokens[0].kind === "word" && tokens[0].value === "items" && tokens[1]?.kind === "brackets") {
      const list = parseValueTokenToJs(tokens[1]);
      if (Array.isArray(list)) {
        for (const elem of list) arr.items.push(String(elem));
      }
    }
  }

  private parseStepHeader(tokens: DslToken[]): {
    step: StepSpec;
    opensBlock: boolean;
    braceBlock: boolean;
  } {
    let endIdx = tokens.length;
    let opensBlock = false;
    let braceBlock = false;
    const last = tokens[endIdx - 1];
    if (last?.kind === "colon") {
      opensBlock = true;
      endIdx--;
    } else if (last?.kind === "lbrace") {
      opensBlock = true;
      braceBlock = true;
      endIdx--;
    }

    const step: StepSpec = {};
    let idx = 1;
    if (
      idx < endIdx &&
      tokens[idx].kind === "word" &&
      !VALID_STEP_TRANSITION_TYPES.has((tokens[idx] as { value: string }).value) &&
      !VALID_STEP_TIMING_CURVES.has((tokens[idx] as { value: string }).value)
    ) {
      step.id = (tokens[idx] as { value: string }).value;
      idx++;
    }
    if (idx < endIdx && tokens[idx].kind === "string") {
      step.caption = (tokens[idx] as { value: string }).value;
      idx++;
    }

    for (; idx < endIdx; idx++) {
      const t = tokens[idx];
      if (t.kind === "word") {
        if (VALID_STEP_TRANSITION_TYPES.has(t.value)) {
          step.transition = t.value as StepTransitionType;
        } else if (VALID_STEP_TIMING_CURVES.has(t.value)) {
          step.timing = { ...(step.timing || {}), type: t.value as StepTimingCurve };
        } else {
          const ms = parseDurationMs(t.value);
          if (ms !== undefined) {
            step.timing = { ...(step.timing || {}), duration: ms };
          }
        }
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        switch (t.key) {
          case "id":
            if (typeof v === "string") step.id = v;
            break;
          case "title":
            if (typeof v === "string") step.title = v;
            break;
          case "chapter":
            if (typeof v === "string") step.chapter = v;
            break;
          case "caption":
            if (typeof v === "string") step.caption = v;
            break;
          case "transition":
            if (typeof v === "string" && VALID_STEP_TRANSITION_TYPES.has(v)) {
              step.transition = v as StepTransitionType;
            }
            break;
          case "curve":
            if (typeof v === "string" && VALID_STEP_TIMING_CURVES.has(v)) {
              step.timing = { ...(step.timing || {}), type: v as StepTimingCurve };
            }
            break;
          case "transitionDuration": {
            const ms =
              typeof v === "number"
                ? v
                : typeof v === "string"
                ? parseDurationMs(v)
                : undefined;
            if (ms !== undefined) {
              step.timing = { ...(step.timing || {}), duration: ms };
            }
            break;
          }
          case "duration": {
            const ms =
              typeof v === "number"
                ? v
                : typeof v === "string"
                ? parseDurationMs(v)
                : undefined;
            if (ms !== undefined) step.duration = ms;
            break;
          }
          case "when":
            if (typeof v === "string") step.when = v;
            break;
        }
      }
    }

    return { step, opensBlock, braceBlock };
  }

  private processStepBodyLine(
    step: StepSpec,
    tokens: DslToken[],
    rawTrimmed: string,
    indent: number
  ): void {
    const head = tokens[0];

    // 1. Direct collection method call `<target>.<op>(...)` or `op <target>.<op>(...)`
    let callTok: { kind: "call"; callee: string; argsRaw: string } | null = null;
    if (head.kind === "call" && head.callee.includes(".")) {
      callTok = head;
    } else if (
      head.kind === "word" &&
      head.value === "op" &&
      tokens[1]?.kind === "call" &&
      tokens[1].callee.includes(".")
    ) {
      callTok = tokens[1];
    }
    if (callTok) {
      const opSpec = this.parseDeltaOpCall(callTok.callee, callTok.argsRaw);
      if (opSpec) {
        if (!step.ops) step.ops = [];
        step.ops.push(opSpec);
        return;
      }
    }

    if (head.kind !== "word") return;
    const kw = head.value;

    if (kw === "caption" && tokens[1]?.kind === "string") {
      step.caption = tokens[1].value;
      return;
    }
    if (kw === "chapter" && tokens[1]?.kind === "string") {
      step.chapter = tokens[1].value;
      return;
    }
    if (kw === "title" && tokens[1]?.kind === "string") {
      step.title = tokens[1].value;
      return;
    }

    if (kw === "focus" || kw === "highlight") {
      const { list, persistence, cleared } = this.parseTargetListClause(tokens.slice(1));
      if (kw === "focus") {
        step.focus = cleared ? null : list;
        if (persistence) step.focusPersistence = persistence;
      } else {
        step.highlight = cleared ? null : list;
        if (persistence) step.highlightPersistence = persistence;
      }
      return;
    }

    if (kw === "remove") {
      const { list } = this.parseTargetListClause(tokens.slice(1));
      if (list.length > 0) {
        if (!step.remove) step.remove = [];
        step.remove.push(...list);
      }
      return;
    }

    if (kw === "travel" || kw === "pulse" || kw === "draw") {
      const eff = this.parseEffectLine(kw, tokens.slice(1));
      if (eff) {
        if (!step.effects) step.effects = [];
        step.effects.push(eff);
      }
      return;
    }

    if (kw === "patch" || kw === "update") {
      const { target, nextIdx } = joinTargetWithPossibleArrows(tokens, 1);
      if (!target) return;
      if (!step.update) step.update = {};
      if (!step.update[target]) step.update[target] = {};

      let endIdx = tokens.length;
      let opensSubBlock = false;
      let braceBlock = false;
      if (tokens[endIdx - 1]?.kind === "colon") {
        opensSubBlock = true;
        endIdx--;
      } else if (tokens[endIdx - 1]?.kind === "lbrace") {
        opensSubBlock = true;
        braceBlock = true;
        endIdx--;
      }

      const patchObj = this.parsePatchInlineProps(tokens.slice(nextIdx, endIdx));
      Object.assign(step.update[target], patchObj);

      if (opensSubBlock) {
        this.stack.push({
          kind: "step_patch",
          indent,
          braceBlock,
          step,
          targetId: target,
        });
      }
      return;
    }

    if (kw === "add") {
      let parent: string | undefined;
      let insertIdx: number | undefined;
      let endIdx = tokens.length;
      let opensSubBlock = false;
      let braceBlock = false;
      if (tokens[endIdx - 1]?.kind === "colon") {
        opensSubBlock = true;
        endIdx--;
      } else if (tokens[endIdx - 1]?.kind === "lbrace") {
        opensSubBlock = true;
        braceBlock = true;
        endIdx--;
      }

      let k = 1;
      while (k < endIdx && tokens[k].kind === "kv") {
        const kv = tokens[k] as Extract<DslToken, { kind: "kv" }>;
        const v = parseValueTokenToJs(kv.valToken);
        if (kv.key === "parent" && typeof v === "string") parent = v;
        else if (kv.key === "index" && typeof v === "number") insertIdx = v;
        k++;
      }

      if (opensSubBlock && k >= endIdx) {
        this.stack.push({
          kind: "step_add",
          indent,
          braceBlock,
          step,
          parent,
          index: insertIdx,
        });
        return;
      }

      // Single-line `add card ...` or `add a -> b ...`
      const subTokens = tokens.slice(k);
      this.appendStepAddTokens(step, subTokens, parent, insertIdx, indent);
      return;
    }

    // Also allow concise `<target>.highlight = [1, 2]` inside step
    if (
      rawTrimmed.includes("=") &&
      tokens.length >= 1 &&
      tokens[0].kind === "kv" &&
      tokens[0].key.includes(".")
    ) {
      const dotPos = tokens[0].key.lastIndexOf(".");
      const target = tokens[0].key.slice(0, dotPos);
      const prop = tokens[0].key.slice(dotPos + 1);
      const realProp = prop === "highlight" ? "highlightLines" : prop;
      if (!step.update) step.update = {};
      if (!step.update[target]) step.update[target] = {};
      step.update[target][realProp] = parseValueTokenToJs(tokens[0].valToken);
    }
  }

  private parseDeltaOpCall(callee: string, argsRaw: string): StepDeltaOpSpec | null {
    const dotIdx = callee.lastIndexOf(".");
    if (dotIdx <= 0) return null;
    const target = callee.slice(0, dotIdx).trim();
    const verb = callee.slice(dotIdx + 1).trim();

    switch (verb) {
      case "pop":
      case "shift":
      case "clear":
        return { op: verb, target };
      case "push":
      case "unshift": {
        const argToks = tokenizeDslLine(argsRaw);
        const item = parseArrayItemTokens(argToks, 0);
        if (item === null) return null;
        return { op: verb, target, item };
      }
      case "removeItem": {
        const key = argsRaw.trim().replace(/^["']|["']$/g, "");
        return key ? { op: "removeItem", target, key } : null;
      }
      case "swap": {
        const parts = splitTopLevelCommas(argsRaw).map((s) =>
          s.replace(/^["']|["']$/g, "").trim()
        );
        return parts.length >= 2
          ? { op: "swap", target, keyA: parts[0], keyB: parts[1] }
          : null;
      }
      case "reset":
      case "resetItems": {
        const patch: Partial<Pick<ArrayItemSpec, "active" | "dimmed" | "tone">> = {};
        if (!argsRaw.trim()) {
          patch.active = false;
        } else {
          for (const t of tokenizeDslLine(argsRaw)) {
            if (t.kind === "kv") {
              const v = parseValueTokenToJs(t.valToken);
              if (t.key === "active" && typeof v === "boolean") patch.active = v;
              else if (t.key === "dimmed" && typeof v === "boolean") patch.dimmed = v;
              else if (
                t.key === "tone" &&
                (v === null || (typeof v === "string" && VALID_SEMANTIC_TONES.has(v)))
              ) {
                patch.tone = (v ?? undefined) as SemanticTone | undefined;
              }
            }
          }
        }
        return { op: "resetItems", target, patch };
      }
      case "ptr":
      case "setPointer": {
        const ptr = parseArrayPointerTokens(tokenizeDslLine(argsRaw), 0);
        return ptr ? { op: "setPointer", target, pointer: ptr } : null;
      }
      case "removePtr":
      case "removePointer": {
        const name = argsRaw.trim().replace(/^["']|["']$/g, "");
        return name ? { op: "removePointer", target, name } : null;
      }
      case "appendRow": {
        const row = parseTableCellsFromBracketRaw(argsRaw);
        return { op: "appendRow", target, row };
      }
      case "removeRow": {
        const trimmed = argsRaw.trim();
        const idx = trimmed ? Number(trimmed) : undefined;
        return {
          op: "removeRow",
          target,
          index: idx !== undefined && Number.isInteger(idx) ? idx : undefined,
        };
      }
      case "appendLine": {
        const tmp: TerminalElementSpec = { type: "terminal", lines: [] };
        this.processTerminalLine(tmp, tokenizeDslLine(argsRaw));
        return tmp.lines[0] !== undefined
          ? { op: "appendLine", target, line: tmp.lines[0] }
          : null;
      }
      case "appendMessage": {
        const tmp: SequenceElementSpec = {
          type: "sequence",
          actors: [],
          messages: [],
        };
        this.processSequenceLine(tmp, tokenizeDslLine(argsRaw));
        return tmp.messages[0]
          ? { op: "appendMessage", target, message: tmp.messages[0] }
          : null;
      }
      default:
        return null;
    }
  }

  private parseTargetListClause(rest: DslToken[]): {
    list: string[];
    persistence?: StepPersistenceMode;
    cleared: boolean;
  } {
    const list: string[] = [];
    let persistence: StepPersistenceMode | undefined;
    let cleared = false;

    let idx = 0;
    while (idx < rest.length) {
      const t = rest[idx];
      if (t.kind === "comma") {
        idx++;
        continue;
      }
      if (t.kind === "kv" && t.key === "persistence") {
        const v = parseValueTokenToJs(t.valToken);
        if (typeof v === "string" && VALID_STEP_PERSISTENCE_MODES.has(v)) {
          persistence = v as StepPersistenceMode;
        }
        idx++;
        continue;
      }
      if (t.kind === "word") {
        if (t.value === "none" || t.value === "null" || t.value === "clear") {
          cleared = true;
          idx++;
          continue;
        }
        if (
          VALID_STEP_PERSISTENCE_MODES.has(t.value) &&
          rest[idx + 1]?.kind !== "arrow"
        ) {
          persistence = t.value as StepPersistenceMode;
          idx++;
          continue;
        }
      }
      if (t.kind === "brackets" && t.open === "[") {
        const arr = parseValueTokenToJs(t);
        if (Array.isArray(arr)) {
          if (arr.length === 0) cleared = true;
          for (const item of arr) list.push(String(item));
        }
        idx++;
        continue;
      }
      const joined = joinTargetWithPossibleArrows(rest, idx);
      if (joined.target) {
        list.push(joined.target);
        idx = joined.nextIdx;
      } else {
        idx++;
      }
    }

    return { list, persistence, cleared };
  }

  private parseEffectLine(
    kind: "travel" | "pulse" | "draw",
    rest: DslToken[]
  ): StepEffectSpec | null {
    const { target, nextIdx } = joinTargetWithPossibleArrows(rest, 0);
    if (!target) return null;

    let label: string | undefined;
    let tone: SemanticTone | undefined;
    let delay: number | undefined;
    let duration: number | undefined;

    for (let i = nextIdx; i < rest.length; i++) {
      const t = rest[i];
      if (t.kind === "string" && label === undefined) {
        label = t.value;
      } else if (t.kind === "word" && VALID_SEMANTIC_TONES.has(t.value)) {
        tone = t.value as SemanticTone;
      } else if (t.kind === "kv") {
        const v = parseValueTokenToJs(t.valToken);
        if (t.key === "tone" && typeof v === "string" && VALID_SEMANTIC_TONES.has(v)) {
          tone = v as SemanticTone;
        } else if (t.key === "label" && typeof v === "string") {
          label = v;
        } else if (t.key === "delay") {
          delay =
            typeof v === "number"
              ? v
              : typeof v === "string"
              ? parseDurationMs(v)
              : undefined;
        } else if (t.key === "duration") {
          duration =
            typeof v === "number"
              ? v
              : typeof v === "string"
              ? parseDurationMs(v)
              : undefined;
        }
      }
    }

    if (kind === "travel") {
      const eff: StepEffectSpec = { travel: target };
      if (label !== undefined || tone !== undefined) eff.token = { label, tone };
      if (delay !== undefined) eff.delay = delay;
      if (duration !== undefined) eff.duration = duration;
      return eff;
    }
    if (kind === "pulse") {
      const eff: StepEffectSpec = { pulse: target };
      if (tone !== undefined) eff.tone = tone;
      if (delay !== undefined) eff.delay = delay;
      if (duration !== undefined) eff.duration = duration;
      return eff;
    }
    const eff: StepEffectSpec = { draw: target };
    if (delay !== undefined) eff.delay = delay;
    if (duration !== undefined) eff.duration = duration;
    return eff;
  }

  private parsePatchInlineProps(tokens: DslToken[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    const ensureStyle = (): SemanticStyleSpec => {
      if (!out.style || typeof out.style !== "object") out.style = {};
      return out.style as SemanticStyleSpec;
    };

    for (const t of tokens) {
      if (t.kind === "decorator") {
        out.place = {
          ...((out.place as PlaceSpec | undefined) || {}),
          ...parseDecoratorToPlace(t.name, t.argsRaw),
        };
        continue;
      }
      if (t.kind === "word") {
        if (t.value === "active") out.active = true;
        else if (t.value === "dimmed") out.dimmed = true;
        else if (t.value === "mono") out.mono = true;
        else if (t.value.includes("/")) {
          applyToneSlashShorthand(t.value, ensureStyle());
        }
        continue;
      }
      if (t.kind !== "kv") continue;
      const v = parseValueTokenToJs(t.valToken);
      switch (t.key) {
        case "tone":
          if (typeof v === "string") {
            if (v.includes("/")) {
              applyToneSlashShorthand(v, ensureStyle());
            } else {
              // For edges & sub-anchors `tone` is top-level; for elements we also set `tone` or `style.tone`
              out.tone = v;
            }
          } else if (v === null) {
            out.tone = null;
          }
          break;
        case "variant":
          if (typeof v === "string" && VALID_SURFACE_VARIANTS.has(v)) {
            ensureStyle().variant = v as SurfaceVariant;
          }
          break;
        case "shadow":
        case "elevation":
          if (typeof v === "string" && VALID_ELEVATION_LEVELS.has(v)) {
            ensureStyle().elevation = v as "none" | "sm" | "md";
          }
          break;
        case "opacity":
          if (typeof v === "number") ensureStyle().opacity = v;
          break;
        case "anim":
        case "animation":
          if (typeof v === "boolean") {
            out.animation = v;
          } else if (typeof v === "string") {
            const [aType, aSpeed] = v.split("/");
            const animObj: ConnectionAnimationSpec = {
              type: aType as ConnectionAnimationSpec["type"],
            };
            if (aSpeed && VALID_ANIMATION_SPEEDS.has(aSpeed)) {
              animObj.speed = aSpeed as ConnectionAnimationSpec["speed"];
            }
            out.animation = animObj;
          } else {
            out.animation = v;
          }
          break;
        case "highlight":
          if (Array.isArray(v)) out.highlightLines = v;
          else out.highlight = v;
          break;
        case "sub":
          out.sublabel = v;
          break;
        default:
          out[t.key] = v;
          break;
      }
    }

    return out;
  }

  private processStepPatchSubLine(
    frame: Extract<DslBlockFrame, { kind: "step_patch" }>,
    tokens: DslToken[]
  ): void {
    if (!frame.step.update) frame.step.update = {};
    if (!frame.step.update[frame.targetId]) {
      frame.step.update[frame.targetId] = {};
    }
    const patch = frame.step.update[frame.targetId];

    if (tokens[0].kind === "word") {
      const kw = tokens[0].value;
      if (kw === "item") {
        const it = parseArrayItemTokens(tokens, 1);
        if (it !== null) {
          if (!Array.isArray(patch.items)) patch.items = [];
          (patch.items as Array<string | ArrayItemSpec>).push(it);
        }
        return;
      }
      if (kw === "ptr" || kw === "pointer") {
        const ptr = parseArrayPointerTokens(tokens, 1);
        if (ptr) {
          if (!Array.isArray(patch.pointers)) patch.pointers = [];
          (patch.pointers as ArrayPointerSpec[]).push(ptr);
        }
        return;
      }
      if (kw === "row" && tokens[1]?.kind === "brackets") {
        if (!Array.isArray(patch.rows)) patch.rows = [];
        (patch.rows as TableCellInput[][]).push(
          parseTableCellsFromBracketRaw(tokens[1].raw)
        );
        return;
      }
      if (kw === "headers" && tokens[1]?.kind === "brackets") {
        patch.headers = parseTableCellsFromBracketRaw(tokens[1].raw).map((c) =>
          typeof c === "string" ? c : c.text
        );
        return;
      }
    }

    // Sequence message line inside `patch <seqId>:`
    const tmpSeq: SequenceElementSpec = {
      type: "sequence",
      actors: [],
      messages: [],
    };
    this.processSequenceLine(tmpSeq, tokens);
    if (tmpSeq.messages.length > 0) {
      if (!Array.isArray(patch.messages)) patch.messages = [];
      (patch.messages as SequenceMessageSpec[]).push(...tmpSeq.messages);
      return;
    }

    Object.assign(patch, this.parsePatchInlineProps(tokens));
  }

  private appendStepAddTokens(
    step: StepSpec,
    tokens: DslToken[],
    parent: string | undefined,
    insertIdx: number | undefined,
    indent: number
  ): void {
    if (!step.add) step.add = [];
    const conn = tryParseConnectionTokens(tokens);
    if (conn) {
      step.add.push(conn);
      return;
    }
    const parsedEl = parseElementLine(tokens);
    if (parsedEl) {
      const addItem: StepAddItemSpec = {
        ...parsedEl.element,
        ...(parent !== undefined ? { parent } : {}),
        ...(insertIdx !== undefined ? { index: insertIdx } : {}),
      };
      step.add.push(addItem);
      if (parsedEl.opensBlock) {
        this.pushElementBlockFrame(
          addItem as ElementSpec,
          indent,
          parsedEl.braceBlock
        );
      }
    }
  }

  private processStepAddLine(
    frame: Extract<DslBlockFrame, { kind: "step_add" }>,
    tokens: DslToken[],
    indent: number
  ): void {
    this.appendStepAddTokens(
      frame.step,
      tokens,
      frame.parent,
      frame.index,
      indent
    );
  }
}

/**
 * Parses a complete Millus DSL document into an `IllustrationSpec`.
 */
export function parseMillusDsl(source: string): IllustrationSpec {
  const parser = new StreamingDslParser();
  parser.feed(source);
  return parser.finish().spec;
}

// ============================================================================
// Lossless Millus DSL Serializer / Formatter (`IllustrationSpec -> .mil`)
// ============================================================================

function q(str: string): string {
  return JSON.stringify(str);
}

function formatBaseModifiers(el: BaseElementSpec): string {
  const parts: string[] = [];

  if (el.place) {
    const p = el.place;
    const dir = p.rightOf
      ? (["rightOf", p.rightOf] as const)
      : p.leftOf
      ? (["leftOf", p.leftOf] as const)
      : p.below
      ? (["below", p.below] as const)
      : p.above
      ? (["above", p.above] as const)
      : null;
    if (dir) {
      const args: string[] = [dir[1]];
      if (p.gap !== undefined) args.push(String(p.gap));
      if (p.align !== undefined) args.push(p.align);
      if (p.offset) args.push(`offset=[${p.offset[0]}, ${p.offset[1]}]`);
      parts.push(`@${dir[0]}(${args.join(", ")})`);
    }
  }

  if (el.x !== undefined && el.y !== undefined) {
    parts.push(`at=[${el.x}, ${el.y}]`);
  } else {
    if (el.x !== undefined) parts.push(`x=${el.x}`);
    if (el.y !== undefined) parts.push(`y=${el.y}`);
  }

  if (typeof el.width === "number" && typeof el.height === "number") {
    parts.push(`size=${el.width}x${el.height}`);
  } else {
    if (el.width !== undefined) parts.push(`w=${el.width}`);
    if (el.height !== undefined) parts.push(`h=${el.height}`);
  }

  if (el.padding !== undefined) {
    parts.push(
      Array.isArray(el.padding)
        ? `pad=[${el.padding.join(", ")}]`
        : `pad=${el.padding}`
    );
  }

  if (el.layout) {
    const l = el.layout;
    if (l.type === "grid") {
      parts.push(l.columns ? `layout=grid(${l.columns})` : "layout=grid");
    } else if (l.type === "free") {
      parts.push("layout=free");
    } else {
      parts.push(l.direction === "column" ? "layout=col" : "layout=row");
    }
    if (l.gap !== undefined) parts.push(`gap=${l.gap}`);
    if (l.align !== undefined) parts.push(`align=${l.align}`);
    if (l.justify !== undefined) parts.push(`justify=${l.justify}`);
  }

  if (el.style) {
    const st = el.style;
    if (st.tone && st.variant) {
      parts.push(`tone=${st.tone}/${st.variant}`);
    } else if (st.tone) {
      parts.push(`tone=${st.tone}`);
    } else if (st.variant) {
      parts.push(`variant=${st.variant}`);
    }
    if (st.elevation && st.elevation !== "none") {
      parts.push(`shadow=${st.elevation}`);
    }
    if (st.radius !== undefined) {
      parts.push(`radius=${st.radius}`);
    }
    if (st.opacity !== undefined && st.opacity !== 1) {
      parts.push(`opacity=${st.opacity}`);
    }
    if (st.rough) {
      parts.push("rough");
    }
  }

  if (el.enterAt !== undefined) parts.push(`enter=${el.enterAt}`);
  if (el.exitAt !== undefined) parts.push(`exit=${el.exitAt}`);
  if (el.when) parts.push(`when=${q(el.when)}`);

  return parts.join(" ");
}

function formatTableCellDsl(cell: TableCellInput): string {
  if (typeof cell === "string") return q(cell);
  const attrs: string[] = [];
  if (cell.tone) attrs.push(`tone=${cell.tone}`);
  if (cell.mono) attrs.push("mono");
  return attrs.length > 0 ? `${q(cell.text)}(${attrs.join(", ")})` : q(cell.text);
}

function formatNodeActionDsl(act: NodeActionSpec): string {
  const parts: string[] = [];
  if (act.toggle) parts.push(`toggle(${act.toggle})`);
  if (act.set && Object.keys(act.set).length > 0) {
    const assigns = Object.entries(act.set)
      .map(([k, v]) => `${k}=${typeof v === "string" ? q(v) : String(v)}`)
      .join(", ");
    parts.push(`set(${assigns})`);
  }
  if (act.gotoStep !== undefined) {
    parts.push(
      `goto(${typeof act.gotoStep === "string" ? q(act.gotoStep) : act.gotoStep})`
    );
  }
  if (act.effects) {
    for (const eff of act.effects) {
      if ("travel" in eff) {
        const args = [eff.travel];
        if (eff.token?.label) args.push(q(eff.token.label));
        if (eff.token?.tone) args.push(`tone=${eff.token.tone}`);
        parts.push(`travel(${args.join(", ")})`);
      } else if ("pulse" in eff) {
        const args = [eff.pulse];
        if (eff.tone) args.push(`tone=${eff.tone}`);
        parts.push(`pulse(${args.join(", ")})`);
      } else if ("draw" in eff) {
        parts.push(`draw(${eff.draw})`);
      }
    }
  }
  if (act.emit) parts.push(`emit(${q(act.emit)})`);
  return parts.join(", ");
}

function formatArrayItemDsl(it: string | ArrayItemSpec): string {
  if (typeof it === "string") return `item raw ${q(it)}`;
  const parts = [`item ${it.key} ${q(it.value)}`];
  if (it.label !== undefined) parts.push(`label=${q(it.label)}`);
  if (it.tone) parts.push(`tone=${it.tone}`);
  if (it.active) parts.push("active");
  if (it.dimmed) parts.push("dimmed");
  if (it.activeWhen) parts.push(`activeWhen=${q(it.activeWhen)}`);
  if (it.dimmedWhen) parts.push(`dimmedWhen=${q(it.dimmedWhen)}`);
  return parts.join(" ");
}

function formatArrayPointerDsl(p: ArrayPointerSpec): string {
  const atStr = typeof p.at === "number" ? String(p.at) : IDENT_RE.test(p.at) ? p.at : q(p.at);
  const parts = [`ptr ${p.name} -> ${atStr}`];
  if (p.side) parts.push(p.side);
  if (p.tone) parts.push(`tone=${p.tone}`);
  return parts.join(" ");
}

function serializeElementDsl(el: ElementSpec, indent = 0): string {
  const pad = " ".repeat(indent);
  const idPart = el.id ? ` ${el.id}` : "";
  const mods = formatBaseModifiers(el);
  const modPart = mods ? ` ${mods}` : "";
  const clickLine = el.onClick
    ? `\n${pad}  on click: ${formatNodeActionDsl(el.onClick)}`
    : "";

  switch (el.type) {
    case "rect":
    case "diamond":
    case "circle":
    case "ellipse":
    case "cylinder":
    case "queue": {
      const lbl = el.label !== undefined ? ` ${q(el.label)}` : "";
      const sub = el.sublabel !== undefined ? ` sub=${q(el.sublabel)}` : "";
      const ic = el.icon ? ` icon=${el.icon}` : "";
      if (clickLine) {
        return `${pad}${el.type}${idPart}${lbl}${sub}${ic}${modPart}:${clickLine}`;
      }
      return `${pad}${el.type}${idPart}${lbl}${sub}${ic}${modPart}`;
    }

    case "polygon": {
      const lbl = el.label !== undefined ? ` ${q(el.label)}` : "";
      const sides = el.sides !== undefined ? ` sides=${el.sides}` : "";
      const pts = el.points
        ? ` points=[${el.points.map((p) => `[${p[0]}, ${p[1]}]`).join(", ")}]`
        : "";
      return `${pad}polygon${idPart}${lbl}${sides}${pts}${modPart}${
        clickLine ? `:${clickLine}` : ""
      }`;
    }

    case "path": {
      const cl = el.closed ? " closed" : "";
      return `${pad}path${idPart} ${q(el.d)}${cl}${modPart}`;
    }

    case "text": {
      const ex: string[] = [];
      if (el.fontSize !== undefined) ex.push(`fontSize=${el.fontSize}`);
      if (el.fontWeight) ex.push(`weight=${el.fontWeight}`);
      if (el.align) ex.push(`align=${el.align}`);
      if (el.maxWidth !== undefined) ex.push(`maxW=${el.maxWidth}`);
      if (el.mono) ex.push("mono");
      const exStr = ex.length ? ` ${ex.join(" ")}` : "";
      return `${pad}text${idPart} ${q(el.text)}${exStr}${modPart}`;
    }

    case "icon": {
      const lbl = el.label !== undefined ? ` ${q(el.label)}` : "";
      const sz = el.size !== undefined ? ` iconSize=${el.size}` : "";
      return `${pad}icon${idPart} ${el.name}${lbl}${sz}${modPart}`;
    }

    case "badge": {
      const ic = el.icon ? ` icon=${el.icon}` : "";
      return `${pad}badge${idPart} ${q(el.text)}${ic}${modPart}${
        clickLine ? `:${clickLine}` : ""
      }`;
    }

    case "callout": {
      const tgt = el.target ? ` -> ${el.target}` : "";
      const sd = el.side ? ` side=${el.side}` : "";
      return `${pad}callout${idPart} ${q(el.text)}${tgt}${sd}${modPart}`;
    }

    case "group":
    case "window": {
      const ttl = el.title !== undefined ? ` ${q(el.title)}` : "";
      const sub = el.subtitle !== undefined ? ` sub=${q(el.subtitle)}` : "";
      const url = el.url !== undefined ? ` url=${q(el.url)}` : "";
      const ic = el.icon ? ` icon=${el.icon}` : "";
      const childrenLines = el.children
        .map((c) => serializeElementDsl(c, indent + 2))
        .join("\n");
      const body = [clickLine.trimStart(), childrenLines]
        .filter(Boolean)
        .map((s) => (s.startsWith(" ") ? s : `${pad}  ${s}`))
        .join("\n");
      return `${pad}${el.type}${idPart}${ttl}${sub}${url}${ic}${modPart}:${
        body ? `\n${body}` : ""
      }`;
    }

    case "card": {
      const sub = el.subtitle !== undefined ? ` sub=${q(el.subtitle)}` : "";
      const ic = el.icon ? ` icon=${el.icon}` : "";
      const bdg = el.badge !== undefined ? ` badge=${q(el.badge)}` : "";
      const hasChildren = Array.isArray(el.children) && el.children.length > 0;
      const bodyInline =
        el.body !== undefined && !el.body.includes("\n") && !hasChildren && !clickLine
          ? ` body=${q(el.body)}`
          : "";
      if (!hasChildren && !clickLine && (el.body === undefined || bodyInline)) {
        return `${pad}card${idPart} ${q(el.title)}${sub}${ic}${bdg}${bodyInline}${modPart}`;
      }
      const lines: string[] = [];
      if (el.body !== undefined) lines.push(`${pad}  body ${q(el.body)}`);
      if (el.onClick) lines.push(`${pad}  on click: ${formatNodeActionDsl(el.onClick)}`);
      if (el.children) {
        for (const c of el.children) {
          lines.push(serializeElementDsl(c, indent + 2));
        }
      }
      return `${pad}card${idPart} ${q(el.title)}${sub}${ic}${bdg}${modPart}:\n${lines.join("\n")}`;
    }

    case "code-block": {
      const ttl = el.title !== undefined ? ` ${q(el.title)}` : "";
      const lg = el.lang ? ` lang=${el.lang}` : "";
      const hl =
        el.highlightLines && el.highlightLines.length > 0
          ? ` highlight=[${el.highlightLines.join(", ")}]`
          : "";
      let fence = "~~~";
      while (el.code.includes(fence)) fence += "~";
      const codeLines = el.code
        .split("\n")
        .map((l) => `${pad}  ${l}`)
        .join("\n");
      return `${pad}code${idPart}${ttl}${lg}${hl}${modPart}:${clickLine}\n${pad}  ${fence}\n${codeLines}\n${pad}  ${fence}`;
    }

    case "terminal": {
      const ttl = el.title !== undefined ? ` ${q(el.title)}` : "";
      const lines = el.lines.map((ln) => {
        if (typeof ln === "string") return `${pad}  ${q(ln)}`;
        const p: string[] = [];
        if (ln.cmd !== undefined && !ln.output && !ln.prompt) {
          p.push(`$ ${q(ln.cmd)}`);
        } else if (ln.output !== undefined && !ln.cmd && !ln.prompt) {
          p.push(`> ${q(ln.output)}`);
        } else {
          p.push("line");
          if (ln.prompt !== undefined) p.push(`prompt=${q(ln.prompt)}`);
          if (ln.cmd !== undefined) p.push(`cmd=${q(ln.cmd)}`);
          if (ln.output !== undefined) p.push(`output=${q(ln.output)}`);
        }
        if (ln.tone) p.push(`tone=${ln.tone}`);
        return `${pad}  ${p.join(" ")}`;
      });
      return `${pad}terminal${idPart}${ttl}${modPart}:${clickLine}${
        lines.length ? `\n${lines.join("\n")}` : ""
      }`;
    }

    case "table": {
      const ttl = el.title !== undefined ? ` ${q(el.title)}` : "";
      const lines: string[] = [];
      if (el.headers && el.headers.length > 0) {
        lines.push(`${pad}  headers [${el.headers.map(q).join(", ")}]`);
      }
      for (const row of el.rows) {
        lines.push(`${pad}  row [${row.map(formatTableCellDsl).join(", ")}]`);
      }
      return `${pad}table${idPart}${ttl}${modPart}:${clickLine}${
        lines.length ? `\n${lines.join("\n")}` : ""
      }`;
    }

    case "bitfield": {
      const ttl = el.title !== undefined ? ` ${q(el.title)}` : "";
      const tb = el.totalBits !== undefined ? ` bits=${el.totalBits}` : "";
      const lines = el.fields.map((f) => {
        const b = typeof f.bits === "number" ? String(f.bits) : q(f.bits);
        const val = f.value !== undefined ? ` value=${q(f.value)}` : "";
        const tn = f.tone ? ` tone=${f.tone}` : "";
        return `${pad}  field ${q(f.name)} ${b}${val}${tn}`;
      });
      return `${pad}bitfield${idPart}${ttl}${tb}${modPart}:${clickLine}${
        lines.length ? `\n${lines.join("\n")}` : ""
      }`;
    }

    case "sequence": {
      const ttl = el.title !== undefined ? ` ${q(el.title)}` : "";
      const lines: string[] = [];
      for (const a of el.actors) {
        const sub = a.sublabel !== undefined ? ` sub=${q(a.sublabel)}` : "";
        const tn = a.tone ? ` tone=${a.tone}` : "";
        lines.push(`${pad}  actor ${a.id} ${q(a.label)}${sub}${tn}`);
      }
      for (const m of el.messages) {
        const arrow =
          m.type === "reply" ? "-->" : m.type === "async" ? "->>" : "->";
        const tn = m.tone ? ` tone=${m.tone}` : "";
        const nt = m.note !== undefined ? ` note=${q(m.note)}` : "";
        lines.push(`${pad}  ${m.from} ${arrow} ${m.to}: ${q(m.label)}${tn}${nt}`);
      }
      return `${pad}sequence${idPart}${ttl}${modPart}:${clickLine}${
        lines.length ? `\n${lines.join("\n")}` : ""
      }`;
    }

    case "array": {
      const ttl = el.title !== undefined ? ` ${q(el.title)}` : "";
      const ori = el.orientation ? ` ${el.orientation}` : "";
      const idxFlag =
        el.showIndex !== undefined ? ` index=${String(el.showIndex)}` : "";
      const emp = el.emptyText !== undefined ? ` empty=${q(el.emptyText)}` : "";
      const lines: string[] = [];
      for (const it of el.items) {
        lines.push(`${pad}  ${formatArrayItemDsl(it)}`);
      }
      if (el.pointers) {
        for (const p of el.pointers) {
          lines.push(`${pad}  ${formatArrayPointerDsl(p)}`);
        }
      }
      if (lines.length === 0 && !clickLine) {
        return `${pad}array${idPart}${ttl}${ori}${idxFlag}${emp}${modPart}`;
      }
      return `${pad}array${idPart}${ttl}${ori}${idxFlag}${emp}${modPart}:${clickLine}${
        lines.length ? `\n${lines.join("\n")}` : ""
      }`;
    }
  }
}

function serializeConnectionDsl(conn: ConnectionSpec, indent = 0): string {
  const pad = " ".repeat(indent);
  const idPrefix = conn.id ? `${conn.id}: ` : "";
  let arrow = "->";
  if (conn.startMarker === "arrow" && conn.endMarker === "arrow") arrow = "<->";
  else if (conn.startMarker === "none" && conn.endMarker === "none") arrow = "--";
  else if (conn.startMarker === "dot" && (conn.endMarker === undefined || conn.endMarker === "arrow")) {
    arrow = "o->";
  }

  const lbl = conn.label !== undefined ? `: ${q(conn.label)}` : "";
  const ex: string[] = [];
  if (conn.routing) ex.push(conn.routing);
  if (conn.strokeStyle) ex.push(conn.strokeStyle);
  if (conn.strokeWidth) ex.push(conn.strokeWidth);
  if (conn.tone) ex.push(`tone=${conn.tone}`);

  if (
    conn.startMarker &&
    !(arrow === "<->" && conn.startMarker === "arrow") &&
    !(arrow === "--" && conn.startMarker === "none") &&
    !(arrow === "o->" && conn.startMarker === "dot")
  ) {
    ex.push(`start=${conn.startMarker}`);
  }
  if (
    conn.endMarker &&
    !(arrow === "->" && conn.endMarker === "arrow") &&
    !(arrow === "<->" && conn.endMarker === "arrow") &&
    !(arrow === "--" && conn.endMarker === "none") &&
    !(arrow === "o->" && conn.endMarker === "arrow")
  ) {
    ex.push(`end=${conn.endMarker}`);
  }

  if (conn.animation) {
    if (conn.animation === true) {
      ex.push("anim=flow");
    } else if (typeof conn.animation === "object" && conn.animation.type) {
      ex.push(
        conn.animation.speed && conn.animation.speed !== "normal"
          ? `anim=${conn.animation.type}/${conn.animation.speed}`
          : `anim=${conn.animation.type}`
      );
    }
  }
  if (conn.labelPosition !== undefined) ex.push(`labelPos=${conn.labelPosition}`);
  if (conn.labelSide) ex.push(`labelSide=${conn.labelSide}`);
  if (conn.labelOffset) {
    ex.push(`labelOffset=[${conn.labelOffset[0]}, ${conn.labelOffset[1]}]`);
  }
  if (conn.curveOffset !== undefined) ex.push(`curve=${conn.curveOffset}`);
  if (conn.cornerRadius !== undefined) ex.push(`cornerRadius=${conn.cornerRadius}`);
  if (conn.stub !== undefined) ex.push(`stub=${conn.stub}`);
  if (conn.enterAt !== undefined) ex.push(`enter=${conn.enterAt}`);
  if (conn.exitAt !== undefined) ex.push(`exit=${conn.exitAt}`);
  if (conn.when) ex.push(`when=${q(conn.when)}`);

  const exStr = ex.length ? ` ${ex.join(" ")}` : "";
  return `${pad}${idPrefix}${conn.from} ${arrow} ${conn.to}${lbl}${exStr}`;
}

function serializeControlDsl(ctrl: ControlSpec): string {
  if (ctrl.type === "tabs" || ctrl.type === "select") {
    const opts = ctrl.options
      .map((o) =>
        typeof o === "string"
          ? q(o)
          : o.label === o.value
          ? q(o.value)
          : `${q(o.label)}: ${q(o.value)}`
      )
      .join(", ");
    const ex: string[] = [];
    if (ctrl.label) ex.push(`label=${q(ctrl.label)}`);
    if (ctrl.default !== undefined) ex.push(`default=${q(ctrl.default)}`);
    return `control ${ctrl.id} = ${ctrl.type}(${opts})${
      ex.length ? ` ${ex.join(" ")}` : ""
    }`;
  }
  if (ctrl.type === "slider") {
    const args =
      ctrl.default !== undefined
        ? `${ctrl.min}..${ctrl.max}, ${ctrl.default}`
        : `${ctrl.min}..${ctrl.max}`;
    const ex: string[] = [];
    if (ctrl.step !== undefined) ex.push(`step=${ctrl.step}`);
    if (ctrl.label) ex.push(`label=${q(ctrl.label)}`);
    if (ctrl.unit) ex.push(`unit=${q(ctrl.unit)}`);
    return `control ${ctrl.id} = slider(${args})${
      ex.length ? ` ${ex.join(" ")}` : ""
    }`;
  }
  if (ctrl.type === "toggle") {
    const lbl = ctrl.label ? ` label=${q(ctrl.label)}` : "";
    return `control ${ctrl.id} = toggle(${Boolean(ctrl.default)})${lbl}`;
  }
  const actCtrl = ctrl as ActionControlSpec;
  const tn = actCtrl.tone ? ` tone=${actCtrl.tone}` : "";
  const actStr = formatNodeActionDsl(actCtrl);
  return `control ${actCtrl.id} = action(${q(actCtrl.label || actCtrl.id)})${tn}${
    actStr ? ` -> ${actStr}` : ""
  }`;
}

function serializeDeltaOpDsl(op: StepDeltaOpSpec, pad: string): string {
  switch (op.op) {
    case "pop":
    case "shift":
    case "clear":
      return `${pad}${op.target}.${op.op}()`;
    case "push":
    case "unshift": {
      const itStr = formatArrayItemDsl(op.item).replace(/^item\s+/, "");
      return `${pad}${op.target}.${op.op}(${itStr})`;
    }
    case "removeItem":
      return `${pad}${op.target}.removeItem(${q(op.key)})`;
    case "swap":
      return `${pad}${op.target}.swap(${q(op.keyA)}, ${q(op.keyB)})`;
    case "resetItems": {
      const p: string[] = [];
      if (op.patch.active !== undefined) p.push(`active=${op.patch.active}`);
      if (op.patch.dimmed !== undefined) p.push(`dimmed=${op.patch.dimmed}`);
      if (op.patch.tone !== undefined) p.push(`tone=${op.patch.tone}`);
      return `${pad}${op.target}.reset(${p.join(", ")})`;
    }
    case "setPointer": {
      const ptrStr = formatArrayPointerDsl(op.pointer).replace(/^ptr\s+/, "");
      return `${pad}${op.target}.ptr(${ptrStr})`;
    }
    case "removePointer":
      return `${pad}${op.target}.removePtr(${q(op.name)})`;
    case "appendRow":
      return `${pad}${op.target}.appendRow([${op.row.map(formatTableCellDsl).join(", ")}])`;
    case "removeRow":
      return `${pad}${op.target}.removeRow(${op.index !== undefined ? op.index : ""})`;
    case "appendLine": {
      if (typeof op.line === "string") {
        return `${pad}${op.target}.appendLine(${q(op.line)})`;
      }
      const p: string[] = [];
      if (op.line.prompt) p.push(`prompt=${q(op.line.prompt)}`);
      if (op.line.cmd) p.push(`cmd=${q(op.line.cmd)}`);
      if (op.line.output) p.push(`output=${q(op.line.output)}`);
      if (op.line.tone) p.push(`tone=${op.line.tone}`);
      return `${pad}${op.target}.appendLine(${p.join(" ")})`;
    }
    case "appendMessage": {
      const m = op.message;
      const arrow =
        m.type === "reply" ? "-->" : m.type === "async" ? "->>" : "->";
      const tn = m.tone ? ` tone=${m.tone}` : "";
      const nt = m.note ? ` note=${q(m.note)}` : "";
      return `${pad}${op.target}.appendMessage(${m.from} ${arrow} ${m.to}: ${q(m.label)}${tn}${nt})`;
    }
  }
}

function serializeStepDsl(st: StepSpec): string {
  const head: string[] = ["step"];
  if (st.id) head.push(st.id);
  if (st.caption !== undefined) head.push(q(st.caption));
  if (st.title !== undefined) head.push(`title=${q(st.title)}`);
  if (st.chapter !== undefined) head.push(`chapter=${q(st.chapter)}`);
  if (st.transition) head.push(st.transition);
  if (st.timing?.type) head.push(st.timing.type);
  if (st.timing?.duration !== undefined) head.push(`${st.timing.duration}ms`);
  if (st.duration !== undefined) head.push(`duration=${st.duration}ms`);
  if (st.when) head.push(`when=${q(st.when)}`);

  const body: string[] = [];
  const pad = "  ";

  if (st.focus !== undefined) {
    if (st.focus === null || st.focus.length === 0) {
      body.push(`${pad}focus none`);
    } else {
      const p = st.focusPersistence ? ` ${st.focusPersistence}` : "";
      body.push(`${pad}focus ${st.focus.join(", ")}${p}`);
    }
  }
  if (st.highlight !== undefined) {
    if (st.highlight === null || st.highlight.length === 0) {
      body.push(`${pad}highlight none`);
    } else {
      const p = st.highlightPersistence ? ` ${st.highlightPersistence}` : "";
      body.push(`${pad}highlight ${st.highlight.join(", ")}${p}`);
    }
  }

  if (st.remove && st.remove.length > 0) {
    body.push(`${pad}remove ${st.remove.join(", ")}`);
  }

  if (st.add && st.add.length > 0) {
    body.push(`${pad}add:`);
    for (const item of st.add) {
      if ("from" in item && "to" in item && !("type" in item)) {
        body.push(serializeConnectionDsl(item, 4));
      } else {
        body.push(serializeElementDsl(item as ElementSpec, 4));
      }
    }
  }

  if (st.ops && st.ops.length > 0) {
    for (const op of st.ops) {
      body.push(serializeDeltaOpDsl(op, pad));
    }
  }

  if (st.update) {
    for (const [target, patch] of Object.entries(st.update)) {
      if (!patch || typeof patch !== "object") continue;
      const inlineParts: string[] = [];
      const subLines: string[] = [];

      for (const [pk, pv] of Object.entries(patch)) {
        if (pv === undefined) continue;
        if (pk === "items" && Array.isArray(pv)) {
          for (const it of pv as Array<string | ArrayItemSpec>) {
            subLines.push(`    ${formatArrayItemDsl(it)}`);
          }
          continue;
        }
        if (pk === "pointers" && Array.isArray(pv)) {
          for (const ptr of pv as ArrayPointerSpec[]) {
            subLines.push(`    ${formatArrayPointerDsl(ptr)}`);
          }
          continue;
        }
        if (pk === "rows" && Array.isArray(pv)) {
          for (const row of pv as TableCellInput[][]) {
            subLines.push(`    row [${row.map(formatTableCellDsl).join(", ")}]`);
          }
          continue;
        }
        if (pk === "messages" && Array.isArray(pv)) {
          for (const m of pv as SequenceMessageSpec[]) {
            const arrow =
              m.type === "reply" ? "-->" : m.type === "async" ? "->>" : "->";
            const tn = m.tone ? ` tone=${m.tone}` : "";
            const nt = m.note ? ` note=${q(m.note)}` : "";
            subLines.push(`    ${m.from} ${arrow} ${m.to}: ${q(m.label)}${tn}${nt}`);
          }
          continue;
        }
        if (pk === "style" && pv && typeof pv === "object") {
          const stObj = pv as SemanticStyleSpec;
          if (stObj.tone && stObj.variant) {
            inlineParts.push(`tone=${stObj.tone}/${stObj.variant}`);
          } else if (stObj.tone) {
            inlineParts.push(`tone=${stObj.tone}/soft`);
          } else if (stObj.variant) {
            inlineParts.push(`variant=${stObj.variant}`);
          }
          if (stObj.elevation) inlineParts.push(`shadow=${stObj.elevation}`);
          if (stObj.opacity !== undefined) inlineParts.push(`opacity=${stObj.opacity}`);
          continue;
        }
        if (pk === "animation" && pv && typeof pv === "object") {
          const anim = pv as ConnectionAnimationSpec;
          if (anim.type) {
            inlineParts.push(
              anim.speed && anim.speed !== "normal"
                ? `anim=${anim.type}/${anim.speed}`
                : `anim=${anim.type}`
            );
          }
          continue;
        }
        if (typeof pv === "string") {
          inlineParts.push(`${pk}=${q(pv)}`);
        } else if (typeof pv === "number" || typeof pv === "boolean" || pv === null) {
          inlineParts.push(`${pk}=${String(pv)}`);
        } else if (Array.isArray(pv)) {
          inlineParts.push(
            `${pk}=[${pv.map((x) => (typeof x === "string" ? q(x) : String(x))).join(", ")}]`
          );
        }
      }

      const inlineStr = inlineParts.length ? ` ${inlineParts.join(" ")}` : "";
      if (subLines.length > 0) {
        body.push(`${pad}patch ${target}${inlineStr}:\n${subLines.join("\n")}`);
      } else if (inlineParts.length > 0) {
        body.push(`${pad}patch ${target}${inlineStr}`);
      }
    }
  }

  if (st.effects) {
    for (const eff of st.effects) {
      if ("travel" in eff) {
        const p = [`travel ${eff.travel}`];
        if (eff.token?.label) p.push(q(eff.token.label));
        if (eff.token?.tone) p.push(`tone=${eff.token.tone}`);
        if (eff.delay !== undefined) p.push(`delay=${eff.delay}ms`);
        if (eff.duration !== undefined) p.push(`duration=${eff.duration}ms`);
        body.push(`${pad}${p.join(" ")}`);
      } else if ("pulse" in eff) {
        const p = [`pulse ${eff.pulse}`];
        if (eff.tone) p.push(`tone=${eff.tone}`);
        if (eff.delay !== undefined) p.push(`delay=${eff.delay}ms`);
        if (eff.duration !== undefined) p.push(`duration=${eff.duration}ms`);
        body.push(`${pad}${p.join(" ")}`);
      } else if ("draw" in eff) {
        const p = [`draw ${eff.draw}`];
        if (eff.delay !== undefined) p.push(`delay=${eff.delay}ms`);
        if (eff.duration !== undefined) p.push(`duration=${eff.duration}ms`);
        body.push(`${pad}${p.join(" ")}`);
      }
    }
  }

  if (body.length === 0) {
    return head.join(" ");
  }
  return `${head.join(" ")}:\n${body.join("\n")}`;
}

/**
 * Formats an `IllustrationSpec` into clean, idiomatic Millus DSL (`.mil`).
 */
export function serializeSpecToDsl(spec: IllustrationSpec): string {
  const sections: string[] = [];
  const headers: string[] = [];

  if (spec.title) headers.push(`title ${q(spec.title)}`);
  if (spec.canvas) {
    const c = spec.canvas;
    const cp: string[] = ["canvas"];
    if (c.background) cp.push(c.background);
    if (typeof c.width === "number" && typeof c.height === "number") {
      cp.push(`size=${c.width}x${c.height}`);
    } else {
      if (c.width !== undefined && c.width !== "auto") cp.push(`w=${c.width}`);
      if (c.height !== undefined && c.height !== "auto") cp.push(`h=${c.height}`);
    }
    if (c.padding !== undefined) {
      cp.push(
        Array.isArray(c.padding)
          ? `pad=[${c.padding.join(", ")}]`
          : `pad=${c.padding}`
      );
    }
    if (c.align) cp.push(`align=${c.align}`);
    if (c.layout) {
      if (c.layout.type === "grid") {
        cp.push(
          c.layout.columns ? `layout=grid(${c.layout.columns})` : "layout=grid"
        );
      } else if (c.layout.type === "free") {
        cp.push("layout=free");
      } else {
        cp.push(c.layout.direction === "column" ? "layout=col" : "layout=row");
      }
      if (c.layout.gap !== undefined) cp.push(`gap=${c.layout.gap}`);
      if (c.layout.justify) cp.push(`justify=${c.layout.justify}`);
    }
    if (cp.length > 1) headers.push(cp.join(" "));
  }

  if (spec.style) {
    const sp: string[] = ["style"];
    if (spec.style.preset) sp.push(spec.style.preset);
    if (spec.style.roughness !== undefined) sp.push(`roughness=${spec.style.roughness}`);
    if (spec.style.fontFamily) sp.push(`font=${spec.style.fontFamily}`);
    if (sp.length > 1) headers.push(sp.join(" "));
  }

  if (spec.playback) {
    const pb = spec.playback;
    const pp: string[] = ["playback"];
    if (pb.transition) pp.push(pb.transition);
    if (pb.transitionDuration !== undefined) pp.push(`${pb.transitionDuration}ms`);
    if (pb.stepDuration !== undefined) pp.push(`stepDuration=${pb.stepDuration}ms`);
    if (pb.focusPersistence) pp.push(`focus=${pb.focusPersistence}`);
    if (pb.highlightPersistence) pp.push(`highlight=${pb.highlightPersistence}`);
    if (pb.poster !== undefined) pp.push(`poster=${pb.poster}`);
    if (pb.autoplay !== undefined) pp.push(`autoplay=${String(pb.autoplay)}`);
    if (pb.loop) pp.push("loop");
    if (pp.length > 1) headers.push(pp.join(" "));
  }

  if (headers.length > 0) sections.push(headers.join("\n"));

  if (spec.controls && spec.controls.length > 0) {
    sections.push(spec.controls.map(serializeControlDsl).join("\n"));
  }

  if (spec.elements && spec.elements.length > 0) {
    sections.push(
      spec.elements.map((el) => serializeElementDsl(el, 0)).join("\n\n")
    );
  }

  if (spec.connections && spec.connections.length > 0) {
    sections.push(
      spec.connections.map((c) => serializeConnectionDsl(c, 0)).join("\n")
    );
  }

  if (spec.steps && spec.steps.length > 0) {
    sections.push(spec.steps.map(serializeStepDsl).join("\n\n"));
  }

  return sections.join("\n\n") + "\n";
}

export * from "./expr.ts";
