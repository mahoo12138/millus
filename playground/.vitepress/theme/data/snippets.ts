export interface EditorSnippet {
  id: string;
  label: string;
  category: "control" | "element" | "step";
  description: string;
  dsl: string;
}

export const EDITOR_SNIPPETS: EditorSnippet[] = [
  {
    id: "controls",
    label: "Control 交互仿真控制栏",
    category: "control",
    description: "场景切换 Tabs、参数滑块与脉冲触发按钮",
    dsl: `control mode = tabs("正常命中": "hit", "降级回源": "miss") default="hit" label="场景"
control qps = slider(1..10, 4) step=1 label="流量" unit="k/s"`,
  },
  {
    id: "card",
    label: "Card 卡片节点",
    category: "element",
    description: "带图标、徽章、正文与点击动作的技术卡片",
    dsl: `card worker_svc "Worker Service" icon=server badge="Async" body="处理异步任务队列" tone=primary/soft shadow=sm`,
  },
  {
    id: "array",
    label: "Array 数组 / 单调栈",
    category: "element",
    description: "带 key 与可移动指针的演进数据结构",
    dsl: `array window_arr "Sliding Window" horizontal index=true tone=primary:
  item k0 "3" tone=primary active
  item k1 "7"
  item k2 "2" tone=accent
  ptr L -> k0 bottom tone=primary
  ptr R -> k2 bottom tone=accent`,
  },
  {
    id: "code-block",
    label: "Code 代码块",
    category: "element",
    description: "免转义语法高亮代码块，暴露 line_N 子锚点",
    dsl: `code snippet_code "handler.ts" lang=ts highlight=[2] tone=primary:
  ~~~
  export async function fetchSku(id: string) {
    return cache.getOrLoad(id);
  }
  ~~~`,
  },
  {
    id: "sequence",
    label: "Sequence 时序图",
    category: "element",
    description: "多角色协议交互时序生命线",
    dsl: `sequence handshake_seq "TLS 1.3 Handshake":
  actor cli "Client" tone=primary
  actor srv "Server" tone=success
  cli -> srv: "ClientHello + KeyShare" tone=primary
  srv --> cli: "ServerHello + Finished" tone=success`,
  },
  {
    id: "edge_callout",
    label: "Connection + Callout 连线与标注",
    category: "element",
    description: "单行子锚点拓扑连线与悬浮注释气泡",
    dsl: `callout note_hint "可直接指向 code.line_2 或 tbl.cell_0_1" -> client side=top tone=warning
client@right -> worker_svc@left: "gRPC Stream" orthogonal tone=primary anim=flow`,
  },
  {
    id: "step_patch",
    label: "Step 增量演进步骤",
    category: "step",
    description: "支持集合原子增量操作与令牌流动特效的步骤",
    dsl: `step next_step "描述这一步发生的状态变更" chapter="新阶段" morph:
  focus client
  window_arr.ptr(L -> k1 bottom tone=primary)
  pulse client tone=primary`,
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
 * Serializes a parsed IllustrationSpec object into clean YAML.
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
