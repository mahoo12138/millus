import type { IllustrationSpec, PresetStyle } from "@millus";

import leetcodeSteps from "@millus-examples/leetcode_steps.json";
import requestSteps from "@millus-examples/request_steps.json";
import pipeline from "@millus-examples/pipeline.json";
import memory from "@millus-examples/memory.json";
import canvas from "@millus-examples/canvas.json";
import protocol from "@millus-examples/protocol.json";
import frontendCompile from "@millus-examples/frontend_compile.json";
import browserUrl from "@millus-examples/browser_url.json";
import leetcodeHard from "@millus-examples/leetcode_hard.json";
import androidArch from "@millus-examples/android_arch.json";
import esp32Circuit from "@millus-examples/esp32_circuit.json";

export interface ExampleEntry {
  key: string;
  label: string;
  shortName: string;
  description: string;
  category: "stepped" | "static";
  tags: string[];
  defaultPreset?: PresetStyle;
  thumbStep?: number;
  spec: IllustrationSpec;
}

export const EXAMPLES: ExampleEntry[] = [
  {
    key: "leetcode_steps",
    label: "逐步讲解 1: LeetCode 42 接雨水 — 单调递减栈演进",
    shortName: "LeetCode 42 接雨水",
    description: "单调栈与双指针按层消解 6 步演进",
    category: "stepped",
    tags: ["steps", "array", "code-block"],
    thumbStep: 4,
    spec: leetcodeSteps as unknown as IllustrationSpec,
  },
  {
    key: "request_steps",
    label: "逐步讲解 2: 缓存击穿防护链路 — 动态入场与令牌流",
    shortName: "缓存击穿防护链路",
    description: "SingleFlight 回源拓扑与令牌流特效",
    category: "stepped",
    tags: ["enterAt", "morph", "travel"],
    thumbStep: 4,
    spec: requestSteps as unknown as IllustrationSpec,
  },
  {
    key: "pipeline",
    label: "1. MDX 构建期与运行时管线 (代码行 + 单元格锚定)",
    shortName: "MDX 构建与运行时管线",
    description: "代码行与表格单元格双向悬停溯源",
    category: "static",
    tags: ["code-block", "table", "callout"],
    spec: pipeline as unknown as IllustrationSpec,
  },
  {
    key: "memory",
    label: "2. 零拷贝内存布局与内核态调用 (Table + Terminal)",
    shortName: "零拷贝内核态调用",
    description: "内存布局表、终端命令与子锚点连线",
    category: "static",
    tags: ["table", "terminal", "callout"],
    spec: memory as unknown as IllustrationSpec,
  },
  {
    key: "canvas",
    label: "3. 自由几何 Canvas 与分布式网关拓扑",
    shortName: "自由几何与网关拓扑",
    description: "自由坐标几何图元与多向流光连线",
    category: "static",
    tags: ["polygon", "curved", "flow"],
    spec: canvas as unknown as IllustrationSpec,
  },
  {
    key: "protocol",
    label: "4. 协议位图与分布式队列时序 (Bitfield + Queue + Sequence)",
    shortName: "Raft 协议位图与时序",
    description: "日志帧位域图、环形队列与复制时序",
    category: "static",
    tags: ["bitfield", "sequence", "cylinder"],
    spec: protocol as unknown as IllustrationSpec,
  },
  {
    key: "frontend_compile",
    label: "5. React 18 Fiber 并发渲染与 Vue 3 编译期优化",
    shortName: "React Fiber 与 Vue 3 编译",
    description: "双框架编译与调度管线横向对照",
    category: "static",
    tags: ["group", "card", "orthogonal"],
    spec: frontendCompile as unknown as IllustrationSpec,
  },
  {
    key: "browser_url",
    label: "6. 浏览器打开 URL 全链路过程 (DNS/QUIC -> GPU)",
    shortName: "浏览器输入 URL 全链路",
    description: "DNS、QUIC、Blink 解析到 GPU 合成",
    category: "static",
    tags: ["group", "orthogonal", "reflow"],
    spec: browserUrl as unknown as IllustrationSpec,
  },
  {
    key: "leetcode_hard",
    label: "7. LeetCode 42 接雨水 (静态单帧单调栈图解)",
    shortName: "接雨水单帧结构图",
    description: "代码块、单调栈与消解轨迹表静态对照",
    category: "static",
    tags: ["code-block", "queue", "table"],
    spec: leetcodeHard as unknown as IllustrationSpec,
  },
  {
    key: "android_arch",
    label: "8. Android 系统五层架构全景与 Binder / HAL 通信",
    shortName: "Android 五层系统架构",
    description: "分层容器布局与跨层正交路由避障",
    category: "static",
    tags: ["group", "layers", "routing"],
    spec: androidArch as unknown as IllustrationSpec,
  },
  {
    key: "esp32_circuit",
    label: "9. ESP32-S3 端侧 AI 语音唤醒与外设电路 (Blueprint)",
    shortName: "ESP32-S3 端侧语音电路",
    description: "Blueprint 蓝图预设与多端口硬件引脚",
    category: "static",
    tags: ["blueprint", "bitfield", "ports"],
    defaultPreset: "blueprint",
    spec: esp32Circuit as unknown as IllustrationSpec,
  },
];

export const EXAMPLE_MAP: Record<string, ExampleEntry> = Object.fromEntries(
  EXAMPLES.map((entry) => [entry.key, entry])
);

export const GALLERY_KEYS = [
  "leetcode_steps",
  "request_steps",
  "browser_url",
  "memory",
  "esp32_circuit",
] as const;
