# 主题响应与画风预设

millus 坚持「语义着色」：Spec 中只声明 `tone`（`primary`、`secondary`、`accent`、`success`、`warning`、`danger`、`info`、`neutral`）与 `variant`（`soft`、`filled`、`outlined`、`dashed`、`ghost`），由运行时按宿主页面主题实时映射颜色。

## 自动嗅探宿主 CSS 变量

内置的 `ThemeObserver` 会通过 `MutationObserver` 监听 `html` / `body` 的 `class`、`data-theme` 与样式变更，按优先级读取 CSS 变量：

| 语义角色 | 嗅探变量优先级 |
| --- | --- |
| 画布背景 | `--ill-bg` → `--blog-bg` → `--vp-c-bg` → `--sl-color-bg` |
| 表面卡片 | `--ill-surface` → `--blog-card-bg` → `--vp-c-bg-soft` → `--sl-color-bg-nav` |
| 主文字 | `--ill-text` → `--blog-fg` → `--vp-c-text-1` → `--sl-color-text` |
| 品牌主色 | `--ill-primary` → `--blog-primary` → `--vp-c-brand-1` → `--sl-color-accent` |

> 因为本站点本身基于 VitePress 构建，点击顶部导航栏右上角的浅色 / 深色切换按钮，本页内所有 `<ai-illustration>` 都会通过 `--vp-c-*` 自动同步切换配色。

## 三种内置画风预设

可以通过 HTML 属性 `preset="clean" | "sketch" | "blueprint"` 或悬浮工具栏实时切换：

### Clean（默认现代矢量）

<MillusDemo example="memory" preset="clean" responsive="reflow" />

### Sketch（手绘草图风）

<MillusDemo example="memory" preset="sketch" responsive="reflow" />

### Blueprint（工程蓝图风）

<MillusDemo example="esp32_circuit" preset="blueprint" responsive="reflow" />
