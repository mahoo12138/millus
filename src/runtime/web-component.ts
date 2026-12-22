/**
 * <ai-illustration> Standard Web Component Runtime
 * Framework-agnostic CustomElement with ThemeObserver, ResizeObserver, Child MutationObserver,
 * Sub-Anchor Hover Focus Highlighting, Floating Toolbar (Clean/Sketch/Blueprint, Pan/Zoom, HiDPI PNG Export),
 * and Remotion-inspired Step-by-Step Explainer Player with Magic Move transitions, captions, and controls.
 */

import {
  hasStepsSpec,
  parseIllustrationSpecText,
  validateIllustrationSpec,
  VALID_PRESET_STYLES,
  type ActionControlSpec,
  type ControlSpec,
  type ElementSpec,
  type IllustrationSpec,
  type NodeActionSpec,
  type PresetStyle,
  type SceneGraph,
  type StateRecord,
  type StateValue,
  type StepEffectSpec,
  type StepTransitionType,
} from "../schema/spec.ts";
import {
  evaluateReactiveSpec,
  normalizeControlOption,
  resolveInitialControlState,
  StreamingDslParser,
} from "../dsl/index.ts";
import { compileIllustration } from "../compiler/index.ts";
import {
  compileSteppedIllustration,
  fitSceneToFixedCanvas,
  type CompiledSteppedIllustration,
} from "../compiler/step-compiler.ts";
import {
  computeThemeFingerprint,
  getTonePalette,
  normalizeTone,
  resolveThemeTokens,
  ThemeObserver,
} from "./theme-observer.ts";
import { TextMeasurer } from "./text-measurer.ts";
import {
  renderSceneGraphToSvgString,
  resolveStepVisualSets,
} from "./svg-dom-renderer.ts";
import {
  animateStepTransition,
  runStepEffects,
  type ActiveTransitionHandle,
  type StepNavigationDirection,
} from "./step-animator.ts";

const COMPONENT_STYLES = `
:host {
  display: block;
  position: relative;
  width: 100%;
  margin: 1.25rem 0;
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  outline: none;
}
:host(:focus-visible) .ai-ill-wrapper {
  box-shadow: 0 0 0 2px var(--_ctrl-primary, #3b82f6);
}
.ai-ill-wrapper {
  position: relative;
  width: 100%;
  border-radius: 12px;
  overflow: hidden;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}
.ai-ill-toolbar {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 6px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  opacity: 0;
  transform: translateY(-2px);
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.ai-ill-wrapper:hover .ai-ill-toolbar,
.ai-ill-toolbar:focus-within {
  opacity: 1;
  transform: translateY(0);
}
.ai-ill-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: #e2e8f0;
  font-size: 11px;
  font-weight: 600;
  padding: 4px 8px;
  border-radius: 5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: background 0.15s ease, color 0.15s ease;
}
.ai-ill-btn:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #ffffff;
}
.ai-ill-btn.is-active {
  background: rgba(59, 130, 246, 0.38);
  color: #93c5fd;
}
.ai-ill-stage {
  width: 100%;
  overflow-x: auto;
}
/* Interactive Diagrammatic Controls Deck */
.ai-ill-controls-deck {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  margin-bottom: 8px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--_ctrl-border, rgba(148, 163, 184, 0.28));
  background: var(--_ctrl-surface, rgba(15, 23, 42, 0.04));
  color: var(--_ctrl-text, #0f172a);
  font-size: 12px;
}
.ai-ill-ctrl-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.ai-ill-ctrl-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--_ctrl-muted, #64748b);
  white-space: nowrap;
}
.ai-ill-ctrl-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  border: 1px solid var(--_ctrl-border, rgba(148, 163, 184, 0.28));
  background: var(--_ctrl-bg, transparent);
}
.ai-ill-ctrl-tab {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--_ctrl-muted, #64748b);
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 9px;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.ai-ill-ctrl-tab:hover {
  color: var(--_ctrl-text, inherit);
}
.ai-ill-ctrl-tab.is-active {
  background: var(--_ctrl-primary-soft, rgba(59, 130, 246, 0.16));
  color: var(--_ctrl-primary, #3b82f6);
}
.ai-ill-ctrl-select {
  appearance: none;
  border: 1px solid var(--_ctrl-border, rgba(148, 163, 184, 0.32));
  background: var(--_ctrl-bg, transparent);
  color: var(--_ctrl-text, inherit);
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 6px;
  cursor: pointer;
}
.ai-ill-ctrl-slider {
  width: 104px;
  accent-color: var(--_ctrl-primary, #3b82f6);
  cursor: pointer;
}
.ai-ill-ctrl-readout {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--_ctrl-primary, #3b82f6);
  min-width: 28px;
}
.ai-ill-ctrl-toggle {
  appearance: none;
  border: 1px solid var(--_ctrl-border, rgba(148, 163, 184, 0.32));
  background: var(--_ctrl-bg, transparent);
  color: var(--_ctrl-muted, #64748b);
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 999px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: all 0.15s ease;
}
.ai-ill-ctrl-toggle.is-on {
  background: var(--_ctrl-primary-soft, rgba(59, 130, 246, 0.16));
  border-color: var(--_ctrl-primary-border, rgba(59, 130, 246, 0.35));
  color: var(--_ctrl-primary, #3b82f6);
}
.ai-ill-ctrl-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: currentColor;
  opacity: 0.7;
}
.ai-ill-ctrl-toggle.is-on .ai-ill-ctrl-dot {
  opacity: 1;
}
.ai-ill-ctrl-action {
  appearance: none;
  border: 1px solid var(--_act-border, var(--_ctrl-primary-border, rgba(59, 130, 246, 0.35)));
  background: var(--_act-bg, var(--_ctrl-primary-soft, rgba(59, 130, 246, 0.14)));
  color: var(--_act-fg, var(--_ctrl-primary, #3b82f6));
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: filter 0.14s ease, transform 0.1s ease;
}
.ai-ill-ctrl-action:hover {
  filter: brightness(1.08);
}
.ai-ill-ctrl-action:active {
  transform: translateY(0.5px);
}
.ai-ill-stream-badge {
  margin-left: auto;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--_ctrl-primary, #3b82f6);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
/* Step Explainer Controls & Caption */
.ai-ill-stepper {
  margin-top: 8px;
  border-radius: 10px;
  border: 1px solid var(--_ctrl-border, rgba(148, 163, 184, 0.28));
  background: var(--_ctrl-surface, rgba(15, 23, 42, 0.04));
  color: var(--_ctrl-text, #0f172a);
  overflow: hidden;
}
.ai-ill-caption-bar {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--_ctrl-border, rgba(148, 163, 184, 0.22));
  font-size: 13px;
  line-height: 1.5;
  min-height: 20px;
}
.ai-ill-caption-bar.is-empty {
  display: none;
}
.ai-ill-chapter-pill {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.01em;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--_ctrl-primary-soft, rgba(59, 130, 246, 0.14));
  color: var(--_ctrl-primary, #3b82f6);
  border: 1px solid var(--_ctrl-primary-border, rgba(59, 130, 246, 0.3));
}
.ai-ill-caption-text {
  margin: 0;
  color: var(--_ctrl-text, inherit);
  font-weight: 500;
}
.ai-ill-controls-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 12px;
}
.ai-ill-nav-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.ai-ill-step-btn {
  appearance: none;
  border: 1px solid var(--_ctrl-border, rgba(148, 163, 184, 0.3));
  background: var(--_ctrl-bg, transparent);
  color: var(--_ctrl-text, inherit);
  font-size: 12px;
  font-weight: 600;
  min-width: 28px;
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
}
.ai-ill-step-btn:hover:not(:disabled) {
  border-color: var(--_ctrl-primary, #3b82f6);
  color: var(--_ctrl-primary, #3b82f6);
}
.ai-ill-step-btn.is-playing {
  background: var(--_ctrl-primary-soft, rgba(59, 130, 246, 0.15));
  border-color: var(--_ctrl-primary, #3b82f6);
  color: var(--_ctrl-primary, #3b82f6);
}
.ai-ill-step-btn:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
.ai-ill-dots {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  flex: 1;
  justify-content: center;
  min-width: 120px;
}
.ai-ill-chapter-sep {
  width: 1px;
  height: 12px;
  background: var(--_ctrl-border, rgba(148, 163, 184, 0.4));
  margin: 0 3px;
}
.ai-ill-dot {
  appearance: none;
  border: none;
  padding: 0;
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: var(--_ctrl-muted, rgba(148, 163, 184, 0.45));
  opacity: 0.55;
  cursor: pointer;
  transition: transform 0.16s ease, width 0.18s ease, background-color 0.16s ease, opacity 0.16s ease;
}
.ai-ill-dot:hover {
  opacity: 0.9;
  transform: scale(1.2);
}
.ai-ill-dot.is-visited {
  opacity: 0.8;
  background: var(--_ctrl-primary, #3b82f6);
}
.ai-ill-dot.is-current {
  width: 22px;
  opacity: 1;
  background: var(--_ctrl-primary, #3b82f6);
}
.ai-ill-step-counter {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--_ctrl-muted, #64748b);
  min-width: 44px;
  text-align: right;
  user-select: none;
}
.ai-ill-error {
  padding: 14px 16px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.4);
  color: #ef4444;
  font-family: ui-monospace, monospace;
  font-size: 12px;
  white-space: pre-wrap;
}
/* Fullscreen Modal Lightbox */
.ai-ill-modal {
  position: fixed;
  inset: 0;
  z-index: 99999;
  background: rgba(8, 12, 20, 0.86);
  backdrop-filter: blur(10px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.ai-ill-modal-header {
  position: absolute;
  top: 18px;
  right: 24px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.ai-ill-modal-caption {
  position: absolute;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  max-width: min(86vw, 760px);
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #f1f5f9;
  font-size: 13px;
  text-align: center;
}
.ai-ill-modal-viewport {
  width: 92vw;
  height: 84vh;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  cursor: grab;
}
.ai-ill-modal-viewport:active {
  cursor: grabbing;
}
`;

const COMPACT_BREAKPOINT_PX = 620;
const MAX_PNG_CANVAS_DIM = 8192;
const MAX_PNG_CANVAS_AREA = 16_777_216; // 4096 x 4096

let wcInstanceCounter = 0;

/**
 * Computes safe PNG export scale factor capped by browser canvas dimension & pixel-area limits.
 */
export function computeSafePngExportScale(
  width: number,
  height: number,
  preferredScale = 2
): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const maxDimScale = Math.min(
    MAX_PNG_CANVAS_DIM / safeW,
    MAX_PNG_CANVAS_DIM / safeH
  );
  const maxAreaScale = Math.sqrt(MAX_PNG_CANVAS_AREA / (safeW * safeH));
  return Math.max(0.5, Math.min(preferredScale, maxDimScale, maxAreaScale));
}

const STEP_ICONS = {
  first: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3.5" y1="3.5" x2="3.5" y2="12.5"/><polyline points="12 3.5 6.5 8 12 12.5"/></svg>`,
  prev: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="10.5 3.5 5.5 8 10.5 12.5"/></svg>`,
  play: `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.5 3.2 13 8l-8.5 4.8V3.2z"/></svg>`,
  pause: `<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="3" width="3.2" height="10" rx="0.8"/><rect x="9.3" y="3" width="3.2" height="10" rx="0.8"/></svg>`,
  next: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="5.5 3.5 10.5 8 5.5 12.5"/></svg>`,
  last: `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 3.5 9.5 8 4 12.5"/><line x1="12.5" y1="3.5" x2="12.5" y2="12.5"/></svg>`,
};

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseDeepLinkStep(elementId: string | null): number | undefined {
  if (!elementId || typeof window === "undefined" || !window.location?.hash) {
    return undefined;
  }
  const hash = window.location.hash.replace(/^#/, "");
  const prefix = `${elementId}:step=`;
  if (!hash.startsWith(prefix)) return undefined;
  const raw = hash.slice(prefix.length);
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

export class AiIllustrationElement extends BaseHTMLElement {
  static get observedAttributes(): string[] {
    return [
      "spec",
      "preset",
      "responsive",
      "toolbar",
      "step",
      "controls",
      "autoplay",
      "loop",
      "streaming",
    ];
  }

  private shadow: ShadowRoot;
  private rootEl: HTMLDivElement | null = null;
  private modalHostEl: HTMLDivElement | null = null;
  private parsedSpec: IllustrationSpec | null = null;
  private parseError: string | null = null;
  private specFromProperty = false;
  private lastDomSpecText: string | null = null;
  private currentScene: SceneGraph | null = null;
  private compiledSteps: CompiledSteppedIllustration | null = null;
  private activeStepIndex = 0;
  private hasInitializedStep = false;
  private activeTransition?: ActiveTransitionHandle;
  private autoplayTimer?: ReturnType<typeof setTimeout>;
  private playing = false;
  private autoplayTriggered = false;
  private isInView = true;
  private intersectionObserver?: IntersectionObserver;
  private visibilityHandler?: () => void;
  private keydownHandler?: (e: KeyboardEvent) => void;
  private themeObserver?: ThemeObserver;
  private resizeObserver?: ResizeObserver;
  private childObserver?: MutationObserver;
  private lightboxAbort?: AbortController;
  private measurer = new TextMeasurer();
  private headlessMeasurer = new TextMeasurer({ forceHeadless: true });
  private overridePreset?: PresetStyle;
  private forceCompact?: boolean;
  private containerWidth = 900;
  private lastRenderKey = "";
  private userState: StateRecord = {};
  private streamParser: StreamingDslParser | null = null;
  private streamingActive = false;
  private streamMaxWidth = 0;
  private streamMaxHeight = 0;
  private streamLastCommittedLines = 0;
  private readonly instancePrefix: string;

  constructor() {
    super();
    this.instancePrefix = `ill-wc-${++wcInstanceCounter}`;
    this.shadow = this.attachShadow({ mode: "open" });
    this.ensureShadowStructure();
  }

  private ensureShadowStructure(): void {
    if (this.rootEl && this.modalHostEl) return;
    if (typeof document === "undefined") return;
    this.shadow.innerHTML = "";
    const styleEl = document.createElement("style");
    styleEl.textContent = COMPONENT_STYLES;
    this.rootEl = document.createElement("div");
    this.rootEl.className = "ai-ill-root";
    this.modalHostEl = document.createElement("div");
    this.modalHostEl.className = "ai-ill-modal-host";
    this.shadow.append(styleEl, this.rootEl, this.modalHostEl);
  }

  get spec(): IllustrationSpec | null {
    return this.parsedSpec;
  }

  set spec(val: IllustrationSpec | string | null) {
    this.pause();
    this.activeTransition?.cancel();
    this.activeTransition = undefined;
    if (val === null) {
      this.specFromProperty = false;
      this.parsedSpec = null;
      this.parseError = null;
      this.lastDomSpecText = null;
    } else if (typeof val === "string") {
      this.specFromProperty = true;
      this.parseSpecString(val);
    } else {
      this.specFromProperty = true;
      this.parsedSpec = val;
      this.parseError = null;
    }
    this.compiledSteps = null;
    this.hasInitializedStep = false;
    this.autoplayTriggered = false;
    this.activeStepIndex = 0;
    this.lastRenderKey = "";
    this.render();
  }

  get stepCount(): number {
    return this.compiledSteps ? this.compiledSteps.totalSteps : 1;
  }

  get currentStep(): number {
    return this.activeStepIndex;
  }

  set currentStep(idx: number) {
    this.goto(idx);
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get state(): StateRecord {
    return resolveInitialControlState(this.parsedSpec?.controls, this.userState);
  }

  set state(next: StateRecord) {
    this.userState = { ...(next || {}) };
    this.transitionSceneForStateChange();
  }

  public setState(patch: StateRecord): void {
    this.userState = { ...this.userState, ...patch };
    this.transitionSceneForStateChange();
  }

  public resetState(): void {
    this.userState = {};
    this.transitionSceneForStateChange();
  }

  /**
   * Begins an incremental line-by-line Millus DSL stream.
   * Existing user control state is preserved across incoming stream chunks.
   */
  public beginStream(): void {
    this.pause();
    this.activeTransition?.cancel();
    this.activeTransition = undefined;
    this.streamParser = new StreamingDslParser();
    this.streamingActive = true;
    this.streamMaxWidth = 0;
    this.streamMaxHeight = 0;
    this.streamLastCommittedLines = 0;
    this.specFromProperty = true;
    this.parseError = null;
  }

  /**
   * Appends a chunk of Millus DSL tokens and smoothly morphs any newly committed
   * elements or connections onto the SVG stage without waiting for EOF.
   */
  public appendStreamChunk(chunk: string): void {
    if (!this.streamParser) {
      this.beginStream();
    }
    const snap = this.streamParser!.feed(chunk);
    if (snap.committedLines === this.streamLastCommittedLines) {
      return;
    }
    this.streamLastCommittedLines = snap.committedLines;
    this.parsedSpec = snap.spec;
    this.parseError = null;
    if (snap.spec.elements.length > 0) {
      this.renderStreamingFrame(snap.spec);
    }
  }

  /**
   * Finalizes an active Millus DSL stream and settles final controls & step timeline.
   */
  public endStream(): void {
    if (!this.streamParser) {
      this.streamingActive = false;
      return;
    }
    const snap = this.streamParser.finish();
    this.streamParser = null;
    this.streamingActive = false;
    this.parsedSpec = snap.spec;
    this.parseError = null;
    this.compiledSteps = null;
    this.hasInitializedStep = false;
    this.lastRenderKey = "";
    this.render();
  }

  public computeIsCompact(width = this.containerWidth): boolean {
    if (this.forceCompact !== undefined) {
      return this.forceCompact;
    }
    const responsiveAttr = this.getAttribute("responsive") || "reflow";
    return responsiveAttr === "reflow" && width < COMPACT_BREAKPOINT_PX;
  }

  private resolveInitialStep(totalSteps: number): number {
    const clamp = (n: number) => Math.max(0, Math.min(totalSteps - 1, n));
    const attrVal = this.getAttribute("step");
    if (attrVal !== null && attrVal.trim() !== "") {
      const n = Number(attrVal);
      if (Number.isInteger(n) && n >= 0) return clamp(n);
    }
    const hashStep = parseDeepLinkStep(this.getAttribute("id"));
    if (hashStep !== undefined) return clamp(hashStep);
    return 0;
  }

  private isLoopEnabled(): boolean {
    const attr = this.getAttribute("loop");
    if (attr === "true" || attr === "") return true;
    if (attr === "false") return false;
    return Boolean(this.parsedSpec?.playback?.loop);
  }

  private getAutoplayMode(): false | "inview" | "always" {
    const attr = this.getAttribute("autoplay");
    if (attr === "false") return false;
    if (attr === "inview") return "inview";
    if (attr === "true" || attr === "") return "always";
    const pb = this.parsedSpec?.playback?.autoplay;
    if (pb === "inview") return "inview";
    if (pb === true) return "always";
    return false;
  }

  /**
   * Navigates to step `index` (0-based) with Magic Move / fade / cut transition.
   */
  public goto(
    index: number,
    opts: {
      direction?: StepNavigationDirection;
      transition?: StepTransitionType;
      silent?: boolean;
    } = {}
  ): void {
    if (!this.compiledSteps || this.compiledSteps.totalSteps <= 1) return;
    const total = this.compiledSteps.totalSteps;
    const target = Math.max(0, Math.min(total - 1, Math.floor(index)));
    const prevIdx = this.activeStepIndex;
    if (target === prevIdx && this.currentScene) return;

    const direction: StepNavigationDirection =
      opts.direction ??
      (target > prevIdx
        ? "forward"
        : target < prevIdx
        ? "backward"
        : "jump");

    this.activeTransition?.cancel();
    this.activeTransition = undefined;

    const prevScene = this.currentScene;
    const nextScene = this.compiledSteps.scenes[target];
    this.activeStepIndex = target;
    this.currentScene = nextScene;

    const stageEl = this.rootEl?.querySelector(".ai-ill-stage") as HTMLElement | null;
    const prevSvgEl = stageEl?.querySelector(".ai-ill-svg") as SVGSVGElement | null;
    const detachedPrevSvg = prevSvgEl
      ? (prevSvgEl.cloneNode(true) as SVGSVGElement)
      : null;

    if (stageEl) {
      stageEl.innerHTML = renderSceneGraphToSvgString(nextScene, {
        idPrefix: this.instancePrefix,
      });
      const nextSvgEl = stageEl.querySelector(".ai-ill-svg") as SVGSVGElement | null;
      if (nextSvgEl) {
        this.bindSvgHoverEvents(nextSvgEl);
        this.activeTransition = animateStepTransition(
          detachedPrevSvg,
          nextSvgEl,
          prevScene,
          nextScene,
          {
            direction,
            transitionOverride: opts.transition,
          }
        );
      }
    }

    this.syncStepperUi();
    this.syncOpenLightbox();

    if (!opts.silent && typeof CustomEvent !== "undefined") {
      this.dispatchEvent(
        new CustomEvent("stepchange", {
          detail: {
            index: target,
            total,
            previousIndex: prevIdx,
            step: nextScene.step,
          },
          bubbles: true,
          composed: true,
        })
      );
    }

    if (this.playing) {
      this.scheduleNextAutoplayTick();
    }
  }

  public next(): void {
    if (!this.compiledSteps) return;
    if (this.activeStepIndex < this.compiledSteps.totalSteps - 1) {
      this.goto(this.activeStepIndex + 1, { direction: "forward" });
    } else if (this.isLoopEnabled()) {
      this.goto(0, { direction: "forward" });
    }
  }

  public prev(): void {
    if (!this.compiledSteps) return;
    if (this.activeStepIndex > 0) {
      this.goto(this.activeStepIndex - 1, { direction: "backward" });
    }
  }

  public play(): void {
    if (!this.compiledSteps || this.compiledSteps.totalSteps <= 1) return;
    if (this.playing) return;
    if (
      this.activeStepIndex >= this.compiledSteps.totalSteps - 1 &&
      !this.isLoopEnabled()
    ) {
      this.goto(0, { direction: "jump" });
    }
    this.playing = true;
    this.syncStepperUi();
    this.scheduleNextAutoplayTick();
  }

  public pause(): void {
    if (this.autoplayTimer !== undefined) {
      clearTimeout(this.autoplayTimer);
      this.autoplayTimer = undefined;
    }
    if (this.playing) {
      this.playing = false;
      this.syncStepperUi();
    }
  }

  private scheduleNextAutoplayTick(): void {
    if (this.autoplayTimer !== undefined) {
      clearTimeout(this.autoplayTimer);
      this.autoplayTimer = undefined;
    }
    if (!this.playing || !this.compiledSteps) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (!this.isInView) return;

    const delayMs = this.currentScene?.step?.durationMs ?? 2400;
    this.autoplayTimer = setTimeout(() => {
      if (!this.playing || !this.compiledSteps) return;
      if (this.activeStepIndex < this.compiledSteps.totalSteps - 1) {
        this.goto(this.activeStepIndex + 1, { direction: "forward" });
      } else if (this.isLoopEnabled()) {
        this.goto(0, { direction: "forward" });
      } else {
        this.pause();
      }
    }, delayMs);
  }

  connectedCallback(): void {
    this.ensureShadowStructure();
    if (typeof this.getBoundingClientRect === "function") {
      const rectW = this.getBoundingClientRect().width;
      if (rectW > 0) this.containerWidth = rectW;
    }

    this.loadSpecFromDom(false);

    this.themeObserver = new ThemeObserver(this, () => {
      this.render();
    });
    this.themeObserver.connect();

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = entry.contentRect.width;
          if (w <= 0) continue;
          const prevCompact = this.computeIsCompact(this.containerWidth);
          this.containerWidth = w;
          const responsiveAttr = this.getAttribute("responsive") || "reflow";
          if (responsiveAttr === "scale") continue;
          const nextCompact = this.computeIsCompact(w);
          if (nextCompact !== prevCompact) {
            this.render();
          }
        }
      });
      this.resizeObserver.observe(this);
    }

    if (typeof MutationObserver !== "undefined") {
      this.childObserver = new MutationObserver(() => {
        if (this.specFromProperty || this.getAttribute("spec")) return;
        if (this.isAttributeStreaming()) {
          this.handleDomStreamMutation();
          return;
        }
        const changed = this.loadSpecFromDom(true);
        if (changed) {
          this.compiledSteps = null;
          this.hasInitializedStep = false;
          this.lastRenderKey = "";
          this.render();
        }
      });
      this.childObserver.observe(this, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    if (typeof IntersectionObserver !== "undefined") {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            this.isInView = entry.isIntersecting;
            const mode = this.getAutoplayMode();
            if (entry.isIntersecting) {
              if (
                mode === "inview" &&
                !this.playing &&
                !this.autoplayTriggered &&
                this.compiledSteps &&
                this.compiledSteps.totalSteps > 1
              ) {
                this.autoplayTriggered = true;
                this.play();
              } else if (this.playing) {
                this.scheduleNextAutoplayTick();
              }
            } else if (this.playing) {
              if (this.autoplayTimer !== undefined) {
                clearTimeout(this.autoplayTimer);
                this.autoplayTimer = undefined;
              }
            }
          }
        },
        { threshold: 0.25 }
      );
      this.intersectionObserver.observe(this);
    }

    if (typeof document !== "undefined") {
      this.visibilityHandler = () => {
        if (document.hidden) {
          if (this.autoplayTimer !== undefined) {
            clearTimeout(this.autoplayTimer);
            this.autoplayTimer = undefined;
          }
        } else if (this.playing) {
          this.scheduleNextAutoplayTick();
        }
      };
      document.addEventListener("visibilitychange", this.visibilityHandler);
    }

    this.keydownHandler = (e: KeyboardEvent) => {
      if (!this.compiledSteps || this.compiledSteps.totalSteps <= 1) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        this.pause();
        this.next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        this.pause();
        this.prev();
      } else if (e.key === "Home") {
        e.preventDefault();
        this.pause();
        this.goto(0, { direction: "jump" });
      } else if (e.key === "End") {
        e.preventDefault();
        this.pause();
        this.goto(this.compiledSteps.totalSteps - 1, { direction: "jump" });
      } else if (e.key === " ") {
        const activeTag = (
          this.shadow.activeElement?.tagName || ""
        ).toLowerCase();
        if (activeTag !== "button") {
          e.preventDefault();
          if (this.playing) this.pause();
          else this.play();
        }
      }
    };
    this.addEventListener("keydown", this.keydownHandler);

    this.render();
  }

  disconnectedCallback(): void {
    this.pause();
    this.activeTransition?.cancel();
    this.activeTransition = undefined;
    this.themeObserver?.disconnect();
    this.themeObserver = undefined;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.childObserver?.disconnect();
    this.childObserver = undefined;
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = undefined;
    if (this.visibilityHandler && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.visibilityHandler = undefined;
    }
    if (this.keydownHandler) {
      this.removeEventListener("keydown", this.keydownHandler);
      this.keydownHandler = undefined;
    }
    this.closeFullscreenLightbox();
  }

  attributeChangedCallback(
    name: string,
    oldVal: string | null,
    newVal: string | null
  ): void {
    if (oldVal === newVal) return;
    if (name === "spec") {
      this.pause();
      this.compiledSteps = null;
      this.hasInitializedStep = false;
      if (newVal) {
        this.parseSpecString(newVal);
      } else if (!this.specFromProperty) {
        this.parsedSpec = null;
        this.parseError = null;
        this.lastDomSpecText = null;
        this.loadSpecFromDom(true);
      }
    } else if (name === "preset") {
      this.overridePreset =
        newVal && VALID_PRESET_STYLES.has(newVal)
          ? (newVal as PresetStyle)
          : undefined;
    } else if (name === "streaming") {
      const active = newVal !== null && newVal !== "false";
      if (!active && this.streamingActive) {
        this.streamingActive = false;
        this.streamParser = null;
        this.loadSpecFromDom(true);
      }
    } else if (name === "step") {
      if (newVal !== null && newVal.trim() !== "") {
        const n = Number(newVal);
        if (Number.isInteger(n) && n >= 0) {
          if (this.compiledSteps && this.isConnected) {
            this.goto(n);
            return;
          }
          this.activeStepIndex = n;
          this.hasInitializedStep = true;
        }
      }
      return;
    }
    this.lastRenderKey = "";
    if (this.isConnected) {
      this.render();
    }
  }

  private isAttributeStreaming(): boolean {
    const attr = this.getAttribute("streaming");
    return attr !== null && attr !== "false";
  }

  private handleDomStreamMutation(): void {
    const rawText = this.extractRawSpecTextFromChildren();
    if (!rawText || rawText === this.lastDomSpecText) return;
    this.lastDomSpecText = rawText;
    const parser = new StreamingDslParser();
    const snap = parser.feed(rawText.endsWith("\n") ? rawText : `${rawText}\n`);
    this.streamingActive = true;
    this.parsedSpec = snap.spec;
    this.parseError = null;
    if (snap.spec.elements.length > 0) {
      this.renderStreamingFrame(snap.spec);
    }
  }

  private extractRawSpecTextFromChildren(): string | null {
    const scriptEl = this.querySelector(
      'script[type="text/millus"], script[type="text/x-millus"], script[type="application/json"], script[type="application/yaml"]'
    );
    if (scriptEl && scriptEl.textContent?.trim()) {
      return scriptEl.textContent.trim();
    }

    // Collect plain light-DOM text while ignoring pre-rendered SSR fallback & storyboard containers
    const textParts: string[] = [];
    for (const node of Array.from(this.childNodes)) {
      if (
        node.nodeType === 1 &&
        ((node as Element).classList?.contains("ai-ill-ssr-fallback") ||
          (node as Element).classList?.contains("ai-ill-storyboard"))
      ) {
        continue;
      }
      const txt = node.textContent?.trim();
      if (txt) textParts.push(txt);
    }
    const joined = textParts.join("\n").trim();
    return joined || null;
  }

  private loadSpecFromDom(allowReload: boolean): boolean {
    if (!allowReload && (this.parsedSpec || this.parseError)) return false;

    const attrSpec = this.getAttribute("spec");
    if (attrSpec) {
      if (attrSpec === this.lastDomSpecText && !allowReload) return false;
      this.lastDomSpecText = attrSpec;
      this.parseSpecString(attrSpec);
      return true;
    }

    const rawText = this.extractRawSpecTextFromChildren();
    if (!rawText) return false;
    if (rawText === this.lastDomSpecText) return false;

    this.lastDomSpecText = rawText;
    this.parseSpecString(rawText);
    return true;
  }

  private parseSpecString(raw: string): void {
    try {
      const obj = parseIllustrationSpecText(raw);
      this.parsedSpec = obj as IllustrationSpec;
      this.parseError = null;
    } catch (err) {
      this.parsedSpec = null;
      this.parseError = (err as Error).message;
    }
  }

  private renderError(heading: string, detail: string): void {
    this.ensureShadowStructure();
    if (!this.rootEl) return;
    this.rootEl.textContent = "";
    const errDiv = document.createElement("div");
    errDiv.className = "ai-ill-error";
    errDiv.textContent = `${heading}\n${detail}`;
    this.rootEl.appendChild(errDiv);
  }

  private buildControlsDeckHtml(
    controls: readonly ControlSpec[],
    resolvedState: Readonly<StateRecord>,
    theme: ReturnType<typeof resolveThemeTokens>
  ): string {
    const itemsHtml = controls
      .map((ctrl) => {
        const safeId = escapeHtmlText(ctrl.id);
        if (ctrl.type === "tabs") {
          const curVal = String(resolvedState[ctrl.id] ?? "");
          const tabs = ctrl.options
            .map(normalizeControlOption)
            .map((opt) => {
              const active = opt.value === curVal ? " is-active" : "";
              return `<button type="button" class="ai-ill-ctrl-tab${active}" role="tab" aria-selected="${opt.value === curVal}" data-ctrl-tab="${safeId}" data-ctrl-val="${escapeHtmlText(opt.value)}">${escapeHtmlText(opt.label)}</button>`;
            })
            .join("");
          const lbl = ctrl.label
            ? `<span class="ai-ill-ctrl-label">${escapeHtmlText(ctrl.label)}</span>`
            : "";
          return `<div class="ai-ill-ctrl-item">${lbl}<div class="ai-ill-ctrl-tabs" role="tablist">${tabs}</div></div>`;
        }
        if (ctrl.type === "select") {
          const curVal = String(resolvedState[ctrl.id] ?? "");
          const opts = ctrl.options
            .map(normalizeControlOption)
            .map((opt) => {
              const sel = opt.value === curVal ? " selected" : "";
              return `<option value="${escapeHtmlText(opt.value)}"${sel}>${escapeHtmlText(opt.label)}</option>`;
            })
            .join("");
          const lbl = ctrl.label
            ? `<label class="ai-ill-ctrl-label">${escapeHtmlText(ctrl.label)}`
            : `<label class="ai-ill-ctrl-label">`;
          return `<div class="ai-ill-ctrl-item">${lbl}</label><select class="ai-ill-ctrl-select" data-ctrl-select="${safeId}">${opts}</select></div>`;
        }
        if (ctrl.type === "slider") {
          const curNum = Number(resolvedState[ctrl.id] ?? ctrl.min);
          const step = ctrl.step ?? 1;
          const unitSuffix = ctrl.unit ? ` ${ctrl.unit}` : "";
          const lbl = escapeHtmlText(ctrl.label || ctrl.id);
          return `<div class="ai-ill-ctrl-item">
            <span class="ai-ill-ctrl-label">${lbl}</span>
            <input type="range" class="ai-ill-ctrl-slider" data-ctrl-slider="${safeId}" data-ctrl-unit="${escapeHtmlText(ctrl.unit || "")}" min="${ctrl.min}" max="${ctrl.max}" step="${step}" value="${curNum}" aria-label="${lbl}" />
            <span class="ai-ill-ctrl-readout" data-ctrl-readout="${safeId}">${escapeHtmlText(`${curNum}${unitSuffix}`)}</span>
          </div>`;
        }
        if (ctrl.type === "toggle") {
          const isOn = Boolean(resolvedState[ctrl.id]);
          const lbl = escapeHtmlText(ctrl.label || ctrl.id);
          return `<div class="ai-ill-ctrl-item">
            <button type="button" class="ai-ill-ctrl-toggle${isOn ? " is-on" : ""}" role="switch" aria-checked="${isOn}" data-ctrl-toggle="${safeId}">
              <span class="ai-ill-ctrl-dot"></span>
              <span>${lbl}</span>
            </button>
          </div>`;
        }
        const act = ctrl as ActionControlSpec;
        const tone = normalizeTone(act.tone, "primary");
        const pal = getTonePalette(theme, tone);
        const inlineVars = `--_act-fg:${pal.main};--_act-bg:${pal.softBg};--_act-border:${pal.softBorder};`;
        return `<div class="ai-ill-ctrl-item">
          <button type="button" class="ai-ill-ctrl-action" style="${inlineVars}" data-ctrl-action="${safeId}">
            <span>⚡</span><span>${escapeHtmlText(act.label)}</span>
          </button>
        </div>`;
      })
      .join("");

    const streamIndicator = this.streamingActive
      ? `<span class="ai-ill-stream-badge">● Streaming</span>`
      : "";

    return `<div class="ai-ill-controls-deck" role="region" aria-label="交互式图表控制栏">${itemsHtml}${streamIndicator}</div>`;
  }

  private syncControlsDeckUi(resolvedState: Readonly<StateRecord>): void {
    if (!this.rootEl) return;
    const deck = this.rootEl.querySelector(".ai-ill-controls-deck");
    if (!deck) return;

    deck.querySelectorAll<HTMLButtonElement>("[data-ctrl-tab]").forEach((btn) => {
      const cid = btn.getAttribute("data-ctrl-tab") || "";
      const val = btn.getAttribute("data-ctrl-val") || "";
      const isAct = String(resolvedState[cid] ?? "") === val;
      btn.classList.toggle("is-active", isAct);
      btn.setAttribute("aria-selected", String(isAct));
    });

    deck.querySelectorAll<HTMLSelectElement>("[data-ctrl-select]").forEach((sel) => {
      const cid = sel.getAttribute("data-ctrl-select") || "";
      const cur = String(resolvedState[cid] ?? "");
      if (sel.value !== cur) sel.value = cur;
    });

    deck.querySelectorAll<HTMLInputElement>("[data-ctrl-slider]").forEach((inp) => {
      const cid = inp.getAttribute("data-ctrl-slider") || "";
      const unit = inp.getAttribute("data-ctrl-unit") || "";
      const cur = String(resolvedState[cid] ?? inp.min);
      if (document.activeElement !== inp && this.shadow.activeElement !== inp && inp.value !== cur) {
        inp.value = cur;
      }
      const readout = deck.querySelector(`[data-ctrl-readout="${CSS.escape ? CSS.escape(cid) : cid}"]`);
      if (readout) {
        readout.textContent = `${cur}${unit ? ` ${unit}` : ""}`;
      }
    });

    deck.querySelectorAll<HTMLButtonElement>("[data-ctrl-toggle]").forEach((btn) => {
      const cid = btn.getAttribute("data-ctrl-toggle") || "";
      const isOn = Boolean(resolvedState[cid]);
      btn.classList.toggle("is-on", isOn);
      btn.setAttribute("aria-checked", String(isOn));
    });
  }

  private findNodeAction(nodeId: string): NodeActionSpec | undefined {
    if (!this.parsedSpec) return undefined;
    const { spec: evalSpec } = evaluateReactiveSpec(this.parsedSpec, this.userState);
    const searchTree = (els: readonly ElementSpec[] | undefined): NodeActionSpec | undefined => {
      if (!els) return undefined;
      for (const el of els) {
        if (el.id === nodeId && el.onClick) return el.onClick;
        if ("children" in el && Array.isArray(el.children)) {
          const hit = searchTree(el.children);
          if (hit) return hit;
        }
      }
      return undefined;
    };
    const rootHit = searchTree(evalSpec.elements);
    if (rootHit) return rootHit;

    if (Array.isArray(evalSpec.steps)) {
      for (let i = 0; i <= this.activeStepIndex && i < evalSpec.steps.length; i++) {
        const addList = evalSpec.steps[i]?.add;
        if (Array.isArray(addList)) {
          const elsOnly = addList.filter(
            (item): item is ElementSpec => "type" in item
          );
          const stepHit = searchTree(elsOnly);
          if (stepHit) return stepHit;
        }
      }
    }
    return undefined;
  }

  private resolveActiveTheme(): ReturnType<typeof resolveThemeTokens> {
    const presetAttr = this.getAttribute("preset");
    const validPresetAttr =
      presetAttr && VALID_PRESET_STYLES.has(presetAttr)
        ? (presetAttr as PresetStyle)
        : undefined;
    const activePreset =
      this.overridePreset ||
      validPresetAttr ||
      this.parsedSpec?.style?.preset ||
      undefined;
    return resolveThemeTokens(
      this,
      activePreset,
      this.parsedSpec?.style?.roughness
    );
  }

  private renderStreamingFrame(partialSpec: IllustrationSpec): void {
    this.ensureShadowStructure();
    if (!this.rootEl) return;

    const isCompact = this.computeIsCompact();
    const theme = this.resolveActiveTheme();
    const resolvedState = resolveInitialControlState(
      partialSpec.controls,
      this.userState
    );

    // Compile the latest partial snapshot forgivingly without throwing on not-yet-streamed edge targets
    const safePartial: IllustrationSpec = {
      ...partialSpec,
      connections: (partialSpec.connections || []).filter((c) => {
        const collectIds = (els: ElementSpec[], set: Set<string>) => {
          for (const e of els) {
            if (e.id) set.add(e.id);
            if ("children" in e && Array.isArray(e.children)) collectIds(e.children, set);
          }
        };
        const ids = new Set<string>();
        collectIds(partialSpec.elements, ids);
        const fb = c.from.split("@")[0].split(".")[0].trim();
        const tb = c.to.split("@")[0].split(".")[0].trim();
        return ids.has(fb) && ids.has(tb);
      }),
    };

    let nextScene = compileIllustration(
      safePartial,
      theme,
      { compactViewport: isCompact, state: resolvedState },
      this.measurer
    );
    this.streamMaxWidth = Math.max(this.streamMaxWidth, nextScene.width);
    this.streamMaxHeight = Math.max(this.streamMaxHeight, nextScene.height);
    nextScene = fitSceneToFixedCanvas(
      nextScene,
      this.streamMaxWidth,
      this.streamMaxHeight,
      partialSpec.canvas?.align || "top-left"
    );

    const prevScene = this.currentScene;
    const stageEl = this.rootEl.querySelector(".ai-ill-stage") as HTMLElement | null;

    if (!stageEl) {
      // First streaming frame: mount wrapper shell
      this.currentScene = nextScene;
      const primaryTone = theme.colors.tones.primary;
      const ctrlVarsStyle = [
        `--_ctrl-bg:${theme.colors.bg}`,
        `--_ctrl-surface:${theme.colors.surface}`,
        `--_ctrl-border:${theme.colors.border}`,
        `--_ctrl-text:${theme.colors.text}`,
        `--_ctrl-muted:${theme.colors.textMuted}`,
        `--_ctrl-primary:${primaryTone.main}`,
        `--_ctrl-primary-soft:${primaryTone.softBg}`,
        `--_ctrl-primary-border:${primaryTone.softBorder}`,
      ].join(";");
      const deckHtml =
        partialSpec.controls && partialSpec.controls.length > 0
          ? this.buildControlsDeckHtml(partialSpec.controls, resolvedState, theme)
          : "";
      const svgHtml = renderSceneGraphToSvgString(nextScene, {
        idPrefix: this.instancePrefix,
      });
      this.rootEl.innerHTML = `<div class="ai-ill-wrapper" data-mode="${theme.mode}" data-preset="${nextScene.preset}" style="${ctrlVarsStyle}">${deckHtml}<div class="ai-ill-stage">${svgHtml}</div></div>`;
      this.bindInteractiveEvents();
      return;
    }

    this.activeTransition?.cancel();
    const prevSvgEl = stageEl.querySelector(".ai-ill-svg") as SVGSVGElement | null;
    const detachedPrev = prevSvgEl
      ? (prevSvgEl.cloneNode(true) as SVGSVGElement)
      : null;

    this.currentScene = nextScene;
    stageEl.innerHTML = renderSceneGraphToSvgString(nextScene, {
      idPrefix: this.instancePrefix,
    });
    const nextSvgEl = stageEl.querySelector(".ai-ill-svg") as SVGSVGElement | null;
    if (nextSvgEl) {
      this.bindSvgHoverEvents(nextSvgEl);
      this.activeTransition = animateStepTransition(
        detachedPrev,
        nextSvgEl,
        prevScene,
        nextScene,
        { direction: "forward" }
      );
    }
  }

  private transitionSceneForStateChange(
    extraEffects?: StepEffectSpec[],
    transitionOverride?: StepTransitionType
  ): void {
    if (!this.parsedSpec || !this.rootEl) return;
    const stageEl = this.rootEl.querySelector(".ai-ill-stage") as HTMLElement | null;
    if (!stageEl) {
      this.lastRenderKey = "";
      this.render();
      return;
    }

    const isCompact = this.computeIsCompact();
    const theme = this.resolveActiveTheme();
    const resolvedState = this.state;

    let nextScene: SceneGraph;
    if (hasStepsSpec(this.parsedSpec)) {
      const compiled = compileSteppedIllustration(
        this.parsedSpec,
        theme,
        { compactViewport: isCompact, state: resolvedState },
        this.measurer
      );
      this.compiledSteps = compiled;
      this.activeStepIndex = Math.max(
        0,
        Math.min(compiled.totalSteps - 1, this.activeStepIndex)
      );
      nextScene = compiled.scenes[this.activeStepIndex];
    } else {
      this.compiledSteps = null;
      this.activeStepIndex = 0;
      nextScene = compileIllustration(
        this.parsedSpec,
        theme,
        { compactViewport: isCompact, state: resolvedState },
        this.measurer
      );
    }

    this.activeTransition?.cancel();
    const prevScene = this.currentScene;
    const prevSvgEl = stageEl.querySelector(".ai-ill-svg") as SVGSVGElement | null;
    const detachedPrev = prevSvgEl
      ? (prevSvgEl.cloneNode(true) as SVGSVGElement)
      : null;

    this.currentScene = nextScene;
    stageEl.innerHTML = renderSceneGraphToSvgString(nextScene, {
      idPrefix: this.instancePrefix,
    });
    const nextSvgEl = stageEl.querySelector(".ai-ill-svg") as SVGSVGElement | null;
    if (nextSvgEl) {
      this.bindSvgHoverEvents(nextSvgEl);
      this.activeTransition = animateStepTransition(
        detachedPrev,
        nextSvgEl,
        prevScene,
        nextScene,
        {
          direction: "forward",
          transitionOverride: transitionOverride || "morph",
          onComplete: () => {
            if (extraEffects && extraEffects.length > 0) {
              runStepEffects(nextSvgEl, nextScene, extraEffects);
            }
          },
        }
      );
    }

    this.syncControlsDeckUi(resolvedState);
    this.syncStepperUi();
    this.syncOpenLightbox();

    if (typeof CustomEvent !== "undefined") {
      this.dispatchEvent(
        new CustomEvent("statechange", {
          detail: { state: resolvedState },
          bubbles: true,
          composed: true,
        })
      );
    }
  }

  private executeActionSpec(
    action: NodeActionSpec,
    source: { kind: "control" | "node"; id: string }
  ): void {
    const prevResolved = this.state;
    let stateMutated = false;

    if (action.toggle) {
      this.userState = {
        ...this.userState,
        [action.toggle]: !Boolean(prevResolved[action.toggle]),
      };
      stateMutated = true;
    }
    if (action.set) {
      const nextPatch: Record<string, StateValue> = {};
      for (const [k, v] of Object.entries(action.set)) {
        nextPatch[k] = v;
      }
      this.userState = { ...this.userState, ...nextPatch };
      stateMutated = true;
    }

    if (stateMutated) {
      this.transitionSceneForStateChange(action.effects);
    } else if (action.gotoStep !== undefined && this.compiledSteps) {
      const targetStep =
        typeof action.gotoStep === "number"
          ? action.gotoStep
          : this.compiledSteps.stepsMeta.findIndex((m) => m.id === action.gotoStep);
      if (targetStep >= 0) {
        this.pause();
        this.goto(targetStep);
      }
    } else if (action.effects && action.effects.length > 0 && this.currentScene) {
      const svgEl = this.rootEl?.querySelector(".ai-ill-svg") as SVGSVGElement | null;
      if (svgEl) {
        runStepEffects(svgEl, this.currentScene, action.effects);
      }
    }

    if (typeof CustomEvent !== "undefined") {
      this.dispatchEvent(
        new CustomEvent("illustration-action", {
          detail: {
            source: source.kind,
            id: source.id,
            emit: action.emit,
            state: this.state,
            step: this.activeStepIndex,
          },
          bubbles: true,
          composed: true,
        })
      );
    }
  }

  private buildStepperHtml(compiled: CompiledSteppedIllustration): string {
    const idx = this.activeStepIndex;
    const total = compiled.totalSteps;
    const meta = compiled.stepsMeta[idx];

    let dotsHtml = "";
    let prevChapter: string | undefined;
    for (let i = 0; i < total; i++) {
      const m = compiled.stepsMeta[i];
      if (i > 0 && m.chapter && m.chapter !== prevChapter) {
        dotsHtml += `<span class="ai-ill-chapter-sep" aria-hidden="true"></span>`;
      }
      prevChapter = m.chapter ?? prevChapter;
      const cls = [
        "ai-ill-dot",
        i === idx ? "is-current" : i < idx ? "is-visited" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const tip = m.title || m.caption || `Step ${i + 1}`;
      dotsHtml += `<button class="${cls}" type="button" data-step-dot="${i}" aria-label="跳至第 ${i + 1} 步" title="${escapeHtmlText(tip)}"></button>`;
    }

    const hasCaption = Boolean(meta?.caption || meta?.chapter);
    const chapterPill = meta?.chapter
      ? `<span class="ai-ill-chapter-pill">${escapeHtmlText(meta.chapter)}</span>`
      : "";
    const captionText = meta?.caption
      ? `<p class="ai-ill-caption-text">${escapeHtmlText(meta.caption)}</p>`
      : "";

    return `
      <div class="ai-ill-stepper" role="region" aria-label="步骤讲解控制条">
        <div class="ai-ill-caption-bar ${hasCaption ? "" : "is-empty"}" aria-live="polite">
          ${chapterPill}${captionText}
        </div>
        <div class="ai-ill-controls-bar">
          <div class="ai-ill-nav-group">
            <button class="ai-ill-step-btn" type="button" data-step-action="first" ${idx === 0 ? "disabled" : ""} title="第一步 (Home)" aria-label="第一步">${STEP_ICONS.first}</button>
            <button class="ai-ill-step-btn" type="button" data-step-action="prev" ${idx === 0 ? "disabled" : ""} title="上一步 (←)" aria-label="上一步">${STEP_ICONS.prev}</button>
            <button class="ai-ill-step-btn ${this.playing ? "is-playing" : ""}" type="button" data-step-action="toggle-play" title="${this.playing ? "暂停 (Space)" : "自动播放 (Space)"}" aria-label="${this.playing ? "暂停" : "自动播放"}">${this.playing ? STEP_ICONS.pause : STEP_ICONS.play}</button>
            <button class="ai-ill-step-btn" type="button" data-step-action="next" ${idx >= total - 1 && !this.isLoopEnabled() ? "disabled" : ""} title="下一步 (→)" aria-label="下一步">${STEP_ICONS.next}</button>
            <button class="ai-ill-step-btn" type="button" data-step-action="last" ${idx >= total - 1 ? "disabled" : ""} title="最后一步 (End)" aria-label="最后一步">${STEP_ICONS.last}</button>
          </div>
          <div class="ai-ill-dots" role="tablist" aria-label="步骤进度">${dotsHtml}</div>
          <div class="ai-ill-step-counter">${idx + 1} / ${total}</div>
        </div>
      </div>
    `;
  }

  private syncStepperUi(): void {
    if (!this.rootEl || !this.compiledSteps) return;
    const stepper = this.rootEl.querySelector(".ai-ill-stepper");
    if (!stepper) return;

    const idx = this.activeStepIndex;
    const total = this.compiledSteps.totalSteps;
    const meta = this.compiledSteps.stepsMeta[idx];

    const captionBar = stepper.querySelector(".ai-ill-caption-bar");
    if (captionBar) {
      const hasCaption = Boolean(meta?.caption || meta?.chapter);
      captionBar.classList.toggle("is-empty", !hasCaption);
      const chapterPill = meta?.chapter
        ? `<span class="ai-ill-chapter-pill">${escapeHtmlText(meta.chapter)}</span>`
        : "";
      const captionText = meta?.caption
        ? `<p class="ai-ill-caption-text">${escapeHtmlText(meta.caption)}</p>`
        : "";
      captionBar.innerHTML = `${chapterPill}${captionText}`;
    }

    const firstBtn = stepper.querySelector<HTMLButtonElement>('[data-step-action="first"]');
    const prevBtn = stepper.querySelector<HTMLButtonElement>('[data-step-action="prev"]');
    const playBtn = stepper.querySelector<HTMLButtonElement>('[data-step-action="toggle-play"]');
    const nextBtn = stepper.querySelector<HTMLButtonElement>('[data-step-action="next"]');
    const lastBtn = stepper.querySelector<HTMLButtonElement>('[data-step-action="last"]');
    if (firstBtn) firstBtn.disabled = idx === 0;
    if (prevBtn) prevBtn.disabled = idx === 0;
    if (nextBtn) nextBtn.disabled = idx >= total - 1 && !this.isLoopEnabled();
    if (lastBtn) lastBtn.disabled = idx >= total - 1;
    if (playBtn) {
      playBtn.classList.toggle("is-playing", this.playing);
      playBtn.innerHTML = this.playing ? STEP_ICONS.pause : STEP_ICONS.play;
      playBtn.title = this.playing ? "暂停 (Space)" : "自动播放 (Space)";
    }

    stepper.querySelectorAll<HTMLButtonElement>("[data-step-dot]").forEach((dot) => {
      const di = Number(dot.getAttribute("data-step-dot"));
      dot.classList.toggle("is-current", di === idx);
      dot.classList.toggle("is-visited", di < idx);
    });

    const counter = stepper.querySelector(".ai-ill-step-counter");
    if (counter) counter.textContent = `${idx + 1} / ${total}`;
  }

  private syncOpenLightbox(): void {
    if (!this.modalHostEl || !this.currentScene) return;
    const openModalCanvas = this.modalHostEl.querySelector(
      ".ai-ill-modal-canvas"
    ) as HTMLElement | null;
    if (openModalCanvas) {
      openModalCanvas.innerHTML = renderSceneGraphToSvgString(this.currentScene, {
        idPrefix: `${this.instancePrefix}-modal`,
      });
    }
    const modalCaption = this.modalHostEl.querySelector(
      ".ai-ill-modal-caption"
    ) as HTMLElement | null;
    if (modalCaption) {
      const cap = this.currentScene.step?.caption || "";
      const counter = this.compiledSteps
        ? `[${this.activeStepIndex + 1}/${this.compiledSteps.totalSteps}] `
        : "";
      modalCaption.textContent = cap ? `${counter}${cap}` : counter.trim();
      modalCaption.style.display = modalCaption.textContent ? "" : "none";
    }
  }

  public render(): void {
    this.ensureShadowStructure();
    if (!this.parsedSpec && !this.parseError) {
      this.loadSpecFromDom(false);
    }
    if (this.parseError) {
      this.lastRenderKey = "";
      this.renderError("Spec Parse Error:", this.parseError);
      return;
    }
    if (!this.parsedSpec || !this.rootEl) return;

    const validation = validateIllustrationSpec(this.parsedSpec);
    if (!validation.valid || !validation.spec) {
      this.lastRenderKey = "";
      this.renderError(
        "Invalid IllustrationSpec:",
        validation.errors.join("\n")
      );
      return;
    }

    const presetAttr = this.getAttribute("preset");
    const validPresetAttr =
      presetAttr && VALID_PRESET_STYLES.has(presetAttr)
        ? (presetAttr as PresetStyle)
        : undefined;
    const activePreset =
      this.overridePreset ||
      validPresetAttr ||
      validation.spec.style?.preset ||
      undefined;

    const isCompact = this.computeIsCompact();
    const showToolbar = this.getAttribute("toolbar") !== "false";
    const showControls = this.getAttribute("controls") !== "false";
    const themeFp = computeThemeFingerprint(this);

    // Preserve SSR pixel dimensions on initial non-compact hydration for Zero-CLS parity
    const hasSsrDimensions =
      this.hasAttribute("data-ssr-width") &&
      this.hasAttribute("data-ssr-height");
    const useSsrMeasurer =
      hasSsrDimensions &&
      !isCompact &&
      this.forceCompact === undefined &&
      this.overridePreset === undefined;

    const renderKey = [
      activePreset || "",
      isCompact ? "1" : "0",
      showToolbar ? "1" : "0",
      showControls ? "1" : "0",
      useSsrMeasurer ? "1" : "0",
      themeFp,
    ].join("::");

    if (renderKey === this.lastRenderKey && this.currentScene) {
      return;
    }

    this.activeTransition?.cancel();
    this.activeTransition = undefined;

    const theme = resolveThemeTokens(
      this,
      activePreset,
      validation.spec.style?.roughness
    );

    const activeMeasurer = useSsrMeasurer
      ? this.headlessMeasurer
      : this.measurer;
    const resolvedState = resolveInitialControlState(
      validation.spec.controls,
      this.userState
    );

    let scene: SceneGraph;
    if (hasStepsSpec(validation.spec)) {
      const compiled = compileSteppedIllustration(
        validation.spec,
        theme,
        { compactViewport: isCompact, state: resolvedState },
        activeMeasurer
      );
      this.compiledSteps = compiled;
      if (!this.hasInitializedStep) {
        this.activeStepIndex = this.resolveInitialStep(compiled.totalSteps);
        this.hasInitializedStep = true;
      } else {
        this.activeStepIndex = Math.max(
          0,
          Math.min(compiled.totalSteps - 1, this.activeStepIndex)
        );
      }
      scene = compiled.scenes[this.activeStepIndex];
      if (!this.hasAttribute("tabindex") && typeof this.setAttribute === "function") {
        this.setAttribute("tabindex", "0");
      }
    } else {
      this.compiledSteps = null;
      this.activeStepIndex = 0;
      scene = compileIllustration(
        validation.spec,
        theme,
        { compactViewport: isCompact, state: resolvedState },
        activeMeasurer
      );
    }

    this.currentScene = scene;
    this.lastRenderKey = renderKey;

    const svgHtml = renderSceneGraphToSvgString(scene, {
      idPrefix: this.instancePrefix,
    });
    const isAltPreset = scene.preset !== "clean";
    const presetLabel =
      scene.preset === "sketch"
        ? "✎ Sketch"
        : scene.preset === "blueprint"
        ? "⊞ Blueprint"
        : "◇ Clean";

    const isStepped =
      this.compiledSteps !== null && this.compiledSteps.totalSteps > 1;
    const hasInteractiveControls =
      showControls &&
      Array.isArray(validation.spec.controls) &&
      validation.spec.controls.length > 0;
    const primaryTone = theme.colors.tones.primary;
    const ctrlVarsStyle = [
      `--_ctrl-bg:${theme.colors.bg}`,
      `--_ctrl-surface:${theme.colors.surface}`,
      `--_ctrl-border:${theme.colors.border}`,
      `--_ctrl-text:${theme.colors.text}`,
      `--_ctrl-muted:${theme.colors.textMuted}`,
      `--_ctrl-primary:${primaryTone.main}`,
      `--_ctrl-primary-soft:${primaryTone.softBg}`,
      `--_ctrl-primary-border:${primaryTone.softBorder}`,
    ].join(";");

    this.rootEl.innerHTML = `
      <div class="ai-ill-wrapper" data-mode="${theme.mode}" data-preset="${scene.preset}" style="${ctrlVarsStyle}">
        ${
          hasInteractiveControls && validation.spec.controls
            ? this.buildControlsDeckHtml(
                validation.spec.controls,
                resolvedState,
                theme
              )
            : ""
        }
        ${
          showToolbar
            ? `<div class="ai-ill-toolbar" role="toolbar" aria-label="Illustration controls">
                <button class="ai-ill-btn ${isAltPreset ? "is-active" : ""}" data-action="toggle-preset" title="切换扁平 (Clean) / 手绘 (Sketch) / 工程蓝图 (Blueprint) 风格">
                  ${presetLabel}
                </button>
                <button class="ai-ill-btn ${isCompact ? "is-active" : ""}" data-action="toggle-compact" title="切换桌面横向 / 移动端纵向重排">
                  ${isCompact ? "↕ 纵排" : "↔ 横排"}
                </button>
                <button class="ai-ill-btn" data-action="fullscreen" title="全屏缩放预览">
                  ⤢ 预览
                </button>
                <button class="ai-ill-btn" data-action="export-png" title="导出当前主题高清 2x PNG">
                  ⬇ PNG
                </button>
                <button class="ai-ill-btn" data-action="copy-svg" title="复制 SVG 源码">
                  ⧉ SVG
                </button>
              </div>`
            : ""
        }
        <div class="ai-ill-stage">${svgHtml}</div>
        ${
          isStepped && showControls && this.compiledSteps
            ? this.buildStepperHtml(this.compiledSteps)
            : ""
        }
      </div>
    `;

    this.syncOpenLightbox();
    this.bindInteractiveEvents();

    const autoplayMode = this.getAutoplayMode();
    if (
      isStepped &&
      !this.playing &&
      !this.autoplayTriggered &&
      (autoplayMode === "always" ||
        (autoplayMode === "inview" && this.isInView))
    ) {
      this.autoplayTriggered = true;
      this.play();
    }
  }

  private bindSvgHoverEvents(svgEl: SVGSVGElement): void {
    const scene = this.currentScene;
    if (!scene) return;
    const adjacency = scene.adjacency;
    const baseStepVisuals = resolveStepVisualSets(scene);

    const restoreBaseStepFocus = () => {
      const allNodes = svgEl.querySelectorAll<SVGGElement>(".ai-ill-node");
      const allEdges = svgEl.querySelectorAll<SVGGElement>(".ai-ill-edge");
      const allEdgeLabels = svgEl.querySelectorAll<SVGGElement>(
        ".ai-ill-edge-label"
      );
      const allAnchors =
        svgEl.querySelectorAll<SVGElement>(".ai-ill-subanchor");
      const allCalloutLinks = svgEl.querySelectorAll<SVGGElement>(
        ".ai-ill-callout-link"
      );

      if (!baseStepVisuals.hasFocus) {
        svgEl.classList.remove("has-focus");
        allNodes.forEach((el) =>
          el.classList.remove("is-active", "is-dimmed")
        );
        allEdges.forEach((el) =>
          el.classList.remove("is-active", "is-dimmed")
        );
        allEdgeLabels.forEach((el) =>
          el.classList.remove("is-active", "is-dimmed")
        );
        allAnchors.forEach((el) => el.classList.remove("is-active"));
        allCalloutLinks.forEach((el) =>
          el.classList.remove("is-active", "is-dimmed")
        );
        return;
      }

      svgEl.classList.add("has-focus");
      allNodes.forEach((el) => {
        const nid = el.getAttribute("data-node-id") || "";
        el.classList.toggle("is-active", baseStepVisuals.focusNodes.has(nid));
        el.classList.toggle("is-dimmed", !baseStepVisuals.focusNodes.has(nid));
      });
      allEdges.forEach((el) => {
        const eid = el.getAttribute("data-edge-id") || "";
        el.classList.toggle("is-active", baseStepVisuals.focusEdges.has(eid));
        el.classList.toggle("is-dimmed", !baseStepVisuals.focusEdges.has(eid));
      });
      allEdgeLabels.forEach((el) => {
        const eid = el.getAttribute("data-edge-id") || "";
        el.classList.toggle("is-active", baseStepVisuals.focusEdges.has(eid));
        el.classList.toggle("is-dimmed", !baseStepVisuals.focusEdges.has(eid));
      });
      allAnchors.forEach((el) => {
        const aid = el.getAttribute("data-anchor-id") || "";
        el.classList.toggle("is-active", baseStepVisuals.focusAnchors.has(aid));
      });
      allCalloutLinks.forEach((el) => {
        const nid = el.getAttribute("data-node-id") || "";
        el.classList.toggle("is-active", baseStepVisuals.focusNodes.has(nid));
        el.classList.toggle("is-dimmed", !baseStepVisuals.focusNodes.has(nid));
      });
    };

    const applyFocus = (focusKey: string | null) => {
      if (!focusKey || !adjacency[focusKey]) {
        restoreBaseStepFocus();
        return;
      }

      const allNodes = svgEl.querySelectorAll<SVGGElement>(".ai-ill-node");
      const allEdges = svgEl.querySelectorAll<SVGGElement>(".ai-ill-edge");
      const allEdgeLabels = svgEl.querySelectorAll<SVGGElement>(
        ".ai-ill-edge-label"
      );
      const allAnchors =
        svgEl.querySelectorAll<SVGElement>(".ai-ill-subanchor");
      const allCalloutLinks = svgEl.querySelectorAll<SVGGElement>(
        ".ai-ill-callout-link"
      );

      const activeSet = adjacency[focusKey];
      svgEl.classList.add("has-focus");

      allNodes.forEach((el) => {
        const nid = el.getAttribute("data-node-id") || "";
        if (activeSet.nodeIds.has(nid)) {
          el.classList.add("is-active");
          el.classList.remove("is-dimmed");
        } else {
          el.classList.add("is-dimmed");
          el.classList.remove("is-active");
        }
      });

      allEdges.forEach((el) => {
        const eid = el.getAttribute("data-edge-id") || "";
        if (activeSet.edgeIds.has(eid)) {
          el.classList.add("is-active");
          el.classList.remove("is-dimmed");
        } else {
          el.classList.add("is-dimmed");
          el.classList.remove("is-active");
        }
      });

      allEdgeLabels.forEach((el) => {
        const eid = el.getAttribute("data-edge-id") || "";
        if (activeSet.edgeIds.has(eid)) {
          el.classList.add("is-active");
          el.classList.remove("is-dimmed");
        } else {
          el.classList.add("is-dimmed");
          el.classList.remove("is-active");
        }
      });

      allAnchors.forEach((el) => {
        const aid = el.getAttribute("data-anchor-id") || "";
        if (activeSet.anchorIds.has(aid)) {
          el.classList.add("is-active");
        } else {
          el.classList.remove("is-active");
        }
      });

      allCalloutLinks.forEach((el) => {
        const nid = el.getAttribute("data-node-id") || "";
        if (activeSet.nodeIds.has(nid)) {
          el.classList.add("is-active");
          el.classList.remove("is-dimmed");
        } else {
          el.classList.add("is-dimmed");
          el.classList.remove("is-active");
        }
      });
    };

    // Sub-anchor hover takes priority over parent node hover
    svgEl.addEventListener("mouseover", (e) => {
      if (this.playing) return;
      const target = e.target as Element | null;
      if (!target) return;

      const subAnchorEl = target.closest("[data-anchor-id]");
      if (subAnchorEl) {
        const aid = subAnchorEl.getAttribute("data-anchor-id");
        if (aid && adjacency[aid] && adjacency[aid].edgeIds.size > 0) {
          applyFocus(aid);
          return;
        }
      }

      const edgeEl = target.closest("[data-edge-id]");
      if (edgeEl) {
        applyFocus(edgeEl.getAttribute("data-edge-id"));
        return;
      }

      const nodeEl = target.closest("[data-node-id]");
      if (nodeEl) {
        const nid = nodeEl.getAttribute("data-node-id");
        if (
          nid &&
          adjacency[nid] &&
          (adjacency[nid].edgeIds.size > 0 || adjacency[nid].nodeIds.size > 1)
        ) {
          applyFocus(nid);
          return;
        }
      }

      applyFocus(null);
    });

    svgEl.addEventListener("mouseleave", () => {
      applyFocus(null);
    });
  }

  private bindInteractiveEvents(): void {
    if (!this.rootEl) return;
    const svgEl = this.rootEl.querySelector(".ai-ill-svg") as SVGSVGElement | null;
    if (svgEl && this.currentScene) {
      this.bindSvgHoverEvents(svgEl);
    }

    // In-canvas clickable node dispatch
    const stageEl = this.rootEl.querySelector(".ai-ill-stage");
    stageEl?.addEventListener("click", (e) => {
      let cur = (e.target as Element | null)?.closest("[data-node-id]") as Element | null;
      while (cur) {
        const nid = cur.getAttribute("data-node-id");
        if (nid) {
          const act = this.findNodeAction(nid);
          if (act) {
            this.executeActionSpec(act, { kind: "node", id: nid });
            return;
          }
        }
        cur = cur.parentElement?.closest("[data-node-id]") || null;
      }
    });

    // Interactive simulation controls deck
    const controlsDeck = this.rootEl.querySelector(".ai-ill-controls-deck");
    controlsDeck?.addEventListener("click", (e) => {
      const target = e.target as Element | null;
      if (!target) return;

      const tabBtn = target.closest("[data-ctrl-tab]") as HTMLElement | null;
      if (tabBtn) {
        const cid = tabBtn.getAttribute("data-ctrl-tab");
        const val = tabBtn.getAttribute("data-ctrl-val");
        if (cid && val !== null && this.state[cid] !== val) {
          this.userState = { ...this.userState, [cid]: val };
          this.transitionSceneForStateChange();
        }
        return;
      }

      const toggleBtn = target.closest("[data-ctrl-toggle]") as HTMLElement | null;
      if (toggleBtn) {
        const cid = toggleBtn.getAttribute("data-ctrl-toggle");
        if (cid) {
          this.userState = { ...this.userState, [cid]: !Boolean(this.state[cid]) };
          this.transitionSceneForStateChange();
        }
        return;
      }

      const actBtn = target.closest("[data-ctrl-action]") as HTMLElement | null;
      if (actBtn) {
        const cid = actBtn.getAttribute("data-ctrl-action");
        const ctrl = this.parsedSpec?.controls?.find(
          (c): c is ActionControlSpec => c.id === cid && c.type === "action"
        );
        if (ctrl) {
          this.executeActionSpec(ctrl, { kind: "control", id: ctrl.id });
        }
      }
    });

    controlsDeck?.addEventListener("change", (e) => {
      const sel = (e.target as Element | null)?.closest(
        "[data-ctrl-select]"
      ) as HTMLSelectElement | null;
      if (sel) {
        const cid = sel.getAttribute("data-ctrl-select");
        if (cid) {
          this.userState = { ...this.userState, [cid]: sel.value };
          this.transitionSceneForStateChange();
        }
      }
    });

    controlsDeck?.addEventListener("input", (e) => {
      const slider = (e.target as Element | null)?.closest(
        "[data-ctrl-slider]"
      ) as HTMLInputElement | null;
      if (slider) {
        const cid = slider.getAttribute("data-ctrl-slider");
        const num = Number(slider.value);
        if (cid && Number.isFinite(num) && this.state[cid] !== num) {
          this.userState = { ...this.userState, [cid]: num };
          this.transitionSceneForStateChange();
        }
      }
    });

    // Toolbar actions
    const toolbar = this.rootEl.querySelector(".ai-ill-toolbar");
    toolbar?.addEventListener("click", (e) => {
      const btn = (e.target as Element).closest(
        "[data-action]"
      ) as HTMLElement | null;
      if (!btn) return;
      const action = btn.getAttribute("data-action");

      if (action === "toggle-preset") {
        const current = this.currentScene?.preset || "clean";
        this.overridePreset =
          current === "clean"
            ? "sketch"
            : current === "sketch"
            ? "blueprint"
            : "clean";
        this.lastRenderKey = "";
        this.render();
      } else if (action === "toggle-compact") {
        this.forceCompact = !this.computeIsCompact();
        this.lastRenderKey = "";
        this.render();
      } else if (action === "fullscreen") {
        this.openFullscreenLightbox();
      } else if (action === "export-png") {
        this.exportCurrentThemePng(btn);
      } else if (action === "copy-svg") {
        this.copyCurrentSvg(btn);
      }
    });

    // Stepper controls
    const stepper = this.rootEl.querySelector(".ai-ill-stepper");
    stepper?.addEventListener("click", (e) => {
      const target = e.target as Element;
      const dotBtn = target.closest("[data-step-dot]") as HTMLElement | null;
      if (dotBtn) {
        const idx = Number(dotBtn.getAttribute("data-step-dot"));
        if (Number.isInteger(idx)) {
          this.pause();
          this.goto(idx);
        }
        return;
      }

      const actBtn = target.closest("[data-step-action]") as HTMLElement | null;
      if (!actBtn) return;
      const act = actBtn.getAttribute("data-step-action");
      if (act === "first") {
        this.pause();
        this.goto(0, { direction: "jump" });
      } else if (act === "prev") {
        this.pause();
        this.prev();
      } else if (act === "next") {
        this.pause();
        this.next();
      } else if (act === "last" && this.compiledSteps) {
        this.pause();
        this.goto(this.compiledSteps.totalSteps - 1, { direction: "jump" });
      } else if (act === "toggle-play") {
        if (this.playing) this.pause();
        else this.play();
      }
    });
  }

  private closeFullscreenLightbox(): void {
    this.lightboxAbort?.abort();
    this.lightboxAbort = undefined;
    if (this.modalHostEl) {
      this.modalHostEl.textContent = "";
    }
  }

  private openFullscreenLightbox(): void {
    if (!this.currentScene || !this.modalHostEl) return;
    this.closeFullscreenLightbox();

    const abortController = new AbortController();
    this.lightboxAbort = abortController;
    const { signal } = abortController;

    const svgHtml = renderSceneGraphToSvgString(this.currentScene, {
      idPrefix: `${this.instancePrefix}-modal`,
    });
    const isStepped =
      this.compiledSteps !== null && this.compiledSteps.totalSteps > 1;
    const stepControlsHtml = isStepped
      ? `<button class="ai-ill-btn" data-modal-action="prev-step">◀ 上一步</button>
         <button class="ai-ill-btn" data-modal-action="next-step">下一步 ▶</button>`
      : "";
    const initialCaption = this.currentScene.step?.caption
      ? `[${this.activeStepIndex + 1}/${this.compiledSteps?.totalSteps || 1}] ${this.currentScene.step.caption}`
      : "";

    const modal = document.createElement("div");
    modal.className = "ai-ill-modal";
    modal.innerHTML = `
      <div class="ai-ill-modal-header">
        ${stepControlsHtml}
        <button class="ai-ill-btn" data-modal-action="reset">100% 重置</button>
        <button class="ai-ill-btn" data-modal-action="close">✕ 关闭 (Esc)</button>
      </div>
      <div class="ai-ill-modal-viewport">
        <div class="ai-ill-modal-canvas" style="transform-origin: center center; transition: transform 0.05s linear; width: min(90vw, ${this.currentScene.width * 1.25}px);">
          ${svgHtml}
        </div>
      </div>
      ${
        isStepped
          ? `<div class="ai-ill-modal-caption" style="${initialCaption ? "" : "display:none;"}">${escapeHtmlText(initialCaption)}</div>`
          : ""
      }
    `;

    let scale = 1;
    let tx = 0;
    let ty = 0;
    let dragging = false;
    let startX = 0;
    let startY = 0;

    const canvasEl = modal.querySelector(".ai-ill-modal-canvas") as HTMLElement;
    const viewportEl = modal.querySelector(
      ".ai-ill-modal-viewport"
    ) as HTMLElement;

    const updateTransform = () => {
      canvasEl.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    };

    viewportEl.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.9;
        scale = Math.max(0.4, Math.min(4, scale * factor));
        updateTransform();
      },
      { passive: false, signal }
    );

    viewportEl.addEventListener(
      "mousedown",
      (e) => {
        dragging = true;
        startX = e.clientX - tx;
        startY = e.clientY - ty;
      },
      { signal }
    );

    window.addEventListener(
      "mousemove",
      (e) => {
        if (!dragging) return;
        tx = e.clientX - startX;
        ty = e.clientY - startY;
        updateTransform();
      },
      { signal }
    );

    window.addEventListener(
      "mouseup",
      () => {
        dragging = false;
      },
      { signal }
    );

    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          this.closeFullscreenLightbox();
        } else if (isStepped && e.key === "ArrowRight") {
          e.preventDefault();
          this.next();
        } else if (isStepped && e.key === "ArrowLeft") {
          e.preventDefault();
          this.prev();
        }
      },
      { signal }
    );

    modal.addEventListener(
      "click",
      (e) => {
        const target = e.target as HTMLElement;
        const act = target.getAttribute("data-modal-action");
        if (act === "close" || target === modal) {
          this.closeFullscreenLightbox();
        } else if (act === "reset") {
          scale = 1;
          tx = 0;
          ty = 0;
          updateTransform();
        } else if (act === "prev-step") {
          this.prev();
        } else if (act === "next-step") {
          this.next();
        }
      },
      { signal }
    );

    this.modalHostEl.appendChild(modal);
  }

  private flashButtonFeedback(
    btn: HTMLElement,
    message: string,
    durationMs = 1500
  ): void {
    const original = btn.dataset.origLabel || btn.textContent || "";
    btn.dataset.origLabel = original;
    btn.textContent = message;
    setTimeout(() => {
      btn.textContent = original;
    }, durationMs);
  }

  private async copyCurrentSvg(btn: HTMLElement): Promise<void> {
    if (!this.currentScene) return;
    const svgString = renderSceneGraphToSvgString(this.currentScene, {
      idPrefix: `ill-${Date.now().toString(36)}`,
    });
    try {
      await navigator.clipboard.writeText(svgString);
      this.flashButtonFeedback(btn, "✓ 已复制", 1400);
    } catch {
      this.flashButtonFeedback(btn, "⚠ 复制失败", 1600);
    }
  }

  private exportCurrentThemePng(btn: HTMLElement): void {
    if (!this.currentScene) return;
    const scene = this.currentScene;
    // Note: SVG rendered inside <img> is sandboxed by browsers and will not fetch external @font-face files;
    // standard system/fallback font stacks from ThemeTokens are used automatically.
    const svgString = renderSceneGraphToSvgString(scene, {
      idPrefix: `${this.instancePrefix}-png`,
    });
    const scale = computeSafePngExportScale(scene.width, scene.height, 2);

    const blob = new Blob([svgString], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const img = new Image();

    img.onerror = () => {
      URL.revokeObjectURL(url);
      this.flashButtonFeedback(btn, "⚠ 导出失败", 1800);
    };

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(scene.width * scale));
        canvas.height = Math.max(1, Math.round(scene.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          this.flashButtonFeedback(btn, "⚠ 导出失败", 1800);
          return;
        }

        ctx.fillStyle = scene.theme.colors.bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        canvas.toBlob((pngBlob) => {
          if (!pngBlob) {
            this.flashButtonFeedback(btn, "⚠ 导出失败", 1800);
            return;
          }
          const dlUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement("a");
          a.href = dlUrl;
          a.download = `${(scene.title || "illustration").replace(/\s+/g, "-").toLowerCase()}-${scene.theme.mode}.png`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
          this.flashButtonFeedback(btn, "✓ PNG", 1400);
        }, "image/png");
      } catch {
        this.flashButtonFeedback(btn, "⚠ 导出失败", 1800);
      } finally {
        URL.revokeObjectURL(url);
      }
    };

    img.src = url;
  }
}

export function registerAiIllustrationElement(
  tagName = "ai-illustration"
): void {
  if (typeof window !== "undefined" && typeof customElements !== "undefined") {
    if (!customElements.get(tagName)) {
      customElements.define(tagName, AiIllustrationElement);
    }
  }
}
