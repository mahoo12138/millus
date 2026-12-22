import { parseMillusDsl, type IllustrationSpec, type PresetStyle } from "@millus";

import cacheSimUiDsl from "@millus-examples/cache_sim_ui.mil?raw";
import leetcodeStepsDsl from "@millus-examples/leetcode_steps.mil?raw";
import requestStepsDsl from "@millus-examples/request_steps.mil?raw";
import pipelineDsl from "@millus-examples/pipeline.mil?raw";
import memoryDsl from "@millus-examples/memory.mil?raw";
import canvasDsl from "@millus-examples/canvas.mil?raw";
import protocolDsl from "@millus-examples/protocol.mil?raw";
import frontendCompileDsl from "@millus-examples/frontend_compile.mil?raw";
import browserUrlDsl from "@millus-examples/browser_url.mil?raw";
import leetcodeHardDsl from "@millus-examples/leetcode_hard.mil?raw";
import androidArchDsl from "@millus-examples/android_arch.mil?raw";
import esp32CircuitDsl from "@millus-examples/esp32_circuit.mil?raw";

export interface ExampleEntry {
  key: string;
  label: string;
  shortName: string;
  description: string;
  category: "interactive" | "stepped" | "static";
  tags: string[];
  defaultPreset?: PresetStyle;
  thumbStep?: number;
  dsl: string;
  spec: IllustrationSpec;
}

function makeEntry(
  meta: Omit<ExampleEntry, "spec">
): ExampleEntry {
  return {
    ...meta,
    dsl: meta.dsl.trim() + "\n",
    spec: parseMillusDsl(meta.dsl),
  };
}

export const EXAMPLES: ExampleEntry[] = [
  makeEntry({
    key: "cache_sim_ui",
    label: "交互沙盘: 多级缓存与熔断降级仿真 (Control + 点击下钻)",
    shortName: "多级缓存交互沙盘",
    description: "场景切换、QPS 滑块参数联动与网关节点点击下钻展开",
    category: "interactive",
    tags: ["control", "when", "on click"],
    dsl: cacheSimUiDsl,
  }),
  makeEntry({
    key: "leetcode_steps",
    label: "逐步讲解 1: LeetCode 42 接雨水 — 单调递减栈演进",
    shortName: "LeetCode 42 接雨水",
    description: "单调栈与双指针按层消解 6 步增量演进",
    category: "stepped",
    tags: ["steps", "array", "delta-ops"],
    thumbStep: 4,
    dsl: leetcodeStepsDsl,
  }),
  makeEntry({
    key: "request_steps",
    label: "逐步讲解 2: 缓存击穿防护链路 — 动态入场与令牌流",
    shortName: "缓存击穿防护链路",
    description: "SingleFlight 回源拓扑与令牌流特效",
    category: "stepped",
    tags: ["enter", "morph", "travel"],
    thumbStep: 4,
    dsl: requestStepsDsl,
  }),
  makeEntry({
    key: "pipeline",
    label: "1. MDX 构建期与运行时管线 (代码行 + 单元格锚定)",
    shortName: "MDX 构建与运行时管线",
    description: "代码行与表格单元格双向悬停溯源",
    category: "static",
    tags: ["code", "table", "callout"],
    dsl: pipelineDsl,
  }),
  makeEntry({
    key: "memory",
    label: "2. 零拷贝内存布局与内核态调用 (Table + Terminal)",
    shortName: "零拷贝内核态调用",
    description: "内存布局表、终端命令与子锚点连线",
    category: "static",
    tags: ["table", "terminal", "callout"],
    dsl: memoryDsl,
  }),
  makeEntry({
    key: "canvas",
    label: "3. 自由几何 Canvas 与分布式网关拓扑",
    shortName: "自由几何与网关拓扑",
    description: "自由坐标几何图元与多向流光连线",
    category: "static",
    tags: ["polygon", "curved", "flow"],
    dsl: canvasDsl,
  }),
  makeEntry({
    key: "protocol",
    label: "4. 协议位图与分布式队列时序 (Bitfield + Queue + Sequence)",
    shortName: "Raft 协议位图与时序",
    description: "日志帧位域图、环形队列与复制时序",
    category: "static",
    tags: ["bitfield", "sequence", "cylinder"],
    dsl: protocolDsl,
  }),
  makeEntry({
    key: "frontend_compile",
    label: "5. React 18 Fiber 并发渲染与 Vue 3 编译期优化",
    shortName: "React Fiber 与 Vue 3 编译",
    description: "双框架编译与调度管线横向对照",
    category: "static",
    tags: ["group", "card", "orthogonal"],
    dsl: frontendCompileDsl,
  }),
  makeEntry({
    key: "browser_url",
    label: "6. 浏览器打开 URL 全链路过程 (DNS/QUIC -> GPU)",
    shortName: "浏览器输入 URL 全链路",
    description: "DNS、QUIC、Blink 解析到 GPU 合成",
    category: "static",
    tags: ["group", "orthogonal", "reflow"],
    dsl: browserUrlDsl,
  }),
  makeEntry({
    key: "leetcode_hard",
    label: "7. LeetCode 42 接雨水 (静态单帧单调栈图解)",
    shortName: "接雨水单帧结构图",
    description: "代码块、单调栈与消解轨迹表静态对照",
    category: "static",
    tags: ["code", "queue", "table"],
    dsl: leetcodeHardDsl,
  }),
  makeEntry({
    key: "android_arch",
    label: "8. Android 系统五层架构全景与 Binder / HAL 通信",
    shortName: "Android 五层系统架构",
    description: "分层容器布局与跨层正交路由避障",
    category: "static",
    tags: ["group", "layers", "routing"],
    dsl: androidArchDsl,
  }),
  makeEntry({
    key: "esp32_circuit",
    label: "9. ESP32-S3 端侧 AI 语音唤醒与外设电路 (Blueprint)",
    shortName: "ESP32-S3 端侧语音电路",
    description: "Blueprint 蓝图预设与多端口硬件引脚",
    category: "static",
    tags: ["blueprint", "bitfield", "ports"],
    defaultPreset: "blueprint",
    dsl: esp32CircuitDsl,
  }),
];

export const EXAMPLE_MAP: Record<string, ExampleEntry> = Object.fromEntries(
  EXAMPLES.map((entry) => [entry.key, entry])
);

export const GALLERY_KEYS = [
  "cache_sim_ui",
  "leetcode_steps",
  "request_steps",
  "browser_url",
  "esp32_circuit",
] as const;
