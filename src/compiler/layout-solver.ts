/**
 * Three-Tier Hybrid Layout Solver & Compound Component Macro Expander
 * Supports:
 *  1. Container Flow Layout (Flex Row/Column & Grid)
 *  2. Sibling Relative Anchor Placement (Topological DAG Solver: rightOf / leftOf / below / above)
 *  3. Absolute Coordinates & Auto-Positioned Callouts
 *  4. Sub-Anchor Registration (code-block lines: id.line_N, table cells: id.cell_R_C)
 *  5. Mobile Responsive Reflow (compactViewport mode)
 */

import {
  coerceFiniteNumber,
  sanitizeSvgPathD,
  VALID_CALLOUT_SIDES,
  type ArrayElementSpec,
  type ArrayItemSpec,
  type BadgeElementSpec,
  type BitfieldElementSpec,
  type BoundingBox,
  type CalloutElementSpec,
  type CardElementSpec,
  type CodeBlockElementSpec,
  type ConnectionSpec,
  type ElementSpec,
  type GroupElementSpec,
  type IconElementSpec,
  type IllustrationSpec,
  type LayoutConfig,
  type PathElementSpec,
  type PlaceSpec,
  type PolygonElementSpec,
  type PrimitiveDecoration,
  type RectElementSpec,
  type ResolvedThemeTokens,
  type SceneNode,
  type SemanticTone,
  type SequenceElementSpec,
  type StateRecord,
  type SubAnchorRenderItem,
  type SyntaxTokenSpan,
  type TableCellInput,
  type TableElementSpec,
  type TerminalElementSpec,
  type TextElementSpec,
} from "../schema/spec.ts";
import { TextMeasurer } from "../runtime/text-measurer.ts";
import {
  getTonePalette,
  mixColors,
  normalizeTone,
  resolveNodeStyle,
} from "../runtime/theme-observer.ts";

export interface LayoutOptions {
  compactViewport?: boolean;
  state?: Readonly<StateRecord>;
}

export interface LayoutResult {
  nodes: SceneNode[];
  anchorRegistry: Record<string, BoundingBox>;
  width: number;
  height: number;
}

function normalizePadding(
  pad: number | [number, number] | [number, number, number, number] | undefined,
  defaultPad: [number, number, number, number]
): [number, number, number, number] {
  if (pad === undefined) return defaultPad;
  const single = coerceFiniteNumber(pad);
  if (single !== undefined) return [single, single, single, single];
  if (Array.isArray(pad)) {
    if (pad.length === 2) {
      const p0 = coerceFiniteNumber(pad[0]) ?? defaultPad[0];
      const p1 = coerceFiniteNumber(pad[1]) ?? defaultPad[1];
      return [p0, p1, p0, p1];
    }
    if (pad.length >= 4) {
      return [
        coerceFiniteNumber(pad[0]) ?? defaultPad[0],
        coerceFiniteNumber(pad[1]) ?? defaultPad[1],
        coerceFiniteNumber(pad[2]) ?? defaultPad[2],
        coerceFiniteNumber(pad[3]) ?? defaultPad[3],
      ];
    }
  }
  return defaultPad;
}

function parseCalloutTarget(rawTarget: string): {
  targetId: string;
  side?: "top" | "bottom" | "left" | "right";
} {
  const [rawId, rawAnchor] = rawTarget.split("@");
  const targetId = rawId.trim();
  if (!rawAnchor) return { targetId };
  const sideToken = rawAnchor.split(":")[0].trim().toLowerCase();
  if (VALID_CALLOUT_SIDES.has(sideToken)) {
    return {
      targetId,
      side: sideToken as "top" | "bottom" | "left" | "right",
    };
  }
  return { targetId };
}

const CODE_KEYWORDS = new Set([
  "import",
  "export",
  "from",
  "const",
  "let",
  "var",
  "function",
  "return",
  "if",
  "else",
  "for",
  "while",
  "switch",
  "case",
  "break",
  "continue",
  "class",
  "interface",
  "type",
  "extends",
  "implements",
  "new",
  "async",
  "await",
  "try",
  "catch",
  "throw",
  "def",
  "fn",
  "pub",
  "struct",
  "enum",
  "impl",
  "match",
  "use",
  "package",
  "func",
  "go",
  "defer",
  "select",
  "chan",
  "true",
  "false",
  "null",
  "undefined",
  "nil",
  "void",
]);

function tokenizeCodeLine(
  line: string,
  baseColor: string
): SyntaxTokenSpan[] {
  if (!line) return [{ text: "", color: baseColor }];

  // Full-line comment or markdown heading/fence
  const trimmed = line.trimStart();
  if (trimmed.startsWith("//") || trimmed.startsWith("--")) {
    return [{ text: line, color: "#64748b" }];
  }
  if (trimmed.startsWith("```")) {
    return [{ text: line, color: "#38bdf8", fontWeight: 600 }];
  }
  if (trimmed.startsWith("#")) {
    return [{ text: line, color: "#94a3b8", fontWeight: 600 }];
  }

  const tokens: SyntaxTokenSpan[] = [];
  const regex =
    /(\/\/.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_-]*\b(?=\s*:)|\b[A-Za-z_][A-Za-z0-9_]*\b|\s+|[^\s"A-Za-z0-9_]+)/g;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    const raw = match[0];
    if (raw.startsWith("//")) {
      tokens.push({ text: raw, color: "#64748b" });
    } else if (
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'")) ||
      (raw.startsWith("`") && raw.endsWith("`"))
    ) {
      tokens.push({ text: raw, color: "#34d399" });
    } else if (/^(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)$/.test(raw)) {
      tokens.push({ text: raw, color: "#fb923c" });
    } else if (
      /^[A-Za-z_][A-Za-z0-9_-]*$/.test(raw) &&
      line.slice(match.index + raw.length).trimStart().startsWith(":")
    ) {
      // Property / YAML key
      tokens.push({ text: raw, color: "#38bdf8" });
    } else if (CODE_KEYWORDS.has(raw)) {
      tokens.push({ text: raw, color: "#c084fc", fontWeight: 600 });
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(raw)) {
      tokens.push({ text: raw, color: "#fbbf24" });
    } else {
      tokens.push({ text: raw, color: baseColor });
    }
  }

  return tokens.length > 0 ? tokens : [{ text: line, color: baseColor }];
}

export class HybridLayoutSolver {
  private idCounter = 0;
  private usedIds = new Set<string>();
  private measurer: TextMeasurer;
  private theme: ResolvedThemeTokens;
  private connections: ConnectionSpec[] = [];

  constructor(
    measurer: TextMeasurer,
    theme: ResolvedThemeTokens
  ) {
    this.measurer = measurer;
    this.theme = theme;
  }

  private collectExplicitIds(elements: ElementSpec[]): void {
    for (const el of elements) {
      if (typeof el.id === "string" && el.id.trim()) {
        this.usedIds.add(el.id.trim());
      }
      if ("children" in el && Array.isArray(el.children)) {
        this.collectExplicitIds(el.children);
      }
    }
  }

  solve(spec: IllustrationSpec, options: LayoutOptions = {}): LayoutResult {
    this.idCounter = 0;
    this.usedIds.clear();
    this.collectExplicitIds(spec.elements || []);
    this.connections = spec.connections || [];
    const compact = options.compactViewport ?? false;
    const anchorRegistry: Record<string, BoundingBox> = {};

    // Pass 1: Build and measure all nodes bottom-up (local coordinates)
    const rootSpecs = spec.elements || [];
    const calloutSpecs: CalloutElementSpec[] = [];
    const regularSpecs: ElementSpec[] = [];

    for (const el of rootSpecs) {
      if (
        el.type === "callout" &&
        el.target &&
        el.x === undefined &&
        el.y === undefined &&
        !el.place
      ) {
        calloutSpecs.push(el);
      } else {
        regularSpecs.push(el);
      }
    }

    const rootNodes = regularSpecs.map((el) =>
      this.measureElement(el, compact)
    );

    // Pass 2: Layout root container children (Flex/Grid or Relative/Free)
    const rootLayout: LayoutConfig = spec.canvas?.layout || {
      type: "free",
    };
    this.positionSiblings(rootNodes, regularSpecs, rootLayout, compact);

    // Convert nested child coordinates from parent-relative to world coordinates ONCE
    this.convertTreeToWorldCoordinates(rootNodes, 0, 0);

    // Normalize top-left offset and apply canvas padding
    const canvasPad = normalizePadding(spec.canvas?.padding, [32, 32, 32, 32]);

    // First register preliminary world coordinates so auto-callouts can find their target anchors
    this.shiftAndRegisterWorldBounds(rootNodes, canvasPad, anchorRegistry);

    // Pass 2b: Position auto-targeted callouts relative to their target node or sub-anchor
    const calloutNodes: SceneNode[] = [];
    for (const cSpec of calloutSpecs) {
      const cNode = this.measureElement(cSpec, compact);
      const parsedTarget = parseCalloutTarget(cSpec.target!);
      const targetBox = anchorRegistry[parsedTarget.targetId];
      const ownerBox =
        targetBox?.ownerNodeId && anchorRegistry[targetBox.ownerNodeId]
          ? anchorRegistry[targetBox.ownerNodeId]
          : targetBox;
      const explicitSide =
        cSpec.side && VALID_CALLOUT_SIDES.has(cSpec.side)
          ? cSpec.side
          : parsedTarget.side;
      const side = compact
        ? explicitSide === "left" || explicitSide === "right"
          ? "top"
          : explicitSide || "top"
        : explicitSide || "top";

      if (cNode.calloutTail) {
        cNode.calloutTail.side = side;
      }
      if (targetBox && ownerBox) {
        const gap = 18;
        const isInteriorSubAnchor =
          (side === "top" && targetBox.y > ownerBox.y + 4) ||
          (side === "bottom" &&
            targetBox.y + targetBox.height < ownerBox.y + ownerBox.height - 4);
        if (side === "top") {
          const centeredX = targetBox.x + (targetBox.width - cNode.width) / 2;
          cNode.x = isInteriorSubAnchor
            ? Math.min(centeredX, ownerBox.x - 24)
            : centeredX;
          cNode.y = Math.min(targetBox.y, ownerBox.y) - cNode.height - gap;
        } else if (side === "bottom") {
          const centeredX = targetBox.x + (targetBox.width - cNode.width) / 2;
          cNode.x = isInteriorSubAnchor
            ? Math.min(centeredX, ownerBox.x - 24)
            : centeredX;
          cNode.y =
            Math.max(
              targetBox.y + targetBox.height,
              ownerBox.y + ownerBox.height
            ) + gap;
        } else if (side === "left") {
          cNode.x = Math.min(targetBox.x, ownerBox.x) - cNode.width - gap;
          cNode.y = targetBox.y + (targetBox.height - cNode.height) / 2;
        } else {
          cNode.x =
            Math.max(
              targetBox.x + targetBox.width,
              ownerBox.x + ownerBox.width
            ) + gap;
          cNode.y = targetBox.y + (targetBox.height - cNode.height) / 2;
        }
      }
      this.convertTreeToWorldCoordinates([cNode], 0, 0);
      calloutNodes.push(cNode);
    }

    const allNodes = [...rootNodes, ...calloutNodes];

    // Re-normalize world coordinates so no node has negative X or Y
    let minX = Infinity;
    let minY = Infinity;
    for (const n of allNodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
    }
    if (!Number.isFinite(minX)) minX = 0;
    if (!Number.isFinite(minY)) minY = 0;

    const shiftX = canvasPad[3] - minX;
    const shiftY = canvasPad[0] - minY;

    for (const key of Object.keys(anchorRegistry)) {
      delete anchorRegistry[key];
    }

    for (const node of allNodes) {
      this.translateWorldTree(node, shiftX, shiftY, anchorRegistry);
    }

    let maxX = 0;
    let maxY = 0;
    for (const node of allNodes) {
      maxX = Math.max(maxX, node.x + node.width);
      maxY = Math.max(maxY, node.y + node.height);
    }

    const canvasWidth = coerceFiniteNumber(spec.canvas?.width);
    const canvasHeight = coerceFiniteNumber(spec.canvas?.height);
    const totalWidth =
      canvasWidth !== undefined && canvasWidth > 0
        ? canvasWidth
        : Math.max(320, Math.ceil(maxX + canvasPad[1]));
    const totalHeight =
      canvasHeight !== undefined && canvasHeight > 0
        ? canvasHeight
        : Math.max(180, Math.ceil(maxY + canvasPad[2]));

    return {
      nodes: allNodes,
      anchorRegistry,
      width: totalWidth,
      height: totalHeight,
    };
  }

  private convertTreeToWorldCoordinates(
    nodes: SceneNode[],
    parentX: number,
    parentY: number
  ): void {
    for (const node of nodes) {
      node.x += parentX;
      node.y += parentY;
      if (node.children.length > 0) {
        this.convertTreeToWorldCoordinates(node.children, node.x, node.y);
      }
    }
  }

  private shiftAndRegisterWorldBounds(
    nodes: SceneNode[],
    canvasPad: [number, number, number, number],
    registry: Record<string, BoundingBox>
  ): void {
    let minX = Infinity;
    let minY = Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
    }
    if (!Number.isFinite(minX)) minX = 0;
    if (!Number.isFinite(minY)) minY = 0;

    const dx = canvasPad[3] - minX;
    const dy = canvasPad[0] - minY;
    for (const n of nodes) {
      this.translateWorldTree(n, dx, dy, registry);
    }
  }

  private translateWorldTree(
    node: SceneNode,
    dx: number,
    dy: number,
    registry: Record<string, BoundingBox>,
    parentGroupId?: string
  ): void {
    node.x += dx;
    node.y += dy;

    registry[node.id] = {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      ownerNodeId: node.id,
      parentGroupId,
      shape: node.shape,
    };

    for (const sub of node.subAnchors) {
      registry[sub.anchorId] = {
        x: node.x + sub.x,
        y: node.y + sub.y,
        width: sub.width,
        height: sub.height,
        ownerNodeId: node.id,
        parentGroupId,
        shape: "rect",
      };
    }

    for (const child of node.children) {
      this.translateWorldTree(child, dx, dy, registry, node.id);
    }
  }

  private nextId(prefix: string): string {
    let candidate: string;
    do {
      this.idCounter += 1;
      candidate = `__auto_${prefix}_${this.idCounter}`;
    } while (this.usedIds.has(candidate));
    this.usedIds.add(candidate);
    return candidate;
  }

  private measureElement(spec: ElementSpec, compact: boolean): SceneNode {
    let node: SceneNode;
    switch (spec.type) {
      case "card":
        node = this.buildCardNode(spec, compact);
        break;
      case "code-block":
        node = this.buildCodeBlockNode(spec);
        break;
      case "terminal":
        node = this.buildTerminalNode(spec);
        break;
      case "table":
        node = this.buildTableNode(spec);
        break;
      case "group":
      case "window":
        node = this.buildGroupOrWindowNode(spec, compact);
        break;
      case "callout":
        node = this.buildCalloutNode(spec);
        break;
      case "badge":
        node = this.buildBadgeNode(spec);
        break;
      case "text":
        node = this.buildTextNode(spec);
        break;
      case "icon":
        node = this.buildIconNode(spec);
        break;
      case "polygon":
        node = this.buildPolygonNode(spec);
        break;
      case "path":
        node = this.buildPathNode(spec);
        break;
      case "bitfield":
        node = this.buildBitfieldNode(spec);
        break;
      case "sequence":
        node = this.buildSequenceNode(spec);
        break;
      case "array":
        node = this.buildArrayNode(spec);
        break;
      case "rect":
      case "circle":
      case "ellipse":
      case "diamond":
      case "cylinder":
      case "queue":
      default:
        node = this.buildPrimitiveShapeNode(spec as RectElementSpec);
        break;
    }

    node.x = coerceFiniteNumber(node.x) ?? 0;
    node.y = coerceFiniteNumber(node.y) ?? 0;
    node.width = Math.max(1, coerceFiniteNumber(node.width) ?? 80);
    node.height = Math.max(1, coerceFiniteNumber(node.height) ?? 40);
    if (spec.onClick) {
      node.clickable = true;
    }

    this.enforceNodeDecorationBounds(node, spec);
    return node;
  }

  /**
   * Universal boundary guard: verifies that every internal decoration (text, line, rect, circle, icon)
   * fits inside [0, node.width] x [0, node.height] with safe margin, auto-expanding auto-sized nodes
   * and stretching full-bleed header bars/dividers if any internal element would overflow.
   */
  private enforceNodeDecorationBounds(
    node: SceneNode,
    spec: ElementSpec
  ): void {
    if (node.shape === "none" || node.decorations.length === 0) return;

    const oldW = node.width;
    const oldH = node.height;
    let reqW = oldW;
    let reqH = oldH;
    const rightPad = node.type === "text" || node.type === "badge" ? 4 : 8;
    const bottomPad = node.type === "text" || node.type === "badge" ? 4 : 8;

    for (const d of node.decorations) {
      if (d.kind === "text" && d.text) {
        const tw = this.measurer.measureLineWidth(
          d.text,
          d.fontSize || 12,
          d.fontFamily || this.theme.typography.fontSans,
          d.fontWeight || 400
        );
        if (d.textAnchor === "end") {
          // Right-aligned text already has its right anchor at d.x (extending left to d.x - tw)
          reqW = Math.max(reqW, Math.ceil(d.x));
        } else if (d.textAnchor === "middle") {
          reqW = Math.max(reqW, Math.ceil(d.x + tw / 2 + rightPad));
        } else {
          reqW = Math.max(reqW, Math.ceil(d.x + tw + rightPad));
        }
        reqH = Math.max(reqH, Math.ceil(d.y + bottomPad));
      } else if (
        d.kind === "rect" ||
        d.kind === "table-cell" ||
        d.kind === "code-line" ||
        d.kind === "group"
      ) {
        reqW = Math.max(reqW, Math.ceil(d.x + (d.width || 0)));
        reqH = Math.max(reqH, Math.ceil(d.y + (d.height || 0)));
      } else if (d.kind === "line") {
        reqW = Math.max(reqW, Math.ceil(Math.max(d.x, d.x2 ?? d.x)));
        reqH = Math.max(reqH, Math.ceil(Math.max(d.y, d.y2 ?? d.y)));
      } else if (d.kind === "circle") {
        const r = d.r || 4;
        reqW = Math.max(reqW, Math.ceil(d.x + r + 8));
        reqH = Math.max(reqH, Math.ceil(d.y + r + 8));
      }
    }

    if (typeof spec.width !== "number" && reqW > oldW) {
      const deltaW = reqW - oldW;
      node.width = reqW;
      for (const d of node.decorations) {
        if (d.kind === "line" && d.x === 0 && d.x2 === oldW) {
          d.x2 = reqW;
        } else if (
          (d.kind === "rect" || d.kind === "code-line") &&
          d.x <= 2 &&
          d.width !== undefined &&
          Math.abs(d.width - (oldW - d.x * 2)) <= 2
        ) {
          d.width = reqW - d.x * 2;
        } else if (
          d.kind === "table-cell" &&
          d.width !== undefined &&
          Math.abs(d.x + d.width - oldW) <= 2
        ) {
          d.width += deltaW;
        } else if (
          d.kind === "text" &&
          d.textAnchor === "end" &&
          d.x >= oldW - 20
        ) {
          d.x += deltaW;
        }
      }
      for (const sub of node.subAnchors) {
        if (Math.abs(sub.x + sub.width - oldW) <= 2) {
          sub.width += deltaW;
        }
      }
    }

    if (typeof spec.height !== "number" && reqH > oldH) {
      node.height = reqH;
    }
  }

  // ==========================================================================
  // Compound Component Macro Builders
  // ==========================================================================

  private buildCardNode(spec: CardElementSpec, compact: boolean): SceneNode {
    const id = spec.id || this.nextId("card");
    const style = resolveNodeStyle(spec.style, this.theme, "soft", "neutral");
    const pad = normalizePadding(spec.padding, [14, 16, 14, 16]);
    const fontSans = this.theme.typography.fontSans;
    const fontMono = this.theme.typography.fontMono;

    const titleSize = 14;
    const bodySize = 12;
    const iconOffset = spec.icon ? 24 : 0;
    const titleWidth = this.measurer.measureLineWidth(
      spec.title,
      titleSize,
      fontSans,
      600
    );

    const badgeWidth = spec.badge
      ? this.measurer.measureLineWidth(spec.badge, 10, fontMono, 600, true) + 14
      : 0;

    const headerRowWidth =
      iconOffset + titleWidth + (badgeWidth > 0 ? badgeWidth + 12 : 0);

    const bodyBlock = spec.body
      ? this.measurer.measureBlock(spec.body, {
          fontFamily: fontSans,
          fontSize: bodySize,
          lineHeight: 18,
          maxWidth: typeof spec.width === "number" ? spec.width - pad[1] - pad[3] : 240,
        })
      : null;

    // Optional nested children inside card
    const childSpecs = spec.children || [];
    const childNodes = childSpecs.map((c) => this.measureElement(c, compact));
    let childrenWidth = 0;
    let childrenHeight = 0;
    if (childNodes.length > 0) {
      const cardLayout: LayoutConfig = spec.layout || {
        type: "flex",
        direction: "column",
        gap: 10,
      };
      const box = this.positionSiblings(
        childNodes,
        childSpecs,
        cardLayout,
        compact
      );
      childrenWidth = box.width;
      childrenHeight = box.height;
    }

    const subtitleWidth = spec.subtitle
      ? this.measurer.measureLineWidth(spec.subtitle, 11, fontMono, 400, true)
      : 0;

    const contentWidth = Math.max(
      headerRowWidth,
      subtitleWidth,
      bodyBlock ? bodyBlock.width : 0,
      childrenWidth,
      150
    );

    const width =
      typeof spec.width === "number"
        ? spec.width
        : Math.ceil(contentWidth + pad[1] + pad[3]);

    let cursorY = pad[0];
    const decorations: PrimitiveDecoration[] = [];

    // Header icon
    if (spec.icon) {
      decorations.push({
        kind: "icon",
        iconName: spec.icon,
        x: pad[3],
        y: cursorY + 1,
        width: 16,
        height: 16,
        stroke:
          style.variant === "filled"
            ? style.textColor
            : getTonePalette(this.theme, style.tone).main,
      });
    }

    // Header title
    decorations.push({
      kind: "text",
      x: pad[3] + iconOffset,
      y: cursorY + 13,
      text: spec.title,
      fontFamily: fontSans,
      fontSize: titleSize,
      fontWeight: 600,
      textColor: style.textColor,
    });

    // Optional Badge pill on top-right
    if (spec.badge) {
      const bx = width - pad[1] - badgeWidth;
      const by = cursorY - 1;
      const tonePalette = getTonePalette(this.theme, style.tone);
      decorations.push({
        kind: "rect",
        x: bx,
        y: by,
        width: badgeWidth,
        height: 18,
        rx: 9,
        fill:
          style.variant === "filled"
            ? "rgba(255,255,255,0.22)"
            : mixColors(tonePalette.main, this.theme.colors.bg, 0.22),
        stroke:
          style.variant === "filled" ? "transparent" : tonePalette.softBorder,
        strokeWidth: 1,
      });
      decorations.push({
        kind: "text",
        x: bx + badgeWidth / 2,
        y: by + 12.5,
        text: spec.badge,
        fontFamily: fontMono,
        fontSize: 10,
        fontWeight: 600,
        textColor:
          style.variant === "filled" ? style.textColor : tonePalette.main,
        textAnchor: "middle",
      });
    }

    cursorY += 20;

    if (spec.subtitle) {
      cursorY += 2;
      decorations.push({
        kind: "text",
        x: pad[3],
        y: cursorY + 11,
        text: spec.subtitle,
        fontFamily: fontMono,
        fontSize: 11,
        textColor: style.mutedTextColor,
      });
      cursorY += 16;
    }

    if (bodyBlock && bodyBlock.lines.length > 0) {
      cursorY += 6;
      for (const line of bodyBlock.lines) {
        decorations.push({
          kind: "text",
          x: pad[3],
          y: cursorY + 12,
          text: line.text,
          fontFamily: fontSans,
          fontSize: bodySize,
          textColor: style.mutedTextColor,
        });
        cursorY += bodyBlock.lineHeight;
      }
    }

    if (childNodes.length > 0) {
      cursorY += 10;
      for (const child of childNodes) {
        child.x += pad[3];
        child.y += cursorY;
      }
      cursorY += childrenHeight;
    }

    const height =
      typeof spec.height === "number"
        ? spec.height
        : Math.ceil(cursorY + pad[2]);

    return {
      id,
      type: "card",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors: [],
      children: childNodes,
    };
  }

  private buildCodeBlockNode(spec: CodeBlockElementSpec): SceneNode {
    const id = spec.id || this.nextId("code");
    const style = resolveNodeStyle(
      spec.style,
      this.theme,
      "outlined",
      "neutral"
    );
    style.fill = this.theme.colors.codeBg;
    style.stroke =
      style.tone === "neutral"
        ? mixColors(this.theme.colors.border, "#1e293b", 0.5)
        : getTonePalette(this.theme, style.tone).softBorder;

    const fontMono = this.theme.typography.fontMono;
    const rawLines = (spec.code || "").replace(/\s+$/, "").split(/\r?\n/);
    const codeFontSize = 12;
    const lineHeight = 22;
    const headerHeight = 32;
    const padX = 14;
    const padBottom = 10;
    const gutterWidth = 26;

    let maxCodeLineW = 140;
    for (const line of rawLines) {
      const w = this.measurer.measureLineWidth(
        line,
        codeFontSize,
        fontMono,
        400,
        true
      );
      maxCodeLineW = Math.max(maxCodeLineW, w);
    }

    const headerTitleW = spec.title
      ? this.measurer.measureLineWidth(spec.title, 11, fontMono, 600, true)
      : 0;
    const headerLangW = spec.lang
      ? this.measurer.measureLineWidth(
          spec.lang.toUpperCase(),
          10,
          fontMono,
          600,
          true
        )
      : 0;
    const headerMinW =
      62 + headerTitleW + (headerLangW > 0 ? headerLangW + 28 : 20);

    const width =
      typeof spec.width === "number"
        ? spec.width
        : Math.max(
            Math.ceil(padX * 2 + gutterWidth + maxCodeLineW + 18),
            Math.ceil(headerMinW)
          );
    const height =
      typeof spec.height === "number"
        ? spec.height
        : Math.ceil(headerHeight + 8 + rawLines.length * lineHeight + padBottom);

    const decorations: PrimitiveDecoration[] = [];
    const subAnchors: SubAnchorRenderItem[] = [];

    // Header divider line
    decorations.push({
      kind: "line",
      x: 0,
      y: headerHeight,
      x2: width,
      y2: headerHeight,
      stroke: "#1e293b",
      strokeWidth: 1,
    });

    // macOS window control dots
    const dotColors = ["#ef4444", "#f59e0b", "#10b981"];
    dotColors.forEach((col, i) => {
      decorations.push({
        kind: "circle",
        x: 14 + i * 14,
        y: headerHeight / 2,
        r: 4.2,
        fill: col,
      });
    });

    // Title in header
    if (spec.title) {
      decorations.push({
        kind: "text",
        x: 62,
        y: headerHeight / 2 + 4,
        text: spec.title,
        fontFamily: fontMono,
        fontSize: 11,
        fontWeight: 600,
        textColor: "#94a3b8",
      });
    }

    // Language badge
    if (spec.lang) {
      decorations.push({
        kind: "text",
        x: width - 12,
        y: headerHeight / 2 + 4,
        text: spec.lang.toUpperCase(),
        fontFamily: fontMono,
        fontSize: 10,
        fontWeight: 600,
        textColor: "#64748b",
        textAnchor: "end",
      });
    }

    const highlightSet = new Set(spec.highlightLines || []);
    const highlightTone =
      style.tone === "neutral" ? "primary" : style.tone;
    const highlightColor = getTonePalette(this.theme, highlightTone).main;

    rawLines.forEach((lineText, idx) => {
      const lineNum = idx + 1;
      const lineY = headerHeight + 6 + idx * lineHeight;
      const isHighlighted = highlightSet.has(lineNum);
      const anchorId = `${id}.line_${lineNum}`;

      // Register sub-anchor for every code line so arrows can point to or from any line!
      subAnchors.push({
        anchorId,
        x: 0,
        y: lineY,
        width,
        height: lineHeight,
        highlight: isHighlighted,
        tone: highlightTone,
      });

      if (isHighlighted) {
        decorations.push({
          kind: "code-line",
          anchorId,
          x: 2,
          y: lineY,
          width: width - 4,
          height: lineHeight,
          fill: mixColors(highlightColor, "#080c14", 0.22),
        });
        // Left accent indicator bar
        decorations.push({
          kind: "rect",
          x: 2,
          y: lineY,
          width: 3,
          height: lineHeight,
          fill: highlightColor,
        });
      } else {
        decorations.push({
          kind: "code-line",
          anchorId,
          x: 2,
          y: lineY,
          width: width - 4,
          height: lineHeight,
          fill: "transparent",
        });
      }

      // Line number
      decorations.push({
        kind: "text",
        x: padX + 14,
        y: lineY + 15,
        text: String(lineNum),
        fontFamily: fontMono,
        fontSize: 11,
        textColor: isHighlighted ? highlightColor : "#475569",
        textAnchor: "end",
      });

      // Code text with lightweight syntax highlighting tokens
      const baseCodeColor = isHighlighted
        ? "#f8fafc"
        : this.theme.colors.codeText;
      decorations.push({
        kind: "text",
        x: padX + gutterWidth,
        y: lineY + 15,
        text: lineText,
        tokens: tokenizeCodeLine(lineText, baseCodeColor),
        fontFamily: fontMono,
        fontSize: codeFontSize,
        textColor: baseCodeColor,
      });
    });

    return {
      id,
      type: "code-block",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors,
      children: [],
    };
  }

  private buildTerminalNode(spec: TerminalElementSpec): SceneNode {
    const id = spec.id || this.nextId("term");
    const style = resolveNodeStyle(
      spec.style,
      this.theme,
      "outlined",
      "neutral"
    );
    style.fill = "#090d16";
    style.stroke = "#334155";

    const fontMono = this.theme.typography.fontMono;
    const headerHeight = 30;
    const lineHeight = 22;
    const padX = 14;
    const lines = spec.lines || [];

    let maxLineW = 180;
    for (const item of lines) {
      const text =
        typeof item === "string"
          ? item
          : `${item.prompt || "$"} ${item.cmd || ""}${item.output || ""}`;
      maxLineW = Math.max(
        maxLineW,
        this.measurer.measureLineWidth(text, 12, fontMono, 400, true)
      );
    }

    const termTitleW = this.measurer.measureLineWidth(
      spec.title || "bash",
      11,
      fontMono,
      400,
      true
    );
    const termHeaderMinW = 60 * 2 + termTitleW;

    const width =
      typeof spec.width === "number"
        ? spec.width
        : Math.max(
            Math.ceil(maxLineW + padX * 2 + 24),
            Math.ceil(termHeaderMinW)
          );
    const height =
      typeof spec.height === "number"
        ? spec.height
        : Math.ceil(headerHeight + 10 + lines.length * lineHeight + 12);

    const decorations: PrimitiveDecoration[] = [
      {
        kind: "line",
        x: 0,
        y: headerHeight,
        x2: width,
        y2: headerHeight,
        stroke: "#1e293b",
        strokeWidth: 1,
      },
    ];

    ["#ef4444", "#f59e0b", "#10b981"].forEach((col, i) => {
      decorations.push({
        kind: "circle",
        x: 14 + i * 14,
        y: headerHeight / 2,
        r: 4,
        fill: col,
      });
    });

    decorations.push({
      kind: "text",
      x: width / 2,
      y: headerHeight / 2 + 4,
      text: spec.title || "bash",
      fontFamily: fontMono,
      fontSize: 11,
      textColor: "#94a3b8",
      textAnchor: "middle",
    });

    const subAnchors: SubAnchorRenderItem[] = [];

    lines.forEach((item, idx) => {
      const lineNum = idx + 1;
      const lineY = headerHeight + 8 + idx * lineHeight;
      const y = lineY + 14;
      const anchorId = `${id}.line_${lineNum}`;
      const itemTone =
        typeof item === "object" && item.tone !== undefined
          ? normalizeTone(item.tone, "neutral")
          : undefined;

      subAnchors.push({
        anchorId,
        x: 0,
        y: lineY,
        width,
        height: lineHeight,
        highlight: Boolean(itemTone),
        tone: itemTone,
      });

      decorations.push({
        kind: "code-line",
        anchorId,
        x: 2,
        y: lineY,
        width: width - 4,
        height: lineHeight,
        fill: "transparent",
      });

      if (typeof item === "string") {
        decorations.push({
          kind: "text",
          x: padX,
          y,
          text: item,
          fontFamily: fontMono,
          fontSize: 12,
          textColor: "#e2e8f0",
        });
      } else {
        const promptStr = item.prompt ?? "$";
        if (item.cmd) {
          decorations.push({
            kind: "text",
            x: padX,
            y,
            text: promptStr,
            fontFamily: fontMono,
            fontSize: 12,
            fontWeight: 700,
            textColor: "#34d399",
          });
          decorations.push({
            kind: "text",
            x: padX + 18,
            y,
            text: item.cmd,
            fontFamily: fontMono,
            fontSize: 12,
            textColor: "#f8fafc",
          });
        } else if (item.output) {
          const outColor = item.tone
            ? getTonePalette(this.theme, item.tone).main
            : "#94a3b8";
          decorations.push({
            kind: "text",
            x: padX,
            y,
            text: item.output,
            fontFamily: fontMono,
            fontSize: 12,
            textColor: outColor,
          });
        }
      }
    });

    return {
      id,
      type: "terminal",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors,
      children: [],
    };
  }

  private buildTableNode(spec: TableElementSpec): SceneNode {
    const id = spec.id || this.nextId("table");
    const style = resolveNodeStyle(
      spec.style,
      this.theme,
      "outlined",
      "neutral"
    );
    const fontSans = this.theme.typography.fontSans;
    const fontMono = this.theme.typography.fontMono;

    const headers = spec.headers || [];
    const rows = spec.rows || [];
    const colCount = Math.max(
      headers.length,
      ...rows.map((r) => r.length),
      1
    );

    const colWidths = new Array<number>(colCount).fill(72);
    const cellPadX = 14;
    const rowHeight = 32;
    const titleBarHeight = spec.title ? 30 : 0;
    const headerHeight = headers.length > 0 ? 32 : 0;

    headers.forEach((h, colIdx) => {
      const w =
        this.measurer.measureLineWidth(h, 12, fontSans, 600) + cellPadX * 2;
      colWidths[colIdx] = Math.max(colWidths[colIdx], w);
    });

    const getCellText = (cell: TableCellInput) =>
      typeof cell === "string" ? cell : cell.text;

    rows.forEach((row) => {
      row.forEach((cell, colIdx) => {
        const text = getCellText(cell);
        const w =
          this.measurer.measureLineWidth(text, 12, fontMono, 500, true) +
          cellPadX * 2;
        colWidths[colIdx] = Math.max(colWidths[colIdx], w);
      });
    });

    const titleMinW = spec.title
      ? this.measurer.measureLineWidth(spec.title, 12, fontSans, 600) +
        cellPadX * 2 +
        12
      : 0;
    let totalWidth = colWidths.reduce((acc, w) => acc + w, 0);
    if (titleMinW > totalWidth && colCount > 0) {
      const extraPerCol = Math.ceil((titleMinW - totalWidth) / colCount);
      for (let i = 0; i < colCount; i++) {
        colWidths[i] += extraPerCol;
      }
      totalWidth = colWidths.reduce((acc, w) => acc + w, 0);
    }
    const totalHeight =
      titleBarHeight + headerHeight + rows.length * rowHeight;

    const decorations: PrimitiveDecoration[] = [];
    const subAnchors: SubAnchorRenderItem[] = [];
    const tonePalette = getTonePalette(this.theme, style.tone);

    let cursorY = 0;

    if (spec.title) {
      decorations.push({
        kind: "rect",
        x: 0,
        y: 0,
        width: totalWidth,
        height: titleBarHeight,
        rx: 0,
        fill: tonePalette.softBg,
      });
      decorations.push({
        kind: "text",
        x: cellPadX,
        y: titleBarHeight / 2 + 4,
        text: spec.title,
        fontFamily: fontSans,
        fontSize: 12,
        fontWeight: 600,
        textColor: style.textColor,
      });
      decorations.push({
        kind: "line",
        x: 0,
        y: titleBarHeight,
        x2: totalWidth,
        y2: titleBarHeight,
        stroke: style.stroke,
        strokeWidth: 1,
      });
      cursorY += titleBarHeight;
    }

    if (headers.length > 0) {
      let colX = 0;
      decorations.push({
        kind: "rect",
        x: 0,
        y: cursorY,
        width: totalWidth,
        height: headerHeight,
        rx: 0,
        fill: this.theme.colors.surface,
      });
      headers.forEach((h, colIdx) => {
        const cw = colWidths[colIdx];
        decorations.push({
          kind: "text",
          x: colX + cellPadX,
          y: cursorY + headerHeight / 2 + 4,
          text: h,
          fontFamily: fontSans,
          fontSize: 11.5,
          fontWeight: 600,
          textColor: style.mutedTextColor,
        });
        colX += cw;
      });
      decorations.push({
        kind: "line",
        x: 0,
        y: cursorY + headerHeight,
        x2: totalWidth,
        y2: cursorY + headerHeight,
        stroke: style.stroke,
        strokeWidth: 1,
      });
      cursorY += headerHeight;
    }

    rows.forEach((row, rIdx) => {
      let colX = 0;
      const rowY = cursorY + rIdx * rowHeight;

      for (let cIdx = 0; cIdx < colCount; cIdx++) {
        const cw = colWidths[cIdx];
        const cell = row[cIdx] ?? "";
        const cellText = getCellText(cell);
        const cellTone: SemanticTone | undefined =
          typeof cell === "object" && cell.tone !== undefined
            ? normalizeTone(cell.tone, "neutral")
            : undefined;
        const cellPalette = cellTone
          ? getTonePalette(this.theme, cellTone)
          : undefined;
        const anchorId = `${id}.cell_${rIdx}_${cIdx}`;

        subAnchors.push({
          anchorId,
          x: colX,
          y: rowY,
          width: cw,
          height: rowHeight,
          highlight: Boolean(cellTone),
          tone: cellTone,
        });

        decorations.push({
          kind: "table-cell",
          anchorId,
          x: colX,
          y: rowY,
          width: cw,
          height: rowHeight,
          rx: 0,
          fill: cellPalette ? cellPalette.softBg : "transparent",
        });

        if (cIdx > 0) {
          decorations.push({
            kind: "line",
            x: colX,
            y: rowY,
            x2: colX,
            y2: rowY + rowHeight,
            stroke: this.theme.colors.border,
            strokeWidth: 1,
          });
        }

        decorations.push({
          kind: "text",
          x: colX + cellPadX,
          y: rowY + rowHeight / 2 + 4,
          text: cellText,
          fontFamily: fontMono,
          fontSize: 12,
          fontWeight: cellTone ? 600 : 400,
          textColor: cellPalette ? cellPalette.main : style.textColor,
        });

        colX += cw;
      }

      if (rIdx > 0) {
        decorations.push({
          kind: "line",
          x: 0,
          y: rowY,
          x2: totalWidth,
          y2: rowY,
          stroke: this.theme.colors.border,
          strokeWidth: 1,
        });
      }
    });

    return {
      id,
      type: "table",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width: totalWidth,
      height: totalHeight,
      style,
      shape: "rect",
      decorations,
      subAnchors,
      children: [],
    };
  }

  private buildGroupOrWindowNode(
    spec: GroupElementSpec,
    compact: boolean
  ): SceneNode {
    const id = spec.id || this.nextId(spec.type);
    const defaultVariant = spec.type === "window" ? "outlined" : "dashed";
    const style = resolveNodeStyle(
      spec.style,
      this.theme,
      defaultVariant,
      "neutral"
    );

    const headerHeight =
      spec.type === "window" ? 36 : spec.title ? 34 : 0;
    const pad = normalizePadding(spec.padding, [18, 20, 20, 20]);

    const childSpecs = spec.children || [];
    const childNodes = childSpecs.map((c) => this.measureElement(c, compact));

    const layout: LayoutConfig = spec.layout || {
      type: "flex",
      direction: "column",
      gap: 16,
    };

    const childrenBox = this.positionSiblings(
      childNodes,
      childSpecs,
      layout,
      compact
    );

    const windowBarText = spec.url || spec.title || "";
    const windowUrlTextW =
      spec.type === "window" && windowBarText
        ? this.measurer.measureLineWidth(
            windowBarText,
            11,
            this.theme.typography.fontMono,
            400,
            true
          )
        : 0;

    const titleWidth =
      spec.type === "window"
        ? windowUrlTextW > 0
          ? windowUrlTextW + 136
          : 0
        : spec.title
        ? this.measurer.measureLineWidth(
            spec.title,
            12.5,
            this.theme.typography.fontSans,
            600
          ) + 40
        : 0;

    const width =
      typeof spec.width === "number"
        ? spec.width
        : Math.ceil(
            Math.max(childrenBox.width + pad[1] + pad[3], titleWidth, 180)
          );
    const height =
      typeof spec.height === "number"
        ? spec.height
        : Math.ceil(headerHeight + childrenBox.height + pad[0] + pad[2]);

    // Offset children by padding and header
    for (const child of childNodes) {
      child.x += pad[3];
      child.y += headerHeight + pad[0];
    }

    const decorations: PrimitiveDecoration[] = [];
    const tonePalette = getTonePalette(this.theme, style.tone);

    if (spec.type === "window") {
      decorations.push({
        kind: "line",
        x: 0,
        y: headerHeight,
        x2: width,
        y2: headerHeight,
        stroke: style.stroke,
        strokeWidth: 1,
      });
      ["#ef4444", "#f59e0b", "#10b981"].forEach((col, i) => {
        decorations.push({
          kind: "circle",
          x: 16 + i * 14,
          y: headerHeight / 2,
          r: 4.2,
          fill: col,
        });
      });
      if (windowBarText) {
        const barW = Math.max(
          windowUrlTextW + 24,
          Math.min(width - 110, 260)
        );
        const barX = (width - barW) / 2;
        decorations.push({
          kind: "rect",
          x: barX,
          y: 7,
          width: barW,
          height: 22,
          rx: 6,
          fill: this.theme.colors.surface,
          stroke: this.theme.colors.border,
          strokeWidth: 1,
        });
        decorations.push({
          kind: "text",
          x: width / 2,
          y: headerHeight / 2 + 4,
          text: spec.url || spec.title || "",
          fontFamily: this.theme.typography.fontMono,
          fontSize: 11,
          textColor: style.mutedTextColor,
          textAnchor: "middle",
        });
      }
    } else if (spec.title) {
      // Group badge header pill
      const pillW =
        this.measurer.measureLineWidth(
          spec.title,
          12,
          this.theme.typography.fontSans,
          600
        ) + 20;
      decorations.push({
        kind: "rect",
        x: 14,
        y: 10,
        width: pillW,
        height: 22,
        rx: 6,
        fill: tonePalette.softBg,
        stroke: tonePalette.softBorder,
        strokeWidth: 1,
      });
      decorations.push({
        kind: "text",
        x: 24,
        y: 25,
        text: spec.title,
        fontFamily: this.theme.typography.fontSans,
        fontSize: 11.5,
        fontWeight: 600,
        textColor:
          style.tone === "neutral" ? style.textColor : tonePalette.main,
      });
    }

    return {
      id,
      type: spec.type,
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors: [],
      children: childNodes,
    };
  }

  private buildCalloutNode(spec: CalloutElementSpec): SceneNode {
    const id = spec.id || this.nextId("callout");
    const style = resolveNodeStyle(spec.style, this.theme, "soft", "warning");
    style.radius = 8;

    const fontSans = this.theme.typography.fontSans;
    const block = this.measurer.measureBlock(spec.text, {
      fontFamily: fontSans,
      fontSize: 11.5,
      lineHeight: 17,
      maxWidth: 210,
    });

    const padX = 12;
    const padY = 8;
    const width =
      typeof spec.width === "number"
        ? spec.width
        : Math.ceil(block.width + padX * 2);
    const height =
      typeof spec.height === "number"
        ? spec.height
        : Math.ceil(block.height + padY * 2);

    const decorations: PrimitiveDecoration[] = [];
    block.lines.forEach((line, idx) => {
      decorations.push({
        kind: "text",
        x: padX,
        y: padY + 12 + idx * block.lineHeight,
        text: line.text,
        fontFamily: fontSans,
        fontSize: 11.5,
        fontWeight: 500,
        textColor: style.textColor,
      });
    });

    const parsedCalloutTarget = spec.target
      ? parseCalloutTarget(spec.target)
      : undefined;
    const calloutSide =
      spec.side && VALID_CALLOUT_SIDES.has(spec.side)
        ? spec.side
        : parsedCalloutTarget?.side || "top";

    return {
      id,
      type: "callout",
      x: coerceFiniteNumber(spec.x) ?? 0,
      y: coerceFiniteNumber(spec.y) ?? 0,
      width,
      height,
      style,
      shape: "rect",
      calloutTail: parsedCalloutTarget
        ? {
            targetId: parsedCalloutTarget.targetId,
            side: calloutSide,
          }
        : undefined,
      decorations,
      subAnchors: [],
      children: [],
    };
  }

  private buildBadgeNode(spec: BadgeElementSpec): SceneNode {
    const id = spec.id || this.nextId("badge");
    const style = resolveNodeStyle(spec.style, this.theme, "filled", "primary");
    style.radius = 999;

    const textW = this.measurer.measureLineWidth(
      spec.text,
      11.5,
      this.theme.typography.fontMono,
      600,
      true
    );
    const width =
      typeof spec.width === "number" ? spec.width : Math.ceil(textW + 24);
    const height = typeof spec.height === "number" ? spec.height : 26;

    return {
      id,
      type: "badge",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations: [
        {
          kind: "text",
          x: width / 2,
          y: height / 2 + 4,
          text: spec.text,
          fontFamily: this.theme.typography.fontMono,
          fontSize: 11.5,
          fontWeight: 600,
          textColor: style.textColor,
          textAnchor: "middle",
        },
      ],
      subAnchors: [],
      children: [],
    };
  }

  private buildTextNode(spec: TextElementSpec): SceneNode {
    const id = spec.id || this.nextId("text");
    const style = resolveNodeStyle(spec.style, this.theme, "ghost", "neutral");
    const sizeMap: Record<string, number> = {
      xs: 11,
      sm: 12,
      md: 14,
      lg: 17,
      xl: 22,
    };
    const fontSize =
      typeof spec.fontSize === "number"
        ? spec.fontSize
        : sizeMap[spec.fontSize || "md"] || 14;
    const fontFamily = spec.mono
      ? this.theme.typography.fontMono
      : this.theme.typography.fontSans;
    const fontWeight =
      spec.fontWeight === "bold"
        ? 700
        : spec.fontWeight === "medium"
        ? 600
        : 400;

    const block = this.measurer.measureBlock(spec.text, {
      fontFamily,
      fontSize,
      fontWeight,
      maxWidth: spec.maxWidth,
      mono: spec.mono,
    });

    const width =
      typeof spec.width === "number" ? spec.width : Math.ceil(block.width + 4);
    const height =
      typeof spec.height === "number"
        ? spec.height
        : Math.ceil(block.height + 4);

    const textTone = normalizeTone(spec.style?.tone, "neutral");
    const textColor =
      spec.style?.tone && textTone !== "neutral"
        ? getTonePalette(this.theme, textTone).main
        : this.theme.colors.text;

    const decorations: PrimitiveDecoration[] = block.lines.map((line, i) => ({
      kind: "text",
      x:
        spec.align === "center"
          ? width / 2
          : spec.align === "right"
          ? width
          : 0,
      y: fontSize + i * block.lineHeight,
      text: line.text,
      fontFamily,
      fontSize,
      fontWeight,
      textColor,
      textAnchor:
        spec.align === "center"
          ? "middle"
          : spec.align === "right"
          ? "end"
          : "start",
    }));

    return {
      id,
      type: "text",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "none",
      decorations,
      subAnchors: [],
      children: [],
    };
  }

  private buildIconNode(spec: IconElementSpec): SceneNode {
    const id = spec.id || this.nextId("icon");
    const style = resolveNodeStyle(spec.style, this.theme, "soft", "primary");
    const iconSize = spec.size || 24;
    const boxSize = iconSize + 20;
    const labelW = spec.label
      ? this.measurer.measureLineWidth(
          spec.label,
          12,
          this.theme.typography.fontSans,
          500
        )
      : 0;
    const width = Math.max(boxSize, labelW + 12);
    const height = spec.label ? boxSize + 22 : boxSize;

    const decorations: PrimitiveDecoration[] = [
      {
        kind: "icon",
        iconName: spec.name,
        x: (width - iconSize) / 2,
        y: (boxSize - iconSize) / 2,
        width: iconSize,
        height: iconSize,
        stroke:
          style.variant === "filled"
            ? style.textColor
            : getTonePalette(this.theme, style.tone).main,
      },
    ];

    if (spec.label) {
      decorations.push({
        kind: "text",
        x: width / 2,
        y: boxSize + 15,
        text: spec.label,
        fontFamily: this.theme.typography.fontSans,
        fontSize: 12,
        fontWeight: 500,
        textColor: this.theme.colors.text,
        textAnchor: "middle",
      });
    }

    return {
      id,
      type: "icon",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors: [],
      children: [],
    };
  }

  private buildPolygonNode(spec: PolygonElementSpec): SceneNode {
    const id = spec.id || this.nextId("poly");
    const style = resolveNodeStyle(spec.style, this.theme, "soft", "primary");
    const specW = coerceFiniteNumber(spec.width);
    const specH = coerceFiniteNumber(spec.height);
    const width = specW !== undefined && specW > 0 ? specW : 110;
    const height = specH !== undefined && specH > 0 ? specH : 100;

    let points: [number, number][] | undefined = Array.isArray(spec.points)
      ? spec.points
          .filter(
            (p): p is [number, number] =>
              Array.isArray(p) &&
              p.length >= 2 &&
              coerceFiniteNumber(p[0]) !== undefined &&
              coerceFiniteNumber(p[1]) !== undefined
          )
          .map(
            (p) =>
              [
                coerceFiniteNumber(p[0])!,
                coerceFiniteNumber(p[1])!,
              ] as [number, number]
          )
      : undefined;
    if (!points || points.length === 0) {
      const sides = Math.max(3, Math.round(coerceFiniteNumber(spec.sides) ?? 6));
      const startAngle = sides === 6 ? 0 : -Math.PI / 2;
      const rawPts: [number, number][] = [];
      let minPx = Infinity;
      let maxPx = -Infinity;
      let minPy = Infinity;
      let maxPy = -Infinity;
      for (let i = 0; i < sides; i++) {
        const angle = (Math.PI * 2 * i) / sides + startAngle;
        const px = Math.cos(angle);
        const py = Math.sin(angle);
        rawPts.push([px, py]);
        minPx = Math.min(minPx, px);
        maxPx = Math.max(maxPx, px);
        minPy = Math.min(minPy, py);
        maxPy = Math.max(maxPy, py);
      }
      const spanX = Math.max(1e-3, maxPx - minPx);
      const spanY = Math.max(1e-3, maxPy - minPy);
      const pad = 0;
      points = rawPts.map(([px, py]) => [
        Math.round(pad + ((px - minPx) / spanX) * (width - pad * 2)),
        Math.round(pad + ((py - minPy) / spanY) * (height - pad * 2)),
      ]);
    }

    const decorations: PrimitiveDecoration[] = [];
    if (spec.label) {
      decorations.push({
        kind: "text",
        x: width / 2,
        y: height / 2 + 4,
        text: spec.label,
        fontFamily: this.theme.typography.fontSans,
        fontSize: 13,
        fontWeight: 600,
        textColor: style.textColor,
        textAnchor: "middle",
      });
    }

    return {
      id,
      type: "polygon",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "polygon",
      polygonPoints: points,
      decorations,
      subAnchors: [],
      children: [],
    };
  }

  private buildPathNode(spec: PathElementSpec): SceneNode {
    const id = spec.id || this.nextId("path");
    const style = resolveNodeStyle(
      spec.style,
      this.theme,
      spec.closed ? "soft" : "ghost",
      "primary"
    );
    if (!spec.closed) {
      style.fill = "none";
      style.stroke = getTonePalette(this.theme, style.tone).main;
      style.strokeWidth = 2;
    }

    const specW = coerceFiniteNumber(spec.width);
    const specH = coerceFiniteNumber(spec.height);

    return {
      id,
      type: "path",
      x: coerceFiniteNumber(spec.x) ?? 0,
      y: coerceFiniteNumber(spec.y) ?? 0,
      width: specW !== undefined && specW > 0 ? specW : 120,
      height: specH !== undefined && specH > 0 ? specH : 80,
      style,
      shape: "path",
      pathD: sanitizeSvgPathD(spec.d),
      decorations: [],
      subAnchors: [],
      children: [],
    };
  }

  private buildBitfieldNode(spec: BitfieldElementSpec): SceneNode {
    const id = spec.id || this.nextId("bitfield");
    const style = resolveNodeStyle(
      spec.style,
      this.theme,
      "outlined",
      "primary"
    );
    const fontSans = this.theme.typography.fontSans;
    const fontMono = this.theme.typography.fontMono;
    const fields = spec.fields || [];

    const titleBarHeight = spec.title ? 30 : 0;
    const rulerHeight = 20;
    const cellHeight = 46;
    const padX = 12;

    const fieldWidths: number[] = [];
    const bitCounts: number[] = [];

    for (const f of fields) {
      const bitNum =
        typeof f.bits === "number"
          ? Math.max(1, f.bits)
          : parseInt(String(f.bits), 10) || 8;
      bitCounts.push(bitNum);

      const nameW = this.measurer.measureLineWidth(f.name, 12, fontMono, 600, true);
      const valW = f.value
        ? this.measurer.measureLineWidth(f.value, 10.5, fontMono, 400, true)
        : 0;
      const bitLabelW = this.measurer.measureLineWidth(
        typeof f.bits === "number" ? `${f.bits}b` : String(f.bits),
        9.5,
        fontMono,
        500,
        true
      );
      const minW = Math.max(nameW, valW + bitLabelW + 10, 56) + padX * 2;
      const propW = Math.min(200, Math.max(minW, bitNum * 7));
      fieldWidths.push(Math.ceil(propW));
    }

    const headerTitleW = spec.title
      ? this.measurer.measureLineWidth(spec.title, 12, fontSans, 600)
      : 0;
    const headerBitsW = spec.totalBits
      ? this.measurer.measureLineWidth(
          `${spec.totalBits}-bit`,
          10.5,
          fontMono,
          600,
          true
        ) + 18
      : 0;
    const headerMinW = Math.ceil(headerTitleW + headerBitsW + padX * 2 + 12);

    let sumFieldsW = fieldWidths.reduce((a, b) => a + b, 0);
    const targetMinW = Math.max(180, headerMinW);
    if (sumFieldsW < targetMinW && fieldWidths.length > 0) {
      const extraPerField = Math.ceil(
        (targetMinW - sumFieldsW) / fieldWidths.length
      );
      for (let i = 0; i < fieldWidths.length; i++) {
        fieldWidths[i] += extraPerField;
      }
      sumFieldsW = fieldWidths.reduce((a, b) => a + b, 0);
    }

    const rawTotalW = Math.max(targetMinW, sumFieldsW);
    const width = typeof spec.width === "number" ? spec.width : rawTotalW;
    const height =
      typeof spec.height === "number"
        ? spec.height
        : titleBarHeight + rulerHeight + cellHeight;

    const decorations: PrimitiveDecoration[] = [];
    const subAnchors: SubAnchorRenderItem[] = [];
    const tonePalette = getTonePalette(this.theme, style.tone);

    let cursorY = 0;

    if (spec.title) {
      decorations.push({
        kind: "rect",
        x: 0,
        y: 0,
        width,
        height: titleBarHeight,
        rx: 0,
        fill: tonePalette.softBg,
      });
      decorations.push({
        kind: "text",
        x: padX,
        y: titleBarHeight / 2 + 4,
        text: spec.title,
        fontFamily: fontSans,
        fontSize: 12,
        fontWeight: 600,
        textColor: style.textColor,
      });
      if (spec.totalBits) {
        decorations.push({
          kind: "text",
          x: width - padX,
          y: titleBarHeight / 2 + 4,
          text: `${spec.totalBits}-bit`,
          fontFamily: fontMono,
          fontSize: 10.5,
          fontWeight: 600,
          textColor: tonePalette.main,
          textAnchor: "end",
        });
      }
      decorations.push({
        kind: "line",
        x: 0,
        y: titleBarHeight,
        x2: width,
        y2: titleBarHeight,
        stroke: style.stroke,
        strokeWidth: 1,
      });
      cursorY += titleBarHeight;
    }

    // Bit offset ruler strip (full-bleed)
    decorations.push({
      kind: "rect",
      x: 0,
      y: cursorY,
      width,
      height: rulerHeight,
      rx: 0,
      fill: this.theme.colors.surface,
    });
    decorations.push({
      kind: "line",
      x: 0,
      y: cursorY + rulerHeight,
      x2: width,
      y2: cursorY + rulerHeight,
      stroke: this.theme.colors.border,
      strokeWidth: 1,
    });

    const cellY = cursorY + rulerHeight;
    let colX = 0;
    let bitCursor = 0;

    fields.forEach((f, idx) => {
      const fw =
        idx === fields.length - 1
          ? Math.max(fieldWidths[idx], width - colX)
          : fieldWidths[idx];
      const bitSpan = bitCounts[idx];
      const fTone = normalizeTone(f.tone, style.tone);
      const fPalette = getTonePalette(this.theme, fTone);
      const anchorId = `${id}.field_${idx}`;

      subAnchors.push({
        anchorId,
        x: colX,
        y: cellY,
        width: fw,
        height: cellHeight,
        highlight: Boolean(f.tone),
        tone: fTone,
      });

      // Start bit offset label in ruler
      decorations.push({
        kind: "text",
        x: colX + 6,
        y: cursorY + 13.5,
        text: String(bitCursor),
        fontFamily: fontMono,
        fontSize: 9.5,
        textColor: style.mutedTextColor,
      });

      if (idx === fields.length - 1) {
        decorations.push({
          kind: "text",
          x: colX + fw - 6,
          y: cursorY + 13.5,
          text: String(bitCursor + bitSpan - 1),
          fontFamily: fontMono,
          fontSize: 9.5,
          textColor: style.mutedTextColor,
          textAnchor: "end",
        });
      }

      // Field background cell (full-bleed edge-to-edge fill)
      decorations.push({
        kind: "table-cell",
        anchorId,
        x: colX,
        y: cellY,
        width: fw,
        height: cellHeight,
        rx: 0,
        fill: f.tone ? fPalette.softBg : "transparent",
      });

      if (idx > 0) {
        decorations.push({
          kind: "line",
          x: colX,
          y: cursorY,
          x2: colX,
          y2: cellY + cellHeight,
          stroke: this.theme.colors.border,
          strokeWidth: 1,
        });
      }

      // Field name
      decorations.push({
        kind: "text",
        x: colX + fw / 2,
        y: f.value ? cellY + 18 : cellY + 23,
        text: f.name,
        fontFamily: fontMono,
        fontSize: 12,
        fontWeight: 600,
        textColor: f.tone ? fPalette.main : style.textColor,
        textAnchor: "middle",
      });

      // Bit width / value sublabel
      const subText = f.value
        ? `${f.value} (${typeof f.bits === "number" ? `${f.bits}b` : f.bits})`
        : typeof f.bits === "number"
        ? `${f.bits} bits`
        : String(f.bits);
      decorations.push({
        kind: "text",
        x: colX + fw / 2,
        y: cellY + 35,
        text: subText,
        fontFamily: fontMono,
        fontSize: 10,
        textColor: style.mutedTextColor,
        textAnchor: "middle",
      });

      colX += fw;
      bitCursor += bitSpan;
    });

    return {
      id,
      type: "bitfield",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors,
      children: [],
    };
  }

  private buildSequenceNode(spec: SequenceElementSpec): SceneNode {
    const id = spec.id || this.nextId("seq");
    const style = resolveNodeStyle(
      spec.style,
      this.theme,
      "outlined",
      "neutral"
    );
    const fontSans = this.theme.typography.fontSans;
    const fontMono = this.theme.typography.fontMono;
    const actors = spec.actors || [];
    const messages = spec.messages || [];

    const titleBarHeight = spec.title ? 32 : 0;
    const padX = 24;
    const padTop = 16;
    const padBottom = 20;
    const actorBoxH = 40;
    const msgRowH = 44;

    // Measure minimum actor widths and message label widths between actors
    const actorWidths = actors.map((a) => {
      const lw = this.measurer.measureLineWidth(a.label, 12.5, fontSans, 600);
      const sw = a.sublabel
        ? this.measurer.measureLineWidth(a.sublabel, 10, fontMono, 400, true)
        : 0;
      return Math.max(96, Math.ceil(Math.max(lw, sw) + 28));
    });

    const actorIndexById = new Map<string, number>();
    actors.forEach((a, idx) => actorIndexById.set(a.id, idx));

    const selfLoopW = 32;
    const selfLoopH = 16;
    const colGaps = new Array<number>(Math.max(0, actors.length - 1)).fill(120);
    for (const msg of messages) {
      const i1 = actorIndexById.get(msg.from) ?? 0;
      const i2 = actorIndexById.get(msg.to) ?? 0;
      const spanCols = Math.abs(i2 - i1);
      if (spanCols >= 1) {
        const lw =
          this.measurer.measureLineWidth(msg.label, 11, fontSans, 600) + 48;
        const minIdx = Math.min(i1, i2);
        const perColReq = Math.ceil(lw / spanCols);
        for (let c = 0; c < spanCols; c++) {
          colGaps[minIdx + c] = Math.max(colGaps[minIdx + c], perColReq);
        }
      } else if (i1 === i2 && actors.length > 1) {
        // Self-call on an actor: ensure the adjacent corridor (inward for rightmost actor) has room for loop + label
        const lw =
          this.measurer.measureLineWidth(msg.label, 11, fontSans, 600) +
          selfLoopW +
          44;
        const gapIdx = i1 === actors.length - 1 ? i1 - 1 : i1;
        colGaps[gapIdx] = Math.max(colGaps[gapIdx], lw);
      }
    }

    const actorCentersX: number[] = [];
    let cursorX = padX + (actorWidths[0] || 96) / 2;
    for (let i = 0; i < actors.length; i++) {
      actorCentersX.push(cursorX);
      if (i < actors.length - 1) {
        cursorX +=
          actorWidths[i] / 2 +
          Math.max(
            colGaps[i],
            (actorWidths[i] + actorWidths[i + 1]) / 2 + 32
          );
      }
    }

    const lastActorHalf =
      actors.length > 0 ? actorWidths[actors.length - 1] / 2 : 60;

    // Account for right extent of self-call messages (when single-actor or outward) and title bar width
    let maxRightExtent = cursorX + lastActorHalf;
    for (const msg of messages) {
      const i1 = actorIndexById.get(msg.from) ?? 0;
      const i2 = actorIndexById.get(msg.to) ?? 0;
      if (i1 === i2) {
        const selfDir =
          actors.length > 1 && i1 === actors.length - 1 ? -1 : 1;
        if (selfDir === 1) {
          const cx = actorCentersX[i1] ?? padX;
          const lw = this.measurer.measureLineWidth(
            msg.label,
            11,
            fontSans,
            600
          );
          maxRightExtent = Math.max(
            maxRightExtent,
            cx + selfLoopW + 8 + lw
          );
        }
      }
    }

    const titleMinW = spec.title
      ? this.measurer.measureLineWidth(spec.title, 12, fontSans, 600) + 36
      : 0;
    const totalW = Math.max(
      240,
      Math.ceil(titleMinW),
      Math.ceil(maxRightExtent + padX)
    );
    const width = typeof spec.width === "number" ? spec.width : totalW;
    const timelineStartY = titleBarHeight + padTop + actorBoxH;
    const timelineEndY =
      timelineStartY + Math.max(1, messages.length) * msgRowH + 16;
    const height =
      typeof spec.height === "number"
        ? spec.height
        : timelineEndY + padBottom;

    const decorations: PrimitiveDecoration[] = [];
    const subAnchors: SubAnchorRenderItem[] = [];

    if (spec.title) {
      decorations.push({
        kind: "rect",
        x: 0,
        y: 0,
        width,
        height: titleBarHeight,
        rx: 0,
        fill: this.theme.colors.surface,
      });
      decorations.push({
        kind: "text",
        x: 16,
        y: titleBarHeight / 2 + 4,
        text: spec.title,
        fontFamily: fontSans,
        fontSize: 12,
        fontWeight: 600,
        textColor: style.textColor,
      });
      decorations.push({
        kind: "line",
        x: 0,
        y: titleBarHeight,
        x2: width,
        y2: titleBarHeight,
        stroke: style.stroke,
        strokeWidth: 1,
      });
    }

    // Render actor headers & vertical lifelines
    actors.forEach((actor, idx) => {
      const cx = actorCentersX[idx];
      const aw = actorWidths[idx];
      const ax = cx - aw / 2;
      const ay = titleBarHeight + padTop;
      const aTone = normalizeTone(actor.tone, "primary");
      const aPalette = getTonePalette(this.theme, aTone);
      const actorAnchorId = `${id}.${actor.id}`;

      subAnchors.push({
        anchorId: actorAnchorId,
        x: ax,
        y: ay,
        width: aw,
        height: actorBoxH,
        highlight: true,
        tone: aTone,
      });

      // Vertical lifeline (standardized 1.5px stroke width matching outer node borders)
      decorations.push({
        kind: "line",
        x: cx,
        y: ay + actorBoxH,
        x2: cx,
        y2: timelineEndY,
        stroke: this.theme.colors.border,
        strokeWidth: 1.5,
        strokeDasharray: "4 4",
      });

      // Actor header card
      decorations.push({
        kind: "rect",
        x: ax,
        y: ay,
        width: aw,
        height: actorBoxH,
        rx: 7,
        fill: aPalette.softBg,
        stroke: aPalette.softBorder,
        strokeWidth: 1.5,
      });

      decorations.push({
        kind: "text",
        x: cx,
        y: actor.sublabel ? ay + 16 : ay + 24,
        text: actor.label,
        fontFamily: fontSans,
        fontSize: 12,
        fontWeight: 600,
        textColor: style.textColor,
        textAnchor: "middle",
      });

      if (actor.sublabel) {
        decorations.push({
          kind: "text",
          x: cx,
          y: ay + 31,
          text: actor.sublabel,
          fontFamily: fontMono,
          fontSize: 10,
          textColor: aPalette.main,
          textAnchor: "middle",
        });
      }
    });

    // Render sequence messages
    messages.forEach((msg, mIdx) => {
      const fromIdx = actorIndexById.get(msg.from) ?? 0;
      const toIdx = actorIndexById.get(msg.to) ?? 0;
      const x1 = actorCentersX[fromIdx] ?? padX;
      const x2 = actorCentersX[toIdx] ?? padX;
      const msgY = timelineStartY + 26 + mIdx * msgRowH;
      const mTone = normalizeTone(
        msg.tone,
        msg.type === "reply" ? "neutral" : "primary"
      );
      const mColor =
        mTone === "neutral"
          ? this.theme.colors.textMuted
          : getTonePalette(this.theme, mTone).main;
      const msgAnchorId = `${id}.msg_${mIdx + 1}`;

      subAnchors.push({
        anchorId: msgAnchorId,
        x: Math.min(x1, x2),
        y: msgY - 18,
        width: Math.max(40, Math.abs(x2 - x1)),
        height: 28,
        tone: mTone,
      });

      if (fromIdx === toIdx) {
        // Self-call message loop: faces inward for rightmost actor so edge actors stay symmetrically framed
        const selfDir =
          actors.length > 1 && fromIdx === actors.length - 1 ? -1 : 1;
        const topY = msgY - 4;
        const botY = topY + selfLoopH;
        const loopEndX = x1 + selfDir * selfLoopW;
        // Pull back path endpoint by 7.7px (7.0px marker tip + 0.7px lifeline half-stroke) so tip kisses outer edge of lifeline
        const returnShaftEndX = x1 + selfDir * 7.7;
        const cornerR = 4;

        const loopPathD = `M ${x1} ${topY} L ${loopEndX - selfDir * cornerR} ${topY} Q ${loopEndX} ${topY} ${loopEndX} ${topY + cornerR} L ${loopEndX} ${botY - cornerR} Q ${loopEndX} ${botY} ${loopEndX - selfDir * cornerR} ${botY} L ${returnShaftEndX} ${botY}`;
        decorations.push({
          kind: "path",
          x: x1,
          y: topY,
          d: loopPathD,
          stroke: mColor,
          strokeWidth: 1.65,
          markerEnd: `arrow-${mTone}`,
        });
        // Solid start dot rendered on top of path start (x1, topY) for seamless cap
        decorations.push({
          kind: "circle",
          x: x1,
          y: topY,
          r: 3.2,
          fill: mColor,
        });
        decorations.push({
          kind: "text",
          x: loopEndX + selfDir * 8,
          y: topY + selfLoopH / 2 + 4,
          text: msg.label,
          fontFamily: fontSans,
          fontSize: 11,
          fontWeight: 600,
          textColor: mColor,
          textAnchor: selfDir === -1 ? "end" : "start",
        });
      } else {
        const dir = x2 >= x1 ? 1 : -1;
        // Pull back shaft endpoint by 7.7px (7.0px marker tip + 0.7px lifeline half-stroke) so tip kisses outer edge of target lifeline
        const endX = x2 - dir * 7.7;
        decorations.push({
          kind: "line",
          x: x1,
          y: msgY,
          x2: endX,
          y2: msgY,
          stroke: mColor,
          strokeWidth: 1.65,
          strokeDasharray: msg.type === "reply" ? "5 3.5" : undefined,
          markerEnd: `arrow-${mTone}`,
        });
        // Solid start dot rendered on top of line start (x1, msgY) for seamless cap
        decorations.push({
          kind: "circle",
          x: x1,
          y: msgY,
          r: 3.2,
          fill: mColor,
        });

        const midX = (x1 + x2) / 2;
        decorations.push({
          kind: "text",
          x: midX,
          y: msgY - 7,
          text: msg.label,
          fontFamily: fontSans,
          fontSize: 11,
          fontWeight: 600,
          textColor: mColor,
          textAnchor: "middle",
        });
      }
    });

    return {
      id,
      type: "sequence",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors,
      children: [],
    };
  }

  private buildArrayNode(spec: ArrayElementSpec): SceneNode {
    const id = spec.id || this.nextId("array");
    const style = resolveNodeStyle(spec.style, this.theme, "outlined", "primary");
    const orientation = spec.orientation === "vertical" ? "vertical" : "horizontal";
    const showIndex = spec.showIndex !== false;
    const fontSans = this.theme.typography.fontSans;
    const fontMono = this.theme.typography.fontMono;
    const tonePalette = getTonePalette(this.theme, style.tone);

    const rawItems = Array.isArray(spec.items) ? spec.items : [];
    const items: ArrayItemSpec[] = rawItems.map((it, idx) => {
      if (typeof it === "string") {
        return { key: String(idx), value: it };
      }
      return {
        key:
          typeof it.key === "string" && it.key.trim()
            ? it.key.trim()
            : String(idx),
        value: String(it.value ?? ""),
        label: it.label !== undefined ? String(it.label) : undefined,
        tone: it.tone,
        active: Boolean(it.active),
        dimmed: Boolean(it.dimmed),
      };
    });

    const pointers = Array.isArray(spec.pointers) ? spec.pointers : [];
    const resolvePointerIndex = (at: string | number): number => {
      if (typeof at === "number") {
        return at >= 0 && at < items.length ? at : -1;
      }
      const keyStr = String(at);
      const byKey = items.findIndex((it) => it.key === keyStr);
      if (byKey >= 0) return byKey;
      const asNum = Number(keyStr);
      if (Number.isInteger(asNum) && asNum >= 0 && asNum < items.length) {
        return asNum;
      }
      return -1;
    };

    const padX = 14;
    const padY = 12;
    const titleBarHeight = spec.title ? 30 : 0;
    const cellGap = 6;
    const decorations: PrimitiveDecoration[] = [];
    const subAnchors: SubAnchorRenderItem[] = [];

    if (orientation === "horizontal") {
      const hasSubLabel = items.some((it) => Boolean(it.label));
      const cellH = hasSubLabel ? 46 : 36;
      const indexLaneH = showIndex ? 16 : 0;

      const topPtrs = pointers.filter(
        (p) => (p.side || "bottom") === "top" && resolvePointerIndex(p.at) >= 0
      );
      const bottomPtrs = pointers.filter(
        (p) => (p.side || "bottom") !== "top" && resolvePointerIndex(p.at) >= 0
      );
      const topPtrLaneH = topPtrs.length > 0 ? 32 : 0;
      const bottomPtrLaneH = bottomPtrs.length > 0 ? 32 : 0;

      const cellWidths = items.map((it) => {
        const vw = this.measurer.measureLineWidth(it.value, 12.5, fontMono, 600);
        const lw = it.label
          ? this.measurer.measureLineWidth(it.label, 9.5, fontSans, 500)
          : 0;
        return Math.max(46, Math.ceil(Math.max(vw, lw) + 20));
      });

      const emptyLabel = spec.emptyText || "(empty)";
      const emptyW = Math.max(
        110,
        Math.ceil(this.measurer.measureLineWidth(emptyLabel, 11.5, fontMono, 500) + 28)
      );
      const cellsTotalW =
        items.length > 0
          ? cellWidths.reduce((s, w) => s + w, 0) +
            Math.max(0, items.length - 1) * cellGap
          : emptyW;
      const titleW = spec.title
        ? this.measurer.measureLineWidth(spec.title, 12, fontSans, 600) + padX * 2 + 12
        : 0;

      const autoW = Math.max(140, cellsTotalW + padX * 2, Math.ceil(titleW));
      const width = typeof spec.width === "number" ? spec.width : autoW;
      const autoH =
        titleBarHeight +
        padY +
        topPtrLaneH +
        indexLaneH +
        cellH +
        bottomPtrLaneH +
        padY;
      const height = typeof spec.height === "number" ? spec.height : autoH;

      if (spec.title) {
        decorations.push({
          kind: "rect",
          x: 0,
          y: 0,
          width,
          height: titleBarHeight,
          rx: 0,
          fill: tonePalette.softBg,
        });
        decorations.push({
          kind: "text",
          x: padX,
          y: titleBarHeight / 2 + 4,
          text: spec.title,
          fontFamily: fontSans,
          fontSize: 12,
          fontWeight: 600,
          textColor: style.textColor,
        });
        decorations.push({
          kind: "line",
          x: 0,
          y: titleBarHeight,
          x2: width,
          y2: titleBarHeight,
          stroke: style.stroke,
          strokeWidth: 1,
        });
      }

      const cellsStartX = padX + Math.max(0, Math.floor((width - padX * 2 - cellsTotalW) / 2));
      const cellsY = titleBarHeight + padY + topPtrLaneH + indexLaneH;
      const cellBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

      if (items.length === 0) {
        decorations.push({
          kind: "rect",
          x: cellsStartX,
          y: cellsY,
          width: emptyW,
          height: cellH,
          rx: 6,
          fill: this.theme.colors.surface,
          stroke: this.theme.colors.border,
          strokeWidth: 1,
          strokeDasharray: "4 3",
        });
        decorations.push({
          kind: "text",
          x: cellsStartX + emptyW / 2,
          y: cellsY + cellH / 2 + 4,
          text: emptyLabel,
          fontFamily: fontMono,
          fontSize: 11,
          textColor: style.mutedTextColor,
          textAnchor: "middle",
        });
      } else {
        let curX = cellsStartX;
        items.forEach((it, idx) => {
          const cw = cellWidths[idx];
          const itemTone = normalizeTone(it.tone, style.tone);
          const itemPal = getTonePalette(this.theme, itemTone);
          const anchorId = `${id}.item_${it.key}`;
          const isTinted = Boolean(it.tone || it.active);

          cellBoxes.push({ x: curX, y: cellsY, w: cw, h: cellH });
          subAnchors.push({
            anchorId,
            x: curX,
            y: cellsY,
            width: cw,
            height: cellH,
            highlight: Boolean(it.active),
            tone: itemTone,
          });

          if (showIndex) {
            decorations.push({
              kind: "text",
              x: curX + cw / 2,
              y: cellsY - 5,
              text: String(idx),
              fontFamily: fontMono,
              fontSize: 9.5,
              textColor: style.mutedTextColor,
              textAnchor: "middle",
            });
          }

          const cellChildren: PrimitiveDecoration[] = [
            {
              kind: "table-cell",
              anchorId,
              x: 0,
              y: 0,
              width: cw,
              height: cellH,
              rx: 6,
              fill: isTinted ? itemPal.softBg : this.theme.colors.surface,
              stroke: it.active
                ? itemPal.main
                : isTinted
                ? itemPal.softBorder
                : this.theme.colors.border,
              strokeWidth: it.active ? 2 : 1.2,
            },
            {
              kind: "text",
              x: cw / 2,
              y: it.label ? 19 : cellH / 2 + 4.5,
              text: it.value,
              fontFamily: fontMono,
              fontSize: 12.5,
              fontWeight: it.active ? 700 : 600,
              textColor: isTinted ? itemPal.main : style.textColor,
              textAnchor: "middle",
            },
          ];

          if (it.label) {
            cellChildren.push({
              kind: "text",
              x: cw / 2,
              y: 35,
              text: it.label,
              fontFamily: fontSans,
              fontSize: 9.5,
              textColor: style.mutedTextColor,
              textAnchor: "middle",
            });
          }

          decorations.push({
            kind: "group",
            morphId: `${id}.item_${it.key}`,
            x: curX,
            y: cellsY,
            width: cw,
            height: cellH,
            opacity: it.dimmed ? 0.4 : 1,
            children: cellChildren,
          });

          curX += cw + cellGap;
        });
      }

      // Render horizontal pointers (top & bottom)
      const renderHorizPtrs = (
        list: typeof pointers,
        side: "top" | "bottom"
      ) => {
        const byIndex = new Map<number, typeof pointers>();
        for (const p of list) {
          const targetIdx = resolvePointerIndex(p.at);
          if (targetIdx < 0 || !cellBoxes[targetIdx]) continue;
          const bucket = byIndex.get(targetIdx) || [];
          bucket.push(p);
          byIndex.set(targetIdx, bucket);
        }
        byIndex.forEach((bucket, targetIdx) => {
          const box = cellBoxes[targetIdx];
          const pillH = 18;
          const pillGap = 4;
          const pillWidths = bucket.map((p) =>
            Math.max(
              24,
              Math.ceil(this.measurer.measureLineWidth(p.name, 10, fontMono, 700) + 12)
            )
          );
          const groupW =
            pillWidths.reduce((s, w) => s + w, 0) +
            Math.max(0, bucket.length - 1) * pillGap;
          let px = box.x + box.w / 2 - groupW / 2;

          bucket.forEach((p, bi) => {
            const pw = pillWidths[bi];
            const pTone = normalizeTone(p.tone, "accent");
            const pPal = getTonePalette(this.theme, pTone);
            const ptrCenterX = px + pw / 2;
            if (side === "top") {
              const py = titleBarHeight + padY;
              decorations.push({
                kind: "group",
                morphId: `${id}.ptr_${p.name}`,
                x: px,
                y: py,
                width: pw,
                height: 28,
                children: [
                  {
                    kind: "rect",
                    x: 0,
                    y: 0,
                    width: pw,
                    height: pillH,
                    rx: 9,
                    fill: pPal.main,
                  },
                  {
                    kind: "text",
                    x: pw / 2,
                    y: 12.5,
                    text: p.name,
                    fontFamily: fontMono,
                    fontSize: 10,
                    fontWeight: 700,
                    textColor: pPal.filledText,
                    textAnchor: "middle",
                  },
                  {
                    kind: "line",
                    x: pw / 2,
                    y: pillH,
                    x2: pw / 2,
                    y2: pillH + 8,
                    stroke: pPal.main,
                    strokeWidth: 1.5,
                  },
                ],
              });
            } else {
              const py = cellsY + cellH + 4;
              decorations.push({
                kind: "group",
                morphId: `${id}.ptr_${p.name}`,
                x: px,
                y: py,
                width: pw,
                height: 28,
                children: [
                  {
                    kind: "line",
                    x: pw / 2,
                    y: 0,
                    x2: pw / 2,
                    y2: 8,
                    stroke: pPal.main,
                    strokeWidth: 1.5,
                  },
                  {
                    kind: "rect",
                    x: 0,
                    y: 8,
                    width: pw,
                    height: pillH,
                    rx: 9,
                    fill: pPal.main,
                  },
                  {
                    kind: "text",
                    x: pw / 2,
                    y: 20.5,
                    text: p.name,
                    fontFamily: fontMono,
                    fontSize: 10,
                    fontWeight: 700,
                    textColor: pPal.filledText,
                    textAnchor: "middle",
                  },
                ],
              });
            }
            void ptrCenterX;
            px += pw + pillGap;
          });
        });
      };

      renderHorizPtrs(topPtrs, "top");
      renderHorizPtrs(bottomPtrs, "bottom");

      return {
        id,
        type: "array",
        x: spec.x ?? 0,
        y: spec.y ?? 0,
        width,
        height,
        style,
        shape: "rect",
        decorations,
        subAnchors,
        children: [],
      };
    }

    // Vertical orientation (ideal for stacks / call stacks / queues)
    const indexColW = showIndex ? 22 : 0;
    const leftPtrs = pointers.filter(
      (p) => (p.side || "right") === "left" && resolvePointerIndex(p.at) >= 0
    );
    const rightPtrs = pointers.filter(
      (p) => (p.side || "right") !== "left" && resolvePointerIndex(p.at) >= 0
    );
    const measurePtrLane = (list: typeof pointers): number => {
      if (list.length === 0) return 0;
      let maxW = 0;
      for (const p of list) {
        const w = Math.ceil(this.measurer.measureLineWidth(p.name, 10, fontMono, 700) + 26);
        maxW = Math.max(maxW, w);
      }
      return maxW;
    };
    const leftPtrLaneW = measurePtrLane(leftPtrs);
    const rightPtrLaneW = measurePtrLane(rightPtrs);

    const cellH = 34;
    const emptyLabel = spec.emptyText || "(empty stack)";
    const maxItemW = items.reduce((m, it) => {
      const vw = this.measurer.measureLineWidth(it.value, 12, fontMono, 600);
      const lw = it.label
        ? this.measurer.measureLineWidth(it.label, 10, fontSans, 500) + 12
        : 0;
      return Math.max(m, Math.ceil(vw + lw + 24));
    }, Math.ceil(this.measurer.measureLineWidth(emptyLabel, 11, fontMono, 500) + 28));
    const cellW = Math.max(120, maxItemW);
    const titleW = spec.title
      ? this.measurer.measureLineWidth(spec.title, 12, fontSans, 600) + padX * 2 + 12
      : 0;

    const autoW = Math.max(
      160,
      padX * 2 + leftPtrLaneW + indexColW + cellW + rightPtrLaneW,
      Math.ceil(titleW)
    );
    const width = typeof spec.width === "number" ? spec.width : autoW;
    const cellsTotalH =
      items.length > 0
        ? items.length * cellH + Math.max(0, items.length - 1) * cellGap
        : cellH;
    const autoH = titleBarHeight + padY * 2 + cellsTotalH;
    const height = typeof spec.height === "number" ? spec.height : autoH;

    if (spec.title) {
      decorations.push({
        kind: "rect",
        x: 0,
        y: 0,
        width,
        height: titleBarHeight,
        rx: 0,
        fill: tonePalette.softBg,
      });
      decorations.push({
        kind: "text",
        x: padX,
        y: titleBarHeight / 2 + 4,
        text: spec.title,
        fontFamily: fontSans,
        fontSize: 12,
        fontWeight: 600,
        textColor: style.textColor,
      });
      decorations.push({
        kind: "line",
        x: 0,
        y: titleBarHeight,
        x2: width,
        y2: titleBarHeight,
        stroke: style.stroke,
        strokeWidth: 1,
      });
    }

    const cellsX = padX + leftPtrLaneW + indexColW;
    const cellsStartY = titleBarHeight + padY;
    const actualCellW = Math.max(
      cellW,
      width - padX * 2 - leftPtrLaneW - indexColW - rightPtrLaneW
    );
    const cellBoxes: Array<{ x: number; y: number; w: number; h: number }> = [];

    if (items.length === 0) {
      decorations.push({
        kind: "rect",
        x: cellsX,
        y: cellsStartY,
        width: actualCellW,
        height: cellH,
        rx: 6,
        fill: this.theme.colors.surface,
        stroke: this.theme.colors.border,
        strokeWidth: 1,
        strokeDasharray: "4 3",
      });
      decorations.push({
        kind: "text",
        x: cellsX + actualCellW / 2,
        y: cellsStartY + cellH / 2 + 4,
        text: emptyLabel,
        fontFamily: fontMono,
        fontSize: 11,
        textColor: style.mutedTextColor,
        textAnchor: "middle",
      });
    } else {
      items.forEach((it, idx) => {
        const cy = cellsStartY + idx * (cellH + cellGap);
        const itemTone = normalizeTone(it.tone, style.tone);
        const itemPal = getTonePalette(this.theme, itemTone);
        const anchorId = `${id}.item_${it.key}`;
        const isTinted = Boolean(it.tone || it.active);

        cellBoxes.push({ x: cellsX, y: cy, w: actualCellW, h: cellH });
        subAnchors.push({
          anchorId,
          x: cellsX,
          y: cy,
          width: actualCellW,
          height: cellH,
          highlight: Boolean(it.active),
          tone: itemTone,
        });

        if (showIndex) {
          decorations.push({
            kind: "text",
            x: cellsX - 7,
            y: cy + cellH / 2 + 3.5,
            text: String(idx),
            fontFamily: fontMono,
            fontSize: 9.5,
            textColor: style.mutedTextColor,
            textAnchor: "end",
          });
        }

        const cellChildren: PrimitiveDecoration[] = [
          {
            kind: "table-cell",
            anchorId,
            x: 0,
            y: 0,
            width: actualCellW,
            height: cellH,
            rx: 6,
            fill: isTinted ? itemPal.softBg : this.theme.colors.surface,
            stroke: it.active
              ? itemPal.main
              : isTinted
              ? itemPal.softBorder
              : this.theme.colors.border,
            strokeWidth: it.active ? 2 : 1.2,
          },
          {
            kind: "text",
            x: it.label ? 12 : actualCellW / 2,
            y: cellH / 2 + 4.5,
            text: it.value,
            fontFamily: fontMono,
            fontSize: 12,
            fontWeight: it.active ? 700 : 600,
            textColor: isTinted ? itemPal.main : style.textColor,
            textAnchor: it.label ? "start" : "middle",
          },
        ];

        if (it.label) {
          cellChildren.push({
            kind: "text",
            x: actualCellW - 10,
            y: cellH / 2 + 3.5,
            text: it.label,
            fontFamily: fontSans,
            fontSize: 10,
            textColor: style.mutedTextColor,
            textAnchor: "end",
          });
        }

        decorations.push({
          kind: "group",
          morphId: `${id}.item_${it.key}`,
          x: cellsX,
          y: cy,
          width: actualCellW,
          height: cellH,
          opacity: it.dimmed ? 0.4 : 1,
          children: cellChildren,
        });
      });
    }

    // Vertical pointers (left & right)
    const renderVertPtrs = (list: typeof pointers, side: "left" | "right") => {
      for (const p of list) {
        const targetIdx = resolvePointerIndex(p.at);
        if (targetIdx < 0 || !cellBoxes[targetIdx]) continue;
        const box = cellBoxes[targetIdx];
        const pTone = normalizeTone(p.tone, "accent");
        const pPal = getTonePalette(this.theme, pTone);
        const pw = Math.max(
          28,
          Math.ceil(this.measurer.measureLineWidth(p.name, 10, fontMono, 700) + 12)
        );
        const pillH = 18;
        const py = box.y + (box.h - pillH) / 2;

        if (side === "right") {
          const px = box.x + box.w + 4;
          decorations.push({
            kind: "group",
            morphId: `${id}.ptr_${p.name}`,
            x: px,
            y: py,
            width: pw + 10,
            height: pillH,
            children: [
              {
                kind: "line",
                x: 0,
                y: pillH / 2,
                x2: 8,
                y2: pillH / 2,
                stroke: pPal.main,
                strokeWidth: 1.5,
              },
              {
                kind: "rect",
                x: 8,
                y: 0,
                width: pw,
                height: pillH,
                rx: 9,
                fill: pPal.main,
              },
              {
                kind: "text",
                x: 8 + pw / 2,
                y: 12.5,
                text: p.name,
                fontFamily: fontMono,
                fontSize: 10,
                fontWeight: 700,
                textColor: pPal.filledText,
                textAnchor: "middle",
              },
            ],
          });
        } else {
          const px = Math.max(4, cellsX - indexColW - pw - 12);
          decorations.push({
            kind: "group",
            morphId: `${id}.ptr_${p.name}`,
            x: px,
            y: py,
            width: pw + 10,
            height: pillH,
            children: [
              {
                kind: "rect",
                x: 0,
                y: 0,
                width: pw,
                height: pillH,
                rx: 9,
                fill: pPal.main,
              },
              {
                kind: "text",
                x: pw / 2,
                y: 12.5,
                text: p.name,
                fontFamily: fontMono,
                fontSize: 10,
                fontWeight: 700,
                textColor: pPal.filledText,
                textAnchor: "middle",
              },
              {
                kind: "line",
                x: pw,
                y: pillH / 2,
                x2: pw + 8,
                y2: pillH / 2,
                stroke: pPal.main,
                strokeWidth: 1.5,
              },
            ],
          });
        }
      }
    };

    renderVertPtrs(leftPtrs, "left");
    renderVertPtrs(rightPtrs, "right");

    return {
      id,
      type: "array",
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: "rect",
      decorations,
      subAnchors,
      children: [],
    };
  }

  private buildPrimitiveShapeNode(spec: RectElementSpec): SceneNode {
    const id = spec.id || this.nextId(spec.type);
    const style = resolveNodeStyle(spec.style, this.theme, "soft", "primary");
    const fontSans = this.theme.typography.fontSans;
    const labelW = spec.label
      ? this.measurer.measureLineWidth(spec.label, 13, fontSans, 600)
      : 0;
    const subW = spec.sublabel
      ? this.measurer.measureLineWidth(spec.sublabel, 11, fontSans, 400)
      : 0;

    const maxTextW = Math.max(labelW, subW);
    const minW =
      spec.type === "diamond"
        ? Math.ceil(maxTextW * (spec.sublabel ? 1.55 : 1.32) + 48)
        : spec.type === "queue"
        ? maxTextW + 52
        : maxTextW + 36;
    const width =
      typeof spec.width === "number"
        ? spec.width
        : spec.type === "circle"
        ? Math.max(minW, 76)
        : spec.type === "queue"
        ? Math.max(minW, 136)
        : Math.max(minW, 120);
    const height =
      typeof spec.height === "number"
        ? spec.height
        : spec.type === "circle"
        ? width
        : spec.type === "diamond"
        ? 76
        : spec.type === "cylinder"
        ? spec.sublabel
          ? 82
          : 68
        : spec.sublabel
        ? 64
        : 48;

    const decorations: PrimitiveDecoration[] = [];
    const textCenterY =
      spec.type === "cylinder" ? height / 2 + 7 : height / 2;
    const textCenterX =
      spec.type === "queue" ? width / 2 - 4 : width / 2;

    if (spec.label) {
      decorations.push({
        kind: "text",
        x: textCenterX,
        y: spec.sublabel ? textCenterY - 2 : textCenterY + 4.5,
        text: spec.label,
        fontFamily: fontSans,
        fontSize: 13,
        fontWeight: 600,
        textColor: style.textColor,
        textAnchor: "middle",
      });
    }
    if (spec.sublabel) {
      decorations.push({
        kind: "text",
        x: textCenterX,
        y: textCenterY + 15,
        text: spec.sublabel,
        fontFamily: fontSans,
        fontSize: 11,
        textColor: style.mutedTextColor,
        textAnchor: "middle",
      });
    }

    return {
      id,
      type: spec.type,
      x: spec.x ?? 0,
      y: spec.y ?? 0,
      width,
      height,
      style,
      shape: spec.type,
      decorations,
      subAnchors: [],
      children: [],
    };
  }

  // ==========================================================================
  // Sibling Layout Engine: Flex / Grid / Topological Relative Placement
  // ==========================================================================

  private collectDescendantIds(node: SceneNode, out: Set<string>): void {
    out.add(node.id);
    for (const child of node.children) {
      this.collectDescendantIds(child, out);
    }
  }

  /**
   * Computes minimum horizontal and vertical gaps required by connections
   * (especially labeled connections) between any two sibling sets in the current container.
   */
  private buildSiblingConnectionGapResolver(
    nodes: SceneNode[],
    compact: boolean
  ): {
    getRequiredGap: (
      groupA: Iterable<string>,
      groupB: Iterable<string>,
      axis: "horizontal" | "vertical"
    ) => number;
  } {
    const siblingByDescendant = new Map<string, string>();
    for (const n of nodes) {
      const owned = new Set<string>();
      this.collectDescendantIds(n, owned);
      for (const id of owned) {
        siblingByDescendant.set(id, n.id);
      }
    }

    interface PairGapReq {
      sibA: string;
      sibB: string;
      horizGap: number;
      vertGap: number;
    }

    const reqs: PairGapReq[] = [];
    const labeledPairCount = new Map<string, number>();
    for (const conn of this.connections) {
      const fromBase = conn.from.split("@")[0].split(".")[0].trim();
      const toBase = conn.to.split("@")[0].split(".")[0].trim();
      const sibA = siblingByDescendant.get(fromBase);
      const sibB = siblingByDescendant.get(toBase);
      if (!sibA || !sibB || sibA === sibB) continue;

      const pairKey = sibA < sibB ? `${sibA}::${sibB}` : `${sibB}::${sibA}`;
      if (conn.label) {
        labeledPairCount.set(pairKey, (labeledPairCount.get(pairKey) || 0) + 1);
      }

      const labelW = conn.label
        ? this.measurer.measureLineWidth(
            conn.label,
            11,
            this.theme.typography.fontSans,
            600
          ) + 18
        : 0;

      const horizGap = conn.label ? Math.max(84, Math.ceil(labelW + 56)) : 44;
      const vertGap = conn.label ? (compact ? 56 : 64) : 30;
      reqs.push({ sibA, sibB, horizGap, vertGap });
    }

    // Widen horizontal and vertical corridors when multiple labeled edges run in parallel between the same sibling pair
    for (const r of reqs) {
      const pairKey =
        r.sibA < r.sibB ? `${r.sibA}::${r.sibB}` : `${r.sibB}::${r.sibA}`;
      const cnt = labeledPairCount.get(pairKey) || 0;
      if (cnt >= 2) {
        r.horizGap += Math.min(72, (cnt - 1) * 28);
        r.vertGap += Math.min(72, (cnt - 1) * 28);
      }
    }

    return {
      getRequiredGap: (groupA, groupB, axis) => {
        const setA = new Set(groupA);
        const setB = new Set(groupB);
        let maxReq = 0;
        for (const r of reqs) {
          if (
            (setA.has(r.sibA) && setB.has(r.sibB)) ||
            (setA.has(r.sibB) && setB.has(r.sibA))
          ) {
            maxReq = Math.max(
              maxReq,
              axis === "horizontal" ? r.horizGap : r.vertGap
            );
          }
        }
        return maxReq;
      },
    };
  }

  private positionSiblings(
    nodes: SceneNode[],
    specs: ElementSpec[],
    layout: LayoutConfig,
    compact: boolean
  ): { width: number; height: number } {
    if (nodes.length === 0) return { width: 0, height: 0 };

    const hasExplicitRelativeOrAbsolute = specs.some(
      (s) => s.place !== undefined || s.x !== undefined || s.y !== undefined
    );

    if (layout.type === "grid") {
      return this.layoutGrid(nodes, layout, compact);
    }

    if (layout.type === "flex" && !hasExplicitRelativeOrAbsolute) {
      return this.layoutFlex(nodes, layout, compact);
    }

    // Topological relative + free placement
    return this.layoutTopologicalRelative(nodes, specs, layout, compact);
  }

  private layoutFlex(
    nodes: SceneNode[],
    layout: LayoutConfig,
    compact: boolean
  ): { width: number; height: number } {
    const rawDir = layout.direction || "column";
    const dir = compact && rawDir === "row" ? "column" : rawDir;
    const baseGap = layout.gap ?? 18;
    const align = layout.align || (dir === "row" ? "center" : "stretch");
    const gapResolver = this.buildSiblingConnectionGapResolver(nodes, compact);

    if (dir === "column") {
      const maxW = nodes.reduce((m, n) => Math.max(m, n.width), 0);
      let cursorY = 0;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const canStretch = n.type === "card" && n.shape === "rect";
        if (align === "stretch" && canStretch) {
          const oldW = n.width;
          const deltaW = maxW - oldW;
          if (deltaW > 0) {
            n.width = maxW;
            // Keep top-right badge pills aligned to the stretched right border of cards
            for (const dec of n.decorations) {
              if (
                (dec.kind === "rect" || dec.kind === "text") &&
                dec.x > oldW * 0.5 &&
                dec.y <= 32
              ) {
                dec.x += deltaW;
              }
            }
          }
          n.x = 0;
        } else if (align === "stretch" || align === "center") {
          n.x = (maxW - n.width) / 2;
        } else if (align === "end") {
          n.x = maxW - n.width;
        } else {
          n.x = 0;
        }
        n.y = cursorY;
        const nextNode = nodes[i + 1];
        const stepGap = nextNode
          ? Math.max(
              baseGap,
              gapResolver.getRequiredGap([n.id], [nextNode.id], "vertical")
            )
          : 0;
        cursorY += n.height + stepGap;
      }
      return { width: maxW, height: Math.max(0, cursorY) };
    } else {
      const maxH = nodes.reduce((m, n) => Math.max(m, n.height), 0);
      let cursorX = 0;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (align === "center") {
          n.y = (maxH - n.height) / 2;
        } else if (align === "end") {
          n.y = maxH - n.height;
        } else {
          n.y = 0;
        }
        n.x = cursorX;
        const nextNode = nodes[i + 1];
        const stepGap = nextNode
          ? Math.max(
              baseGap,
              gapResolver.getRequiredGap([n.id], [nextNode.id], "horizontal")
            )
          : 0;
        cursorX += n.width + stepGap;
      }
      return { width: Math.max(0, cursorX), height: maxH };
    }
  }

  private layoutGrid(
    nodes: SceneNode[],
    layout: LayoutConfig,
    compact: boolean
  ): { width: number; height: number } {
    const cols = compact ? 1 : Math.max(1, layout.columns || 2);
    const gap = layout.gap ?? 18;
    const rows = Math.ceil(nodes.length / cols);

    const colWidths = new Array<number>(cols).fill(0);
    const rowHeights = new Array<number>(rows).fill(0);

    nodes.forEach((n, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      colWidths[c] = Math.max(colWidths[c], n.width);
      rowHeights[r] = Math.max(rowHeights[r], n.height);
    });

    nodes.forEach((n, idx) => {
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      n.x =
        colWidths.slice(0, c).reduce((a, b) => a + b, 0) + c * gap;
      n.y =
        rowHeights.slice(0, r).reduce((a, b) => a + b, 0) + r * gap;
    });

    const totalW =
      colWidths.reduce((a, b) => a + b, 0) + Math.max(0, cols - 1) * gap;
    const totalH =
      rowHeights.reduce((a, b) => a + b, 0) + Math.max(0, rows - 1) * gap;
    return { width: totalW, height: totalH };
  }

  private layoutTopologicalRelative(
    nodes: SceneNode[],
    specs: ElementSpec[],
    layout: LayoutConfig,
    compact: boolean
  ): { width: number; height: number } {
    const nodeById = new Map<string, SceneNode>();
    const specById = new Map<string, ElementSpec>();

    nodes.forEach((n, i) => {
      nodeById.set(n.id, n);
      specById.set(n.id, specs[i]);
    });

    const gapResolver = this.buildSiblingConnectionGapResolver(nodes, compact);

    // Build column groups (connected via below/above) so horizontal gaps account for
    // connections to any node stacked in the same vertical column (e.g. token_table + svg_dom).
    const colGroupById = new Map<string, Set<string>>();
    for (const n of nodes) {
      colGroupById.set(n.id, new Set([n.id]));
    }
    for (let i = 0; i < nodes.length; i++) {
      const p = specs[i].place;
      const vRef = p?.below || p?.above;
      if (vRef && colGroupById.has(vRef)) {
        // In compact mode, only chain nodes whose rawPlace is below/above (not converted rightOf)
        // and only when the parent itself isn't in a fan-out with this child's siblings
        if (compact) {
          const refHasRightOfSibling = specs.some(
            (s) => s.place?.rightOf === vRef || s.place?.leftOf === vRef
          );
          if (refHasRightOfSibling) continue;
        }
        const gA = colGroupById.get(nodes[i].id)!;
        const gB = colGroupById.get(vRef)!;
        const merged = new Set<string>([...gA, ...gB]);
        for (const id of merged) {
          colGroupById.set(id, merged);
        }
      }
    }

    // Build dependency graph for relative placement
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    nodes.forEach((n) => {
      inDegree.set(n.id, 0);
      adj.set(n.id, []);
    });

    const getRefId = (place?: PlaceSpec): string | undefined => {
      if (!place) return undefined;
      return place.rightOf || place.leftOf || place.below || place.above;
    };

    nodes.forEach((n, idx) => {
      const refId = getRefId(specs[idx].place);
      if (refId && nodeById.has(refId) && refId !== n.id) {
        adj.get(refId)!.push(n.id);
        inDegree.set(n.id, (inDegree.get(n.id) || 0) + 1);
      }
    });

    // Kahn's topological sort
    const queue: string[] = [];
    inDegree.forEach((deg, id) => {
      if (deg === 0) queue.push(id);
    });

    const order: string[] = [];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      order.push(curr);
      for (const next of adj.get(curr) || []) {
        inDegree.set(next, inDegree.get(next)! - 1);
        if (inDegree.get(next) === 0) {
          queue.push(next);
        }
      }
    }

    // Add any cycle-Remaining nodes in declaration order
    for (const n of nodes) {
      if (!order.includes(n.id)) order.push(n.id);
    }

    // Pre-compute normalized PlaceSpec and symmetric fan-out offsets for nodes sharing (refId, direction)
    const effPlaceById = new Map<string, PlaceSpec>();
    const fanGroups = new Map<string, string[]>();

    for (const id of order) {
      const spec = specById.get(id)!;
      if (spec.x !== undefined || spec.y !== undefined || !spec.place) continue;
      const rawPlace = spec.place;
      const eff: PlaceSpec = compact
        ? {
            ...rawPlace,
            rightOf: undefined,
            leftOf: undefined,
            below: rawPlace.below || rawPlace.rightOf,
            above: rawPlace.above || rawPlace.leftOf,
            gap: rawPlace.gap ? Math.min(rawPlace.gap, 36) : 28,
          }
        : rawPlace;
      effPlaceById.set(id, eff);

      if (!eff.offset) {
        const dirKey = eff.rightOf
          ? `rightOf::${eff.rightOf}`
          : eff.leftOf
          ? `leftOf::${eff.leftOf}`
          : eff.below
          ? `below::${eff.below}`
          : eff.above
          ? `above::${eff.above}`
          : undefined;
        if (dirKey) {
          const list = fanGroups.get(dirKey) || [];
          list.push(id);
          fanGroups.set(dirKey, list);
        }
      }
    }

    const fanOffsetById = new Map<string, { axis: "x" | "y"; offsetFromRefCenter: number }>();
    fanGroups.forEach((groupIds, dirKey) => {
      if (groupIds.length <= 1) return;
      const isHorizDir =
        dirKey.startsWith("rightOf::") || dirKey.startsWith("leftOf::");

      if (isHorizDir) {
        // Stack fan-out siblings vertically and center around ref's vertical midpoint
        let totalH = 0;
        const stepGaps: number[] = [];
        for (let i = 0; i < groupIds.length; i++) {
          const n = nodeById.get(groupIds[i])!;
          totalH += n.height;
          if (i < groupIds.length - 1) {
            const nextId = groupIds[i + 1];
            const g = Math.max(
              24,
              gapResolver.getRequiredGap([n.id], [nextId], "vertical")
            );
            stepGaps.push(g);
            totalH += g;
          }
        }
        let cursor = -totalH / 2;
        for (let i = 0; i < groupIds.length; i++) {
          const n = nodeById.get(groupIds[i])!;
          fanOffsetById.set(n.id, {
            axis: "y",
            offsetFromRefCenter: cursor + n.height / 2,
          });
          cursor += n.height + (stepGaps[i] || 0);
        }
      } else {
        // Spread below/above fan-out siblings horizontally and center around ref's horizontal midpoint
        let totalW = 0;
        const stepGaps: number[] = [];
        for (let i = 0; i < groupIds.length; i++) {
          const n = nodeById.get(groupIds[i])!;
          totalW += n.width;
          if (i < groupIds.length - 1) {
            const nextId = groupIds[i + 1];
            const gA = colGroupById.get(n.id) || [n.id];
            const gB = colGroupById.get(nextId) || [nextId];
            const g = Math.max(
              28,
              gapResolver.getRequiredGap(gA, gB, "horizontal")
            );
            stepGaps.push(g);
            totalW += g;
          }
        }
        let cursor = -totalW / 2;
        for (let i = 0; i < groupIds.length; i++) {
          const n = nodeById.get(groupIds[i])!;
          fanOffsetById.set(n.id, {
            axis: "x",
            offsetFromRefCenter: cursor + n.width / 2,
          });
          cursor += n.width + (stepGaps[i] || 0);
        }
      }
    });

    let autoFlowCursorX = 0;
    let autoFlowCursorY = 0;
    let prevAutoFlowId: string | undefined;
    const defaultFlowRow =
      !compact && (layout.direction === "row" || layout.type === "free");
    const placedNodes: SceneNode[] = [];

    const nodesOverlap = (a: SceneNode, b: SceneNode, pad = 20): boolean =>
      a.x - pad < b.x + b.width &&
      a.x + a.width + pad > b.x &&
      a.y - pad < b.y + b.height &&
      a.y + a.height + pad > b.y;

    for (const id of order) {
      const node = nodeById.get(id)!;
      const spec = specById.get(id)!;
      const place = effPlaceById.get(id);

      if (spec.x !== undefined || spec.y !== undefined) {
        node.x = spec.x ?? 0;
        node.y = spec.y ?? 0;
        placedNodes.push(node);
        continue;
      }

      if (place) {
        const refId = getRefId(place);
        const ref = refId ? nodeById.get(refId) : undefined;
        const baseGap = place.gap ?? 44;
        const align = place.align || "center";
        const [ox, oy] = place.offset || [0, 0];
        const fanOffset = fanOffsetById.get(id);

        if (ref) {
          const isHorizPlace = Boolean(place.rightOf || place.leftOf);
          const groupA = isHorizPlace
            ? colGroupById.get(ref.id) || [ref.id]
            : [ref.id];
          const fanDirKey = place.rightOf
            ? `rightOf::${place.rightOf}`
            : place.leftOf
            ? `leftOf::${place.leftOf}`
            : place.below
            ? `below::${place.below}`
            : place.above
            ? `above::${place.above}`
            : undefined;
          const fanPeerIds =
            fanDirKey && fanGroups.get(fanDirKey)
              ? fanGroups.get(fanDirKey)!
              : [node.id];
          const groupB = isHorizPlace
            ? colGroupById.get(node.id) || [node.id]
            : fanPeerIds;
          const connReqGap = gapResolver.getRequiredGap(
            groupA,
            groupB,
            isHorizPlace ? "horizontal" : "vertical"
          );
          const gap = Math.max(baseGap, connReqGap);

          const computeAlignedY = (): number => {
            if (fanOffset && fanOffset.axis === "y") {
              return (
                ref.y +
                ref.height / 2 +
                fanOffset.offsetFromRefCenter -
                node.height / 2 +
                oy
              );
            }
            return align === "start"
              ? ref.y + oy
              : align === "end"
              ? ref.y + ref.height - node.height + oy
              : ref.y + (ref.height - node.height) / 2 + oy;
          };

          const computeAlignedX = (): number => {
            if (fanOffset && fanOffset.axis === "x") {
              return (
                ref.x +
                ref.width / 2 +
                fanOffset.offsetFromRefCenter -
                node.width / 2 +
                ox
              );
            }
            return align === "start"
              ? ref.x + ox
              : align === "end"
              ? ref.x + ref.width - node.width + ox
              : ref.x + (ref.width - node.width) / 2 + ox;
          };

          if (place.rightOf) {
            node.x = ref.x + ref.width + gap + ox;
            node.y = computeAlignedY();
          } else if (place.leftOf) {
            node.x = ref.x - node.width - gap + ox;
            node.y = computeAlignedY();
          } else if (place.below) {
            node.y = ref.y + ref.height + gap + oy;
            node.x = computeAlignedX();
          } else if (place.above) {
            node.y = ref.y - node.height - gap + oy;
            node.x = computeAlignedX();
          }
        }
      } else {
        // Unpositioned node: flow sequentially
        if (prevAutoFlowId) {
          const prevNode = nodeById.get(prevAutoFlowId)!;
          if (defaultFlowRow) {
            const reqGap = gapResolver.getRequiredGap(
              [prevAutoFlowId],
              [node.id],
              "horizontal"
            );
            autoFlowCursorX =
              prevNode.x + prevNode.width + Math.max(layout.gap ?? 32, reqGap);
          } else {
            const reqGap = gapResolver.getRequiredGap(
              [prevAutoFlowId],
              [node.id],
              "vertical"
            );
            autoFlowCursorY =
              prevNode.y + prevNode.height + Math.max(layout.gap ?? 24, reqGap);
          }
        }
        node.x = autoFlowCursorX;
        node.y = autoFlowCursorY;
        prevAutoFlowId = node.id;
        if (defaultFlowRow) {
          autoFlowCursorX += node.width + (layout.gap ?? 32);
        } else {
          autoFlowCursorY += node.height + (layout.gap ?? 24);
        }
      }

      // Direction-aware AABB collision guard: nudge node if it overlaps any already-placed sibling
      let guardIter = 0;
      while (guardIter < 16) {
        const hit = placedNodes.find((p) => nodesOverlap(node, p, 24));
        if (!hit) break;
        const hitPlace = effPlaceById.get(hit.id);
        const vGap = Math.max(
          48,
          gapResolver.getRequiredGap([hit.id], [node.id], "vertical")
        );
        const hGap = Math.max(
          44,
          gapResolver.getRequiredGap([hit.id], [node.id], "horizontal")
        );
        if (place?.above) {
          node.y = hit.y - node.height - vGap;
        } else if (place?.leftOf) {
          if (hitPlace?.leftOf && hitPlace.leftOf === place.leftOf) {
            node.y = hit.y + hit.height + vGap;
          } else {
            node.x = hit.x - node.width - hGap;
          }
        } else if (place?.rightOf) {
          if (hitPlace?.rightOf && hitPlace.rightOf === place.rightOf) {
            node.y = hit.y + hit.height + vGap;
          } else {
            node.x = hit.x + hit.width + hGap;
          }
        } else {
          node.y = hit.y + hit.height + vGap;
        }
        guardIter++;
      }

      placedNodes.push(node);
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }

    if (minX !== 0 || minY !== 0) {
      for (const n of nodes) {
        n.x -= minX;
        n.y -= minY;
      }
    }

    return {
      width: Math.max(0, maxX - minX),
      height: Math.max(0, maxY - minY),
    };
  }
}
