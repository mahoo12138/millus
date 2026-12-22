# 快速开始

**millus** 是一套零运行时依赖的声明式技术插画编译器与 `<ai-illustration>` Web Component，专为 Markdown / MDX 技术博客打造。只需编写面向流式优化的 **Millus DSL**（无需冗长 JSON 括号，每一行即一条完整语义），即可自动完成布局求解、正交避障路由、宿主主题适配、Magic Move 逐步讲解与可交互仿真控制。

## 方式一：在浏览器中直接使用 Web Component

在任意 HTML 页面或静态博客模板中引入独立 ESM 产物，它会自动注册 `<ai-illustration>` 自定义元素：

```html
<script type="module" src="https://mahoo12138.github.io/millus/millus.bundle.js"></script>

<ai-illustration preset="clean" responsive="reflow">
  <script type="text/millus">
    title "Request Pipeline"
    card client "Client" icon=globe tone=primary/soft
    card api "API Gateway" icon=server @rightOf(client, 64, center) tone=accent/soft
    cylinder db "PostgreSQL" @rightOf(api, 64, center) tone=success/soft

    client@right -> api@left: "HTTPS" orthogonal anim=flow
    api@right -> db@left: "SQL" orthogonal
  </script>
</ai-illustration>
```

下方是一个在当前 VitePress 页面内实时运行的 `<ai-illustration>` 示例（切换页面右上角暗/亮模式可观察即时重绘）：

<MillusDemo example="pipeline" responsive="reflow" />

## 方式二：Remark / MDX 构建期集成

如果使用 Astro、Next.js MDX 或 unified / remark 管线，可使用 `millus/remark` 在构建期将 ```` ```illustration ```` 代码块转换为 `<ai-illustration>` 并内联静态 SVG 兜底：

```ts
import { remarkAiIllustration } from "millus/remark";

export default {
  remarkPlugins: [
    [
      remarkAiIllustration,
      {
        defaultPreset: "clean", // "clean" | "sketch" | "blueprint"
        responsive: "reflow",   // "reflow" | "scale"
        prerenderSvg: true,     // 构建期预渲染静态 SVG（Zero-CLS & RSS 友好）
        poster: "last",         // 多步插画的静态封面帧："last" | "first" | 步骤下标
        storyboard: true,       // 为无 JS / 读屏环境输出步骤文字大纲
        mode: "auto"            // "auto" | "html" | "mdx"
      }
    ]
  ]
};
```

## 方式三：结合 AI 自动生成

`millus/prompt` 内置了面向大语言模型的 System Prompt 与 JSON Schema，可直接嵌入 AI 写作工作流或 Agent 工具链：

```ts
import {
  AI_ILLUSTRATION_SYSTEM_PROMPT,
  getIllustrationJsonSchema
} from "millus/prompt";
```

你也可以直接在 [Playground](/playground) 右上角点击「复制 AI Prompt」快速体验。
