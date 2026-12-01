<script setup lang="ts">
import { computed, ref } from "vue";
import { useData, withBase } from "vitepress";
import type { PresetStyle } from "@millus";
import { EXAMPLE_MAP, GALLERY_KEYS } from "../data/examples";
import type { SupportedHighlightLang } from "../utils/highlighter";
import MillusDemo from "./MillusDemo.vue";
import HighlightedCode from "./HighlightedCode.vue";

const { isDark } = useData();

interface WorkbenchTab {
  key: string;
  label: string;
  exampleKey: string;
  filename: string;
  lang: string;
  highlightLang: SupportedHighlightLang;
  note: string;
  snippet: string;
}

const WORKBENCH_TABS: WorkbenchTab[] = [
  {
    key: "leetcode_steps",
    label: "算法逐步演进",
    exampleKey: "leetcode_steps",
    filename: "leetcode_steps.json",
    lang: "JSON Spec",
    highlightLang: "json",
    note: "点击步骤条观察数组指针 i、单调栈元素与代码高亮行同步演进。",
    snippet: `{
  "playback": { "transition": "morph", "poster": "last" },
  "elements": [
    {
      "id": "heights",
      "type": "array",
      "items": [
        { "key": "h0", "value": "0" },
        { "key": "h1", "value": "2" },
        { "key": "h4", "value": "3", "tone": "danger" }
      ],
      "pointers": [{ "name": "i", "at": "h4", "side": "bottom" }]
    },
    { "id": "mono_stk", "type": "array", "orientation": "vertical", "items": [] }
  ],
  "steps": [
    {
      "chapter": "按层结算",
      "caption": "第 1 轮弹栈：宽 w=1 × 水深 dh=1，蓄水 +1",
      "update": {
        "trap_code": { "highlightLines": [3, 5, 6, 7, 8] },
        "water_badge": { "text": "累计接雨水 ans = 1" }
      },
      "effects": [{ "travel": "e_pop_calc", "token": { "label": "+1" } }]
    }
  ]
}`,
  },
  {
    key: "pipeline",
    label: "代码行与单元格锚定",
    exampleKey: "pipeline",
    filename: "pipeline.json",
    lang: "Sub-Anchor Spec",
    highlightLang: "json",
    note: "将鼠标悬停在左侧代码块高亮行或表格单元格上，体验双向链路聚焦。",
    snippet: `{
  "elements": [
    {
      "id": "mdx_source",
      "type": "code-block",
      "title": "blog-post.mdx",
      "highlightLines": [2, 3, 4],
      "code": "# 架构解析\\n\`\`\`illustration\\nelements: ..."
    },
    {
      "id": "callout_line",
      "type": "callout",
      "target": "mdx_source.line_2",
      "text": "按行号直接引出标注"
    }
  ],
  "connections": [
    {
      "from": "mdx_source.line_2@right",
      "to": "theme_observer@left",
      "routing": "curved",
      "animation": { "type": "pulse" }
    }
  ]
}`,
  },
  {
    key: "trace_code",
    label: "构建期 Trace 录制",
    exampleKey: "request_steps",
    filename: "build-trace.ts",
    lang: "millus/trace",
    highlightLang: "typescript",
    note: "在构建期运行 TypeScript 状态机或真实算法，零运行时开销生成声明式步骤 JSON。",
    snippet: `import { createTrace } from "millus/trace";

const trace = createTrace(baseSpec, {
  transition: "morph",
  focusPersistence: "step",
  poster: "last",
});

trace
  .step("网关先查 Redis，热点 Key 过期触发 Cache Miss", (s) => {
    s.chapter("2. 缓存未命中")
      .focus(["gateway", "redis", "gateway->redis"], "persist")
      .travel("gateway->redis", { label: "MISS", tone: "warning" })
      .pulse("redis", { tone: "warning", delay: 520 });
  })
  .step("仅放行 1 条回源 SQL 到 PostgreSQL", (s) => {
    s.focus(null)
      .highlight(["pg", "gateway->pg"])
      .travel("gateway->pg", { label: "1 SQL", tone: "success" });
  });

export default trace.toSpec();`,
  },
];

const activeTabKey = ref<string>("leetcode_steps");
const activeTab = computed(
  () =>
    WORKBENCH_TABS.find((t) => t.key === activeTabKey.value) ||
    WORKBENCH_TABS[0]
);

const activePreset = ref<PresetStyle>("clean");
const PRESETS: Array<{ value: PresetStyle; label: string }> = [
  { value: "clean", label: "Clean 现代矢量" },
  { value: "sketch", label: "Sketch 手绘风" },
  { value: "blueprint", label: "Blueprint 工程蓝图" },
];

const galleryItems = computed(() =>
  GALLERY_KEYS.map((k) => EXAMPLE_MAP[k]).filter(Boolean)
);

const HTML_SNIPPET = `<script type="module" src="https://mahoo12138.github.io/millus/millus.bundle.js"><\/script>

<ai-illustration preset="clean" responsive="reflow">
  <script type="application/json">
    {
      "elements": [
        { "id": "client", "type": "card", "title": "Client", "icon": "globe" },
        { "id": "api", "type": "card", "title": "API", "enterAt": 1, "place": { "rightOf": "client", "gap": 64 } }
      ],
      "connections": [
        { "from": "client@right", "to": "api@left", "label": "HTTPS" }
      ],
      "steps": [
        { "caption": "客户端初始化请求" },
        { "caption": "进入 API 网关", "effects": [{ "travel": "client->api" }] }
      ]
    }
  <\/script>
</ai-illustration>`;

const REMARK_SNIPPET = `import { remarkAiIllustration } from "millus/remark";

export default {
  remarkPlugins: [
    [
      remarkAiIllustration,
      {
        defaultPreset: "clean",
        responsive: "reflow",
        prerenderSvg: true,
        poster: "last",
        storyboard: true
      }
    ]
  ]
};`;

function playgroundHref(exampleKey?: string, preset?: PresetStyle): string {
  const params = new URLSearchParams();
  if (exampleKey) params.set("example", exampleKey);
  if (preset) params.set("preset", preset);
  const qs = params.toString();
  return withBase(qs ? `/playground?${qs}` : "/playground");
}

function toggleSiteTheme() {
  isDark.value = !isDark.value;
}
</script>

<template>
  <div class="millus-landing">
    <!-- ==================== 1. Asymmetric Split Hero ==================== -->
    <section class="hero">
      <div class="m-container hero-grid">
        <div class="hero-copy">
          <h1 class="hero-title">
            用声明式结构<br />写出可演进的技术插画
          </h1>
          <p class="hero-desc">
            专为 Markdown 与 MDX 技术博客打造的零依赖绘图运行时。写一份 JSON 或 YAML，自动求解布局、正交路由、主题配色与 Magic Move 逐步讲解。
          </p>
          <div class="hero-actions">
            <a class="btn-primary" :href="playgroundHref()">打开 Playground</a>
            <a class="btn-secondary" :href="withBase('/guide/getting-started')">
              阅读使用指南
            </a>
          </div>
        </div>

        <div class="hero-stage">
          <div class="stage-bar">
            <span class="stage-title">实时运行示例：缓存击穿防护链路</span>
            <span class="stage-hint">支持自动轮播或手动步进，体验 Magic Move 转场</span>
          </div>
          <MillusDemo
            example="request_steps"
            :step="3"
            autoplay="inview"
            :loop="true"
            responsive="scale"
          />
        </div>
      </div>
    </section>

    <!-- ==================== 2. Dual-Pane Live Workbench ==================== -->
    <section class="m-section" id="live-demo">
      <div class="m-container">
        <div class="section-head">
          <h2 class="section-title">一份声明，从静态图到分步讲解</h2>
          <p class="section-desc">
            同一份 Spec 在构建期预渲染零偏移静态 SVG，在浏览器端自动激活子锚点悬停溯源与逐帧演进。
          </p>
        </div>

        <div class="tab-row" role="tablist" aria-label="功能演示切换">
          <button
            v-for="tab in WORKBENCH_TABS"
            :key="tab.key"
            class="tab-btn"
            type="button"
            role="tab"
            :aria-selected="activeTabKey === tab.key ? 'true' : 'false'"
            @click="activeTabKey = tab.key"
          >
            {{ tab.label }}
          </button>
        </div>

        <div class="workbench">
          <div class="workbench-code">
            <HighlightedCode
              :code="activeTab.snippet"
              :lang="activeTab.highlightLang"
              :filename="activeTab.filename"
              :badge="activeTab.lang"
              :borderless="true"
              max-height="500px"
            />
          </div>

          <div class="workbench-preview">
            <div class="workbench-stage">
              <MillusDemo
                :key="activeTab.exampleKey"
                :example="activeTab.exampleKey"
                responsive="scale"
              />
            </div>
            <div class="workbench-foot">
              <span>{{ activeTab.note }}</span>
              <a
                class="text-link"
                :href="playgroundHref(activeTab.exampleKey)"
              >
                在 Playground 中实时编辑
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== 3. Live Preset Switcher + Capabilities ==================== -->
    <section class="m-section" id="presets">
      <div class="m-container">
        <div class="section-head">
          <h2 class="section-title">一套语义色板，适配任意博客主题与画风</h2>
          <p class="section-desc">
            插画内不写死十六进制色值。内置 ThemeObserver 自动嗅探 VitePress、Astro 与 Tailwind 的 CSS 变量，随时切换 Clean、Sketch 手绘与 Blueprint 蓝图。
          </p>
        </div>

        <div class="preset-stage">
          <div class="preset-toolbar">
            <div class="preset-pills" role="group" aria-label="渲染风格预设">
              <button
                v-for="p in PRESETS"
                :key="p.value"
                type="button"
                class="pill-btn"
                :class="{ 'is-active': activePreset === p.value }"
                @click="activePreset = p.value"
              >
                {{ p.label }}
              </button>
            </div>
            <button class="pill-btn" type="button" @click="toggleSiteTheme">
              切换整站浅色 / 深色观察实时重绘
            </button>
          </div>
          <MillusDemo
            example="protocol"
            :preset="activePreset"
            responsive="reflow"
          />
        </div>

        <div class="capability-grid">
          <div class="capability-item">
            <h3>自动布局与正交避障路由</h3>
            <p>
              支持 Flex、Grid 与相对定位混合求解；正交连线内置 Hanan 网格绕障、多端口复用与走廊标签避让，无需手算像素坐标。
            </p>
          </div>
          <div class="capability-item">
            <h3>Magic Move 逐步讲解</h3>
            <p>
              隐藏元素不占布局空间，每步独立重排并对齐至固定外框画布。配合 array 键值图元，入栈、出栈与指针移动自然连贯。
            </p>
          </div>
          <div class="capability-item">
            <h3>精确到代码行与单元格的连线</h3>
            <p>
              直接从代码块特定行、表格单元格、位域字段或数组元素发起连线与标注，悬停时自动高亮整条关联链路。
            </p>
          </div>
          <div class="capability-item">
            <h3>静态站点友好的 SSR 与零依赖</h3>
            <p>
              提供 Remark / MDX 插件，构建期生成静态 SVG 兜底与可折叠步骤大纲，兼顾零布局偏移、SEO 与 RSS 阅读体验。
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- ==================== 4. Horizontal Scroll-Snap Gallery ==================== -->
    <section class="m-section" id="examples">
      <div class="m-container">
        <div class="section-head">
          <h2 class="section-title">覆盖常见技术写作场景</h2>
          <p class="section-desc">
            以下缩略图均由浏览器中的 millus 实时编译渲染。点击任意卡片即可进入 Playground 修改源码。
          </p>
        </div>

        <div class="gallery-strip">
          <a
            v-for="item in galleryItems"
            :key="item.key"
            class="gallery-tile"
            :href="playgroundHref(item.key, item.defaultPreset)"
          >
            <div class="gallery-thumb">
              <MillusDemo
                :example="item.key"
                :preset="item.defaultPreset"
                :step="item.thumbStep"
                :toolbar="false"
                :controls="false"
                responsive="scale"
              />
            </div>
            <div class="gallery-meta">
              <span class="gallery-name">{{ item.shortName }}</span>
              <span class="gallery-sub">{{ item.description }}</span>
              <div class="gallery-tags">
                <span v-for="t in item.tags" :key="t" class="tag-chip">{{
                  t
                }}</span>
              </div>
            </div>
          </a>
        </div>
      </div>
    </section>

    <!-- ==================== 5. Quickstart + Closing ==================== -->
    <section class="m-section" id="quickstart">
      <div class="m-container">
        <div class="section-head">
          <h2 class="section-title">两分钟接入静态博客</h2>
          <p class="section-desc">
            既可以直接在任意 HTML 页面引入独立 ESM 产物，也可以在 Astro、VitePress、Next.js 中挂载 Remark 插件。
          </p>
        </div>

        <div class="quickstart-grid">
          <HighlightedCode
            :code="HTML_SNIPPET"
            lang="html"
            filename="index.html"
            badge="Web Component"
            max-height="420px"
          />

          <HighlightedCode
            :code="REMARK_SNIPPET"
            lang="typescript"
            filename="astro.config.mjs"
            badge="Remark / MDX"
            max-height="420px"
          />
        </div>
      </div>
    </section>

    <section class="closing-band">
      <div class="m-container">
        <div class="closing-inner">
          <div>
            <h2>在浏览器里直接试一试</h2>
            <p>
              内置 11 份完整示例、实时 JSON / YAML 编辑器、多套博客主题与移动端重排模拟。
            </p>
          </div>
          <a class="btn-primary" :href="playgroundHref()">打开 Playground</a>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.millus-landing {
  background-color: var(--millus-page-bg);
  color: var(--millus-ink);
  transition: background-color 0.2s ease, color 0.2s ease;
}

.m-container {
  width: 100%;
  max-width: 1240px;
  margin: 0 auto;
  padding: 0 28px;
}

.btn-primary,
.btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 44px;
  padding: 0 20px;
  border-radius: 8px;
  font-size: 14.5px;
  font-weight: 600;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease,
    transform 0.12s ease;
}

.btn-primary {
  border: 1px solid transparent;
  background: var(--millus-accent);
  color: #ffffff;
}

.btn-primary:hover {
  background: var(--millus-accent-hover);
  color: #ffffff;
}

.btn-secondary {
  border: 1px solid var(--millus-border-strong);
  background: var(--millus-surface);
  color: var(--millus-ink);
}

.btn-secondary:hover {
  border-color: var(--millus-accent);
  color: var(--millus-accent);
}

.btn-primary:active,
.btn-secondary:active {
  transform: scale(0.98);
}

/* ======================== Hero ======================== */
.hero {
  padding: 52px 0 64px;
  border-bottom: 1px solid var(--millus-border);
  background-image: radial-gradient(var(--millus-grid-dot) 1px, transparent 1px);
  background-size: 22px 22px;
}

.hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.88fr) minmax(0, 1.12fr);
  align-items: center;
  gap: 44px;
}

.hero-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 20px;
}

.hero-title {
  margin: 0;
  font-size: clamp(2.15rem, 3.6vw, 3.15rem);
  font-weight: 800;
  line-height: 1.14;
  letter-spacing: -0.03em;
  color: var(--millus-ink);
}

.hero-desc {
  margin: 0;
  max-width: 44ch;
  font-size: 16.5px;
  line-height: 1.68;
  color: var(--millus-ink-secondary);
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding-top: 4px;
}

.hero-stage {
  background: var(--millus-surface);
  border: 1px solid var(--millus-border);
  border-radius: 10px;
  padding: 16px 18px 14px;
  box-shadow: var(--millus-shadow-md);
}

.stage-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--millus-border);
  font-size: 12.5px;
  color: var(--millus-ink-muted);
}

.stage-title {
  font-weight: 600;
  color: var(--millus-ink);
}

.stage-hint {
  font-size: 12px;
  color: var(--millus-ink-muted);
}

.hero-stage :deep(ai-illustration) {
  margin: 0;
}

/* ======================== Sections ======================== */
.m-section {
  padding: 76px 0;
  border-bottom: 1px solid var(--millus-border);
}

.section-head {
  max-width: 62ch;
  margin-bottom: 32px;
}

.section-title {
  margin: 0 0 10px;
  font-size: clamp(1.6rem, 2.5vw, 2.15rem);
  font-weight: 750;
  letter-spacing: -0.025em;
  line-height: 1.2;
  color: var(--millus-ink);
}

.section-desc {
  margin: 0;
  font-size: 15.5px;
  color: var(--millus-ink-secondary);
  line-height: 1.65;
}

/* ======================== Workbench ======================== */
.tab-row {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px;
  border-radius: 10px;
  background: var(--millus-surface-subtle);
  border: 1px solid var(--millus-border);
  margin-bottom: 20px;
}

.tab-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--millus-ink-secondary);
  font-size: 13.5px;
  font-weight: 600;
  padding: 8px 14px;
  border-radius: 7px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.tab-btn:hover {
  color: var(--millus-ink);
}

.tab-btn[aria-selected="true"] {
  background: var(--millus-surface);
  color: var(--millus-accent);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}

.workbench {
  display: grid;
  grid-template-columns: minmax(0, 0.86fr) minmax(0, 1.14fr);
  border: 1px solid var(--millus-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--millus-surface);
  box-shadow: var(--millus-shadow-sm);
}

.workbench-code {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--millus-border);
  min-width: 0;
}

.workbench-code :deep(.hl-code-box) {
  height: 100%;
}

.workbench-preview {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  min-width: 0;
}

.workbench-stage {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
}

.workbench-stage :deep(ai-illustration) {
  margin: 0;
  width: 100%;
}

.workbench-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--millus-border);
  font-size: 13px;
  color: var(--millus-ink-muted);
}

.text-link {
  color: var(--millus-accent);
  font-weight: 600;
  text-decoration: none;
}

.text-link:hover {
  text-decoration: underline;
}

/* ======================== Presets & Capabilities ======================== */
.preset-stage {
  background: var(--millus-surface);
  border: 1px solid var(--millus-border);
  border-radius: 10px;
  padding: 18px 20px;
  box-shadow: var(--millus-shadow-sm);
  margin-bottom: 44px;
}

.preset-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  margin-bottom: 14px;
  border-bottom: 1px solid var(--millus-border);
}

.preset-pills {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pill-btn {
  appearance: none;
  border: 1px solid var(--millus-border);
  background: var(--millus-page-bg);
  color: var(--millus-ink-secondary);
  font-size: 13px;
  font-weight: 600;
  padding: 6px 13px;
  border-radius: 7px;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease,
    color 0.15s ease;
}

.pill-btn:hover {
  border-color: var(--millus-accent);
  color: var(--millus-ink);
}

.pill-btn.is-active {
  background: var(--millus-accent-soft);
  border-color: var(--millus-accent);
  color: var(--millus-accent);
}

.preset-stage :deep(ai-illustration) {
  margin: 0;
}

.capability-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-top: 1px solid var(--millus-border);
  border-left: 1px solid var(--millus-border);
  background: var(--millus-surface);
  border-radius: 10px;
  overflow: hidden;
}

.capability-item {
  padding: 26px 28px;
  border-right: 1px solid var(--millus-border);
  border-bottom: 1px solid var(--millus-border);
}

.capability-item h3 {
  margin: 0 0 8px;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: var(--millus-ink);
}

.capability-item p {
  margin: 0;
  font-size: 14.5px;
  color: var(--millus-ink-secondary);
  line-height: 1.65;
}

/* ======================== Gallery ======================== */
.gallery-strip {
  display: flex;
  gap: 18px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  padding: 4px 2px 16px;
  scrollbar-width: thin;
  scrollbar-color: var(--millus-border-strong) transparent;
}

.gallery-tile {
  flex: 0 0 340px;
  scroll-snap-align: start;
  display: flex;
  flex-direction: column;
  background: var(--millus-surface);
  border: 1px solid var(--millus-border);
  border-radius: 10px;
  overflow: hidden;
  text-decoration: none;
  transition: border-color 0.18s ease, transform 0.18s ease,
    box-shadow 0.18s ease;
}

.gallery-tile:hover {
  border-color: var(--millus-accent);
  transform: translateY(-2px);
  box-shadow: var(--millus-shadow-sm);
}

.gallery-thumb {
  height: 196px;
  padding: 12px;
  background: var(--millus-page-bg);
  border-bottom: 1px solid var(--millus-border);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  pointer-events: none;
}

.gallery-thumb :deep(ai-illustration) {
  margin: 0;
  width: 100%;
  max-height: 172px;
  overflow: hidden;
}

.gallery-meta {
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gallery-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--millus-ink);
}

.gallery-sub {
  font-size: 13px;
  color: var(--millus-ink-muted);
  line-height: 1.5;
}

.gallery-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 4px;
}

.tag-chip {
  font-size: 11.5px;
  font-family: var(--vp-font-family-mono);
  padding: 2px 7px;
  border-radius: 6px;
  background: var(--millus-surface-subtle);
  color: var(--millus-ink-secondary);
  border: 1px solid var(--millus-border);
}

/* ======================== Quickstart + Closing ======================== */
.quickstart-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}

.snippet-box {
  border: 1px solid var(--millus-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--millus-code-bg);
  color: var(--millus-code-fg);
  display: flex;
  flex-direction: column;
}

.snippet-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
  font-size: 12.5px;
  font-weight: 600;
  color: #e2e8f0;
}

.copy-btn {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(255, 255, 255, 0.06);
  color: #cbd5e1;
  font-size: 12px;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.copy-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}

.snippet-box pre {
  margin: 0;
  padding: 16px;
  overflow-x: auto;
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  line-height: 1.62;
}

.closing-band {
  padding: 64px 0 72px;
}

.closing-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 24px;
  padding: 32px 36px;
  border-radius: 10px;
  border: 1px solid var(--millus-border);
  background: var(--millus-surface);
  box-shadow: var(--millus-shadow-sm);
}

.closing-inner h2 {
  margin: 0 0 6px;
  font-size: clamp(1.35rem, 2.2vw, 1.75rem);
  font-weight: 750;
  letter-spacing: -0.02em;
  color: var(--millus-ink);
}

.closing-inner p {
  margin: 0;
  font-size: 15px;
  color: var(--millus-ink-secondary);
}

/* ======================== Responsive ======================== */
@media (max-width: 980px) {
  .hero-grid {
    grid-template-columns: 1fr;
    gap: 32px;
  }

  .workbench {
    grid-template-columns: 1fr;
  }

  .workbench-code {
    border-right: none;
    border-bottom: 1px solid var(--millus-border);
  }

  .code-body {
    max-height: 300px;
  }

  .quickstart-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 768px) {
  .m-container {
    padding: 0 18px;
  }

  .hero {
    padding: 36px 0 48px;
  }

  .m-section {
    padding: 52px 0;
  }

  .capability-grid {
    grid-template-columns: 1fr;
  }

  .gallery-tile {
    flex: 0 0 290px;
  }

  .closing-inner {
    padding: 24px 22px;
  }
}
</style>
