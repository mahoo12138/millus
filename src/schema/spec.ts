/**
 * millus - Schema & SceneGraph Type Definitions
 */

import { isMillusDslText, parseMillusDsl } from "../dsl/index.ts";

export type SemanticTone =
  | "neutral"
  | "primary"
  | "secondary"
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "info";

export type SurfaceVariant =
  | "soft"
  | "filled"
  | "outlined"
  | "dashed"
  | "ghost";

export type PresetStyle = "clean" | "sketch" | "blueprint";
export type ResponsiveMode = "scale" | "reflow";
export type CanvasAlign = "center" | "top" | "top-left";
export type StepTransitionType = "morph" | "fade" | "cut";
export type StepTimingCurve = "spring" | "ease" | "linear";
export type StepPersistenceMode = "step" | "persist";
export type ArrayOrientation = "horizontal" | "vertical";
export type StateValue = string | number | boolean;
export type StateRecord = Record<string, StateValue>;

export interface ControlOptionSpec {
  value: string;
  label: string;
}

export interface TabsControlSpec {
  id: string;
  type: "tabs" | "select";
  label?: string;
  options: Array<string | ControlOptionSpec>;
  default?: string;
}

export interface SliderControlSpec {
  id: string;
  type: "slider";
  label?: string;
  min: number;
  max: number;
  step?: number;
  default?: number;
  unit?: string;
}

export interface ToggleControlSpec {
  id: string;
  type: "toggle";
  label?: string;
  default?: boolean;
}

export interface ActionControlSpec {
  id: string;
  type: "action";
  label: string;
  tone?: SemanticTone;
  set?: Record<string, StateValue>;
  toggle?: string;
  gotoStep?: number | string;
  effects?: StepEffectSpec[];
  emit?: string;
}

export type ControlSpec =
  | TabsControlSpec
  | SliderControlSpec
  | ToggleControlSpec
  | ActionControlSpec;

export interface NodeActionSpec {
  set?: Record<string, StateValue>;
  toggle?: string;
  gotoStep?: number | string;
  effects?: StepEffectSpec[];
  emit?: string;
}

export interface SemanticStyleSpec {
  tone?: SemanticTone;
  variant?: SurfaceVariant;
  elevation?: "none" | "sm" | "md";
  radius?: "none" | "sm" | "md" | "lg" | "full" | number;
  opacity?: number;
  rough?: boolean;
}

export interface PlaceSpec {
  rightOf?: string;
  leftOf?: string;
  below?: string;
  above?: string;
  gap?: number;
  align?: "start" | "center" | "end";
  offset?: [number, number];
}

export interface LayoutConfig {
  type: "flex" | "grid" | "free";
  direction?: "row" | "column";
  gap?: number;
  columns?: number;
  align?: "start" | "center" | "end" | "stretch";
  justify?: "start" | "center" | "end" | "space-between";
}

export interface BaseElementSpec {
  id?: string;
  width?: number | "auto";
  height?: number | "auto";
  padding?: number | [number, number] | [number, number, number, number];
  x?: number;
  y?: number;
  place?: PlaceSpec;
  layout?: LayoutConfig;
  style?: SemanticStyleSpec;
  /** 0-based step index when this element enters layout (default 0) */
  enterAt?: number;
  /** 0-based step index when this element exits layout (half-open [enterAt, exitAt)) */
  exitAt?: number;
  /** Safe boolean expression evaluated against reactive control state */
  when?: string;
  /** Interactive action triggered when the user clicks this node on the canvas */
  onClick?: NodeActionSpec;
}

export interface RectElementSpec extends BaseElementSpec {
  type: "rect" | "diamond" | "circle" | "ellipse" | "cylinder" | "queue";
  label?: string;
  sublabel?: string;
  icon?: string;
}

export interface PolygonElementSpec extends BaseElementSpec {
  type: "polygon";
  points?: [number, number][];
  sides?: number;
  label?: string;
}

export interface PathElementSpec extends BaseElementSpec {
  type: "path";
  d: string;
  closed?: boolean;
}

export interface TextElementSpec extends BaseElementSpec {
  type: "text";
  text: string;
  maxWidth?: number;
  align?: "left" | "center" | "right";
  fontSize?: "xs" | "sm" | "md" | "lg" | "xl" | number;
  fontWeight?: "normal" | "medium" | "bold";
  mono?: boolean;
}

export interface IconElementSpec extends BaseElementSpec {
  type: "icon";
  name: string;
  size?: number;
  label?: string;
}

export interface GroupElementSpec extends BaseElementSpec {
  type: "group" | "window";
  title?: string;
  subtitle?: string;
  url?: string;
  icon?: string;
  children: ElementSpec[];
}

export interface CardElementSpec extends BaseElementSpec {
  type: "card";
  title: string;
  subtitle?: string;
  icon?: string;
  badge?: string;
  body?: string;
  children?: ElementSpec[];
}

export interface CodeBlockElementSpec extends BaseElementSpec {
  type: "code-block";
  title?: string;
  lang?: string;
  code: string;
  highlightLines?: number[];
}

export interface TerminalLineSpec {
  prompt?: string;
  cmd?: string;
  output?: string;
  tone?: SemanticTone;
}

export interface TerminalElementSpec extends BaseElementSpec {
  type: "terminal";
  title?: string;
  lines: Array<string | TerminalLineSpec>;
}

export type TableCellInput =
  | string
  | {
      text: string;
      tone?: SemanticTone;
      mono?: boolean;
    };

export interface TableElementSpec extends BaseElementSpec {
  type: "table";
  title?: string;
  headers?: string[];
  rows: TableCellInput[][];
}

export interface BadgeElementSpec extends BaseElementSpec {
  type: "badge";
  text: string;
  icon?: string;
}

export interface CalloutElementSpec extends BaseElementSpec {
  type: "callout";
  text: string;
  target?: string;
  side?: "top" | "bottom" | "left" | "right";
}

export interface BitfieldSegmentSpec {
  name: string;
  bits: number | string;
  value?: string;
  tone?: SemanticTone;
}

export interface BitfieldElementSpec extends BaseElementSpec {
  type: "bitfield";
  title?: string;
  totalBits?: number;
  fields: BitfieldSegmentSpec[];
}

export interface SequenceActorSpec {
  id: string;
  label: string;
  sublabel?: string;
  tone?: SemanticTone;
}

export interface SequenceMessageSpec {
  from: string;
  to: string;
  label: string;
  type?: "sync" | "async" | "reply";
  tone?: SemanticTone;
  note?: string;
}

export interface SequenceElementSpec extends BaseElementSpec {
  type: "sequence";
  title?: string;
  actors: SequenceActorSpec[];
  messages: SequenceMessageSpec[];
}

export interface ArrayItemSpec {
  key: string;
  value: string;
  label?: string;
  tone?: SemanticTone;
  active?: boolean;
  dimmed?: boolean;
  activeWhen?: string;
  dimmedWhen?: string;
}

export interface ArrayPointerSpec {
  name: string;
  at: string | number;
  side?: "top" | "bottom" | "left" | "right";
  tone?: SemanticTone;
}

export interface ArrayElementSpec extends BaseElementSpec {
  type: "array";
  title?: string;
  orientation?: ArrayOrientation;
  items: Array<string | ArrayItemSpec>;
  pointers?: ArrayPointerSpec[];
  showIndex?: boolean;
  emptyText?: string;
}

export type ElementSpec =
  | RectElementSpec
  | PolygonElementSpec
  | PathElementSpec
  | TextElementSpec
  | IconElementSpec
  | GroupElementSpec
  | CardElementSpec
  | CodeBlockElementSpec
  | TerminalElementSpec
  | TableElementSpec
  | BadgeElementSpec
  | CalloutElementSpec
  | BitfieldElementSpec
  | SequenceElementSpec
  | ArrayElementSpec;

export interface ConnectionAnimationSpec {
  type?: "none" | "flow" | "pulse" | "bidirectional";
  speed?: "slow" | "normal" | "fast";
}

export interface ConnectionSpec {
  id?: string;
  from: string;
  to: string;
  label?: string;
  labelPosition?: number | "start" | "center" | "end";
  labelOffset?: [number, number];
  labelSide?: "center" | "top" | "bottom" | "left" | "right";
  routing?: "orthogonal" | "curved" | "straight";
  curveOffset?: number;
  cornerRadius?: number;
  stub?: number;
  startMarker?: "none" | "arrow" | "dot" | "diamond";
  endMarker?: "none" | "arrow" | "dot" | "diamond";
  tone?: SemanticTone;
  strokeStyle?: "solid" | "dashed" | "dotted";
  strokeWidth?: "thin" | "normal" | "thick";
  animation?: ConnectionAnimationSpec | boolean;
  /** 0-based step index when this connection enters layout (default 0) */
  enterAt?: number;
  /** 0-based step index when this connection exits layout (half-open [enterAt, exitAt)) */
  exitAt?: number;
  /** Safe boolean expression evaluated against reactive control state */
  when?: string;
}

export interface StepTimingSpec {
  type?: StepTimingCurve;
  duration?: number;
}

export interface PlaybackSpec {
  transition?: StepTransitionType;
  transitionDuration?: number;
  focusPersistence?: StepPersistenceMode;
  highlightPersistence?: StepPersistenceMode;
  poster?: "last" | "first" | number;
  autoplay?: boolean | "inview";
  stepDuration?: number;
  loop?: boolean;
}

export interface StepTravelEffectSpec {
  travel: string;
  token?: {
    label?: string;
    tone?: SemanticTone;
  };
  delay?: number;
  duration?: number;
}

export interface StepPulseEffectSpec {
  pulse: string;
  tone?: SemanticTone;
  delay?: number;
  duration?: number;
}

export interface StepDrawEffectSpec {
  draw: string;
  delay?: number;
  duration?: number;
}

export type StepEffectSpec =
  | StepTravelEffectSpec
  | StepPulseEffectSpec
  | StepDrawEffectSpec;

export type StepAddElementSpec = ElementSpec & {
  parent?: string;
  index?: number;
};

export type StepAddItemSpec = StepAddElementSpec | ConnectionSpec;

export type StepDeltaOpSpec =
  | {
      op: "push" | "unshift";
      target: string;
      item: string | ArrayItemSpec;
    }
  | {
      op: "pop" | "shift" | "clear";
      target: string;
    }
  | {
      op: "removeItem";
      target: string;
      key: string;
    }
  | {
      op: "swap";
      target: string;
      keyA: string;
      keyB: string;
    }
  | {
      op: "resetItems";
      target: string;
      patch: Partial<Pick<ArrayItemSpec, "active" | "dimmed" | "tone">>;
    }
  | {
      op: "setPointer";
      target: string;
      pointer: ArrayPointerSpec;
    }
  | {
      op: "removePointer";
      target: string;
      name: string;
    }
  | {
      op: "appendRow";
      target: string;
      row: TableCellInput[];
    }
  | {
      op: "removeRow";
      target: string;
      index?: number;
    }
  | {
      op: "appendLine";
      target: string;
      line: string | TerminalLineSpec;
    }
  | {
      op: "appendMessage";
      target: string;
      message: SequenceMessageSpec;
    };

export interface StepSpec {
  id?: string;
  title?: string;
  chapter?: string;
  caption?: string;
  duration?: number;
  transition?: StepTransitionType;
  timing?: StepTimingSpec;
  when?: string;
  update?: Record<string, Record<string, unknown>>;
  ops?: StepDeltaOpSpec[];
  add?: StepAddItemSpec[];
  remove?: string[];
  focus?: string[] | null;
  focusPersistence?: StepPersistenceMode;
  highlight?: string[] | null;
  highlightPersistence?: StepPersistenceMode;
  effects?: StepEffectSpec[];
}

export interface IllustrationSpec {
  version?: "1.0" | "2.0";
  title?: string;
  canvas?: {
    width?: number | "auto";
    height?: number | "auto";
    padding?: number | [number, number, number, number];
    background?: "transparent" | "surface" | "dots" | "grid";
    layout?: LayoutConfig;
    align?: CanvasAlign;
  };
  style?: {
    preset?: PresetStyle;
    roughness?: number;
    fontFamily?: "sans" | "mono";
  };
  playback?: PlaybackSpec;
  controls?: ControlSpec[];
  elements: ElementSpec[];
  connections?: ConnectionSpec[];
  steps?: StepSpec[];
}

// ============================================================================
// Scene Graph & Runtime Types
// ============================================================================

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  ownerNodeId?: string;
  parentGroupId?: string;
  shape?: SceneNode["shape"];
}

export interface TonePalette {
  main: string;
  softBg: string;
  softBorder: string;
  filledText: string;
}

export interface ResolvedThemeTokens {
  mode: "light" | "dark";
  colors: {
    bg: string;
    surface: string;
    surfaceElevated: string;
    codeBg: string;
    codeText: string;
    text: string;
    textMuted: string;
    border: string;
    gridDot: string;
    tones: Record<SemanticTone, TonePalette>;
  };
  typography: {
    fontSans: string;
    fontMono: string;
    baseFontSize: number;
  };
  geometry: {
    baseRadius: number;
    preset: PresetStyle;
    roughness: number;
  };
}

export interface ResolvedNodeStyle {
  tone: SemanticTone;
  variant: SurfaceVariant;
  fill: string;
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
  textColor: string;
  mutedTextColor: string;
  radius: number;
  elevation: "none" | "sm" | "md";
  opacity: number;
  rough: boolean;
}

export interface SubAnchorRenderItem {
  anchorId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  highlight?: boolean;
  tone?: SemanticTone;
}

export interface SyntaxTokenSpan {
  text: string;
  color?: string;
  fontWeight?: string | number;
}

export interface PrimitiveDecoration {
  kind:
    | "rect"
    | "circle"
    | "line"
    | "path"
    | "text"
    | "icon"
    | "badge"
    | "code-line"
    | "table-cell"
    | "group";
  x: number;
  y: number;
  width?: number;
  height?: number;
  rx?: number;
  r?: number;
  x2?: number;
  y2?: number;
  d?: string;
  markerStart?: string;
  markerEnd?: string;
  text?: string;
  tokens?: SyntaxTokenSpan[];
  iconName?: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  textColor?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: string | number;
  textAnchor?: "start" | "middle" | "end";
  anchorId?: string;
  morphId?: string;
  children?: PrimitiveDecoration[];
  opacity?: number;
}

export interface SceneNode {
  id: string;
  type: ElementSpec["type"];
  x: number;
  y: number;
  width: number;
  height: number;
  style: ResolvedNodeStyle;
  shape:
    | "rect"
    | "circle"
    | "ellipse"
    | "diamond"
    | "cylinder"
    | "queue"
    | "polygon"
    | "path"
    | "none";
  polygonPoints?: [number, number][];
  pathD?: string;
  calloutTail?: {
    targetId: string;
    side: "top" | "bottom" | "left" | "right";
  };
  decorations: PrimitiveDecoration[];
  subAnchors: SubAnchorRenderItem[];
  children: SceneNode[];
  clickable?: boolean;
}

export interface SceneEdge {
  id: string;
  from: string;
  to: string;
  fromOwnerId: string;
  toOwnerId: string;
  pathD: string;
  points: [number, number][];
  label?: string;
  labelBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  tone: SemanticTone;
  stroke: string;
  strokeWidth: number;
  strokeDasharray?: string;
  startMarker: "none" | "arrow" | "dot" | "diamond";
  endMarker: "none" | "arrow" | "dot" | "diamond";
  animation: {
    type: "none" | "flow" | "pulse" | "bidirectional";
    durationSec: number;
  };
}

export interface FocusAdjacencyEntry {
  nodeIds: Set<string>;
  anchorIds: Set<string>;
  edgeIds: Set<string>;
}

export interface StepSceneMeta {
  index: number;
  total: number;
  id: string;
  title?: string;
  chapter?: string;
  caption?: string;
  durationMs: number;
  transition: StepTransitionType;
  timing: {
    type: StepTimingCurve;
    durationMs: number;
  };
  focus: string[];
  highlight: string[];
  effects: StepEffectSpec[];
}

export interface SceneGraph {
  title?: string;
  width: number;
  height: number;
  viewBox: [number, number, number, number];
  background: "transparent" | "surface" | "dots" | "grid";
  preset: PresetStyle;
  theme: ResolvedThemeTokens;
  anchorRegistry: Record<string, BoundingBox>;
  nodes: SceneNode[];
  edges: SceneEdge[];
  adjacency: Record<string, FocusAdjacencyEntry>;
  step?: StepSceneMeta;
}

// ============================================================================
// Shared Enum Constants & Sanitization Helpers (Single Source of Truth)
// ============================================================================

export const ELEMENT_TYPES = [
  "rect",
  "diamond",
  "circle",
  "ellipse",
  "cylinder",
  "queue",
  "polygon",
  "path",
  "text",
  "icon",
  "group",
  "window",
  "card",
  "code-block",
  "terminal",
  "table",
  "badge",
  "callout",
  "bitfield",
  "sequence",
  "array",
] as const;

export const VALID_ELEMENT_TYPES: ReadonlySet<string> = new Set<string>(
  ELEMENT_TYPES
);

export const SEMANTIC_TONES: readonly SemanticTone[] = [
  "neutral",
  "primary",
  "secondary",
  "accent",
  "success",
  "warning",
  "danger",
  "info",
] as const;

export const VALID_SEMANTIC_TONES: ReadonlySet<string> = new Set<string>(
  SEMANTIC_TONES
);

export const SURFACE_VARIANTS: readonly SurfaceVariant[] = [
  "soft",
  "filled",
  "outlined",
  "dashed",
  "ghost",
] as const;

export const VALID_SURFACE_VARIANTS: ReadonlySet<string> = new Set<string>(
  SURFACE_VARIANTS
);

export const PRESET_STYLES: readonly PresetStyle[] = [
  "clean",
  "sketch",
  "blueprint",
] as const;

export const VALID_PRESET_STYLES: ReadonlySet<string> = new Set<string>(
  PRESET_STYLES
);

export const ELEVATION_LEVELS = ["none", "sm", "md"] as const;
export const VALID_ELEVATION_LEVELS: ReadonlySet<string> = new Set<string>(
  ELEVATION_LEVELS
);

export const ROUTING_MODES = ["orthogonal", "curved", "straight"] as const;
export const VALID_ROUTING_MODES: ReadonlySet<string> = new Set<string>(
  ROUTING_MODES
);

export const STROKE_STYLES = ["solid", "dashed", "dotted"] as const;
export const VALID_STROKE_STYLES: ReadonlySet<string> = new Set<string>(
  STROKE_STYLES
);

export const STROKE_WIDTHS = ["thin", "normal", "thick"] as const;
export const VALID_STROKE_WIDTHS: ReadonlySet<string> = new Set<string>(
  STROKE_WIDTHS
);

export const MARKER_TYPES = ["none", "arrow", "dot", "diamond"] as const;
export const VALID_MARKER_TYPES: ReadonlySet<string> = new Set<string>(
  MARKER_TYPES
);

export const CANVAS_BACKGROUNDS = [
  "transparent",
  "surface",
  "dots",
  "grid",
] as const;
export const VALID_CANVAS_BACKGROUNDS: ReadonlySet<string> = new Set<string>(
  CANVAS_BACKGROUNDS
);

export const CALLOUT_SIDES = ["top", "bottom", "left", "right"] as const;
export const VALID_CALLOUT_SIDES: ReadonlySet<string> = new Set<string>(
  CALLOUT_SIDES
);

export const LABEL_SIDES = [
  "center",
  "top",
  "bottom",
  "left",
  "right",
] as const;
export const VALID_LABEL_SIDES: ReadonlySet<string> = new Set<string>(
  LABEL_SIDES
);

export const ANIMATION_TYPES = [
  "none",
  "flow",
  "pulse",
  "bidirectional",
] as const;
export const VALID_ANIMATION_TYPES: ReadonlySet<string> = new Set<string>(
  ANIMATION_TYPES
);

export const ANIMATION_SPEEDS = ["slow", "normal", "fast"] as const;
export const VALID_ANIMATION_SPEEDS: ReadonlySet<string> = new Set<string>(
  ANIMATION_SPEEDS
);

export const SEQUENCE_MESSAGE_TYPES = ["sync", "async", "reply"] as const;
export const VALID_SEQUENCE_MESSAGE_TYPES: ReadonlySet<string> =
  new Set<string>(SEQUENCE_MESSAGE_TYPES);

export const CANVAS_ALIGNS: readonly CanvasAlign[] = [
  "center",
  "top",
  "top-left",
] as const;
export const VALID_CANVAS_ALIGNS: ReadonlySet<string> = new Set<string>(
  CANVAS_ALIGNS
);

export const STEP_TRANSITION_TYPES: readonly StepTransitionType[] = [
  "morph",
  "fade",
  "cut",
] as const;
export const VALID_STEP_TRANSITION_TYPES: ReadonlySet<string> = new Set<string>(
  STEP_TRANSITION_TYPES
);

export const STEP_TIMING_CURVES: readonly StepTimingCurve[] = [
  "spring",
  "ease",
  "linear",
] as const;
export const VALID_STEP_TIMING_CURVES: ReadonlySet<string> = new Set<string>(
  STEP_TIMING_CURVES
);

export const STEP_PERSISTENCE_MODES: readonly StepPersistenceMode[] = [
  "step",
  "persist",
] as const;
export const VALID_STEP_PERSISTENCE_MODES: ReadonlySet<string> =
  new Set<string>(STEP_PERSISTENCE_MODES);

export const ARRAY_ORIENTATIONS: readonly ArrayOrientation[] = [
  "horizontal",
  "vertical",
] as const;
export const VALID_ARRAY_ORIENTATIONS: ReadonlySet<string> = new Set<string>(
  ARRAY_ORIENTATIONS
);

export const CONTROL_TYPES = [
  "tabs",
  "select",
  "slider",
  "toggle",
  "action",
] as const;
export const VALID_CONTROL_TYPES: ReadonlySet<string> = new Set<string>(
  CONTROL_TYPES
);

export const MAX_ILLUSTRATION_STEPS = 128;

export const ELEMENT_ID_PATTERN = /^[A-Za-z_][\w-]*$/;

/**
 * Extracts the anchor base (node id or sub-anchor like `code1.line_2`) from a connection endpoint,
 * stripping any `@port` / `@port:ratio` suffix.
 */
export function extractConnectionAnchorBase(endpoint: string): string {
  return String(endpoint || "").split("@")[0].trim();
}

/**
 * Assigns deterministic, reorder- & insertion-stable IDs to connections.
 * Explicit `conn.id` values are preserved; omitted IDs are derived from endpoints
 * as `<fromAnchor>-><toAnchor>` (appending `#2`, `#3`, ... for parallel edges).
 */
export function resolveConnectionIds(
  connections: readonly ConnectionSpec[] | undefined
): string[] {
  if (!connections || connections.length === 0) return [];
  const used = new Set<string>();
  for (const conn of connections) {
    if (typeof conn.id === "string" && conn.id.trim()) {
      used.add(conn.id.trim());
    }
  }

  const pairCounts = new Map<string, number>();
  return connections.map((conn) => {
    if (typeof conn.id === "string" && conn.id.trim()) {
      return conn.id.trim();
    }
    const base = `${extractConnectionAnchorBase(conn.from)}->${extractConnectionAnchorBase(conn.to)}`;
    let count = (pairCounts.get(base) || 0) + 1;
    let candidate = count === 1 ? base : `${base}#${count}`;
    while (used.has(candidate)) {
      count++;
      candidate = `${base}#${count}`;
    }
    pairCounts.set(base, count);
    used.add(candidate);
    return candidate;
  });
}

/**
 * Checks whether an IllustrationSpec defines step-by-step playback
 * (either via `steps[]` or via `enterAt` / `exitAt` on any element or connection).
 */
export function hasStepsSpec(spec: IllustrationSpec | null | undefined): boolean {
  if (!spec) return false;
  if (Array.isArray(spec.steps) && spec.steps.length > 0) return true;
  const checkEls = (els: ElementSpec[] | undefined): boolean => {
    if (!els) return false;
    for (const el of els) {
      if (el.enterAt !== undefined || el.exitAt !== undefined) return true;
      if ("children" in el && Array.isArray(el.children) && checkEls(el.children)) {
        return true;
      }
    }
    return false;
  };
  if (checkEls(spec.elements)) return true;
  if (spec.connections) {
    for (const conn of spec.connections) {
      if (conn.enterAt !== undefined || conn.exitAt !== undefined) return true;
    }
  }
  return false;
}

const SVG_PATH_D_WHITELIST = /^[MmLlHhVvCcSsQqTtAaZz0-9\s.,+\-eE]+$/;

/**
 * Safely coerces an unknown value to a finite number, rejecting NaN, Infinity,
 * non-numeric strings, booleans, null, and objects.
 */
export function coerceFiniteNumber(val: unknown): number | undefined {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : undefined;
  }
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/**
 * Validates SVG path `d` attribute against a strict character whitelist
 * (SVG path command letters, digits, whitespace, and `.,+-eE`).
 * Returns empty string if any disallowed character is present.
 */
export function sanitizeSvgPathD(d: unknown): string {
  if (typeof d !== "string") return "";
  const trimmed = d.trim();
  if (!trimmed) return "";
  return SVG_PATH_D_WHITELIST.test(trimmed) ? trimmed : "";
}

// ============================================================================
// Zero-Dependency Loose JSON & YAML Spec Parser + Semantic Validator
// ============================================================================

type LooseJsonToken =
  | { kind: "string"; value: string }
  | { kind: "ident"; value: string }
  | { kind: "punct"; value: "{" | "}" | "[" | "]" | ":" | "," }
  | { kind: "ws"; value: string }
  | { kind: "other"; value: string };

/**
 * Normalizes loose LLM-generated JSON (strips // and /* comments, single quotes,
 * unquoted object keys, and trailing commas) into strict JSON without ever mutating
 * content inside string literals.
 */
export function normalizeLooseJson(raw: string): string {
  const tokens: LooseJsonToken[] = [];
  let i = 0;
  const n = raw.length;

  while (i < n) {
    const ch = raw[i];
    const next = raw[i + 1];

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      const start = i;
      i++;
      while (
        i < n &&
        (raw[i] === " " ||
          raw[i] === "\t" ||
          raw[i] === "\n" ||
          raw[i] === "\r")
      ) {
        i++;
      }
      tokens.push({ kind: "ws", value: raw.slice(start, i) });
      continue;
    }

    // Line comments //
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && raw[i] !== "\n") i++;
      continue;
    }

    // Block comments /* ... */
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(raw[i] === "*" && raw[i + 1] === "/")) i++;
      i = Math.min(n, i + 2);
      continue;
    }

    // Double-quoted string literal
    if (ch === '"') {
      let str = '"';
      i++;
      while (i < n) {
        const c = raw[i];
        if (c === "\\" && i + 1 < n) {
          str += c + raw[i + 1];
          i += 2;
          continue;
        }
        if (c === '"') {
          str += '"';
          i++;
          break;
        }
        if (c === "\n") {
          str += "\\n";
          i++;
          continue;
        }
        if (c === "\r") {
          i++;
          continue;
        }
        if (c === "\t") {
          str += "\\t";
          i++;
          continue;
        }
        str += c;
        i++;
      }
      tokens.push({ kind: "string", value: str });
      continue;
    }

    // Single-quoted string literal -> normalized double-quoted JSON string
    if (ch === "'") {
      let str = '"';
      i++;
      while (i < n) {
        const c = raw[i];
        if (c === "\\" && i + 1 < n) {
          const esc = raw[i + 1];
          if (esc === "'") {
            str += "'";
          } else {
            str += "\\" + esc;
          }
          i += 2;
          continue;
        }
        if (c === "'") {
          str += '"';
          i++;
          break;
        }
        if (c === '"') {
          str += '\\"';
          i++;
          continue;
        }
        if (c === "\n") {
          str += "\\n";
          i++;
          continue;
        }
        if (c === "\r") {
          i++;
          continue;
        }
        if (c === "\t") {
          str += "\\t";
          i++;
          continue;
        }
        str += c;
        i++;
      }
      tokens.push({ kind: "string", value: str });
      continue;
    }

    // Structural punctuation
    if (
      ch === "{" ||
      ch === "}" ||
      ch === "[" ||
      ch === "]" ||
      ch === ":" ||
      ch === ","
    ) {
      tokens.push({ kind: "punct", value: ch });
      i++;
      continue;
    }

    // Unquoted identifier (object key or keyword like true/false/null)
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < n && /[A-Za-z0-9_$-]/.test(raw[i])) {
        i++;
      }
      tokens.push({ kind: "ident", value: raw.slice(start, i) });
      continue;
    }

    // Other literal characters (numbers, etc.)
    const start = i;
    i++;
    while (
      i < n &&
      !/[\s{}\[\]:,"'/]/.test(raw[i])
    ) {
      i++;
    }
    tokens.push({ kind: "other", value: raw.slice(start, i) });
  }

  const nextNonWs = (fromIdx: number): LooseJsonToken | undefined => {
    for (let k = fromIdx; k < tokens.length; k++) {
      if (tokens[k].kind !== "ws") return tokens[k];
    }
    return undefined;
  };

  let out = "";
  let prevSig: LooseJsonToken | undefined;
  const containerStack: Array<"{" | "["> = [];

  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    if (tok.kind === "ws") {
      out += tok.value;
      continue;
    }

    if (tok.kind === "punct") {
      if (tok.value === "{" || tok.value === "[") {
        containerStack.push(tok.value);
        out += tok.value;
        prevSig = tok;
        continue;
      }
      if (tok.value === "}" || tok.value === "]") {
        containerStack.pop();
        out += tok.value;
        prevSig = tok;
        continue;
      }
      if (tok.value === ",") {
        const nxt = nextNonWs(idx + 1);
        if (nxt && nxt.kind === "punct" && (nxt.value === "}" || nxt.value === "]")) {
          // Drop trailing comma outside strings
          continue;
        }
        out += ",";
        prevSig = tok;
        continue;
      }
      out += tok.value;
      prevSig = tok;
      continue;
    }

    if (tok.kind === "ident") {
      const inObject =
        containerStack.length === 0 ||
        containerStack[containerStack.length - 1] === "{";
      const afterKeyDelim =
        prevSig?.kind === "punct" &&
        (prevSig.value === "{" || prevSig.value === ",");
      const nxt = nextNonWs(idx + 1);
      const beforeColon = nxt?.kind === "punct" && nxt.value === ":";

      if (inObject && afterKeyDelim && beforeColon) {
        out += `"${tok.value}"`;
      } else {
        out += tok.value;
      }
      prevSig = tok;
      continue;
    }

    out += tok.value;
    prevSig = tok;
  }

  return out;
}

function stripInlineYamlComment(raw: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "\\" && (inSingle || inDouble)) {
      i++;
      continue;
    }
    if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === "#" && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(raw[i - 1])) {
        return raw.slice(0, i).trimEnd();
      }
    }
  }
  return raw.trimEnd();
}

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (!s) return "";
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null" || s === "~") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    return Number(s);
  }
  if (
    (s.startsWith("[") && s.endsWith("]")) ||
    (s.startsWith("{") && s.endsWith("}"))
  ) {
    try {
      return JSON.parse(normalizeLooseJson(s));
    } catch {
      // Fallback to string if not valid flow collection
    }
  }
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    try {
      return JSON.parse(normalizeLooseJson(s));
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

function splitYamlKeyValue(text: string): [string, string] | null {
  let inSingle = false;
  let inDouble = false;
  let bracketDepth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && (inSingle || inDouble)) {
      i++;
      continue;
    }
    if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (!inSingle && !inDouble) {
      if (ch === "[" || ch === "{") bracketDepth++;
      else if (ch === "]" || ch === "}") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (
        ch === ":" &&
        bracketDepth === 0 &&
        (i + 1 === text.length || /\s/.test(text[i + 1]))
      ) {
        const key = text
          .slice(0, i)
          .trim()
          .replace(/^['"]|['"]$/g, "");
        const val = text.slice(i + 1).trim();
        return [key, val];
      }
    }
  }
  return null;
}

interface YamlLine {
  indent: number;
  text: string;
  rawText: string;
}

function parseYamlSubset(raw: string): unknown {
  const rawLines = raw.split(/\r?\n/);
  const lines: YamlLine[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmedStart = line.trimStart();
    if (!trimmedStart || trimmedStart.startsWith("#")) {
      lines.push({ indent: -1, text: "", rawText: line });
      continue;
    }
    const indent = line.length - trimmedStart.length;
    const cleaned = stripInlineYamlComment(trimmedStart);
    lines.push({ indent, text: cleaned, rawText: line });
  }

  const nextNonEmpty = (startIdx: number): number => {
    let idx = startIdx;
    while (idx < lines.length && lines[idx].indent === -1) idx++;
    return idx;
  };

  const parseBlockScalar = (
    startIdx: number,
    parentIndent: number,
    folded: boolean
  ): { value: string; nextIdx: number } => {
    const collected: string[] = [];
    let idx = startIdx;
    let blockIndent = -1;

    while (idx < lines.length) {
      const l = lines[idx];
      if (l.indent === -1) {
        if (blockIndent !== -1) collected.push("");
        idx++;
        continue;
      }
      if (l.indent <= parentIndent) break;
      if (blockIndent === -1) blockIndent = l.indent;
      collected.push(l.rawText.slice(Math.min(l.rawText.length, blockIndent)));
      idx++;
    }

    while (collected.length > 0 && collected[collected.length - 1] === "") {
      collected.pop();
    }
    return {
      value: folded ? collected.join(" ") : collected.join("\n"),
      nextIdx: idx,
    };
  };

  const parseNode = (
    startIdx: number,
    minIndent: number
  ): { value: unknown; nextIdx: number } => {
    const firstIdx = nextNonEmpty(startIdx);
    if (firstIdx >= lines.length || lines[firstIdx].indent < minIndent) {
      return { value: {}, nextIdx: firstIdx };
    }

    const baseIndent = lines[firstIdx].indent;
    const isSeq =
      lines[firstIdx].text === "-" || lines[firstIdx].text.startsWith("- ");

    if (isSeq) {
      const arr: unknown[] = [];
      let idx = firstIdx;

      while (idx < lines.length) {
        idx = nextNonEmpty(idx);
        if (idx >= lines.length || lines[idx].indent < baseIndent) break;
        if (lines[idx].indent > baseIndent) break;
        const l = lines[idx];
        if (!(l.text === "-" || l.text.startsWith("- "))) break;

        const afterDash = l.text.slice(1).trim();
        if (!afterDash) {
          const sub = parseNode(idx + 1, baseIndent + 1);
          arr.push(sub.value);
          idx = sub.nextIdx;
          continue;
        }

        const kv = splitYamlKeyValue(afterDash);
        if (kv) {
          const itemObj: Record<string, unknown> = {};
          const [k, v] = kv;
          const dashOffset = l.text.length - l.text.slice(1).trimStart().length;
          const keyIndent = baseIndent + dashOffset;
          idx++;
          if (v === "|" || v === "|-" || v === ">" || v === ">-") {
            const blk = parseBlockScalar(idx, keyIndent, v.startsWith(">"));
            itemObj[k] = blk.value;
            idx = blk.nextIdx;
          } else if (v === "") {
            const peekIdx = nextNonEmpty(idx);
            if (
              peekIdx < lines.length &&
              lines[peekIdx].indent === keyIndent &&
              (lines[peekIdx].text === "-" ||
                lines[peekIdx].text.startsWith("- "))
            ) {
              const sub = parseNode(peekIdx, keyIndent);
              itemObj[k] = sub.value;
              idx = sub.nextIdx;
            } else {
              const sub = parseNode(idx, keyIndent + 1);
              itemObj[k] = sub.value;
              idx = sub.nextIdx;
            }
          } else {
            itemObj[k] = parseYamlScalar(v);
          }

          // Check if additional properties follow at deeper indentation
          const nextIdx = nextNonEmpty(idx);
          if (nextIdx < lines.length && lines[nextIdx].indent > baseIndent) {
            const rest = parseObjectProps(
              nextIdx,
              lines[nextIdx].indent,
              itemObj
            );
            idx = rest;
          }
          arr.push(itemObj);
        } else {
          arr.push(parseYamlScalar(afterDash));
          idx++;
        }
      }

      return { value: arr, nextIdx: idx };
    }

    const obj: Record<string, unknown> = {};
    const nextIdx = parseObjectProps(firstIdx, baseIndent, obj);
    return { value: obj, nextIdx };
  };

  const parseObjectProps = (
    startIdx: number,
    baseIndent: number,
    target: Record<string, unknown>
  ): number => {
    let idx = startIdx;
    while (idx < lines.length) {
      idx = nextNonEmpty(idx);
      if (idx >= lines.length || lines[idx].indent < baseIndent) break;
      if (lines[idx].indent > baseIndent) break;
      const l = lines[idx];
      if (l.text === "-" || l.text.startsWith("- ")) break;

      const kv = splitYamlKeyValue(l.text);
      if (!kv) {
        idx++;
        continue;
      }

      const [key, val] = kv;
      idx++;
      if (val === "|" || val === "|-" || val === ">" || val === ">-") {
        const blk = parseBlockScalar(idx, baseIndent, val.startsWith(">"));
        target[key] = blk.value;
        idx = blk.nextIdx;
      } else if (val === "") {
        const peekIdx = nextNonEmpty(idx);
        if (
          peekIdx < lines.length &&
          lines[peekIdx].indent === baseIndent &&
          (lines[peekIdx].text === "-" || lines[peekIdx].text.startsWith("- "))
        ) {
          const sub = parseNode(peekIdx, baseIndent);
          target[key] = sub.value;
          idx = sub.nextIdx;
        } else {
          const sub = parseNode(idx, baseIndent + 1);
          target[key] = sub.value;
          idx = sub.nextIdx;
        }
      } else {
        target[key] = parseYamlScalar(val);
      }
    }
    return idx;
  };

  return parseNode(0, 0).value;
}

/**
 * Parses an IllustrationSpec string in Millus DSL (default primary format),
 * or falls back to legacy YAML / JSON IR for backward compatibility.
 */
export function parseIllustrationSpecText(raw: string): unknown {
  let trimmed = (raw || "").trim();
  if (!trimmed) {
    throw new Error("Empty illustration spec.");
  }

  // Strip surrounding outer markdown code fences if present (without stripping inner code-block fences)
  if (trimmed.startsWith("```")) {
    const lines = trimmed.split(/\r?\n/);
    const firstFence = lines[0].trim();
    const fenceTicks = /^`+/.exec(firstFence)?.[0] || "```";
    if (
      lines.length >= 2 &&
      lines[lines.length - 1].trim() === fenceTicks
    ) {
      let innerClosesPrematurely = false;
      for (let i = 1; i < lines.length - 1; i++) {
        if (lines[i].trim() === fenceTicks) {
          innerClosesPrematurely = true;
          break;
        }
      }
      if (!innerClosesPrematurely) {
        trimmed = lines.slice(1, -1).join("\n").trim();
      }
    }
  }

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return JSON.parse(normalizeLooseJson(trimmed));
    }
  }

  if (isMillusDslText(trimmed)) {
    return parseMillusDsl(trimmed);
  }

  return parseYamlSubset(trimmed);
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function suggestClosestId(
  target: string,
  candidates: Iterable<string>
): string | undefined {
  let best: string | undefined;
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = editDistance(target, c);
    if (d < bestDist && d <= Math.max(3, Math.ceil(target.length * 0.5))) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

/**
 * Runtime semantic validator with descriptive errors, enum warnings, & fuzzy ID suggestions for LLM self-repair
 */
export function validateIllustrationSpec(input: unknown): {
  valid: boolean;
  errors: string[];
  warnings: string[];
  spec?: IllustrationSpec;
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  let parsedInput = input;

  if (typeof input === "string") {
    try {
      parsedInput = parseIllustrationSpecText(input);
    } catch (err) {
      return {
        valid: false,
        errors: [`Failed to parse spec text: ${(err as Error).message}`],
        warnings,
      };
    }
  }

  if (!parsedInput || typeof parsedInput !== "object" || Array.isArray(parsedInput)) {
    return {
      valid: false,
      errors: ["Root spec must be a JSON/YAML object."],
      warnings,
    };
  }

  const checkEnum = (
    val: unknown,
    validSet: ReadonlySet<string>,
    fieldPath: string
  ): void => {
    if (val === undefined) return;
    if (typeof val !== "string" || !validSet.has(val)) {
      const suggestion = suggestClosestId(String(val), validSet);
      const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
      warnings.push(
        `${fieldPath} has unknown value "${String(val)}". Valid values: ${Array.from(validSet).join(", ")}.${hint}`
      );
    }
  };

  const obj = parsedInput as Record<string, unknown>;
  const knownNodeIds = new Set<string>();
  const allKnownNodeIds = new Set<string>();
  const allKnownEdgeIds = new Set<string>();
  const calloutTargets: Array<{ path: string; target: string }> = [];

  const checkStepIndex = (val: unknown, fieldPath: string): number | undefined => {
    if (val === undefined) return undefined;
    if (typeof val !== "number" || !Number.isInteger(val) || val < 0) {
      errors.push(`${fieldPath} must be a non-negative integer.`);
      return undefined;
    }
    return val;
  };

  if (obj.canvas && typeof obj.canvas === "object") {
    const canvas = obj.canvas as Record<string, unknown>;
    checkEnum(canvas.background, VALID_CANVAS_BACKGROUNDS, "canvas.background");
    checkEnum(canvas.align, VALID_CANVAS_ALIGNS, "canvas.align");
  }
  if (obj.style && typeof obj.style === "object") {
    const style = obj.style as Record<string, unknown>;
    checkEnum(style.preset, VALID_PRESET_STYLES, "style.preset");
  }
  if (obj.playback !== undefined) {
    if (!obj.playback || typeof obj.playback !== "object" || Array.isArray(obj.playback)) {
      errors.push("'playback' must be an object when provided.");
    } else {
      const pb = obj.playback as Record<string, unknown>;
      checkEnum(pb.transition, VALID_STEP_TRANSITION_TYPES, "playback.transition");
      checkEnum(
        pb.focusPersistence,
        VALID_STEP_PERSISTENCE_MODES,
        "playback.focusPersistence"
      );
      checkEnum(
        pb.highlightPersistence,
        VALID_STEP_PERSISTENCE_MODES,
        "playback.highlightPersistence"
      );
      if (
        pb.transitionDuration !== undefined &&
        (typeof pb.transitionDuration !== "number" ||
          !Number.isFinite(pb.transitionDuration) ||
          pb.transitionDuration < 0)
      ) {
        warnings.push("playback.transitionDuration should be a non-negative number.");
      }
      if (
        pb.stepDuration !== undefined &&
        (typeof pb.stepDuration !== "number" ||
          !Number.isFinite(pb.stepDuration) ||
          pb.stepDuration < 0)
      ) {
        warnings.push("playback.stepDuration should be a non-negative number.");
      }
      if (
        pb.poster !== undefined &&
        pb.poster !== "last" &&
        pb.poster !== "first" &&
        !(typeof pb.poster === "number" && Number.isInteger(pb.poster) && pb.poster >= 0)
      ) {
        warnings.push(
          'playback.poster should be "last", "first", or a non-negative step index.'
        );
      }
    }
  }

  if (obj.controls !== undefined) {
    if (!Array.isArray(obj.controls)) {
      errors.push("'controls' must be an array when provided.");
    } else {
      const seenCtrlIds = new Set<string>();
      obj.controls.forEach((rawCtrl, cIdx) => {
        const cp = `controls[${cIdx}]`;
        if (!rawCtrl || typeof rawCtrl !== "object" || Array.isArray(rawCtrl)) {
          errors.push(`${cp} must be an object.`);
          return;
        }
        const ctrl = rawCtrl as Record<string, unknown>;
        if (typeof ctrl.id !== "string" || !ELEMENT_ID_PATTERN.test(ctrl.id.trim())) {
          errors.push(
            `${cp}.id must be a valid identifier matching /^[A-Za-z_][\\w-]*$/.`
          );
        } else {
          const cid = ctrl.id.trim();
          if (seenCtrlIds.has(cid)) {
            errors.push(`${cp} has duplicate control id "${cid}".`);
          }
          seenCtrlIds.add(cid);
        }
        if (typeof ctrl.type !== "string" || !VALID_CONTROL_TYPES.has(ctrl.type)) {
          errors.push(
            `${cp}.type must be one of: ${Array.from(VALID_CONTROL_TYPES).join(", ")}.`
          );
          return;
        }
        if (ctrl.type === "tabs" || ctrl.type === "select") {
          if (!Array.isArray(ctrl.options) || ctrl.options.length === 0) {
            errors.push(`${cp}.options must be a non-empty array.`);
          }
        } else if (ctrl.type === "slider") {
          if (typeof ctrl.min !== "number" || !Number.isFinite(ctrl.min)) {
            errors.push(`${cp}.min must be a finite number.`);
          }
          if (typeof ctrl.max !== "number" || !Number.isFinite(ctrl.max)) {
            errors.push(`${cp}.max must be a finite number.`);
          }
          if (
            typeof ctrl.min === "number" &&
            typeof ctrl.max === "number" &&
            ctrl.max < ctrl.min
          ) {
            errors.push(`${cp}.max (${ctrl.max}) must be >= min (${ctrl.min}).`);
          }
        } else if (ctrl.type === "action") {
          if (typeof ctrl.label !== "string" || !ctrl.label.trim()) {
            errors.push(`${cp}.label must be a non-empty string for action controls.`);
          }
          checkEnum(ctrl.tone, VALID_SEMANTIC_TONES, `${cp}.tone`);
        }
      });
    }
  }

  const collectElementIdsOnly = (elements: unknown[], targetSet: Set<string>): void => {
    for (const el of elements) {
      if (!el || typeof el !== "object" || Array.isArray(el)) continue;
      const typed = el as Record<string, unknown>;
      if (typeof typed.id === "string" && typed.id.trim()) {
        targetSet.add(typed.id.trim());
      }
      if (Array.isArray(typed.children)) {
        collectElementIdsOnly(typed.children, targetSet);
      }
    }
  };

  const validateElementTree = (
    elements: unknown[],
    pathPrefix: string,
    opts: { allowKnownDupes?: boolean; externalSiblingIds?: ReadonlySet<string> } = {}
  ): void => {
    const siblingIds = new Set<string>(opts.externalSiblingIds || []);
    const localIds = new Set<string>();

    elements.forEach((el, idx) => {
      const itemPath = `${pathPrefix}[${idx}]`;
      if (!el || typeof el !== "object" || Array.isArray(el)) {
        errors.push(`${itemPath} must be an object.`);
        return;
      }
      const typed = el as Record<string, unknown>;
      if (typeof typed.type !== "string") {
        errors.push(`${itemPath} is missing a 'type' property.`);
        return;
      }
      if (!VALID_ELEMENT_TYPES.has(typed.type)) {
        const suggestion = suggestClosestId(typed.type, VALID_ELEMENT_TYPES);
        const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
        errors.push(
          `${itemPath} has unknown type "${typed.type}". Valid types: ${Array.from(VALID_ELEMENT_TYPES).join(", ")}.${hint}`
        );
      }

      const enterAt = checkStepIndex(typed.enterAt, `${itemPath}.enterAt`);
      const exitAt = checkStepIndex(typed.exitAt, `${itemPath}.exitAt`);
      if (enterAt !== undefined && exitAt !== undefined && exitAt <= enterAt) {
        warnings.push(
          `${itemPath} has exitAt (${exitAt}) <= enterAt (${enterAt}) and will never be visible.`
        );
      }

      if (typed.id !== undefined) {
        if (typeof typed.id !== "string" || !typed.id.trim()) {
          errors.push(`${itemPath}.id must be a non-empty string.`);
        } else {
          const id = typed.id.trim();
          if (!ELEMENT_ID_PATTERN.test(id)) {
            errors.push(
              `${itemPath} has invalid element id "${id}". IDs must match /^[A-Za-z_][\\w-]*$/ (no ".", "@", or spaces).`
            );
          } else {
            const isConditional =
              typeof typed.when === "string" && typed.when.trim().length > 0;
            if (
              !isConditional &&
              (localIds.has(id) || (!opts.allowKnownDupes && knownNodeIds.has(id)))
            ) {
              errors.push(`${itemPath} has duplicate element id "${id}".`);
            }
            if (!isConditional) {
              localIds.add(id);
              knownNodeIds.add(id);
            }
            allKnownNodeIds.add(id);
            siblingIds.add(id);
          }
        }
      }

      if (typed.style && typeof typed.style === "object") {
        const st = typed.style as Record<string, unknown>;
        checkEnum(st.tone, VALID_SEMANTIC_TONES, `${itemPath}.style.tone`);
        checkEnum(st.variant, VALID_SURFACE_VARIANTS, `${itemPath}.style.variant`);
        checkEnum(st.elevation, VALID_ELEVATION_LEVELS, `${itemPath}.style.elevation`);
      }

      // Element-specific enum checks & recursive callout collection
      if (typed.type === "callout") {
        checkEnum(typed.side, VALID_CALLOUT_SIDES, `${itemPath}.side`);
        if (typeof typed.target === "string" && typed.target.trim()) {
          calloutTargets.push({ path: itemPath, target: typed.target });
        }
      } else if (typed.type === "table" && Array.isArray(typed.rows)) {
        typed.rows.forEach((row, rIdx) => {
          if (!Array.isArray(row)) return;
          row.forEach((cell, cIdx) => {
            if (cell && typeof cell === "object") {
              checkEnum(
                (cell as Record<string, unknown>).tone,
                VALID_SEMANTIC_TONES,
                `${itemPath}.rows[${rIdx}][${cIdx}].tone`
              );
            }
          });
        });
      } else if (typed.type === "terminal" && Array.isArray(typed.lines)) {
        typed.lines.forEach((line, lIdx) => {
          if (line && typeof line === "object") {
            checkEnum(
              (line as Record<string, unknown>).tone,
              VALID_SEMANTIC_TONES,
              `${itemPath}.lines[${lIdx}].tone`
            );
          }
        });
      } else if (typed.type === "bitfield" && Array.isArray(typed.fields)) {
        typed.fields.forEach((field, fIdx) => {
          if (field && typeof field === "object") {
            checkEnum(
              (field as Record<string, unknown>).tone,
              VALID_SEMANTIC_TONES,
              `${itemPath}.fields[${fIdx}].tone`
            );
          }
        });
      } else if (typed.type === "sequence") {
        if (Array.isArray(typed.actors)) {
          typed.actors.forEach((actor, aIdx) => {
            if (actor && typeof actor === "object") {
              checkEnum(
                (actor as Record<string, unknown>).tone,
                VALID_SEMANTIC_TONES,
                `${itemPath}.actors[${aIdx}].tone`
              );
            }
          });
        }
        if (Array.isArray(typed.messages)) {
          typed.messages.forEach((msg, mIdx) => {
            if (msg && typeof msg === "object") {
              const m = msg as Record<string, unknown>;
              checkEnum(
                m.tone,
                VALID_SEMANTIC_TONES,
                `${itemPath}.messages[${mIdx}].tone`
              );
              checkEnum(
                m.type,
                VALID_SEQUENCE_MESSAGE_TYPES,
                `${itemPath}.messages[${mIdx}].type`
              );
            }
          });
        }
      } else if (typed.type === "array") {
        checkEnum(typed.orientation, VALID_ARRAY_ORIENTATIONS, `${itemPath}.orientation`);
        if (typed.items !== undefined && !Array.isArray(typed.items)) {
          errors.push(`${itemPath}.items must be an array.`);
        } else if (Array.isArray(typed.items)) {
          typed.items.forEach((item, iIdx) => {
            if (item && typeof item === "object") {
              const it = item as Record<string, unknown>;
              if (typeof it.key !== "string" || !it.key.trim()) {
                warnings.push(`${itemPath}.items[${iIdx}] should include a non-empty string 'key' for stable morph transitions.`);
              }
              checkEnum(it.tone, VALID_SEMANTIC_TONES, `${itemPath}.items[${iIdx}].tone`);
            }
          });
        }
        if (Array.isArray(typed.pointers)) {
          typed.pointers.forEach((ptr, pIdx) => {
            if (!ptr || typeof ptr !== "object") return;
            const p = ptr as Record<string, unknown>;
            checkEnum(p.tone, VALID_SEMANTIC_TONES, `${itemPath}.pointers[${pIdx}].tone`);
            checkEnum(p.side, VALID_CALLOUT_SIDES, `${itemPath}.pointers[${pIdx}].side`);
          });
        }
      }

      if (Array.isArray(typed.children)) {
        validateElementTree(typed.children, `${itemPath}.children`, {
          allowKnownDupes: opts.allowKnownDupes,
        });
      }
    });

    // Check sibling relative `place` references within this container (even if no sibling has an id)
    elements.forEach((el, idx) => {
      if (!el || typeof el !== "object") return;
      const typed = el as Record<string, unknown>;
      const selfId = typeof typed.id === "string" ? typed.id.trim() : undefined;
      const place = typed.place as Record<string, unknown> | undefined;
      if (!place || typeof place !== "object") return;

      for (const dirKey of ["rightOf", "leftOf", "below", "above"] as const) {
        const refVal = place[dirKey];
        if (typeof refVal === "string" && refVal.trim()) {
          const refId = refVal.trim();
          if (selfId && refId === selfId) {
            errors.push(
              `${pathPrefix}[${idx}].place.${dirKey} cannot reference itself ("${selfId}").`
            );
          } else if (!siblingIds.has(refId)) {
            const suggestion = suggestClosestId(refId, siblingIds);
            const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
            errors.push(
              `${pathPrefix}[${idx}].place.${dirKey} references unknown sibling id "${refId}".${hint}`
            );
          }
        }
      }
    });
  };

  const validateConnectionItem = (
    conn: unknown,
    path: string,
    nodeIdPool: ReadonlySet<string>
  ): void => {
    if (!conn || typeof conn !== "object" || Array.isArray(conn)) {
      errors.push(`${path} must be an object.`);
      return;
    }
    const typed = conn as Record<string, unknown>;
    const enterAt = checkStepIndex(typed.enterAt, `${path}.enterAt`);
    const exitAt = checkStepIndex(typed.exitAt, `${path}.exitAt`);
    if (enterAt !== undefined && exitAt !== undefined && exitAt <= enterAt) {
      warnings.push(
        `${path} has exitAt (${exitAt}) <= enterAt (${enterAt}) and will never be visible.`
      );
    }

    for (const endKey of ["from", "to"] as const) {
      const rawEnd = typed[endKey];
      if (typeof rawEnd !== "string" || !rawEnd.trim()) {
        errors.push(
          `${path} is missing a valid '${endKey}' endpoint string.`
        );
        continue;
      }
      const baseId = rawEnd.split("@")[0].split(".")[0].trim();
      if (!nodeIdPool.has(baseId)) {
        const suggestion = suggestClosestId(baseId, nodeIdPool);
        const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
        errors.push(
          `${path}.${endKey} ("${rawEnd}") references unknown element id "${baseId}".${hint}`
        );
      }
    }

    checkEnum(typed.routing, VALID_ROUTING_MODES, `${path}.routing`);
    checkEnum(typed.tone, VALID_SEMANTIC_TONES, `${path}.tone`);
    checkEnum(typed.strokeStyle, VALID_STROKE_STYLES, `${path}.strokeStyle`);
    checkEnum(typed.strokeWidth, VALID_STROKE_WIDTHS, `${path}.strokeWidth`);
    checkEnum(typed.startMarker, VALID_MARKER_TYPES, `${path}.startMarker`);
    checkEnum(typed.endMarker, VALID_MARKER_TYPES, `${path}.endMarker`);
    checkEnum(typed.labelSide, VALID_LABEL_SIDES, `${path}.labelSide`);
    if (typed.animation && typeof typed.animation === "object") {
      const anim = typed.animation as Record<string, unknown>;
      checkEnum(anim.type, VALID_ANIMATION_TYPES, `${path}.animation.type`);
      checkEnum(anim.speed, VALID_ANIMATION_SPEEDS, `${path}.animation.speed`);
    }
  };

  if (!Array.isArray(obj.elements)) {
    errors.push("Missing or invalid 'elements' array at root.");
  } else {
    validateElementTree(obj.elements, "elements");
  }

  // Pre-collect step-added node IDs & connection IDs so cross-step references validate cleanly
  const isConnectionLike = (item: unknown): item is ConnectionSpec =>
    Boolean(
      item &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        typeof (item as Record<string, unknown>).from === "string" &&
        typeof (item as Record<string, unknown>).to === "string" &&
        (item as Record<string, unknown>).type === undefined
    );

  const rootConnectionsForIds: ConnectionSpec[] = Array.isArray(obj.connections)
    ? (obj.connections.filter(isConnectionLike) as ConnectionSpec[])
    : [];
  for (const cid of resolveConnectionIds(rootConnectionsForIds)) {
    allKnownEdgeIds.add(cid);
  }

  if (Array.isArray(obj.steps)) {
    for (const step of obj.steps) {
      if (!step || typeof step !== "object" || Array.isArray(step)) continue;
      const addList = (step as Record<string, unknown>).add;
      if (Array.isArray(addList)) {
        const addedEls: unknown[] = [];
        const addedConns: ConnectionSpec[] = [];
        for (const item of addList) {
          if (isConnectionLike(item)) {
            addedConns.push(item);
          } else {
            addedEls.push(item);
          }
        }
        collectElementIdsOnly(addedEls, allKnownNodeIds);
        for (const cid of resolveConnectionIds([...rootConnectionsForIds, ...addedConns])) {
          allKnownEdgeIds.add(cid);
        }
      }
    }
  }

  // Check ALL callout target references (top-level and nested inside groups/windows/cards)
  for (const c of calloutTargets) {
    const baseTarget = c.target.split("@")[0].split(".")[0].trim();
    if (!allKnownNodeIds.has(baseTarget)) {
      const suggestion = suggestClosestId(baseTarget, allKnownNodeIds);
      const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
      errors.push(
        `${c.path}.target references unknown element id "${baseTarget}".${hint}`
      );
    }
  }

  if (obj.connections !== undefined) {
    if (!Array.isArray(obj.connections)) {
      errors.push("'connections' must be an array when provided.");
    } else {
      obj.connections.forEach((conn, idx) => {
        validateConnectionItem(conn, `connections[${idx}]`, allKnownNodeIds);
      });
    }
  }

  // Validate steps[]
  if (obj.steps !== undefined) {
    if (!Array.isArray(obj.steps)) {
      errors.push("'steps' must be an array when provided.");
    } else {
      if (obj.steps.length > MAX_ILLUSTRATION_STEPS) {
        errors.push(
          `'steps' exceeds maximum allowed count of ${MAX_ILLUSTRATION_STEPS} (got ${obj.steps.length}).`
        );
      }

      const allTargetIds = new Set<string>([...allKnownNodeIds, ...allKnownEdgeIds]);

      obj.steps.forEach((rawStep, sIdx) => {
        const sp = `steps[${sIdx}]`;
        if (!rawStep || typeof rawStep !== "object" || Array.isArray(rawStep)) {
          errors.push(`${sp} must be an object.`);
          return;
        }
        const st = rawStep as Record<string, unknown>;
        checkEnum(st.transition, VALID_STEP_TRANSITION_TYPES, `${sp}.transition`);
        checkEnum(
          st.focusPersistence,
          VALID_STEP_PERSISTENCE_MODES,
          `${sp}.focusPersistence`
        );
        checkEnum(
          st.highlightPersistence,
          VALID_STEP_PERSISTENCE_MODES,
          `${sp}.highlightPersistence`
        );

        if (st.timing !== undefined) {
          if (!st.timing || typeof st.timing !== "object" || Array.isArray(st.timing)) {
            warnings.push(`${sp}.timing should be an object.`);
          } else {
            const tm = st.timing as Record<string, unknown>;
            checkEnum(tm.type, VALID_STEP_TIMING_CURVES, `${sp}.timing.type`);
          }
        }

        if (st.add !== undefined) {
          if (!Array.isArray(st.add)) {
            errors.push(`${sp}.add must be an array.`);
          } else {
            const addEls: unknown[] = [];
            st.add.forEach((item, aIdx) => {
              if (isConnectionLike(item)) {
                validateConnectionItem(item, `${sp}.add[${aIdx}]`, allKnownNodeIds);
              } else {
                addEls.push(item);
              }
            });
            if (addEls.length > 0) {
              validateElementTree(addEls, `${sp}.add`, {
                allowKnownDupes: true,
                externalSiblingIds: allKnownNodeIds,
              });
            }
          }
        }

        if (st.remove !== undefined) {
          if (!Array.isArray(st.remove)) {
            errors.push(`${sp}.remove must be an array of IDs.`);
          } else {
            st.remove.forEach((rid, rIdx) => {
              if (typeof rid !== "string" || !rid.trim()) {
                errors.push(`${sp}.remove[${rIdx}] must be a non-empty string.`);
              } else if (!allTargetIds.has(rid.trim())) {
                const suggestion = suggestClosestId(rid.trim(), allTargetIds);
                const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
                warnings.push(
                  `${sp}.remove[${rIdx}] references unknown id "${rid}".${hint}`
                );
              }
            });
          }
        }

        if (st.update !== undefined) {
          if (!st.update || typeof st.update !== "object" || Array.isArray(st.update)) {
            errors.push(`${sp}.update must be an object mapping target IDs to patch objects.`);
          } else {
            for (const [rawKey, patchVal] of Object.entries(
              st.update as Record<string, unknown>
            )) {
              const baseId = rawKey.includes("->")
                ? rawKey.trim()
                : rawKey.split(".")[0].trim();
              if (!allTargetIds.has(rawKey.trim()) && !allTargetIds.has(baseId)) {
                const suggestion = suggestClosestId(baseId, allTargetIds);
                const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
                errors.push(
                  `${sp}.update["${rawKey}"] references unknown target id "${baseId}".${hint}`
                );
              }
              if (!patchVal || typeof patchVal !== "object" || Array.isArray(patchVal)) {
                errors.push(`${sp}.update["${rawKey}"] value must be an object.`);
              }
            }
          }
        }

        const validateTargetList = (val: unknown, fieldPath: string) => {
          if (val === undefined || val === null) return;
          if (!Array.isArray(val)) {
            errors.push(`${fieldPath} must be an array of target IDs or null.`);
            return;
          }
          val.forEach((tid, tIdx) => {
            if (typeof tid !== "string" || !tid.trim()) {
              errors.push(`${fieldPath}[${tIdx}] must be a non-empty string.`);
              return;
            }
            const trimmed = tid.trim();
            const baseId = trimmed.includes("->")
              ? trimmed
              : trimmed.split("@")[0].split(".")[0].trim();
            if (!allTargetIds.has(trimmed) && !allTargetIds.has(baseId)) {
              const suggestion = suggestClosestId(baseId, allTargetIds);
              const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
              warnings.push(
                `${fieldPath}[${tIdx}] references unknown target "${tid}".${hint}`
              );
            }
          });
        };

        validateTargetList(st.focus, `${sp}.focus`);
        validateTargetList(st.highlight, `${sp}.highlight`);

        if (st.ops !== undefined) {
          if (!Array.isArray(st.ops)) {
            errors.push(`${sp}.ops must be an array when provided.`);
          } else {
            st.ops.forEach((rawOp, oIdx) => {
              const opPath = `${sp}.ops[${oIdx}]`;
              if (!rawOp || typeof rawOp !== "object" || Array.isArray(rawOp)) {
                errors.push(`${opPath} must be an object.`);
                return;
              }
              const opObj = rawOp as Record<string, unknown>;
              const target =
                typeof opObj.target === "string" ? opObj.target.trim() : "";
              if (!target) {
                errors.push(`${opPath}.target must be a non-empty element id.`);
              } else if (!allKnownNodeIds.has(target)) {
                const suggestion = suggestClosestId(target, allKnownNodeIds);
                const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
                errors.push(
                  `${opPath}.target references unknown element id "${target}".${hint}`
                );
              }
            });
          }
        }

        if (st.effects !== undefined) {
          if (!Array.isArray(st.effects)) {
            errors.push(`${sp}.effects must be an array.`);
          } else {
            st.effects.forEach((eff, eIdx) => {
              const ep = `${sp}.effects[${eIdx}]`;
              if (!eff || typeof eff !== "object" || Array.isArray(eff)) {
                errors.push(`${ep} must be an object.`);
                return;
              }
              const e = eff as Record<string, unknown>;
              const hasTravel = typeof e.travel === "string" && e.travel.trim().length > 0;
              const hasPulse = typeof e.pulse === "string" && e.pulse.trim().length > 0;
              const hasDraw = typeof e.draw === "string" && e.draw.trim().length > 0;
              if (!hasTravel && !hasPulse && !hasDraw) {
                errors.push(
                  `${ep} must specify one of 'travel' (edge id), 'pulse' (node/anchor id), or 'draw' (edge id).`
                );
                return;
              }
              if (hasTravel) {
                const target = (e.travel as string).trim();
                if (!allKnownEdgeIds.has(target)) {
                  const suggestion = suggestClosestId(target, allKnownEdgeIds);
                  const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
                  warnings.push(`${ep}.travel references unknown edge id "${target}".${hint}`);
                }
                if (e.token && typeof e.token === "object") {
                  checkEnum(
                    (e.token as Record<string, unknown>).tone,
                    VALID_SEMANTIC_TONES,
                    `${ep}.token.tone`
                  );
                }
              }
              if (hasDraw) {
                const target = (e.draw as string).trim();
                if (!allKnownEdgeIds.has(target)) {
                  const suggestion = suggestClosestId(target, allKnownEdgeIds);
                  const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
                  warnings.push(`${ep}.draw references unknown edge id "${target}".${hint}`);
                }
              }
              if (hasPulse) {
                const target = (e.pulse as string).trim();
                const baseId = target.split("@")[0].split(".")[0].trim();
                if (!allTargetIds.has(target) && !allTargetIds.has(baseId)) {
                  const suggestion = suggestClosestId(baseId, allTargetIds);
                  const hint = suggestion ? ` Did you mean "${suggestion}"?` : "";
                  warnings.push(`${ep}.pulse references unknown target "${target}".${hint}`);
                }
                checkEnum(e.tone, VALID_SEMANTIC_TONES, `${ep}.tone`);
              }
            });
          }
        }
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    spec:
      errors.length === 0
        ? (parsedInput as unknown as IllustrationSpec)
        : undefined,
  };
}
