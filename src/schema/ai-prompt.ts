/**
 * AI System Prompt & Structured Output Schema Generator (millus/prompt)
 * Derives allowed enums & element types from the single source of truth in ./spec.ts.
 */

import {
  ANIMATION_SPEEDS,
  ANIMATION_TYPES,
  ARRAY_ORIENTATIONS,
  CALLOUT_SIDES,
  CANVAS_ALIGNS,
  CANVAS_BACKGROUNDS,
  ELEMENT_ID_PATTERN,
  ELEMENT_TYPES,
  ELEVATION_LEVELS,
  LABEL_SIDES,
  MARKER_TYPES,
  PRESET_STYLES,
  ROUTING_MODES,
  SEMANTIC_TONES,
  SEQUENCE_MESSAGE_TYPES,
  STEP_PERSISTENCE_MODES,
  STEP_TIMING_CURVES,
  STEP_TRANSITION_TYPES,
  STROKE_STYLES,
  STROKE_WIDTHS,
  SURFACE_VARIANTS,
} from "./spec.ts";

export const AI_ILLUSTRATION_SYSTEM_PROMPT = `You are a technical illustration & interactive explainer architect for an MDX blog.
Instead of writing raw SVG, Mermaid, or verbose JSON, output compact, streaming-first **Millus DSL** inside a \`\`\`millus ... \`\`\` (or \`\`\`illustration ... \`\`\`) block.
Every newline in Millus DSL is an atomic semantic commit—never wrap the document in root \`{ ... }\` JSON braces.

### 1. Document Headers & Semantic Styling
\`\`\`millus
title "Request & Cache Pipeline"
canvas dots pad=32 align=center
style clean
playback morph 480ms stepDuration=2600ms poster=last
\`\`\`
- **Never hardcode hex colors**: Use semantic \`tone\` (\`primary | secondary | accent | success | warning | danger | info | neutral\`) and \`variant\` (\`soft | filled | outlined | dashed | ghost\`) via slash shorthand like \`tone=primary/soft\` or \`tone=success/outlined\`, plus optional \`shadow=sm|md\`, \`rough\`, \`opacity=0.8\`.
- **Valid IDs**: Element and control IDs must match \`/^[A-Za-z_][\\w-]*$/\` (no \`.\`, \`@\`, or spaces).
- **Avoid manual pixel math**:
  - Place top-level siblings relatively with \`@rightOf(targetId, 64, center)\`, \`@below(targetId, 36, start)\`, \`@leftOf(...)\`, or \`@above(...)\`.
  - Inside \`group\` or \`window\`, use \`layout=row\`, \`layout=col\`, or \`layout=grid(3)\` with \`gap=16\`.

### 2. Technical Primitives & Sub-Anchors
- \`card <id> "<title>" [sub="..."] [icon=server] [badge="v2"] [body="..."] [modifiers]\`
  (Built-in icons: \`cpu, layers, database, cloud, lock, sparkles, terminal, code, server, globe, zap, shield, check, git, key, box, activity, hard-drive, wifi, sliders, send\`)
- \`group <id> "<title>" layout=col gap=16 tone=primary/dashed:\` (indented child elements)
- \`window <id> "<title>" url="https://..." layout=row gap=16:\` (indented child elements)
- \`code <id> "<title>" lang=ts highlight=[2, 3]:\` followed by an indented \`~~~\` ... \`~~~\` code fence. Exposes 1-indexed line anchors \`<id>.line_<n>\` (e.g. \`code1.line_2@right\`).
- \`array <id> "<title>" horizontal|vertical index=true empty="(empty)":\`
  - \`item <key> "<value>" [label="..."] [tone=...] [active] [dimmed] [activeWhen="..."]\` (exposes \`<id>.item_<key>\`)
  - \`ptr <name> -> <keyOrIndex> bottom|top|left|right [tone=...]\`
- \`table <id> "<title>" tone=primary/outlined:\`
  - \`headers ["Col A", "Col B"]\`
  - \`row ["plain", "highlighted"(tone=success, mono)]\` (exposes \`<id>.cell_<row>_<col>\`)
- \`bitfield <id> "<title>" bits=32:\` -> indented \`field "<name>" <bits> [value="..."] [tone=...]\` (exposes \`<id>.field_<idx>\`)
- \`sequence <id> "<title>":\` -> indented \`actor <id> "<label>" [sub="..."] [tone=...]\` and \`<from> ->|->>|--> <to>: "<label>" [tone=...] [note="..."]\` (exposes \`<id>.msg_<1-based>\`)
- \`terminal <id> "<title>":\` -> indented \`$ "<cmd>" [prompt="$"] [tone=...]\` and \`> "<output>" [tone=...]\` (exposes \`<id>.line_<n>\`)
- \`cylinder <id> "<label>" [sub="..."]\`, \`queue <id> "<label>" [sub="..."]\`, \`rect\`, \`diamond\`, \`circle\`, \`ellipse\`, \`polygon\`, \`path\`, \`text\`, \`icon\`, \`badge\`.
- \`callout <id> "<text>" -> <nodeOrSubAnchor> side=top|bottom|left|right tone=warning\`

### 3. Topological Connections (Single-Line Commits)
\`\`\`millus
client@right -> gateway@left: "GET /sku/42" orthogonal tone=primary anim=flow
e_sql: gateway@bottom -> pg@left: "1 SQL" orthogonal tone=success enter=2
\`\`\`
- Endpoints support sub-anchors and port ratios (\`nodeA@right:30%\`). Note: in mobile compact \`reflow\` mode, explicit port sides are automatically re-selected to suit vertical stacking.
- Omitted edge IDs derive deterministically as \`"<fromAnchor>-><toAnchor>"\` (e.g. \`"client->gateway"\`).
- Arrow operators: \`->\`, \`<->\`, \`-->\` (dashed), \`--\`, \`o->\`. Modifiers: \`orthogonal | curved | straight\`, \`solid | dashed | dotted\`, \`anim=flow|pulse|bidirectional[/fast]\`.

### 4. Step-by-Step Explainers & Atomic Collection Deltas
- Use \`enter=<stepIdx>\` / \`exit=<stepIdx>\` on elements/connections for progressive reveals, or \`step\` blocks for rich algorithm/protocol walkthroughs (3–12 steps, \`caption\` <= 60 chars):
\`\`\`millus
step pop_1 "弹出谷底 bot=3，宽 w=1 × 深 dh=1 → 蓄水 +1" chapter="按层结算":
  patch trap_code highlightLines=[3, 5, 6, 7, 8]
  mono_stk.pop()
  mono_stk.ptr(top -> i2 right tone=warning)
  trace_table.appendRow(["第 1 轮", "idx=3", "idx=2", "1 × 1", "+1"(tone=success)])
  patch water_badge text="累计 ans = 1" tone=success/soft
  highlight trace_table.cell_0_4, water_badge
  travel e_pop_calc "+1" tone=success
  pulse water_badge tone=success delay=450ms
\`\`\`
- Prefer atomic collection verbs (\`<arr>.push(...)\`, \`<arr>.pop()\`, \`<arr>.ptr(...)\`, \`<arr>.swap(a, b)\`, \`<arr>.reset(active=false)\`, \`<tbl>.appendRow([...])\`) instead of re-emitting unchanged array items or table rows!

### 5. Interactive Diagrammatic UI (\`control\`, \`when\`, \`\${expr}\`, \`on click\`)
When the user wants an interactive simulation, parameter explorer, or architecture sandbox, add declarative controls and bindings (evaluated 100% locally in a safe expression engine with Magic Move spring transitions):
\`\`\`millus
control mode = tabs("Cache Hit": "hit", "Cache Miss": "miss") default="hit" label="场景"
control cwnd = slider(1..6, 3) step=1 label="窗口大小" unit="pkts"
control detail = toggle(false) label="展开网关内部"
control ping = action("发送探测") tone=primary -> travel(client->gateway, "\${cwnd} pkts", primary), pulse(gateway)

card gateway "API Gateway (\${cwnd * 10} req/s)" tone=accent/soft when="!detail":
  on click: toggle(detail)
\`\`\`
`;

export const MILLUS_DSL_SYSTEM_PROMPT = AI_ILLUSTRATION_SYSTEM_PROMPT;

const PRIMITIVE_SHAPE_TYPES = [
  "rect",
  "diamond",
  "circle",
  "ellipse",
  "cylinder",
  "queue",
] as const;

export function getIllustrationJsonSchema(): Record<string, unknown> {
  const baseElementProps: Record<string, unknown> = {
    id: { type: "string", pattern: ELEMENT_ID_PATTERN.source },
    width: { oneOf: [{ type: "number" }, { const: "auto" }] },
    height: { oneOf: [{ type: "number" }, { const: "auto" }] },
    padding: {
      oneOf: [
        { type: "number" },
        { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
        { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 },
      ],
    },
    x: { type: "number" },
    y: { type: "number" },
    place: { $ref: "#/$defs/place" },
    layout: { $ref: "#/$defs/layout" },
    style: { $ref: "#/$defs/semanticStyle" },
    enterAt: { type: "integer", minimum: 0 },
    exitAt: { type: "integer", minimum: 0 },
  };

  const withBase = (
    extraProps: Record<string, unknown>,
    required: string[] = ["type"]
  ): Record<string, unknown> => ({
    type: "object",
    required,
    properties: {
      ...baseElementProps,
      ...extraProps,
    },
  });

  const elementVariants: Record<string, unknown>[] = [
    withBase({
      type: { enum: [...PRIMITIVE_SHAPE_TYPES] },
      label: { type: "string" },
      sublabel: { type: "string" },
      icon: { type: "string" },
    }),
    withBase({
      type: { const: "polygon" },
      points: {
        type: "array",
        items: {
          type: "array",
          items: { type: "number" },
          minItems: 2,
          maxItems: 2,
        },
      },
      sides: { type: "integer", minimum: 3 },
      label: { type: "string" },
    }),
    withBase(
      {
        type: { const: "path" },
        d: { type: "string" },
        closed: { type: "boolean" },
      },
      ["type", "d"]
    ),
    withBase(
      {
        type: { const: "text" },
        text: { type: "string" },
        maxWidth: { type: "number" },
        align: { enum: ["left", "center", "right"] },
        fontSize: {
          oneOf: [{ enum: ["xs", "sm", "md", "lg", "xl"] }, { type: "number" }],
        },
        fontWeight: { enum: ["normal", "medium", "bold"] },
        mono: { type: "boolean" },
      },
      ["type", "text"]
    ),
    withBase(
      {
        type: { const: "icon" },
        name: { type: "string" },
        size: { type: "number" },
        label: { type: "string" },
      },
      ["type", "name"]
    ),
    withBase(
      {
        type: { enum: ["group", "window"] },
        title: { type: "string" },
        subtitle: { type: "string" },
        url: { type: "string" },
        icon: { type: "string" },
        children: {
          type: "array",
          items: { $ref: "#/$defs/element" },
        },
      },
      ["type", "children"]
    ),
    withBase(
      {
        type: { const: "card" },
        title: { type: "string" },
        subtitle: { type: "string" },
        icon: { type: "string" },
        badge: { type: "string" },
        body: { type: "string" },
        children: {
          type: "array",
          items: { $ref: "#/$defs/element" },
        },
      },
      ["type", "title"]
    ),
    withBase(
      {
        type: { const: "code-block" },
        title: { type: "string" },
        lang: { type: "string" },
        code: { type: "string" },
        highlightLines: {
          type: "array",
          items: { type: "integer", minimum: 1 },
        },
      },
      ["type", "code"]
    ),
    withBase(
      {
        type: { const: "terminal" },
        title: { type: "string" },
        lines: {
          type: "array",
          items: {
            oneOf: [
              { type: "string" },
              {
                type: "object",
                properties: {
                  prompt: { type: "string" },
                  cmd: { type: "string" },
                  output: { type: "string" },
                  tone: { $ref: "#/$defs/tone" },
                },
              },
            ],
          },
        },
      },
      ["type", "lines"]
    ),
    withBase(
      {
        type: { const: "table" },
        title: { type: "string" },
        headers: { type: "array", items: { type: "string" } },
        rows: {
          type: "array",
          items: {
            type: "array",
            items: {
              oneOf: [
                { type: "string" },
                {
                  type: "object",
                  required: ["text"],
                  properties: {
                    text: { type: "string" },
                    tone: { $ref: "#/$defs/tone" },
                    mono: { type: "boolean" },
                  },
                },
              ],
            },
          },
        },
      },
      ["type", "rows"]
    ),
    withBase(
      {
        type: { const: "badge" },
        text: { type: "string" },
        icon: { type: "string" },
      },
      ["type", "text"]
    ),
    withBase(
      {
        type: { const: "callout" },
        text: { type: "string" },
        target: { type: "string" },
        side: { enum: [...CALLOUT_SIDES] },
      },
      ["type", "text"]
    ),
    withBase(
      {
        type: { const: "bitfield" },
        title: { type: "string" },
        totalBits: { type: "integer", minimum: 1 },
        fields: {
          type: "array",
          items: {
            type: "object",
            required: ["name", "bits"],
            properties: {
              name: { type: "string" },
              bits: { oneOf: [{ type: "number" }, { type: "string" }] },
              value: { type: "string" },
              tone: { $ref: "#/$defs/tone" },
            },
          },
        },
      },
      ["type", "fields"]
    ),
    withBase(
      {
        type: { const: "sequence" },
        title: { type: "string" },
        actors: {
          type: "array",
          items: {
            type: "object",
            required: ["id", "label"],
            properties: {
              id: { type: "string", pattern: ELEMENT_ID_PATTERN.source },
              label: { type: "string" },
              sublabel: { type: "string" },
              tone: { $ref: "#/$defs/tone" },
            },
          },
        },
        messages: {
          type: "array",
          items: {
            type: "object",
            required: ["from", "to", "label"],
            properties: {
              from: { type: "string" },
              to: { type: "string" },
              label: { type: "string" },
              type: { enum: [...SEQUENCE_MESSAGE_TYPES] },
              tone: { $ref: "#/$defs/tone" },
              note: { type: "string" },
            },
          },
        },
      },
      ["type", "actors", "messages"]
    ),
    withBase(
      {
        type: { const: "array" },
        title: { type: "string" },
        orientation: { enum: [...ARRAY_ORIENTATIONS] },
        showIndex: { type: "boolean" },
        emptyText: { type: "string" },
        items: {
          type: "array",
          items: {
            oneOf: [
              { type: "string" },
              {
                type: "object",
                required: ["key", "value"],
                properties: {
                  key: { type: "string" },
                  value: { type: "string" },
                  label: { type: "string" },
                  tone: { $ref: "#/$defs/tone" },
                  active: { type: "boolean" },
                  dimmed: { type: "boolean" },
                },
              },
            ],
          },
        },
        pointers: {
          type: "array",
          items: {
            type: "object",
            required: ["name", "at"],
            properties: {
              name: { type: "string" },
              at: { oneOf: [{ type: "string" }, { type: "integer", minimum: 0 }] },
              side: { enum: [...CALLOUT_SIDES] },
              tone: { $ref: "#/$defs/tone" },
            },
          },
        },
      },
      ["type", "items"]
    ),
  ];

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "IllustrationSpec",
    type: "object",
    required: ["elements"],
    $defs: {
      elementTypes: { enum: [...ELEMENT_TYPES] },
      tone: { enum: [...SEMANTIC_TONES] },
      variant: { enum: [...SURFACE_VARIANTS] },
      semanticStyle: {
        type: "object",
        properties: {
          tone: { $ref: "#/$defs/tone" },
          variant: { $ref: "#/$defs/variant" },
          elevation: { enum: [...ELEVATION_LEVELS] },
          radius: {
            oneOf: [
              { enum: ["none", "sm", "md", "lg", "full"] },
              { type: "number", minimum: 0 },
            ],
          },
          opacity: { type: "number", minimum: 0, maximum: 1 },
          rough: { type: "boolean" },
        },
      },
      place: {
        type: "object",
        properties: {
          rightOf: { type: "string" },
          leftOf: { type: "string" },
          below: { type: "string" },
          above: { type: "string" },
          gap: { type: "number" },
          align: { enum: ["start", "center", "end"] },
          offset: {
            type: "array",
            items: { type: "number" },
            minItems: 2,
            maxItems: 2,
          },
        },
      },
      layout: {
        type: "object",
        required: ["type"],
        properties: {
          type: { enum: ["flex", "grid", "free"] },
          direction: { enum: ["row", "column"] },
          gap: { type: "number" },
          columns: { type: "integer", minimum: 1 },
          align: { enum: ["start", "center", "end", "stretch"] },
          justify: { enum: ["start", "center", "end", "space-between"] },
        },
      },
      element: {
        oneOf: elementVariants,
      },
    },
    properties: {
      version: { const: "1.0" },
      title: { type: "string" },
      canvas: {
        type: "object",
        properties: {
          width: { oneOf: [{ type: "number" }, { const: "auto" }] },
          height: { oneOf: [{ type: "number" }, { const: "auto" }] },
          padding: {
            oneOf: [
              { type: "number" },
              {
                type: "array",
                items: { type: "number" },
                minItems: 4,
                maxItems: 4,
              },
            ],
          },
          background: { enum: [...CANVAS_BACKGROUNDS] },
          layout: { $ref: "#/$defs/layout" },
          align: { enum: [...CANVAS_ALIGNS] },
        },
      },
      style: {
        type: "object",
        properties: {
          preset: { enum: [...PRESET_STYLES] },
          roughness: { type: "number", minimum: 0 },
          fontFamily: { enum: ["sans", "mono"] },
        },
      },
      playback: {
        type: "object",
        properties: {
          transition: { enum: [...STEP_TRANSITION_TYPES] },
          transitionDuration: { type: "number", minimum: 0 },
          focusPersistence: { enum: [...STEP_PERSISTENCE_MODES] },
          highlightPersistence: { enum: [...STEP_PERSISTENCE_MODES] },
          poster: {
            oneOf: [
              { enum: ["last", "first"] },
              { type: "integer", minimum: 0 },
            ],
          },
          autoplay: { oneOf: [{ type: "boolean" }, { const: "inview" }] },
          stepDuration: { type: "number", minimum: 200 },
          loop: { type: "boolean" },
        },
      },
      elements: {
        type: "array",
        items: { $ref: "#/$defs/element" },
      },
      connections: {
        type: "array",
        items: {
          type: "object",
          required: ["from", "to"],
          properties: {
            id: { type: "string" },
            from: { type: "string" },
            to: { type: "string" },
            label: { type: "string" },
            labelPosition: {
              oneOf: [
                { enum: ["start", "center", "end"] },
                { type: "number", minimum: 0, maximum: 1 },
              ],
            },
            labelSide: { enum: [...LABEL_SIDES] },
            labelOffset: {
              type: "array",
              items: { type: "number" },
              minItems: 2,
              maxItems: 2,
            },
            routing: { enum: [...ROUTING_MODES] },
            curveOffset: { type: "number" },
            cornerRadius: { type: "number", minimum: 0 },
            stub: { type: "number", minimum: 0 },
            startMarker: { enum: [...MARKER_TYPES] },
            endMarker: { enum: [...MARKER_TYPES] },
            tone: { $ref: "#/$defs/tone" },
            strokeStyle: { enum: [...STROKE_STYLES] },
            strokeWidth: { enum: [...STROKE_WIDTHS] },
            enterAt: { type: "integer", minimum: 0 },
            exitAt: { type: "integer", minimum: 0 },
            animation: {
              oneOf: [
                { type: "boolean" },
                {
                  type: "object",
                  properties: {
                    type: { enum: [...ANIMATION_TYPES] },
                    speed: { enum: [...ANIMATION_SPEEDS] },
                  },
                },
              ],
            },
          },
        },
      },
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            chapter: { type: "string" },
            caption: { type: "string" },
            duration: { type: "number", minimum: 200 },
            transition: { enum: [...STEP_TRANSITION_TYPES] },
            timing: {
              type: "object",
              properties: {
                type: { enum: [...STEP_TIMING_CURVES] },
                duration: { type: "number", minimum: 0 },
              },
            },
            update: {
              type: "object",
              additionalProperties: { type: "object" },
            },
            add: { type: "array", items: { type: "object" } },
            remove: { type: "array", items: { type: "string" } },
            focus: {
              oneOf: [
                { type: "null" },
                { type: "array", items: { type: "string" } },
              ],
            },
            focusPersistence: { enum: [...STEP_PERSISTENCE_MODES] },
            highlight: {
              oneOf: [
                { type: "null" },
                { type: "array", items: { type: "string" } },
              ],
            },
            highlightPersistence: { enum: [...STEP_PERSISTENCE_MODES] },
            effects: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  travel: { type: "string" },
                  pulse: { type: "string" },
                  draw: { type: "string" },
                  tone: { $ref: "#/$defs/tone" },
                  delay: { type: "number", minimum: 0 },
                  duration: { type: "number", minimum: 0 },
                  token: {
                    type: "object",
                    properties: {
                      label: { type: "string" },
                      tone: { $ref: "#/$defs/tone" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  };
}
