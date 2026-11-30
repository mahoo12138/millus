/**
 * Magic Move (`morph`), `fade`, `cut` Step Transition Animator & Effects Engine
 *
 * Uses a single deterministic requestAnimationFrame loop driving SVG geometry directly
 * (avoiding cross-browser CSS-transform vs SVG-transform attribute conflicts),
 * with Remotion-inspired spring physics, polyline path interpolation, stroke draw-in,
 * and post-transition effects (`travel`, `pulse`, `draw`).
 */

import type {
  SceneEdge,
  SceneGraph,
  SemanticTone,
  StepEffectSpec,
  StepTimingCurve,
  StepTransitionType,
} from "../schema/spec.ts";
import { computeStepDiff } from "../compiler/step-compiler.ts";
import { getTonePalette, normalizeTone } from "./theme-observer.ts";

const SVG_NS = "http://www.w3.org/2000/svg";

export type StepNavigationDirection = "forward" | "backward" | "jump";

export interface StepTransitionOptions {
  direction: StepNavigationDirection;
  reducedMotion?: boolean;
  transitionOverride?: StepTransitionType;
  onComplete?: () => void;
}

export interface ActiveTransitionHandle {
  cancel: () => void;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/**
 * Remotion-inspired spring easing normalized to hit 0 at t=0 and 1 at t=1
 * with crisp, slight physical settle (damped harmonic oscillator).
 */
export function evaluateSpring(t: number, damping = 16, stiffness = 170): number {
  const u = clamp01(t);
  if (u === 0 || u === 1) return u;
  const omega0 = Math.sqrt(stiffness);
  const zeta = damping / (2 * omega0);
  const tau = u * 0.85; // time window in seconds where spring settles

  let raw: number;
  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    raw =
      1 -
      Math.exp(-zeta * omega0 * tau) *
        (Math.cos(omegaD * tau) +
          ((zeta * omega0) / omegaD) * Math.sin(omegaD * tau));
  } else {
    raw = 1 - Math.exp(-omega0 * tau) * (1 + omega0 * tau);
  }

  // Normalize endpoint to guarantee exact 1.0 at t=1
  const tauEnd = 0.85;
  let endRaw: number;
  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    endRaw =
      1 -
      Math.exp(-zeta * omega0 * tauEnd) *
        (Math.cos(omegaD * tauEnd) +
          ((zeta * omega0) / omegaD) * Math.sin(omegaD * tauEnd));
  } else {
    endRaw = 1 - Math.exp(-omega0 * tauEnd) * (1 + omega0 * tauEnd);
  }

  return endRaw > 0.0001 ? raw / endRaw : u;
}

/**
 * Evaluates a normalized timing curve in [0, 1].
 */
export function evaluateTimingCurve(
  t: number,
  curve: StepTimingCurve = "spring"
): number {
  const u = clamp01(t);
  if (curve === "linear") return u;
  if (curve === "ease") {
    // Cubic ease-in-out
    return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  }
  return evaluateSpring(u);
}

/**
 * Interpolates two equal-length polylines at progress `p` and builds an SVG path `d`.
 */
export function interpolatePolylinePathD(
  prevPts: readonly [number, number][],
  nextPts: readonly [number, number][],
  p: number
): string {
  const n = Math.min(prevPts.length, nextPts.length);
  if (n < 2) return "";
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    pts.push([
      prevPts[i][0] + (nextPts[i][0] - prevPts[i][0]) * p,
      prevPts[i][1] + (nextPts[i][1] - prevPts[i][1]) * p,
    ]);
  }
  let d = `M ${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
  }
  return d;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function mapElementsByAttr<T extends Element>(
  root: Element,
  selector: string,
  attr: string
): Map<string, T> {
  const map = new Map<string, T>();
  root.querySelectorAll<T>(selector).forEach((el) => {
    const val = el.getAttribute(attr);
    if (val) map.set(val, el);
  });
  return map;
}

function getSafePathLength(pathEl: SVGPathElement | null): number {
  if (!pathEl || typeof pathEl.getTotalLength !== "function") return 0;
  try {
    const len = pathEl.getTotalLength();
    return Number.isFinite(len) ? len : 0;
  } catch {
    return 0;
  }
}

/**
 * Strips `<defs>` ID references (clip-path, filter) from cloned ghost elements
 * when cloning across two SVGs with different prefixes, or keeps them safe.
 */
function cloneNodeForGhost(el: Element): SVGGElement {
  const clone = el.cloneNode(true) as SVGGElement;
  clone.removeAttribute("data-node-id");
  clone.removeAttribute("data-edge-id");
  clone.removeAttribute("data-morph-id");
  clone.setAttribute("pointer-events", "none");
  // Prevent duplicate <clipPath id="..."> collisions inside the target SVG
  clone.querySelectorAll("clipPath").forEach((cp) => cp.remove());
  clone.querySelectorAll("[clip-path]").forEach((elWithClip) => {
    elWithClip.removeAttribute("clip-path");
  });
  return clone;
}

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Runs post-transition effects (`travel`, `pulse`, `draw`) inside `svgEl`'s effects layer.
 */
export function runStepEffects(
  svgEl: SVGSVGElement,
  scene: SceneGraph,
  effects: StepEffectSpec[]
): ActiveTransitionHandle {
  if (
    !effects ||
    effects.length === 0 ||
    typeof requestAnimationFrame !== "function"
  ) {
    return { cancel: () => {} };
  }

  const effectsLayer = svgEl.querySelector<SVGGElement>(".ai-ill-effects-layer");
  if (!effectsLayer) {
    return { cancel: () => {} };
  }

  const edgeEls = mapElementsByAttr<SVGGElement>(
    svgEl,
    ".ai-ill-edge",
    "data-edge-id"
  );
  const edgeById = new Map<string, SceneEdge>();
  for (const e of scene.edges) edgeById.set(e.id, e);

  interface RunningEffect {
    delayMs: number;
    durationMs: number;
    update: (p: number) => void;
    cleanup: () => void;
  }

  const running: RunningEffect[] = [];

  for (const eff of effects) {
    const delayMs = Math.max(0, eff.delay ?? 0);

    if ("travel" in eff && eff.travel) {
      const edgeGroup = edgeEls.get(eff.travel);
      const edgeData = edgeById.get(eff.travel);
      const pathEl =
        edgeGroup?.querySelector<SVGPathElement>(".ai-ill-edge-path") || null;
      const totalLen = getSafePathLength(pathEl);
      if (!pathEl || totalLen <= 1) continue;

      const durationMs = Math.max(150, eff.duration ?? 780);
      const tone: SemanticTone = normalizeTone(
        eff.token?.tone ?? edgeData?.tone,
        "primary"
      );
      const palette = getTonePalette(scene.theme, tone);
      const label = eff.token?.label?.trim();

      const tokenGroup = createSvgEl("g", {
        class: "ai-ill-travel-token",
        opacity: "0",
      });

      if (label) {
        const pillW = Math.max(36, label.length * 6.8 + 16);
        const pillH = 20;
        const rect = createSvgEl("rect", {
          x: (-pillW / 2).toFixed(1),
          y: (-pillH / 2).toFixed(1),
          width: pillW.toFixed(1),
          height: pillH,
          rx: 10,
          fill: palette.main,
          stroke: scene.theme.colors.bg,
          "stroke-width": 1.5,
        });
        const text = createSvgEl("text", {
          x: 0,
          y: 3.5,
          fill: palette.filledText,
          "font-family": scene.theme.typography.fontMono,
          "font-size": "10px",
          "font-weight": "700",
          "text-anchor": "middle",
        });
        text.textContent = label;
        tokenGroup.append(rect, text);
      } else {
        const halo = createSvgEl("circle", {
          r: 8,
          fill: palette.main,
          opacity: "0.28",
        });
        const dot = createSvgEl("circle", {
          r: 4.5,
          fill: palette.main,
          stroke: scene.theme.colors.bg,
          "stroke-width": 1.5,
        });
        tokenGroup.append(halo, dot);
      }

      effectsLayer.appendChild(tokenGroup);

      running.push({
        delayMs,
        durationMs,
        update: (rawP) => {
          const eased = evaluateTimingCurve(rawP, "ease");
          const pt = pathEl.getPointAtLength(eased * totalLen);
          const fade =
            rawP < 0.12
              ? rawP / 0.12
              : rawP > 0.88
              ? (1 - rawP) / 0.12
              : 1;
          tokenGroup.setAttribute(
            "transform",
            `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`
          );
          tokenGroup.setAttribute("opacity", clamp01(fade).toFixed(3));
        },
        cleanup: () => {
          tokenGroup.remove();
        },
      });
    } else if ("pulse" in eff && eff.pulse) {
      const box = scene.anchorRegistry[eff.pulse];
      if (!box) continue;
      const durationMs = Math.max(150, eff.duration ?? 720);
      const tone = normalizeTone(eff.tone, "warning");
      const palette = getTonePalette(scene.theme, tone);

      const ring = createSvgEl("rect", {
        x: box.x.toFixed(1),
        y: box.y.toFixed(1),
        width: box.width.toFixed(1),
        height: box.height.toFixed(1),
        rx: 10,
        fill: "none",
        stroke: palette.main,
        "stroke-width": 2.5,
        opacity: "0",
      });
      effectsLayer.appendChild(ring);

      running.push({
        delayMs,
        durationMs,
        update: (rawP) => {
          const expand = evaluateTimingCurve(rawP, "ease") * 12;
          const op = (1 - rawP) * 0.9;
          ring.setAttribute("x", (box.x - expand).toFixed(1));
          ring.setAttribute("y", (box.y - expand).toFixed(1));
          ring.setAttribute("width", (box.width + expand * 2).toFixed(1));
          ring.setAttribute("height", (box.height + expand * 2).toFixed(1));
          ring.setAttribute("rx", (10 + expand * 0.4).toFixed(1));
          ring.setAttribute("opacity", clamp01(op).toFixed(3));
        },
        cleanup: () => {
          ring.remove();
        },
      });
    } else if ("draw" in eff && eff.draw) {
      const edgeGroup = edgeEls.get(eff.draw);
      const pathEl =
        edgeGroup?.querySelector<SVGPathElement>(".ai-ill-edge-path") || null;
      const totalLen = getSafePathLength(pathEl);
      if (!pathEl || totalLen <= 1) continue;

      const durationMs = Math.max(150, eff.duration ?? 560);
      const origDasharray = pathEl.getAttribute("stroke-dasharray");
      const origDashoffset = pathEl.getAttribute("stroke-dashoffset");

      running.push({
        delayMs,
        durationMs,
        update: (rawP) => {
          const eased = evaluateTimingCurve(rawP, "ease");
          pathEl.setAttribute("stroke-dasharray", `${totalLen.toFixed(1)}`);
          pathEl.setAttribute(
            "stroke-dashoffset",
            ((1 - eased) * totalLen).toFixed(1)
          );
        },
        cleanup: () => {
          if (origDasharray !== null) {
            pathEl.setAttribute("stroke-dasharray", origDasharray);
          } else {
            pathEl.removeAttribute("stroke-dasharray");
          }
          if (origDashoffset !== null) {
            pathEl.setAttribute("stroke-dashoffset", origDashoffset);
          } else {
            pathEl.removeAttribute("stroke-dashoffset");
          }
        },
      });
    }
  }

  if (running.length === 0) {
    return { cancel: () => {} };
  }

  let rafId = 0;
  let cancelled = false;
  const startTime = performance.now();
  const maxEndMs = running.reduce(
    (m, r) => Math.max(m, r.delayMs + r.durationMs),
    0
  );

  const cleanupAll = () => {
    for (const r of running) r.cleanup();
  };

  const tick = (now: number) => {
    if (cancelled) return;
    const elapsed = now - startTime;
    for (const r of running) {
      if (elapsed < r.delayMs) continue;
      const p = clamp01((elapsed - r.delayMs) / r.durationMs);
      r.update(p);
    }
    if (elapsed < maxEndMs) {
      rafId = requestAnimationFrame(tick);
    } else {
      cleanupAll();
    }
  };

  rafId = requestAnimationFrame(tick);

  return {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      cleanupAll();
    },
  };
}

/**
 * Orchestrates the transition from `prevSvgEl` (snapshot of `prevScene`) into `nextSvgEl`
 * (already mounted in DOM representing `nextScene`).
 */
export function animateStepTransition(
  prevSvgEl: SVGSVGElement | null,
  nextSvgEl: SVGSVGElement,
  prevScene: SceneGraph | null,
  nextScene: SceneGraph,
  options: StepTransitionOptions
): ActiveTransitionHandle {
  const reduced = options.reducedMotion ?? prefersReducedMotion();
  const stepMeta = nextScene.step;
  const transition: StepTransitionType = reduced
    ? "cut"
    : options.transitionOverride || stepMeta?.transition || "morph";
  const timingType: StepTimingCurve = stepMeta?.timing.type || "spring";
  const durationMs =
    transition === "cut"
      ? 0
      : Math.max(0, stepMeta?.timing.durationMs ?? 480);

  let effectsHandle: ActiveTransitionHandle | null = null;
  const triggerEffectsIfForward = () => {
    if (
      !reduced &&
      options.direction === "forward" &&
      stepMeta &&
      stepMeta.effects.length > 0
    ) {
      effectsHandle = runStepEffects(nextSvgEl, nextScene, stepMeta.effects);
    }
    options.onComplete?.();
  };

  if (
    !prevSvgEl ||
    !prevScene ||
    transition === "cut" ||
    durationMs <= 0 ||
    typeof requestAnimationFrame !== "function"
  ) {
    triggerEffectsIfForward();
    return {
      cancel: () => {
        effectsHandle?.cancel();
      },
    };
  }

  const ghostLayer = nextSvgEl.querySelector<SVGGElement>(".ai-ill-ghost-layer");
  const nodesLayer = nextSvgEl.querySelector<SVGGElement>(".ai-ill-nodes-layer");
  const edgesLayer = nextSvgEl.querySelector<SVGGElement>(".ai-ill-edges-layer");
  const labelsLayer = nextSvgEl.querySelector<SVGGElement>(
    ".ai-ill-edge-labels-layer"
  );

  if (!ghostLayer || !nodesLayer || !edgesLayer || !labelsLayer) {
    triggerEffectsIfForward();
    return {
      cancel: () => {
        effectsHandle?.cancel();
      },
    };
  }

  // Simple cross-fade mode
  if (transition === "fade") {
    const fadeDuration = Math.min(durationMs, 380);
    const ghostGroup = createSvgEl("g", { class: "ai-ill-fade-ghost" });
    for (const sel of [
      ".ai-ill-nodes-layer",
      ".ai-ill-edges-layer",
      ".ai-ill-edge-labels-layer",
    ]) {
      const layer = prevSvgEl.querySelector(sel);
      if (layer) ghostGroup.appendChild(cloneNodeForGhost(layer));
    }
    ghostLayer.appendChild(ghostGroup);

    const targetLayers = [nodesLayer, edgesLayer, labelsLayer];
    targetLayers.forEach((l) => l.setAttribute("opacity", "0"));

    let rafId = 0;
    let cancelled = false;
    const startTime = performance.now();

    const finish = (runEffects: boolean) => {
      ghostLayer.textContent = "";
      targetLayers.forEach((l) => l.removeAttribute("opacity"));
      if (runEffects) triggerEffectsIfForward();
    };

    const tick = (now: number) => {
      if (cancelled) return;
      const t = clamp01((now - startTime) / fadeDuration);
      const p = evaluateTimingCurve(t, "ease");
      ghostGroup.setAttribute("opacity", (1 - p).toFixed(3));
      targetLayers.forEach((l) => l.setAttribute("opacity", p.toFixed(3)));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        finish(true);
      }
    };

    rafId = requestAnimationFrame(tick);
    return {
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        if (rafId) cancelAnimationFrame(rafId);
        effectsHandle?.cancel();
        finish(false);
      },
    };
  }

  // ========================================================================
  // Magic Move (`morph`) Choreography
  // ========================================================================
  const diff = computeStepDiff(prevScene, nextScene);

  const prevNodeEls = mapElementsByAttr<SVGGElement>(
    prevSvgEl,
    ".ai-ill-node",
    "data-node-id"
  );
  const nextNodeEls = mapElementsByAttr<SVGGElement>(
    nextSvgEl,
    ".ai-ill-node",
    "data-node-id"
  );
  const prevCalloutEls = mapElementsByAttr<SVGGElement>(
    prevSvgEl,
    ".ai-ill-callout-link",
    "data-node-id"
  );
  const nextCalloutEls = mapElementsByAttr<SVGGElement>(
    nextSvgEl,
    ".ai-ill-callout-link",
    "data-node-id"
  );
  const prevPartEls = mapElementsByAttr<SVGGElement>(
    prevSvgEl,
    ".ai-ill-morph-part",
    "data-morph-id"
  );
  const nextPartEls = mapElementsByAttr<SVGGElement>(
    nextSvgEl,
    ".ai-ill-morph-part",
    "data-morph-id"
  );
  const prevEdgeEls = mapElementsByAttr<SVGGElement>(
    prevSvgEl,
    ".ai-ill-edge",
    "data-edge-id"
  );
  const nextEdgeEls = mapElementsByAttr<SVGGElement>(
    nextSvgEl,
    ".ai-ill-edge",
    "data-edge-id"
  );
  const prevLabelEls = mapElementsByAttr<SVGGElement>(
    prevSvgEl,
    ".ai-ill-edge-label",
    "data-edge-id"
  );
  const nextLabelEls = mapElementsByAttr<SVGGElement>(
    nextSvgEl,
    ".ai-ill-edge-label",
    "data-edge-id"
  );

  const restorableCleanups: Array<() => void> = [];
  const exitingGhosts: Array<{ el: SVGGElement; baseOpacity: number }> = [];

  // 1. Exiting nodes & callouts -> ghost layer fade out
  for (const exNode of diff.exitingNodes) {
    const prevEl = prevNodeEls.get(exNode.id);
    if (prevEl) {
      const ghost = cloneNodeForGhost(prevEl);
      ghostLayer.appendChild(ghost);
      exitingGhosts.push({ el: ghost, baseOpacity: exNode.style.opacity ?? 1 });
    }
    const prevCallout = prevCalloutEls.get(exNode.id);
    if (prevCallout) {
      const ghost = cloneNodeForGhost(prevCallout);
      ghostLayer.appendChild(ghost);
      exitingGhosts.push({ el: ghost, baseOpacity: 1 });
    }
  }

  // 2. Exiting morph parts whose owner node persisted -> ghost layer at old world position
  const persistingNodeMap = new Map(
    diff.persistingNodes.map((pn) => [pn.id, pn])
  );
  for (const exPart of diff.exitingMorphParts) {
    if (!persistingNodeMap.has(exPart.ownerId)) continue;
    const prevPartEl = prevPartEls.get(exPart.morphId);
    if (prevPartEl) {
      const ghost = cloneNodeForGhost(prevPartEl);
      ghost.setAttribute(
        "transform",
        `translate(${exPart.absX.toFixed(1)}, ${exPart.absY.toFixed(1)})`
      );
      ghostLayer.appendChild(ghost);
      exitingGhosts.push({ el: ghost, baseOpacity: 1 });
    }
  }

  // 3. Exiting edges & labels
  for (const exEdge of diff.exitingEdges) {
    const prevE = prevEdgeEls.get(exEdge.id);
    if (prevE) {
      const ghost = cloneNodeForGhost(prevE);
      ghostLayer.appendChild(ghost);
      exitingGhosts.push({ el: ghost, baseOpacity: 1 });
    }
    const prevL = prevLabelEls.get(exEdge.id);
    if (prevL) {
      const ghost = cloneNodeForGhost(prevL);
      ghostLayer.appendChild(ghost);
      exitingGhosts.push({ el: ghost, baseOpacity: 1 });
    }
  }

  // 4. Persisting nodes (FLIP translate + optional cross-fade ghost for resized/content-changed)
  const ownersWithMorphParts = new Set<string>();
  for (const mp of diff.persistingMorphParts) ownersWithMorphParts.add(mp.ownerId);
  for (const mp of diff.enteringMorphParts) ownersWithMorphParts.add(mp.ownerId);

  interface MovingNodeTask {
    nextEl: SVGGElement;
    prevX: number;
    prevY: number;
    nextX: number;
    nextY: number;
    nextOpacity: number;
    ghostEl?: SVGGElement;
    prevOpacity: number;
  }
  const movingNodes: MovingNodeTask[] = [];

  for (const pn of diff.persistingNodes) {
    const nextEl = nextNodeEls.get(pn.id);
    if (!nextEl) continue;
    const moved = Math.abs(pn.dx) > 0.5 || Math.abs(pn.dy) > 0.5;
    const needsCrossfade =
      (pn.contentChanged || pn.resized) && !ownersWithMorphParts.has(pn.id);

    if (!moved && !needsCrossfade) continue;

    const origTransform = `translate(${pn.next.x.toFixed(1)}, ${pn.next.y.toFixed(1)})`;
    const nextOp = pn.next.style.opacity ?? 1;
    const prevOp = pn.prev.style.opacity ?? 1;
    let ghostEl: SVGGElement | undefined;

    if (needsCrossfade) {
      const prevEl = prevNodeEls.get(pn.id);
      if (prevEl) {
        ghostEl = cloneNodeForGhost(prevEl);
        ghostLayer.appendChild(ghostEl);
      }
    }

    movingNodes.push({
      nextEl,
      prevX: pn.prev.x,
      prevY: pn.prev.y,
      nextX: pn.next.x,
      nextY: pn.next.y,
      nextOpacity: nextOp,
      ghostEl,
      prevOpacity: prevOp,
    });

    restorableCleanups.push(() => {
      nextEl.setAttribute("transform", origTransform);
      nextEl.setAttribute("opacity", String(nextOp));
    });
  }

  // 5. Persisting morph parts (array items & pointers gliding inside their parent container)
  interface MovingPartTask {
    nextEl: SVGGElement;
    prevLocalX: number;
    prevLocalY: number;
    nextLocalX: number;
    nextLocalY: number;
  }
  const movingParts: MovingPartTask[] = [];

  for (const mp of diff.persistingMorphParts) {
    const nextEl = nextPartEls.get(mp.morphId);
    const ownerDiff = persistingNodeMap.get(mp.ownerId);
    if (!nextEl || !ownerDiff) continue;
    const prevLocalX = mp.prev.absX - ownerDiff.prev.x;
    const prevLocalY = mp.prev.absY - ownerDiff.prev.y;
    const nextLocalX = mp.next.absX - ownerDiff.next.x;
    const nextLocalY = mp.next.absY - ownerDiff.next.y;
    if (
      Math.abs(nextLocalX - prevLocalX) <= 0.5 &&
      Math.abs(nextLocalY - prevLocalY) <= 0.5
    ) {
      continue;
    }
    movingParts.push({
      nextEl,
      prevLocalX,
      prevLocalY,
      nextLocalX,
      nextLocalY,
    });
    restorableCleanups.push(() => {
      nextEl.setAttribute(
        "transform",
        `translate(${nextLocalX.toFixed(1)}, ${nextLocalY.toFixed(1)})`
      );
    });
  }

  // 6. Entering nodes, callouts & entering morph parts
  interface EnteringNodeTask {
    el: SVGGElement;
    targetX: number;
    targetY: number;
    targetOpacity: number;
    slideY: number;
    isTransformable: boolean;
  }
  const enteringTasks: EnteringNodeTask[] = [];

  for (const en of diff.enteringNodes) {
    const el = nextNodeEls.get(en.id);
    if (el) {
      const targetOp = en.style.opacity ?? 1;
      enteringTasks.push({
        el,
        targetX: en.x,
        targetY: en.y,
        targetOpacity: targetOp,
        slideY: 10,
        isTransformable: true,
      });
      el.setAttribute("opacity", "0");
      restorableCleanups.push(() => {
        el.setAttribute(
          "transform",
          `translate(${en.x.toFixed(1)}, ${en.y.toFixed(1)})`
        );
        el.setAttribute("opacity", String(targetOp));
      });
    }
    const cEl = nextCalloutEls.get(en.id);
    if (cEl) {
      enteringTasks.push({
        el: cEl,
        targetX: 0,
        targetY: 0,
        targetOpacity: 1,
        slideY: 0,
        isTransformable: false,
      });
      cEl.setAttribute("opacity", "0");
      restorableCleanups.push(() => {
        cEl.removeAttribute("opacity");
      });
    }
  }

  for (const ep of diff.enteringMorphParts) {
    if (!persistingNodeMap.has(ep.ownerId)) continue;
    const ownerDiff = persistingNodeMap.get(ep.ownerId)!;
    const el = nextPartEls.get(ep.morphId);
    if (!el) continue;
    const localX = ep.absX - ownerDiff.next.x;
    const localY = ep.absY - ownerDiff.next.y;
    const origOp = Number(el.getAttribute("opacity") ?? "1");
    enteringTasks.push({
      el,
      targetX: localX,
      targetY: localY,
      targetOpacity: Number.isFinite(origOp) ? origOp : 1,
      slideY: 8,
      isTransformable: true,
    });
    el.setAttribute("opacity", "0");
    restorableCleanups.push(() => {
      el.setAttribute(
        "transform",
        `translate(${localX.toFixed(1)}, ${localY.toFixed(1)})`
      );
      if (origOp === 1) el.removeAttribute("opacity");
      else el.setAttribute("opacity", String(origOp));
    });
  }

  // 7. Entering & changed edges
  interface DrawEdgeTask {
    groupEl: SVGGElement;
    pathEl: SVGPathElement;
    labelEl?: SVGGElement;
    totalLen: number;
  }
  const drawEdges: DrawEdgeTask[] = [];

  interface InterpEdgeTask {
    pathEl: SVGPathElement;
    haloEl: SVGPathElement | null;
    prevPts: [number, number][];
    nextPts: [number, number][];
  }
  const interpEdges: InterpEdgeTask[] = [];

  const registerDrawEdge = (edgeId: string) => {
    const groupEl = nextEdgeEls.get(edgeId);
    const pathEl =
      groupEl?.querySelector<SVGPathElement>(".ai-ill-edge-path") || null;
    const labelEl = nextLabelEls.get(edgeId);
    if (!groupEl || !pathEl) return;

    const totalLen = getSafePathLength(pathEl);
    const origDash = pathEl.getAttribute("stroke-dasharray");
    const origOffset = pathEl.getAttribute("stroke-dashoffset");

    if (totalLen > 1) {
      pathEl.setAttribute("stroke-dasharray", `${totalLen.toFixed(1)}`);
      pathEl.setAttribute("stroke-dashoffset", `${totalLen.toFixed(1)}`);
      groupEl.setAttribute("opacity", "0");
    }
    if (labelEl) labelEl.setAttribute("opacity", "0");

    drawEdges.push({ groupEl, pathEl, labelEl, totalLen });

    restorableCleanups.push(() => {
      groupEl.removeAttribute("opacity");
      if (origDash !== null) pathEl.setAttribute("stroke-dasharray", origDash);
      else pathEl.removeAttribute("stroke-dasharray");
      if (origOffset !== null)
        pathEl.setAttribute("stroke-dashoffset", origOffset);
      else pathEl.removeAttribute("stroke-dashoffset");
      if (labelEl) labelEl.removeAttribute("opacity");
    });
  };

  for (const ee of diff.enteringEdges) {
    registerDrawEdge(ee.id);
  }

  for (const pe of diff.persistingEdges) {
    if (!pe.pathChanged) continue;
    if (pe.canInterpolatePoints) {
      const groupEl = nextEdgeEls.get(pe.id);
      const pathEl =
        groupEl?.querySelector<SVGPathElement>(".ai-ill-edge-path") || null;
      const haloEl =
        groupEl?.querySelector<SVGPathElement>(".ai-ill-edge-halo") || null;
      if (pathEl) {
        const origD = pe.next.pathD;
        const origHaloD = haloEl?.getAttribute("d") || null;
        interpEdges.push({
          pathEl,
          haloEl,
          prevPts: pe.prev.points,
          nextPts: pe.next.points,
        });
        restorableCleanups.push(() => {
          pathEl.setAttribute("d", origD);
          if (haloEl && origHaloD !== null) haloEl.setAttribute("d", origHaloD);
        });
      }
    } else {
      // Topology changed: cross-fade old edge out in ghost layer and draw new edge in
      const prevE = prevEdgeEls.get(pe.id);
      if (prevE) {
        const ghost = cloneNodeForGhost(prevE);
        ghostLayer.appendChild(ghost);
        exitingGhosts.push({ el: ghost, baseOpacity: 1 });
      }
      const prevL = prevLabelEls.get(pe.id);
      if (prevL) {
        const ghost = cloneNodeForGhost(prevL);
        ghostLayer.appendChild(ghost);
        exitingGhosts.push({ el: ghost, baseOpacity: 1 });
      }
      registerDrawEdge(pe.id);
    }
  }

  // Nothing visually changed? Skip straight to effects!
  if (
    exitingGhosts.length === 0 &&
    movingNodes.length === 0 &&
    movingParts.length === 0 &&
    enteringTasks.length === 0 &&
    drawEdges.length === 0 &&
    interpEdges.length === 0
  ) {
    triggerEffectsIfForward();
    return {
      cancel: () => {
        effectsHandle?.cancel();
      },
    };
  }

  let rafId = 0;
  let cancelled = false;
  const startTime = performance.now();

  const finish = (runEffects: boolean) => {
    ghostLayer.textContent = "";
    for (const fn of restorableCleanups) fn();
    if (runEffects) triggerEffectsIfForward();
  };

  const tick = (now: number) => {
    if (cancelled) return;
    const t = clamp01((now - startTime) / durationMs);

    // Phase 1: Exit (0.0 -> 0.35)
    const exitP = evaluateTimingCurve(clamp01(t / 0.35), "ease");
    for (const g of exitingGhosts) {
      g.el.setAttribute("opacity", ((1 - exitP) * g.baseOpacity).toFixed(3));
    }

    // Phase 2: Move / Morph (0.08 -> 0.86)
    const moveT = clamp01((t - 0.08) / 0.78);
    const moveP = evaluateTimingCurve(moveT, timingType);
    const crossP = evaluateTimingCurve(moveT, "ease");

    for (const mn of movingNodes) {
      const cx = mn.prevX + (mn.nextX - mn.prevX) * moveP;
      const cy = mn.prevY + (mn.nextY - mn.prevY) * moveP;
      const tf = `translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`;
      mn.nextEl.setAttribute("transform", tf);
      if (mn.ghostEl) {
        mn.ghostEl.setAttribute("transform", tf);
        mn.ghostEl.setAttribute(
          "opacity",
          ((1 - crossP) * mn.prevOpacity).toFixed(3)
        );
        mn.nextEl.setAttribute(
          "opacity",
          (crossP * mn.nextOpacity).toFixed(3)
        );
      }
    }

    for (const mp of movingParts) {
      const lx = mp.prevLocalX + (mp.nextLocalX - mp.prevLocalX) * moveP;
      const ly = mp.prevLocalY + (mp.nextLocalY - mp.prevLocalY) * moveP;
      mp.nextEl.setAttribute(
        "transform",
        `translate(${lx.toFixed(1)}, ${ly.toFixed(1)})`
      );
    }

    for (const ie of interpEdges) {
      const d = interpolatePolylinePathD(ie.prevPts, ie.nextPts, moveP);
      if (d) {
        ie.pathEl.setAttribute("d", d);
        if (ie.haloEl) ie.haloEl.setAttribute("d", d);
      }
    }

    // Phase 3: Enter (0.40 -> 1.0)
    const enterT = clamp01((t - 0.4) / 0.6);
    const enterP = evaluateTimingCurve(enterT, timingType);
    const enterFade = evaluateTimingCurve(enterT, "ease");

    for (const en of enteringTasks) {
      en.el.setAttribute("opacity", (enterFade * en.targetOpacity).toFixed(3));
      if (en.isTransformable) {
        const yOff = (1 - enterP) * en.slideY;
        en.el.setAttribute(
          "transform",
          `translate(${en.targetX.toFixed(1)}, ${(en.targetY + yOff).toFixed(1)})`
        );
      }
    }

    // Edges draw-in (0.45 -> 1.0)
    const drawT = clamp01((t - 0.45) / 0.55);
    const drawP = evaluateTimingCurve(drawT, "ease");
    const labelP = evaluateTimingCurve(clamp01((t - 0.65) / 0.35), "ease");

    for (const de of drawEdges) {
      if (de.totalLen > 1) {
        de.groupEl.setAttribute("opacity", drawT > 0.01 ? "1" : "0");
        de.pathEl.setAttribute(
          "stroke-dashoffset",
          ((1 - drawP) * de.totalLen).toFixed(1)
        );
      }
      if (de.labelEl) {
        de.labelEl.setAttribute("opacity", labelP.toFixed(3));
      }
    }

    if (t < 1) {
      rafId = requestAnimationFrame(tick);
    } else {
      finish(true);
    }
  };

  rafId = requestAnimationFrame(tick);

  return {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      effectsHandle?.cancel();
      finish(false);
    },
  };
}
