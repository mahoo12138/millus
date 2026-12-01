# 逐步讲解与 Magic Move 动画

millus 借鉴了程序化媒体（如 Remotion）的纯函数思想：每一步画面都是将前 `n` 步增量补丁叠加到初始 Spec 后重新布局的结果，同时外框画布尺寸保持固定（Zero-CLS），相邻步骤之间默认采用 **Magic Move（`morph`）** 转场。

## 实时示例：LeetCode 42 接雨水单调栈演进

点击下方控制条或使用键盘 `←` / `→` / `Space` 逐步查看指针 `i`、单调栈 `array` 键值项、代码高亮行与结算表的联动演进：

<MillusDemo example="leetcode_steps" responsive="reflow" />

## 两种声明方式

### 1. 简写生命周期：`enterAt` / `exitAt`

直接在元素或连线上声明 0-based 步骤下标，隐藏元素不占布局空间，连线会在端点缺席时自动隐藏：

```json
{
  "elements": [
    { "id": "client", "type": "card", "title": "Browser" },
    { "id": "gateway", "type": "card", "title": "Gateway", "enterAt": 1, "place": { "rightOf": "client", "gap": 64 } },
    { "id": "temp_hint", "type": "badge", "text": "临时标注", "enterAt": 1, "exitAt": 3 }
  ]
}
```

### 2. 完整步骤数组：`steps[]` 与 `playback`

```json
{
  "canvas": { "align": "center" },
  "playback": {
    "transition": "morph",
    "transitionDuration": 500,
    "focusPersistence": "step",
    "highlightPersistence": "step",
    "poster": "last",
    "autoplay": "inview",
    "stepDuration": 2600
  },
  "steps": [
    {
      "id": "miss",
      "chapter": "2. 缓存未命中",
      "caption": "热点 Key 过期，触发 Cache Miss",
      "focus": ["gateway", "redis", "gateway->redis"],
      "focusPersistence": "persist",
      "update": {
        "redis": { "badge": "MISS", "style": { "tone": "warning" } }
      },
      "effects": [
        { "travel": "gateway->redis", "token": { "label": "MISS", "tone": "warning" } },
        { "pulse": "redis", "tone": "warning", "delay": 520 }
      ]
    }
  ]
}
```

### 可配置的 `focus` 与 `highlight` 生命周期

- `focus`：聚光灯模式（未选中元素变暗）；`highlight`：强调模式（不压暗背景，仅高亮目标）。
- 两者均可在根级 `playback`（`focusPersistence` / `highlightPersistence`）设定默认策略（`"step"` 单步重置，或 `"persist"` 跨步保持），并可在单个步骤中覆盖。
- 传入 `focus: null` 或 `focus: []` 可在任意步骤显式清空聚焦。

## `array` 键值图元

算法讲解中最常见的数组、栈与双指针可直接使用 `type: "array"`：

```json
{
  "id": "stk",
  "type": "array",
  "orientation": "vertical",
  "items": [
    { "key": "i2", "value": "idx=2", "label": "h=1", "active": true, "tone": "warning" },
    { "key": "i1", "value": "idx=1", "label": "h=2" }
  ],
  "pointers": [
    { "name": "top", "at": "i2", "side": "right", "tone": "accent" }
  ]
}
```

由于每个元素按 `key` 识别（类似 React key），push、pop、swap 与指针跳转在 `morph` 转场下会自动平滑滑移。

## `millus/trace`：构建期运行真实算法录制步骤

手写十几步 JSON 容易出错，使用 `millus/trace` 可以在构建期直接运行 TypeScript 算法并产出 100% 声明式 JSON，静态站点零运行时开销：

```ts
import { createTrace } from "millus/trace";

const trace = createTrace(baseSpec, { transition: "morph", poster: "last" });
for (let i = 0; i < heights.length; i++) {
  trace.step(`扫描下标 i=${i}`, (s) => {
    s.update("heights", { pointers: [{ name: "i", at: `h${i}` }] })
      .highlight([`heights.item_h${i}`]);
  });
}

export default trace.toSpec();
```

此外 `millus/trace` 还提供 `stepsFromSequence(spec, seqId)` 与 `stepsFromCodeBlock(spec, codeId)`，可一键为时序图与代码块生成分步演进。
