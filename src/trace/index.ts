/**
 * millus/trace — Build-Time Programmatic Step Trace Recorder
 *
 * Inspired by Remotion's "programmatic media" philosophy: run real algorithms or state machines
 * at build time in TypeScript/Node to emit 100% pure, declarative IllustrationSpec JSON
 * with zero runtime overhead on static sites.
 */

import type {
  ArrayItemSpec,
  ArrayPointerSpec,
  CodeBlockElementSpec,
  ElementSpec,
  IllustrationSpec,
  PlaybackSpec,
  SemanticTone,
  SequenceElementSpec,
  StepAddItemSpec,
  StepDeltaOpSpec,
  StepEffectSpec,
  StepPersistenceMode,
  StepSpec,
  StepTimingSpec,
  StepTransitionType,
  TableCellInput,
} from "../schema/spec.ts";
import { serializeSpecToDsl } from "../dsl/index.ts";

export interface StepBuilder {
  id(id: string): StepBuilder;
  title(title: string): StepBuilder;
  chapter(chapter: string): StepBuilder;
  caption(caption: string): StepBuilder;
  duration(ms: number): StepBuilder;
  transition(type: StepTransitionType, timing?: StepTimingSpec): StepBuilder;
  update(targetId: string, patch: Record<string, unknown>): StepBuilder;
  op(delta: StepDeltaOpSpec): StepBuilder;
  push(targetId: string, item: string | ArrayItemSpec): StepBuilder;
  unshift(targetId: string, item: string | ArrayItemSpec): StepBuilder;
  pop(targetId: string): StepBuilder;
  ptr(targetId: string, pointer: ArrayPointerSpec): StepBuilder;
  appendRow(targetId: string, row: TableCellInput[]): StepBuilder;
  add(...items: StepAddItemSpec[]): StepBuilder;
  remove(...ids: string[]): StepBuilder;
  focus(targets: string[] | null, persistence?: StepPersistenceMode): StepBuilder;
  highlight(
    targets: string[] | null,
    persistence?: StepPersistenceMode
  ): StepBuilder;
  travel(
    edgeId: string,
    opts?: { label?: string; tone?: SemanticTone; delay?: number; duration?: number }
  ): StepBuilder;
  pulse(
    targetId: string,
    opts?: { tone?: SemanticTone; delay?: number; duration?: number }
  ): StepBuilder;
  draw(edgeId: string, opts?: { delay?: number; duration?: number }): StepBuilder;
  effect(effect: StepEffectSpec): StepBuilder;
}

export interface TraceRecorder {
  step(caption: string, build?: (s: StepBuilder) => void): TraceRecorder;
  step(spec: StepSpec): TraceRecorder;
  toSpec(): IllustrationSpec;
  /** Emits compact, streaming-first Millus DSL (`.mil`) */
  toDsl(): string;
  /** @deprecated Prefer `toDsl()` or `toSpec()` */
  toJson(indent?: number): string;
}

function cloneJson<T>(val: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(val);
    } catch {
      // Fallback for reactive Proxy objects
    }
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

/**
 * Creates a build-time trace recorder over a base `IllustrationSpec`.
 */
export function createTrace(
  baseSpec: IllustrationSpec,
  playback?: PlaybackSpec
): TraceRecorder {
  const steps: StepSpec[] = Array.isArray(baseSpec.steps)
    ? cloneJson(baseSpec.steps)
    : [];

  const recorder: TraceRecorder = {
    step(
      captionOrSpec: string | StepSpec,
      build?: (s: StepBuilder) => void
    ): TraceRecorder {
      if (typeof captionOrSpec !== "string") {
        steps.push(cloneJson(captionOrSpec));
        return recorder;
      }

      const st: StepSpec = { caption: captionOrSpec };
      const ensureUpdate = () => {
        if (!st.update) st.update = {};
        return st.update;
      };
      const ensureAdd = () => {
        if (!st.add) st.add = [];
        return st.add;
      };
      const ensureRemove = () => {
        if (!st.remove) st.remove = [];
        return st.remove;
      };
      const ensureEffects = () => {
        if (!st.effects) st.effects = [];
        return st.effects;
      };
      const ensureOps = () => {
        if (!st.ops) st.ops = [];
        return st.ops;
      };

      const builder: StepBuilder = {
        id(v) {
          st.id = v;
          return builder;
        },
        title(v) {
          st.title = v;
          return builder;
        },
        chapter(v) {
          st.chapter = v;
          return builder;
        },
        caption(v) {
          st.caption = v;
          return builder;
        },
        duration(ms) {
          st.duration = ms;
          return builder;
        },
        transition(type, timing) {
          st.transition = type;
          if (timing) st.timing = { ...timing };
          return builder;
        },
        update(targetId, patch) {
          const u = ensureUpdate();
          u[targetId] = { ...(u[targetId] || {}), ...cloneJson(patch) };
          return builder;
        },
        op(delta) {
          ensureOps().push(cloneJson(delta));
          return builder;
        },
        push(targetId, item) {
          ensureOps().push({ op: "push", target: targetId, item: cloneJson(item) });
          return builder;
        },
        unshift(targetId, item) {
          ensureOps().push({
            op: "unshift",
            target: targetId,
            item: cloneJson(item),
          });
          return builder;
        },
        pop(targetId) {
          ensureOps().push({ op: "pop", target: targetId });
          return builder;
        },
        ptr(targetId, pointer) {
          ensureOps().push({
            op: "setPointer",
            target: targetId,
            pointer: cloneJson(pointer),
          });
          return builder;
        },
        appendRow(targetId, row) {
          ensureOps().push({
            op: "appendRow",
            target: targetId,
            row: cloneJson(row),
          });
          return builder;
        },
        add(...items) {
          ensureAdd().push(...items.map((it) => cloneJson(it)));
          return builder;
        },
        remove(...ids) {
          ensureRemove().push(...ids);
          return builder;
        },
        focus(targets, persistence) {
          st.focus = targets === null ? null : [...targets];
          if (persistence) st.focusPersistence = persistence;
          return builder;
        },
        highlight(targets, persistence) {
          st.highlight = targets === null ? null : [...targets];
          if (persistence) st.highlightPersistence = persistence;
          return builder;
        },
        travel(edgeId, opts = {}) {
          ensureEffects().push({
            travel: edgeId,
            token:
              opts.label !== undefined || opts.tone !== undefined
                ? { label: opts.label, tone: opts.tone }
                : undefined,
            delay: opts.delay,
            duration: opts.duration,
          });
          return builder;
        },
        pulse(targetId, opts = {}) {
          ensureEffects().push({
            pulse: targetId,
            tone: opts.tone,
            delay: opts.delay,
            duration: opts.duration,
          });
          return builder;
        },
        draw(edgeId, opts = {}) {
          ensureEffects().push({
            draw: edgeId,
            delay: opts.delay,
            duration: opts.duration,
          });
          return builder;
        },
        effect(eff) {
          ensureEffects().push(cloneJson(eff));
          return builder;
        },
      };

      if (build) build(builder);
      steps.push(st);
      return recorder;
    },

    toSpec(): IllustrationSpec {
      const out = cloneJson(baseSpec);
      if (playback) {
        out.playback = { ...(out.playback || {}), ...cloneJson(playback) };
      }
      out.steps = cloneJson(steps);
      return out;
    },

    toDsl(): string {
      return serializeSpecToDsl(recorder.toSpec());
    },

    toJson(indent = 2): string {
      return JSON.stringify(recorder.toSpec(), null, indent);
    },
  };

  return recorder;
}

function findElement(
  elements: ElementSpec[],
  targetId: string
): ElementSpec | undefined {
  for (const el of elements) {
    if (el.id === targetId) return el;
    if ("children" in el && Array.isArray(el.children)) {
      const hit = findElement(el.children, targetId);
      if (hit) return hit;
    }
  }
  return undefined;
}

/**
 * Generates progressive walkthrough steps from a `sequence` element's messages.
 */
export function stepsFromSequence(
  baseSpec: IllustrationSpec,
  sequenceId: string
): IllustrationSpec {
  const target = findElement(baseSpec.elements, sequenceId);
  if (!target || target.type !== "sequence") {
    throw new Error(`stepsFromSequence: element "${sequenceId}" is not a sequence.`);
  }
  const seq = target as SequenceElementSpec;
  const fullMessages = cloneJson(seq.messages);
  const spec = cloneJson(baseSpec);
  const trace = createTrace(spec);

  fullMessages.forEach((msg, idx) => {
    const caption = msg.note
      ? `${msg.from} → ${msg.to}: ${msg.label}（${msg.note}）`
      : `${msg.from} → ${msg.to}: ${msg.label}`;
    trace.step(caption, (s) => {
      s.id(`seq_msg_${idx + 1}`)
        .update(sequenceId, { messages: fullMessages.slice(0, idx + 1) })
        .highlight([`${sequenceId}.msg_${idx + 1}`])
        .pulse(`${sequenceId}.msg_${idx + 1}`, { tone: msg.tone || "primary" });
    });
  });

  return trace.toSpec();
}

/**
 * Generates line-by-line walkthrough steps from a `code-block` element's `highlightLines`.
 */
export function stepsFromCodeBlock(
  baseSpec: IllustrationSpec,
  codeBlockId: string,
  captionsByLine?: Record<number, string>
): IllustrationSpec {
  const target = findElement(baseSpec.elements, codeBlockId);
  if (!target || target.type !== "code-block") {
    throw new Error(`stepsFromCodeBlock: element "${codeBlockId}" is not a code-block.`);
  }
  const cb = target as CodeBlockElementSpec;
  const lines = cb.code.split("\n");
  const targetLines =
    cb.highlightLines && cb.highlightLines.length > 0
      ? cb.highlightLines
      : lines.map((_, idx) => idx + 1);

  const trace = createTrace(baseSpec);
  for (const lineNum of targetLines) {
    const lineText = (lines[lineNum - 1] || "").trim();
    const caption =
      captionsByLine?.[lineNum] || `Line ${lineNum}: ${lineText}`;
    trace.step(caption, (s) => {
      s.id(`line_${lineNum}`)
        .update(codeBlockId, { highlightLines: [lineNum] })
        .highlight([`${codeBlockId}.line_${lineNum}`]);
    });
  }

  return trace.toSpec();
}
