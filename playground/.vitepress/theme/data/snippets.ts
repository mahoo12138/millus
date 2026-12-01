export interface EditorSnippet {
  id: string;
  label: string;
  category: "element" | "step";
  description: string;
  json: string;
}

export const EDITOR_SNIPPETS: EditorSnippet[] = [
  {
    id: "card",
    label: "Card 卡片节点",
    category: "element",
    description: "带图标、徽章和正文的技术卡片",
    json: `{
  "id": "new_service",
  "type": "card",
  "icon": "server",
  "title": "Worker Service",
  "badge": "Async",
  "body": "处理异步任务队列",
  "style": { "tone": "primary", "variant": "soft", "elevation": "sm" }
}`,
  },
  {
    id: "array",
    label: "Array 数组 / 栈",
    category: "element",
    description: "带 key 与可移动指针的演进数据结构",
    json: `{
  "id": "demo_array",
  "type": "array",
  "title": "Sliding Window",
  "orientation": "horizontal",
  "items": [
    { "key": "k0", "value": "3", "tone": "primary", "active": true },
    { "key": "k1", "value": "7" },
    { "key": "k2", "value": "2", "tone": "accent" }
  ],
  "pointers": [
    { "name": "L", "at": "k0", "side": "bottom", "tone": "primary" },
    { "name": "R", "at": "k2", "side": "bottom", "tone": "accent" }
  ]
}`,
  },
  {
    id: "code-block",
    label: "Code Block 代码块",
    category: "element",
    description: "语法高亮代码块，支持 line_N 锚点",
    json: `{
  "id": "snippet_code",
  "type": "code-block",
  "title": "handler.ts",
  "lang": "ts",
  "highlightLines": [2],
  "code": "export async function fetchSku(id: string) {\\n  return cache.getOrLoad(id);\\n}"
}`,
  },
  {
    id: "sequence",
    label: "Sequence 时序图",
    category: "element",
    description: "多角色协议交互时序生命线",
    json: `{
  "id": "handshake_seq",
  "type": "sequence",
  "title": "TLS 1.3 Handshake",
  "actors": [
    { "id": "cli", "label": "Client", "tone": "primary" },
    { "id": "srv", "label": "Server", "tone": "success" }
  ],
  "messages": [
    { "from": "cli", "to": "srv", "label": "ClientHello + KeyShare", "type": "sync", "tone": "primary" },
    { "from": "srv", "to": "cli", "label": "ServerHello + Finished", "type": "reply", "tone": "success" }
  ]
}`,
  },
  {
    id: "callout",
    label: "Callout 悬浮标注",
    category: "element",
    description: "指向任意节点或子锚点的注释气泡",
    json: `{
  "id": "note_hint",
  "type": "callout",
  "target": "client",
  "side": "top",
  "text": "此处可直接指向 code.line_2 或 tbl.cell_0_1",
  "style": { "tone": "warning" }
}`,
  },
  {
    id: "step_patch",
    label: "Step 演进步骤",
    category: "step",
    description: "包含字幕、聚焦与令牌流动特效的步骤",
    json: `{
  "id": "next_step",
  "chapter": "新阶段",
  "caption": "描述这一步发生的状态变更",
  "transition": "morph",
  "focus": ["client"],
  "focusPersistence": "step",
  "effects": [
    { "pulse": "client", "tone": "primary" }
  ]
}`,
  },
];

function needsYamlQuotes(str: string): boolean {
  if (str === "") return true;
  if (/^(true|false|null|~|[+-]?\d+(?:\.\d+)?)$/i.test(str)) return true;
  if (/[:#{}[\],&*!?|>'"%@`\n\r]/.test(str)) return true;
  if (/^[+-]/.test(str)) return true;
  if (/^\s|\s$/.test(str)) return true;
  return false;
}

function formatYamlString(str: string, indent: number): string {
  if (str.includes("\n")) {
    const lines = str.split("\n");
    if (lines.some((l) => l.trimStart().startsWith("#"))) {
      return JSON.stringify(str);
    }
    const pad = " ".repeat(indent + 2);
    const body = lines
      .map((line) => (line === "" ? "" : `${pad}${line}`))
      .join("\n");
    return `|\n${body}`;
  }
  if (needsYamlQuotes(str)) {
    return JSON.stringify(str);
  }
  return str;
}

/**
 * Serializes a parsed IllustrationSpec object into clean, readable YAML compatible with millus's YAML parser.
 */
export function serializeSpecToYaml(value: unknown, indent = 0): string {
  const pad = " ".repeat(indent);

  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "string") {
    return formatYamlString(value, indent);
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const allPrimitives = value.every(
      (v) =>
        v === null ||
        typeof v === "number" ||
        typeof v === "boolean" ||
        (typeof v === "string" && !v.includes("\n") && v.length < 28)
    );
    if (allPrimitives && value.length <= 6) {
      return `[${value.map((v) => (typeof v === "string" ? JSON.stringify(v) : String(v))).join(", ")}]`;
    }
    return value
      .map((item) => {
        if (item !== null && typeof item === "object" && !Array.isArray(item)) {
          const entries = Object.entries(item as Record<string, unknown>).filter(
            ([, v]) => v !== undefined
          );
          if (entries.length === 0) return `${pad}- {}`;
          const [firstKey, firstVal] = entries[0];
          const firstKeyText = needsYamlQuotes(firstKey)
            ? JSON.stringify(firstKey)
            : firstKey;
          const firstRendered = renderYamlKeyValue(
            firstKeyText,
            firstVal,
            indent + 2
          );
          const rest = entries
            .slice(1)
            .map(([k, v]) => {
              const kt = needsYamlQuotes(k) ? JSON.stringify(k) : k;
              return `${" ".repeat(indent + 2)}${renderYamlKeyValue(kt, v, indent + 2)}`;
            });
          return [`${pad}- ${firstRendered}`, ...rest].join("\n");
        }
        if (Array.isArray(item)) {
          return `${pad}- ${JSON.stringify(item)}`;
        }
        const rendered = serializeSpecToYaml(item, indent + 2);
        return `${pad}- ${rendered.trimStart()}`;
      })
      .join("\n");
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined
    );
    if (entries.length === 0) return "{}";
    return entries
      .map(([k, v]) => {
        const keyText = needsYamlQuotes(k) ? JSON.stringify(k) : k;
        return `${pad}${renderYamlKeyValue(keyText, v, indent)}`;
      })
      .join("\n");
  }

  return String(value);
}

function renderYamlKeyValue(
  keyText: string,
  val: unknown,
  indent: number
): string {
  if (
    val === null ||
    typeof val === "boolean" ||
    typeof val === "number" ||
    typeof val === "string"
  ) {
    return `${keyText}: ${serializeSpecToYaml(val, indent)}`;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return `${keyText}: []`;
    const inlineCandidate = serializeSpecToYaml(val, indent + 2);
    if (
      !inlineCandidate.includes("\n") &&
      !inlineCandidate.trimStart().startsWith("- ")
    ) {
      return `${keyText}: ${inlineCandidate}`;
    }
    return `${keyText}:\n${inlineCandidate}`;
  }
  const entries = Object.entries(val as Record<string, unknown>).filter(
    ([, v]) => v !== undefined
  );
  if (entries.length === 0) return `${keyText}: {}`;
  return `${keyText}:\n${serializeSpecToYaml(val, indent + 2)}`;
}
