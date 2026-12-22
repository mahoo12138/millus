<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useData } from "vitepress";
import {
  compileIllustration,
  compileSteppedIllustration,
  computeSafePngExportScale,
  hasStepsSpec,
  isMillusDslText,
  parseIllustrationSpecText,
  parseMillusDsl,
  renderSceneGraphToSvgString,
  resolveThemeTokens,
  serializeSpecToDsl,
  validateIllustrationSpec,
  type IllustrationSpec,
  type PresetStyle,
  type SceneGraph,
  type StepSceneMeta,
} from "@millus";
import { AI_ILLUSTRATION_SYSTEM_PROMPT } from "@millus-prompt";
import { EXAMPLE_MAP, EXAMPLES, type ExampleEntry } from "../data/examples";
import { EDITOR_SNIPPETS, serializeSpecToYaml } from "../data/snippets";
import MillusDemo, { type StepChangeDetail } from "./MillusDemo.vue";
import SpecCodeEditor from "./SpecCodeEditor.vue";
import HighlightedCode from "./HighlightedCode.vue";

type HostThemeId = "auto" | "light" | "dark" | "cyberpunk" | "warm";
type ViewportPreset = "desktop" | "article" | "mobile";
type LeftTab = "spec" | "embed" | "svg";
type EmbedKind = "html" | "markdown";

const { isDark } = useData();

// ==================== Example & Editor State ====================
const selectedKey = ref<string>("cache_sim_ui");
const editorText = ref<string>("");
const editorLang = ref<"millus" | "yaml" | "json">("millus");
const isSimulatingStream = ref<boolean>(false);
let streamTimer: ReturnType<typeof setInterval> | undefined;
const activeSpec = shallowRef<IllustrationSpec | null>(null);
const cursorPos = ref({ line: 1, col: 1 });
const leftTab = ref<LeftTab>("spec");
const embedKind = ref<EmbedKind>("html");

// Diagnostics & Telemetry
const validationErrors = ref<string[]>([]);
const validationWarnings = ref<string[]>([]);
const parseError = ref<string | null>(null);
const diagnosticsOpen = ref<boolean>(false);
const compileMetrics = ref({
  nodes: 0,
  edges: 0,
  steps: 1,
  width: 0,
  height: 0,
  ms: 0,
});
const compiledSvgSource = ref<string>("");
const stepsMetaList = ref<StepSceneMeta[]>([]);
const activeStepIdx = ref<number>(0);
const timelineOpen = ref<boolean>(true);

// Stage Controls
const hostTheme = ref<HostThemeId>("auto");
const activePreset = ref<PresetStyle>("clean");
const viewportMode = ref<ViewportPreset>("desktop");
const showBlogChrome = ref<boolean>(true);
const stageZoom = ref<number>(100);

// Popovers & Split Resizing
const exampleMenuOpen = ref<boolean>(false);
const exampleQuery = ref<string>("");
const snippetMenuOpen = ref<boolean>(false);
const exportMenuOpen = ref<boolean>(false);
const leftPanePct = ref<number>(43);
const isResizing = ref<boolean>(false);
const toastText = ref<string>("");
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const editorRef = ref<InstanceType<typeof SpecCodeEditor> | null>(null);
const demoRef = ref<InstanceType<typeof MillusDemo> | null>(null);
const workspaceRef = ref<HTMLDivElement | null>(null);

const HOST_THEMES: Array<{ id: HostThemeId; label: string; dot: string }> = [
  { id: "auto", label: "跟随站点", dot: "#1d6ff2" },
  { id: "light", label: "浅色", dot: "#ffffff" },
  { id: "dark", label: "深色", dot: "#0b0f19" },
  { id: "warm", label: "暖纸", dot: "#e7dec8" },
  { id: "cyberpunk", label: "霓虹", dot: "#f43f5e" },
];

const effectiveHostTheme = computed(() =>
  hostTheme.value === "auto" ? (isDark.value ? "dark" : "light") : hostTheme.value
);

const effectiveHostDataTheme = computed<"light" | "dark">(() =>
  effectiveHostTheme.value === "dark" || effectiveHostTheme.value === "cyberpunk"
    ? "dark"
    : "light"
);

const currentEntry = computed<ExampleEntry>(
  () => EXAMPLE_MAP[selectedKey.value] || EXAMPLES[0]
);

const filteredInteractiveExamples = computed(() => {
  const q = exampleQuery.value.trim().toLowerCase();
  return EXAMPLES.filter(
    (e) =>
      e.category === "interactive" &&
      (!q ||
        e.shortName.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q)))
  );
});

const filteredSteppedExamples = computed(() => {
  const q = exampleQuery.value.trim().toLowerCase();
  return EXAMPLES.filter(
    (e) =>
      e.category === "stepped" &&
      (!q ||
        e.shortName.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q)))
  );
});

const filteredStaticExamples = computed(() => {
  const q = exampleQuery.value.trim().toLowerCase();
  return EXAMPLES.filter(
    (e) =>
      e.category === "static" &&
      (!q ||
        e.shortName.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q)))
  );
});

const compileStatusKind = computed<"ok" | "warn" | "error">(() => {
  if (parseError.value || validationErrors.value.length > 0) return "error";
  if (validationWarnings.value.length > 0) return "warn";
  return "ok";
});

const compileStatusLabel = computed(() => {
  if (parseError.value) return "语法错误";
  if (validationErrors.value.length > 0) {
    return `${validationErrors.value.length} 个错误`;
  }
  if (validationWarnings.value.length > 0) {
    return `${validationWarnings.value.length} 条警告`;
  }
  return "编译通过";
});

const activeStepMeta = computed<StepSceneMeta | null>(() => {
  if (stepsMetaList.value.length <= 1) return null;
  return stepsMetaList.value[activeStepIdx.value] || stepsMetaList.value[0];
});

const activeStepRawPatch = computed(() => {
  const rawSteps = activeSpec.value?.steps;
  if (!Array.isArray(rawSteps)) return null;
  return rawSteps[activeStepIdx.value] || null;
});

const embedCode = computed(() => {
  const cleanText = editorText.value.trim();
  if (embedKind.value === "markdown") {
    const fenceLang = editorLang.value === "millus" ? "millus" : "illustration";
    return `\`\`\`${fenceLang}\n${cleanText}\n\`\`\``;
  }
  const mime =
    editorLang.value === "millus"
      ? "text/millus"
      : editorLang.value === "yaml"
      ? "application/yaml"
      : "application/json";
  const indented = cleanText
    .split("\n")
    .map((l) => `    ${l}`)
    .join("\n");
  return `<script type="module" src="https://mahoo12138.github.io/millus/millus.bundle.js"><\/script>\n\n<ai-illustration preset="${activePreset.value}" responsive="reflow">\n  <script type="${mime}">\n${indented}\n  <\/script>\n</ai-illustration>`;
});

const svgByteLabel = computed(() => {
  const len = compiledSvgSource.value.length;
  if (len === 0) return "0 B";
  return len < 1024 ? `${len} B` : `${(len / 1024).toFixed(1)} KB`;
});

const viewportWidthLabel = computed(() => {
  if (viewportMode.value === "mobile") return "460px · 移动端纵排";
  if (viewportMode.value === "article") return "720px · 博客正文";
  return "980px · 桌面宽屏";
});

function showToast(msg: string) {
  toastText.value = msg;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastText.value = "";
  }, 2000);
}

function detectLanguage(raw: string): "millus" | "yaml" | "json" {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
  if (isMillusDslText(trimmed)) return "millus";
  return "yaml";
}

function countSceneNodes(nodes: SceneGraph["nodes"]): number {
  let c = 0;
  for (const n of nodes) {
    c += 1 + countSceneNodes(n.children);
  }
  return c;
}

function recomputeCompileInspector() {
  const spec = activeSpec.value;
  if (!spec || parseError.value || validationErrors.value.length > 0) {
    return;
  }
  try {
    const t0 = performance.now();
    const theme = resolveThemeTokens(
      demoRef.value?.getHostEl() || null,
      activePreset.value,
      spec.style?.roughness
    );
    const compact = viewportMode.value === "mobile";
    let scene: SceneGraph;
    let totalSteps = 1;

    if (hasStepsSpec(spec)) {
      const compiled = compileSteppedIllustration(spec, theme, {
        compactViewport: compact,
      });
      totalSteps = compiled.totalSteps;
      stepsMetaList.value = compiled.stepsMeta;
      const safeIdx = Math.max(
        0,
        Math.min(compiled.totalSteps - 1, activeStepIdx.value)
      );
      activeStepIdx.value = safeIdx;
      scene = compiled.scenes[safeIdx];
    } else {
      stepsMetaList.value = [];
      activeStepIdx.value = 0;
      scene = compileIllustration(spec, theme, { compactViewport: compact });
    }

    const elapsed = performance.now() - t0;
    compiledSvgSource.value = renderSceneGraphToSvgString(scene, {
      idPrefix: "millus-export",
    });
    compileMetrics.value = {
      nodes: countSceneNodes(scene.nodes),
      edges: scene.edges.length,
      steps: totalSteps,
      width: scene.width,
      height: scene.height,
      ms: Number(elapsed.toFixed(1)),
    };
  } catch {
    // keep previous inspector state
  }
}

function evaluateEditorSource(raw: string) {
  editorLang.value = detectLanguage(raw);
  try {
    const parsed = parseIllustrationSpecText(raw);
    parseError.value = null;
    const check = validateIllustrationSpec(parsed);
    validationErrors.value = check.errors;
    validationWarnings.value = check.warnings;
    if (check.valid && check.spec) {
      activeSpec.value = check.spec;
      recomputeCompileInspector();
    } else {
      activeSpec.value = parsed as IllustrationSpec;
      if (check.errors.length > 0) diagnosticsOpen.value = true;
    }
  } catch (err) {
    parseError.value = (err as Error).message;
    validationErrors.value = [];
    validationWarnings.value = [];
  }
}

function syncUrlQuery() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("example", selectedKey.value);
  if (activePreset.value !== "clean") {
    url.searchParams.set("preset", activePreset.value);
  } else {
    url.searchParams.delete("preset");
  }
  url.hash = "";
  window.history.replaceState({}, "", url.toString());
}

function stopStreamSimulation() {
  if (streamTimer) {
    clearInterval(streamTimer);
    streamTimer = undefined;
  }
  if (isSimulatingStream.value) {
    isSimulatingStream.value = false;
    demoRef.value?.endStream();
  }
}

function simulateLiveStream() {
  if (isSimulatingStream.value) {
    stopStreamSimulation();
    showToast("已结束流式预览");
    return;
  }
  let dslSource = editorText.value;
  if (editorLang.value !== "millus") {
    try {
      const parsed = parseIllustrationSpecText(dslSource) as IllustrationSpec;
      dslSource = serializeSpecToDsl(parsed);
    } catch {
      showToast("请先修复当前语法错误再运行流式预览");
      return;
    }
  }
  const lines = dslSource.split(/\r?\n/);
  if (lines.length === 0) return;

  isSimulatingStream.value = true;
  demoRef.value?.beginStream();
  let lineIdx = 0;

  streamTimer = setInterval(() => {
    if (lineIdx >= lines.length) {
      stopStreamSimulation();
      showToast("流式增量编译完成");
      return;
    }
    const line = lines[lineIdx++];
    demoRef.value?.appendStreamChunk(`${line}\n`);
  }, 55);
}

function loadExampleByKey(key: string, overridePreset?: PresetStyle) {
  stopStreamSimulation();
  const entry = EXAMPLE_MAP[key] || EXAMPLES[0];
  selectedKey.value = entry.key;
  activePreset.value = overridePreset || entry.defaultPreset || "clean";
  activeStepIdx.value = 0;
  editorLang.value = "millus";
  const text = entry.dsl;
  editorText.value = text;
  exampleMenuOpen.value = false;
  diagnosticsOpen.value = false;
  demoRef.value?.resetState();
  evaluateEditorSource(text);
  syncUrlQuery();
}

function handleEditorChange(val: string) {
  stopStreamSimulation();
  editorText.value = val;
  evaluateEditorSource(val);
}

function switchSourceFormat(target: "millus" | "yaml" | "json") {
  if (target === editorLang.value) return;
  stopStreamSimulation();
  try {
    const parsed = parseIllustrationSpecText(editorText.value) as IllustrationSpec;
    const nextText =
      target === "millus"
        ? serializeSpecToDsl(parsed)
        : target === "yaml"
        ? serializeSpecToYaml(parsed)
        : JSON.stringify(parsed, null, 2);
    editorLang.value = target;
    editorText.value = nextText;
    evaluateEditorSource(nextText);
    showToast(`已切换为 ${target === "millus" ? "Millus DSL" : target.toUpperCase()} 格式`);
  } catch {
    showToast("请先修复当前语法错误后再转换格式");
  }
}

function formatEditorSource() {
  stopStreamSimulation();
  try {
    const parsed = parseIllustrationSpecText(editorText.value) as IllustrationSpec;
    const formatted =
      editorLang.value === "millus"
        ? serializeSpecToDsl(parsed)
        : editorLang.value === "yaml"
        ? serializeSpecToYaml(parsed)
        : JSON.stringify(parsed, null, 2);
    editorText.value = formatted;
    evaluateEditorSource(formatted);
    showToast("已格式化 Spec");
  } catch {
    showToast("语法存在错误，无法自动格式化");
  }
}

function insertSnippet(snippetId: string) {
  stopStreamSimulation();
  const snip = EDITOR_SNIPPETS.find((s) => s.id === snippetId);
  if (!snip) return;
  let payload = snip.dsl;
  if (editorLang.value !== "millus") {
    try {
      const asSpec = parseMillusDsl(snip.dsl);
      payload =
        editorLang.value === "yaml"
          ? serializeSpecToYaml(asSpec)
          : JSON.stringify(asSpec, null, 2);
    } catch {
      payload = snip.dsl;
    }
  }
  editorRef.value?.insertAtCursor(`\n${payload}\n`);
  snippetMenuOpen.value = false;
  showToast(`已插入「${snip.label}」片段`);
}

function handleStepChange(detail: StepChangeDetail) {
  activeStepIdx.value = detail.index;
  recomputeCompileInspector();
}

function jumpToStep(idx: number) {
  activeStepIdx.value = idx;
  demoRef.value?.goto(idx);
  recomputeCompileInspector();
}

// ==================== Share & Export Actions ====================
function encodeSpecToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeSpecFromBase64Url(encoded: string): string | null {
  try {
    const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

async function copyShareLink() {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("example", selectedKey.value);
    url.searchParams.set("preset", activePreset.value);
    const defaultDsl = currentEntry.value.dsl;
    if (editorText.value.trim() !== defaultDsl.trim()) {
      const encoded = encodeSpecToBase64Url(editorText.value);
      if (encoded.length < 18000) {
        url.hash = `spec=${encoded}`;
      }
    }
    await navigator.clipboard.writeText(url.toString());
    showToast("已复制可分享链接");
  } catch {
    showToast("复制链接失败");
  }
}

async function copyTextAction(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text);
    exportMenuOpen.value = false;
    showToast(message);
  } catch {
    showToast("复制失败，请检查剪贴板权限");
  }
}

function downloadSvgFile() {
  if (!compiledSvgSource.value) return;
  const blob = new Blob([compiledSvgSource.value], {
    type: "image/svg+xml;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${selectedKey.value}-${activePreset.value}.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  exportMenuOpen.value = false;
  showToast("已下载 SVG 文件");
}

function downloadPngFile() {
  if (!compiledSvgSource.value) return;
  const w = Math.max(1, compileMetrics.value.width || 800);
  const h = Math.max(1, compileMetrics.value.height || 500);
  const scale = computeSafePngExportScale(w, h, 2);
  const blob = new Blob([compiledSvgSource.value], {
    type: "image/svg+xml;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle =
        effectiveHostDataTheme.value === "dark" ? "#0b0f19" : "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const dlUrl = URL.createObjectURL(pngBlob);
        const a = document.createElement("a");
        a.href = dlUrl;
        a.download = `${selectedKey.value}-${activePreset.value}-2x.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
        showToast("已导出 2x 高清 PNG");
      }, "image/png");
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    showToast("PNG 导出失败");
  };
  img.src = url;
  exportMenuOpen.value = false;
}

// ==================== Draggable Split Resizer ====================
function startResize(ev: PointerEvent) {
  ev.preventDefault();
  isResizing.value = true;
  const onMove = (moveEv: PointerEvent) => {
    const ws = workspaceRef.value;
    if (!ws) return;
    const rect = ws.getBoundingClientRect();
    const pct = ((moveEv.clientX - rect.left) / rect.width) * 100;
    leftPanePct.value = Math.max(26, Math.min(66, Number(pct.toFixed(1))));
  };
  const onUp = () => {
    isResizing.value = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

function closeAllMenus(ev: MouseEvent) {
  const target = ev.target as HTMLElement | null;
  if (!target?.closest("[data-menu-root]")) {
    exampleMenuOpen.value = false;
    snippetMenuOpen.value = false;
    exportMenuOpen.value = false;
  }
}

watch([activePreset, viewportMode, effectiveHostTheme], () => {
  syncUrlQuery();
  recomputeCompileInspector();
});

onMounted(() => {
  document.addEventListener("click", closeAllMenus);
  const params = new URLSearchParams(window.location.search);
  const paramExample = params.get("example");
  const paramPreset = params.get("preset") as PresetStyle | null;
  const validPreset =
    paramPreset && ["clean", "sketch", "blueprint"].includes(paramPreset)
      ? paramPreset
      : undefined;

  // Support shared custom specs via `#spec=<base64url>`
  const hash = window.location.hash.replace(/^#/, "");
  if (hash.startsWith("spec=")) {
    const decoded = decodeSpecFromBase64Url(hash.slice(5));
    if (decoded) {
      if (paramExample && EXAMPLE_MAP[paramExample]) {
        selectedKey.value = paramExample;
      }
      if (validPreset) activePreset.value = validPreset;
      editorText.value = decoded;
      evaluateEditorSource(decoded);
      showToast("已从分享链接载入自定义 Spec");
      return;
    }
  }

  const initialKey =
    paramExample && EXAMPLE_MAP[paramExample] ? paramExample : "cache_sim_ui";
  loadExampleByKey(initialKey, validPreset);
});

onBeforeUnmount(() => {
  stopStreamSimulation();
  document.removeEventListener("click", closeAllMenus);
  if (toastTimer) clearTimeout(toastTimer);
});
</script>

<template>
  <div class="studio-shell" :class="{ 'is-resizing': isResizing }">
    <!-- ==================== Studio Top Toolbar ==================== -->
    <div class="studio-toolbar">
      <div class="tb-group">
        <!-- Rich Example Picker Popover -->
        <div class="menu-anchor" data-menu-root>
          <button
            type="button"
            class="tb-picker-btn"
            :aria-expanded="exampleMenuOpen"
            @click.stop="
              exampleMenuOpen = !exampleMenuOpen;
              snippetMenuOpen = false;
              exportMenuOpen = false;
            "
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            <span class="tb-picker-name">{{ currentEntry.shortName }}</span>
            <span
              v-if="compileMetrics.steps > 1"
              class="tb-step-pill"
            >
              {{ compileMetrics.steps }} 步
            </span>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <polyline points="4 6 8 10 12 6" />
            </svg>
          </button>

          <div v-if="exampleMenuOpen" class="popover-panel example-popover">
            <div class="popover-search">
              <input
                v-model="exampleQuery"
                type="text"
                class="popover-input"
                placeholder="筛选示例名称或图元标签 (array, blueprint, steps...)"
              />
            </div>

            <div class="popover-scroll">
              <div v-if="filteredInteractiveExamples.length" class="popover-group">
                <div class="popover-group-title">交互式仿真沙盘 (Intelligent UI)</div>
                <button
                  v-for="item in filteredInteractiveExamples"
                  :key="item.key"
                  type="button"
                  class="example-row"
                  :class="{ 'is-selected': item.key === selectedKey }"
                  @click="loadExampleByKey(item.key)"
                >
                  <div class="example-row-top">
                    <span class="example-row-name">{{ item.shortName }}</span>
                    <span class="example-row-badge">交互沙盘</span>
                  </div>
                  <span class="example-row-desc">{{ item.description }}</span>
                  <div class="example-row-tags">
                    <span v-for="t in item.tags" :key="t" class="mini-tag">{{
                      t
                    }}</span>
                  </div>
                </button>
              </div>

              <div v-if="filteredSteppedExamples.length" class="popover-group">
                <div class="popover-group-title">逐步讲解动画</div>
                <button
                  v-for="item in filteredSteppedExamples"
                  :key="item.key"
                  type="button"
                  class="example-row"
                  :class="{ 'is-selected': item.key === selectedKey }"
                  @click="loadExampleByKey(item.key)"
                >
                  <div class="example-row-top">
                    <span class="example-row-name">{{ item.shortName }}</span>
                    <span class="example-row-badge">逐步动画</span>
                  </div>
                  <span class="example-row-desc">{{ item.description }}</span>
                  <div class="example-row-tags">
                    <span v-for="t in item.tags" :key="t" class="mini-tag">{{
                      t
                    }}</span>
                  </div>
                </button>
              </div>

              <div v-if="filteredStaticExamples.length" class="popover-group">
                <div class="popover-group-title">架构与工程图解</div>
                <button
                  v-for="item in filteredStaticExamples"
                  :key="item.key"
                  type="button"
                  class="example-row"
                  :class="{ 'is-selected': item.key === selectedKey }"
                  @click="loadExampleByKey(item.key)"
                >
                  <div class="example-row-top">
                    <span class="example-row-name">{{ item.shortName }}</span>
                    <span
                      v-if="item.defaultPreset === 'blueprint'"
                      class="example-row-badge is-bp"
                    >
                      Blueprint
                    </span>
                  </div>
                  <span class="example-row-desc">{{ item.description }}</span>
                  <div class="example-row-tags">
                    <span v-for="t in item.tags" :key="t" class="mini-tag">{{
                      t
                    }}</span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Preset Switcher -->
        <div class="tb-segmented" role="group" aria-label="渲染风格预设">
          <button
            v-for="p in (['clean', 'sketch', 'blueprint'] as const)"
            :key="p"
            type="button"
            class="tb-seg-btn"
            :class="{ 'is-active': activePreset === p }"
            @click="activePreset = p"
          >
            {{ p === "clean" ? "Clean" : p === "sketch" ? "Sketch" : "Blueprint" }}
          </button>
        </div>

        <!-- Viewport Width Presets -->
        <div class="tb-segmented" role="group" aria-label="画布宽度模拟">
          <button
            type="button"
            class="tb-seg-btn"
            :class="{ 'is-active': viewportMode === 'desktop' }"
            title="桌面宽屏 980px"
            @click="viewportMode = 'desktop'"
          >
            宽屏
          </button>
          <button
            type="button"
            class="tb-seg-btn"
            :class="{ 'is-active': viewportMode === 'article' }"
            title="典型博客正文宽度 720px"
            @click="viewportMode = 'article'"
          >
            正文
          </button>
          <button
            type="button"
            class="tb-seg-btn"
            :class="{ 'is-active': viewportMode === 'mobile' }"
            title="手机窄屏 460px，触发 ResizeObserver 纵排重排"
            @click="viewportMode = 'mobile'"
          >
            移动端
          </button>
        </div>
      </div>

      <div class="tb-group">
        <!-- Simulated Host Blog Themes -->
        <div class="tb-theme-pills" role="group" aria-label="宿主博客主题模拟">
          <button
            v-for="th in HOST_THEMES"
            :key="th.id"
            type="button"
            class="tb-theme-chip"
            :class="{ 'is-active': hostTheme === th.id }"
            :title="`模拟宿主博客主题：${th.label}`"
            @click="hostTheme = th.id"
          >
            <span class="theme-dot" :style="{ background: th.dot }" />
            <span>{{ th.label }}</span>
          </button>
        </div>

        <button
          type="button"
          class="tb-action-btn"
          title="复制包含当前编辑内容的分享链接"
          @click="copyShareLink"
        >
          分享
        </button>

        <!-- Export & Prompt Menu -->
        <div class="menu-anchor" data-menu-root>
          <button
            type="button"
            class="tb-action-btn is-primary"
            :aria-expanded="exportMenuOpen"
            @click.stop="
              exportMenuOpen = !exportMenuOpen;
              exampleMenuOpen = false;
              snippetMenuOpen = false;
            "
          >
            导出 / Prompt
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">
              <polyline points="4 6 8 10 12 6" />
            </svg>
          </button>

          <div v-if="exportMenuOpen" class="popover-panel export-popover">
            <button type="button" class="menu-item" @click="downloadPngFile">
              <span>下载高清 2x PNG</span>
              <span class="menu-sub">位图</span>
            </button>
            <button type="button" class="menu-item" @click="downloadSvgFile">
              <span>下载 SVG 文件</span>
              <span class="menu-sub">{{ svgByteLabel }}</span>
            </button>
            <button
              type="button"
              class="menu-item"
              @click="copyTextAction(compiledSvgSource, '已复制 SVG 源码')"
            >
              <span>复制 SVG 源码</span>
              <span class="menu-sub">XML</span>
            </button>
            <button
              type="button"
              class="menu-item"
              @click="copyTextAction(embedCode, '已复制页面嵌入代码')"
            >
              <span>复制 HTML 嵌入片段</span>
              <span class="menu-sub">Web Component</span>
            </button>
            <div class="menu-divider" />
            <button
              type="button"
              class="menu-item"
              @click="
                copyTextAction(
                  AI_ILLUSTRATION_SYSTEM_PROMPT,
                  '已复制 AI System Prompt'
                )
              "
            >
              <span>复制 AI System Prompt</span>
              <span class="menu-sub">LLM</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- ==================== Split Workspace ==================== -->
    <div ref="workspaceRef" class="studio-workspace">
      <!-- Left Pane: CodeMirror 6 + Shiki Embed / SVG Tabs + Diagnostics -->
      <section
        class="pane-left"
        :style="{ flexBasis: `${leftPanePct}%` }"
      >
        <div class="pane-tabs">
          <div class="tab-strip" role="tablist">
            <button
              type="button"
              role="tab"
              class="pane-tab"
              :aria-selected="leftTab === 'spec'"
              @click="leftTab = 'spec'"
            >
              Spec 源码
            </button>
            <button
              type="button"
              role="tab"
              class="pane-tab"
              :aria-selected="leftTab === 'embed'"
              @click="leftTab = 'embed'"
            >
              嵌入代码
            </button>
            <button
              type="button"
              role="tab"
              class="pane-tab"
              :aria-selected="leftTab === 'svg'"
              @click="leftTab = 'svg'"
            >
              SVG 输出
            </button>
          </div>

          <div v-if="leftTab === 'spec'" class="pane-actions">
            <div class="lang-switch" role="group" aria-label="源码格式">
              <button
                type="button"
                class="lang-btn"
                :class="{ 'is-active': editorLang === 'millus' }"
                title="流式高密度 Millus DSL (推荐)"
                @click="switchSourceFormat('millus')"
              >
                DSL
              </button>
              <button
                type="button"
                class="lang-btn"
                :class="{ 'is-active': editorLang === 'yaml' }"
                @click="switchSourceFormat('yaml')"
              >
                YAML
              </button>
              <button
                type="button"
                class="lang-btn"
                :class="{ 'is-active': editorLang === 'json' }"
                title="底层 AST IR (向后兼容)"
                @click="switchSourceFormat('json')"
              >
                IR
              </button>
            </div>

            <button
              type="button"
              class="mini-tool-btn"
              :class="{ 'is-active': isSimulatingStream }"
              title="模拟大模型逐行流式生成与增量 Magic Move 生长"
              @click="simulateLiveStream"
            >
              {{ isSimulatingStream ? "⏹ 停止流" : "⚡ 流式预览" }}
            </button>

            <div class="menu-anchor" data-menu-root>
              <button
                type="button"
                class="mini-tool-btn"
                @click.stop="
                  snippetMenuOpen = !snippetMenuOpen;
                  exampleMenuOpen = false;
                  exportMenuOpen = false;
                "
              >
                + 片段
              </button>
              <div v-if="snippetMenuOpen" class="popover-panel snippet-popover">
                <div class="popover-group-title">在光标处插入图元 / 步骤模板</div>
                <button
                  v-for="sn in EDITOR_SNIPPETS"
                  :key="sn.id"
                  type="button"
                  class="snippet-row"
                  @click="insertSnippet(sn.id)"
                >
                  <span class="snippet-row-title">{{ sn.label }}</span>
                  <span class="snippet-row-desc">{{ sn.description }}</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              class="mini-tool-btn"
              title="格式化当前 Spec"
              @click="formatEditorSource"
            >
              格式化
            </button>
            <button
              type="button"
              class="mini-tool-btn"
              title="重置回初始示例"
              @click="loadExampleByKey(selectedKey, activePreset)"
            >
              重置
            </button>
          </div>

          <div v-else-if="leftTab === 'embed'" class="pane-actions">
            <div class="lang-switch">
              <button
                type="button"
                class="lang-btn"
                :class="{ 'is-active': embedKind === 'html' }"
                @click="embedKind = 'html'"
              >
                HTML
              </button>
              <button
                type="button"
                class="lang-btn"
                :class="{ 'is-active': embedKind === 'markdown' }"
                @click="embedKind = 'markdown'"
              >
                MDX Fence
              </button>
            </div>
          </div>

          <div v-else class="pane-actions">
            <span class="svg-size-pill">{{ svgByteLabel }}</span>
          </div>
        </div>

        <!-- Left Pane Content -->
        <div class="pane-body">
          <SpecCodeEditor
            v-if="leftTab === 'spec'"
            ref="editorRef"
            :model-value="editorText"
            :language="editorLang"
            @update:model-value="handleEditorChange"
            @cursor="cursorPos = $event"
          />

          <div v-else-if="leftTab === 'embed'" class="code-viewer-fill">
            <HighlightedCode
              :code="embedCode"
              :lang="embedKind === 'html' ? 'html' : 'markdown'"
              :filename="embedKind === 'html' ? 'index.html' : 'article.mdx'"
              :badge="embedKind === 'html' ? 'Web Component' : 'Remark Plugin'"
              :borderless="true"
              max-height="100%"
            />
          </div>

          <div v-else class="code-viewer-fill">
            <HighlightedCode
              :code="compiledSvgSource || '<!-- 等待有效 Spec 编译 -->'"
              lang="xml"
              :filename="`${selectedKey}.svg`"
              :badge="svgByteLabel"
              :borderless="true"
              max-height="100%"
            />
          </div>
        </div>

        <!-- Diagnostics Drawer -->
        <div
          v-if="
            diagnosticsOpen &&
            (parseError ||
              validationErrors.length > 0 ||
              validationWarnings.length > 0)
          "
          class="diag-drawer"
        >
          <div class="diag-head">
            <span>语义校验与语法诊断</span>
            <button
              type="button"
              class="mini-tool-btn"
              @click="diagnosticsOpen = false"
            >
              收起
            </button>
          </div>
          <div class="diag-list">
            <div v-if="parseError" class="diag-row is-error">
              <span class="diag-tag">PARSE</span>
              <span>{{ parseError }}</span>
            </div>
            <div
              v-for="(err, i) in validationErrors"
              :key="`e-${i}`"
              class="diag-row is-error"
            >
              <span class="diag-tag">ERROR</span>
              <span>{{ err }}</span>
            </div>
            <div
              v-for="(warn, i) in validationWarnings"
              :key="`w-${i}`"
              class="diag-row is-warn"
            >
              <span class="diag-tag">WARN</span>
              <span>{{ warn }}</span>
            </div>
          </div>
        </div>

        <!-- IDE Status Bar -->
        <div class="status-bar">
          <button
            type="button"
            class="status-pill"
            :data-state="compileStatusKind"
            @click="
              diagnosticsOpen =
                !diagnosticsOpen &&
                Boolean(
                  parseError ||
                    validationErrors.length ||
                    validationWarnings.length
                )
            "
          >
            <span class="status-dot" />
            <span>{{ compileStatusLabel }}</span>
          </button>

          <div class="telemetry-row">
            <span>{{ compileMetrics.nodes }} 节点</span>
            <span>{{ compileMetrics.edges }} 连线</span>
            <span v-if="compileMetrics.width > 0"
              >{{ compileMetrics.width }}×{{ compileMetrics.height }}</span
            >
            <span>{{ compileMetrics.ms }} ms</span>
            <span v-if="leftTab === 'spec'" class="cursor-pos">
              Ln {{ cursorPos.line }}, Col {{ cursorPos.col }}
            </span>
          </div>
        </div>
      </section>

      <!-- Draggable Split Divider -->
      <div
        class="split-handle"
        role="separator"
        aria-orientation="vertical"
        title="拖动调整左右分栏宽度（双击重置）"
        @pointerdown="startResize"
        @dblclick="leftPanePct = 43"
      >
        <span class="split-grip" />
      </div>

      <!-- Right Pane: Live Canvas Stage + Step Timeline Inspector -->
      <section class="pane-right" :data-sim-theme="effectiveHostTheme">
        <!-- Stage Sub-Bar -->
        <div class="stage-topbar">
          <div class="stage-meta">
            <span class="stage-viewport-tag">{{ viewportWidthLabel }}</span>
            <button
              type="button"
              class="stage-toggle-btn"
              :class="{ 'is-active': showBlogChrome }"
              @click="showBlogChrome = !showBlogChrome"
            >
              {{ showBlogChrome ? "博客上下文" : "纯净画布" }}
            </button>
          </div>

          <div class="stage-zoom">
            <button
              type="button"
              class="zoom-btn"
              title="缩小"
              @click="stageZoom = Math.max(50, stageZoom - 10)"
            >
              -
            </button>
            <button
              type="button"
              class="zoom-readout"
              title="点击恢复 100%"
              @click="stageZoom = 100"
            >
              {{ stageZoom }}%
            </button>
            <button
              type="button"
              class="zoom-btn"
              title="放大"
              @click="stageZoom = Math.min(180, stageZoom + 10)"
            >
              +
            </button>
          </div>
        </div>

        <!-- Scrollable Canvas Area -->
        <div class="stage-canvas-scroll">
          <div
            class="stage-zoom-wrap"
            :style="{
              transform: stageZoom !== 100 ? `scale(${stageZoom / 100})` : undefined,
            }"
          >
            <article
              class="sim-article"
              :class="{
                'is-article': viewportMode === 'article',
                'is-mobile': viewportMode === 'mobile',
                'is-pure': !showBlogChrome,
              }"
              :data-sim-theme="effectiveHostTheme"
            >
              <header v-if="showBlogChrome" class="sim-article-head">
                <h1 class="sim-title">{{ currentEntry.shortName }}</h1>
                <p class="sim-desc">{{ currentEntry.description }}</p>
              </header>

              <MillusDemo
                ref="demoRef"
                :key="`${selectedKey}-${effectiveHostTheme}`"
                :spec="activeSpec"
                :preset="activePreset"
                :data-theme="effectiveHostDataTheme"
                responsive="reflow"
                @stepchange="handleStepChange"
              />
            </article>
          </div>
        </div>

        <!-- Remotion-Style Step Timeline & Patch Inspector Drawer -->
        <div v-if="stepsMetaList.length > 1" class="step-inspector">
          <div class="inspector-head">
            <div class="inspector-head-left">
              <span class="inspector-title">步骤时间线与补丁检查器</span>
              <span v-if="activeStepMeta" class="inspector-meta-pill">
                {{ activeStepMeta.transition }} · {{ activeStepMeta.timing.durationMs }}ms
              </span>
            </div>
            <button
              type="button"
              class="mini-tool-btn"
              @click="timelineOpen = !timelineOpen"
            >
              {{ timelineOpen ? "折叠" : "展开" }}
            </button>
          </div>

          <div v-if="timelineOpen" class="inspector-body">
            <div class="step-strip">
              <button
                v-for="(st, idx) in stepsMetaList"
                :key="st.id"
                type="button"
                class="step-card"
                :class="{ 'is-active': idx === activeStepIdx }"
                @click="jumpToStep(idx)"
              >
                <div class="step-card-top">
                  <span class="step-num">{{ idx + 1 }}</span>
                  <span v-if="st.chapter" class="step-chap">{{
                    st.chapter
                  }}</span>
                </div>
                <span class="step-cap">{{ st.caption || st.id }}</span>
              </button>
            </div>

            <div v-if="activeStepMeta" class="patch-summary">
              <span class="patch-label">当前步状态</span>
              <span
                v-for="f in activeStepMeta.focus"
                :key="`f-${f}`"
                class="patch-chip is-focus"
              >
                focus: {{ f }}
              </span>
              <span
                v-for="h in activeStepMeta.highlight"
                :key="`h-${h}`"
                class="patch-chip is-highlight"
              >
                highlight: {{ h }}
              </span>
              <span
                v-for="uk in Object.keys(activeStepRawPatch?.update || {})"
                :key="`u-${uk}`"
                class="patch-chip is-update"
              >
                update: {{ uk }}
              </span>
              <span
                v-for="(eff, ei) in activeStepMeta.effects"
                :key="`ef-${ei}`"
                class="patch-chip is-effect"
              >
                {{
                  "travel" in eff
                    ? `travel: ${eff.travel}`
                    : "pulse" in eff
                    ? `pulse: ${eff.pulse}`
                    : `draw: ${eff.draw}`
                }}
              </span>
              <span
                v-if="
                  activeStepMeta.focus.length === 0 &&
                  activeStepMeta.highlight.length === 0 &&
                  Object.keys(activeStepRawPatch?.update || {}).length === 0 &&
                  activeStepMeta.effects.length === 0
                "
                class="patch-empty"
              >
                仅结构入场 / 离场重排
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Subtle Floating Toast -->
    <Transition name="toast-fade">
      <div v-if="toastText" class="studio-toast" role="status">
        {{ toastText }}
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.studio-shell {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - var(--vp-nav-height, 64px));
  min-height: 600px;
  background: var(--millus-page-bg);
  color: var(--millus-ink);
  overflow: hidden;
}

.studio-shell.is-resizing {
  user-select: none;
  cursor: col-resize;
}

/* ==================== Studio Top Toolbar ==================== */
.studio-toolbar {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding: 8px 16px;
  background: var(--millus-surface);
  border-bottom: 1px solid var(--millus-border);
  z-index: 25;
}

.tb-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.menu-anchor {
  position: relative;
}

.tb-picker-btn {
  appearance: none;
  height: 32px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid var(--millus-border-strong);
  background: var(--millus-page-bg);
  color: var(--millus-ink);
  font-size: 12.5px;
  font-weight: 650;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
  transition: border-color 0.15s ease;
}

.tb-picker-btn:hover {
  border-color: var(--millus-accent);
}

.tb-picker-name {
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tb-step-pill {
  font-size: 10.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--millus-accent-soft);
  color: var(--millus-accent);
}

.tb-segmented {
  display: inline-flex;
  padding: 2px;
  border-radius: 7px;
  background: var(--millus-surface-subtle);
  border: 1px solid var(--millus-border);
}

.tb-seg-btn {
  appearance: none;
  border: none;
  height: 26px;
  padding: 0 9px;
  border-radius: 5px;
  background: transparent;
  color: var(--millus-ink-secondary);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.tb-seg-btn:hover {
  color: var(--millus-ink);
}

.tb-seg-btn.is-active {
  background: var(--millus-surface);
  color: var(--millus-accent);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.tb-theme-pills {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  border-radius: 7px;
  background: var(--millus-surface-subtle);
  border: 1px solid var(--millus-border);
}

.tb-theme-chip {
  appearance: none;
  border: none;
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  background: transparent;
  color: var(--millus-ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
}

.tb-theme-chip.is-active {
  background: var(--millus-surface);
  color: var(--millus-ink);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.theme-dot {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.55);
  flex-shrink: 0;
}

.tb-action-btn {
  appearance: none;
  height: 32px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid var(--millus-border-strong);
  background: var(--millus-surface);
  color: var(--millus-ink);
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.tb-action-btn:hover {
  border-color: var(--millus-accent);
  color: var(--millus-accent);
}

.tb-action-btn.is-primary {
  background: var(--millus-accent);
  border-color: transparent;
  color: #ffffff;
}

.tb-action-btn.is-primary:hover {
  background: var(--millus-accent-hover);
  color: #ffffff;
}

/* ==================== Popover Menus ==================== */
.popover-panel {
  position: absolute;
  top: calc(100% + 6px);
  z-index: 60;
  background: var(--millus-surface);
  border: 1px solid var(--millus-border-strong);
  border-radius: 10px;
  box-shadow: var(--millus-shadow-md);
  overflow: hidden;
}

.example-popover {
  left: 0;
  width: 360px;
  max-width: 90vw;
}

.popover-search {
  padding: 10px;
  border-bottom: 1px solid var(--millus-border);
}

.popover-input {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--millus-border);
  background: var(--millus-page-bg);
  color: var(--millus-ink);
  font-size: 12.5px;
  outline: none;
}

.popover-input:focus {
  border-color: var(--millus-accent);
}

.popover-scroll {
  max-height: 400px;
  overflow-y: auto;
  padding: 8px;
}

.popover-group + .popover-group {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--millus-border);
}

.popover-group-title {
  padding: 4px 8px 6px;
  font-size: 11px;
  font-weight: 700;
  color: var(--millus-ink-muted);
}

.example-row {
  appearance: none;
  width: 100%;
  text-align: left;
  border: 1px solid transparent;
  background: transparent;
  padding: 8px 10px;
  border-radius: 7px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  cursor: pointer;
}

.example-row:hover {
  background: var(--millus-page-bg);
}

.example-row.is-selected {
  background: var(--millus-accent-soft);
  border-color: var(--millus-accent);
}

.example-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.example-row-name {
  font-size: 13px;
  font-weight: 700;
  color: var(--millus-ink);
}

.example-row-badge {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--millus-accent-soft);
  color: var(--millus-accent);
}

.example-row-badge.is-bp {
  background: rgba(14, 165, 233, 0.14);
  color: #0284c7;
}

.example-row-desc {
  font-size: 12px;
  color: var(--millus-ink-muted);
}

.example-row-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}

.mini-tag {
  font-size: 10.5px;
  font-family: var(--vp-font-family-mono);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--millus-surface-subtle);
  color: var(--millus-ink-secondary);
}

.export-popover {
  right: 0;
  width: 230px;
  padding: 6px;
}

.menu-item {
  appearance: none;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--millus-ink);
  font-size: 12.5px;
  font-weight: 500;
  padding: 8px 10px;
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
}

.menu-item:hover {
  background: var(--millus-accent-soft);
  color: var(--millus-accent);
}

.menu-sub {
  font-size: 11px;
  font-family: var(--vp-font-family-mono);
  color: var(--millus-ink-muted);
}

.menu-divider {
  height: 1px;
  background: var(--millus-border);
  margin: 5px 6px;
}

.snippet-popover {
  right: 0;
  width: 265px;
  padding: 6px;
}

.snippet-row {
  appearance: none;
  width: 100%;
  text-align: left;
  border: none;
  background: transparent;
  padding: 7px 9px;
  border-radius: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: pointer;
}

.snippet-row:hover {
  background: var(--millus-accent-soft);
}

.snippet-row-title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--millus-ink);
}

.snippet-row-desc {
  font-size: 11.5px;
  color: var(--millus-ink-muted);
}

/* ==================== Split Workspace ==================== */
.studio-workspace {
  flex: 1;
  display: flex;
  min-height: 0;
  overflow: hidden;
}

.pane-left {
  display: flex;
  flex-direction: column;
  min-width: 280px;
  min-height: 0;
  background: var(--millus-surface);
  overflow: hidden;
}

.pane-tabs {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px;
  height: 38px;
  border-bottom: 1px solid var(--millus-border);
  background: var(--millus-surface-subtle);
}

.tab-strip {
  display: inline-flex;
  align-items: center;
  height: 100%;
  gap: 2px;
}

.pane-tab {
  appearance: none;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--millus-ink-muted);
  font-size: 12px;
  font-weight: 650;
  height: 100%;
  padding: 0 10px;
  cursor: pointer;
  white-space: nowrap;
}

.pane-tab:hover {
  color: var(--millus-ink);
}

.pane-tab[aria-selected="true"] {
  color: var(--millus-accent);
  border-bottom-color: var(--millus-accent);
}

.pane-actions {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.lang-switch {
  display: inline-flex;
  border-radius: 5px;
  border: 1px solid var(--millus-border);
  overflow: hidden;
  background: var(--millus-page-bg);
}

.lang-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--millus-ink-muted);
  font-size: 10.5px;
  font-weight: 700;
  font-family: var(--vp-font-family-mono);
  padding: 2px 7px;
  cursor: pointer;
}

.lang-btn.is-active {
  background: var(--millus-accent);
  color: #ffffff;
}

.mini-tool-btn {
  appearance: none;
  border: 1px solid var(--millus-border);
  background: var(--millus-surface);
  color: var(--millus-ink-secondary);
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
}

.mini-tool-btn:hover {
  border-color: var(--millus-accent);
  color: var(--millus-accent);
}

.svg-size-pill {
  font-size: 11px;
  font-family: var(--vp-font-family-mono);
  color: var(--millus-ink-muted);
}

.pane-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.code-viewer-fill {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.code-viewer-fill :deep(.hl-code-box) {
  height: 100%;
}

/* ==================== Diagnostics & Status Bar ==================== */
.diag-drawer {
  flex-shrink: 0;
  max-height: 150px;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--millus-border);
  background: var(--millus-page-bg);
}

.diag-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 12px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--millus-ink-secondary);
  border-bottom: 1px solid var(--millus-border);
}

.diag-list {
  overflow-y: auto;
  padding: 6px 12px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.diag-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
  font-family: var(--vp-font-family-mono);
  line-height: 1.45;
}

.diag-row.is-error {
  color: #dc2626;
}

.diag-row.is-warn {
  color: #d97706;
}

.diag-tag {
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 4px;
  background: currentColor;
  color: #ffffff;
}

.diag-row.is-error .diag-tag {
  background: rgba(220, 38, 38, 0.14);
  color: #dc2626;
}

.diag-row.is-warn .diag-tag {
  background: rgba(217, 119, 6, 0.16);
  color: #b45309;
}

.status-bar {
  flex-shrink: 0;
  height: 30px;
  padding: 0 12px;
  border-top: 1px solid var(--millus-border);
  background: var(--millus-surface-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 11.5px;
  font-family: var(--vp-font-family-mono);
  color: var(--millus-ink-muted);
}

.status-pill {
  appearance: none;
  border: none;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
}

.status-pill[data-state="ok"] {
  color: #059669;
}
.status-pill[data-state="ok"] .status-dot {
  background: #10b981;
}

.status-pill[data-state="warn"] {
  color: #d97706;
}
.status-pill[data-state="warn"] .status-dot {
  background: #f59e0b;
}

.status-pill[data-state="error"] {
  color: #dc2626;
}
.status-pill[data-state="error"] .status-dot {
  background: #ef4444;
}

.telemetry-row {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  white-space: nowrap;
  overflow: hidden;
}

.cursor-pos {
  color: var(--millus-ink-secondary);
}

/* ==================== Draggable Split Handle ==================== */
.split-handle {
  flex: 0 0 6px;
  background: var(--millus-border);
  cursor: col-resize;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s ease;
}

.split-handle:hover,
.studio-shell.is-resizing .split-handle {
  background: var(--millus-accent);
}

.split-grip {
  width: 2px;
  height: 28px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.55);
}

/* ==================== Right Canvas Stage ==================== */
.pane-right {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background-color: var(--sim-page-bg, var(--millus-page-bg));
  background-image: radial-gradient(var(--millus-grid-dot) 1px, transparent 1px);
  background-size: 20px 20px;
  overflow: hidden;
}

.pane-right[data-sim-theme="light"],
.sim-article[data-sim-theme="light"] {
  --sim-page-bg: #f1f5f9;
  --blog-bg: #ffffff;
  --blog-card-bg: #f8fafc;
  --blog-fg: #0f172a;
  --blog-fg-muted: #64748b;
  --blog-border: #cbd5e1;
  --blog-primary: #1d6ff2;
  --blog-secondary: #7c3aed;
  --blog-accent: #0891b2;
  --blog-success: #059669;
  --blog-warning: #d97706;
  --blog-danger: #dc2626;
}

.pane-right[data-sim-theme="dark"],
.sim-article[data-sim-theme="dark"] {
  --sim-page-bg: #070b14;
  --blog-bg: #0f172a;
  --blog-card-bg: #152038;
  --blog-fg: #f1f5f9;
  --blog-fg-muted: #94a3b8;
  --blog-border: #26354f;
  --blog-primary: #60a5fa;
  --blog-secondary: #a78bfa;
  --blog-accent: #22d3ee;
  --blog-success: #34d399;
  --blog-warning: #fbbf24;
  --blog-danger: #f87171;
}

.pane-right[data-sim-theme="cyberpunk"],
.sim-article[data-sim-theme="cyberpunk"] {
  --sim-page-bg: #05020a;
  --blog-bg: #090414;
  --blog-card-bg: #150a2a;
  --blog-fg: #fdf4ff;
  --blog-fg-muted: #c084fc;
  --blog-border: #4c1d95;
  --blog-primary: #f43f5e;
  --blog-secondary: #d946ef;
  --blog-accent: #00f5d4;
  --blog-success: #00f5d4;
  --blog-warning: #facc15;
  --blog-danger: #fb7185;
}

.pane-right[data-sim-theme="warm"],
.sim-article[data-sim-theme="warm"] {
  --sim-page-bg: #f3ede0;
  --blog-bg: #fdfaf3;
  --blog-card-bg: #f5efe2;
  --blog-fg: #292524;
  --blog-fg-muted: #78716c;
  --blog-border: #d6cfc2;
  --blog-primary: #c2410c;
  --blog-secondary: #7e22ce;
  --blog-accent: #0f766e;
  --blog-success: #15803d;
  --blog-warning: #b45309;
  --blog-danger: #b91c1c;
}

.stage-topbar {
  flex-shrink: 0;
  height: 38px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  background: color-mix(in srgb, var(--millus-surface) 88%, transparent);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--millus-border);
}

.stage-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.stage-viewport-tag {
  font-size: 11.5px;
  font-family: var(--vp-font-family-mono);
  color: var(--millus-ink-muted);
}

.stage-toggle-btn {
  appearance: none;
  border: 1px solid var(--millus-border);
  background: var(--millus-page-bg);
  color: var(--millus-ink-secondary);
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 5px;
  cursor: pointer;
}

.stage-toggle-btn.is-active {
  border-color: var(--millus-accent);
  color: var(--millus-accent);
  background: var(--millus-accent-soft);
}

.stage-zoom {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--millus-border);
  border-radius: 6px;
  background: var(--millus-surface);
  overflow: hidden;
}

.zoom-btn,
.zoom-readout {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--millus-ink-secondary);
  height: 24px;
  font-size: 11.5px;
  font-family: var(--vp-font-family-mono);
  font-weight: 600;
  cursor: pointer;
}

.zoom-btn {
  width: 24px;
}

.zoom-readout {
  padding: 0 7px;
  border-left: 1px solid var(--millus-border);
  border-right: 1px solid var(--millus-border);
}

.zoom-btn:hover,
.zoom-readout:hover {
  color: var(--millus-accent);
  background: var(--millus-accent-soft);
}

.stage-canvas-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 22px 24px;
  display: flex;
  justify-content: center;
  align-items: flex-start;
}

.stage-zoom-wrap {
  width: 100%;
  display: flex;
  justify-content: center;
  transform-origin: top center;
  transition: transform 0.14s ease;
}

.sim-article {
  width: 100%;
  max-width: 980px;
  background: var(--blog-bg);
  color: var(--blog-fg);
  border: 1px solid var(--blog-border);
  border-radius: 12px;
  padding: 22px 26px;
  box-shadow: var(--millus-shadow-sm);
  transition: max-width 0.28s cubic-bezier(0.16, 1, 0.3, 1),
    background-color 0.2s ease, color 0.2s ease;
}

.sim-article.is-article {
  max-width: 720px;
}

.sim-article.is-mobile {
  max-width: 460px;
}

.sim-article.is-pure {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
  padding: 4px;
}

.sim-article-head {
  margin-bottom: 14px;
}

.sim-title {
  margin: 0 0 4px;
  font-size: 18px;
  font-weight: 750;
  letter-spacing: -0.02em;
  color: var(--blog-fg);
}

.sim-desc {
  margin: 0;
  font-size: 13px;
  color: var(--blog-fg-muted);
}

.sim-article :deep(ai-illustration) {
  margin: 0;
}

/* ==================== Step Storyboard Inspector ==================== */
.step-inspector {
  flex-shrink: 0;
  background: var(--millus-surface);
  border-top: 1px solid var(--millus-border);
}

.inspector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  background: var(--millus-surface-subtle);
  border-bottom: 1px solid var(--millus-border);
}

.inspector-head-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.inspector-title {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--millus-ink-secondary);
}

.inspector-meta-pill {
  font-size: 10.5px;
  font-family: var(--vp-font-family-mono);
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--millus-accent-soft);
  color: var(--millus-accent);
  font-weight: 600;
}

.inspector-body {
  padding: 10px 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.step-strip {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.step-card {
  appearance: none;
  flex: 0 0 164px;
  text-align: left;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid var(--millus-border);
  background: var(--millus-page-bg);
  color: var(--millus-ink);
  display: flex;
  flex-direction: column;
  gap: 4px;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.step-card:hover {
  border-color: var(--millus-accent);
}

.step-card.is-active {
  border-color: var(--millus-accent);
  background: var(--millus-accent-soft);
}

.step-card-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.step-num {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--millus-surface-subtle);
  color: var(--millus-ink-secondary);
  font-size: 10.5px;
  font-weight: 700;
  font-family: var(--vp-font-family-mono);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.step-card.is-active .step-num {
  background: var(--millus-accent);
  color: #ffffff;
}

.step-chap {
  font-size: 10.5px;
  font-weight: 650;
  color: var(--millus-ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.step-cap {
  font-size: 11.5px;
  color: var(--millus-ink-secondary);
  line-height: 1.38;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.patch-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11px;
}

.patch-label {
  font-weight: 700;
  color: var(--millus-ink-muted);
}

.patch-chip {
  font-family: var(--vp-font-family-mono);
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 5px;
  border: 1px solid var(--millus-border);
  background: var(--millus-surface-subtle);
  color: var(--millus-ink-secondary);
}

.patch-chip.is-focus {
  border-color: rgba(29, 111, 242, 0.35);
  background: rgba(29, 111, 242, 0.1);
  color: var(--millus-accent);
}

.patch-chip.is-highlight {
  border-color: rgba(217, 119, 6, 0.35);
  background: rgba(217, 119, 6, 0.12);
  color: #d97706;
}

.patch-chip.is-update {
  border-color: rgba(5, 150, 105, 0.35);
  background: rgba(5, 150, 105, 0.11);
  color: #059669;
}

.patch-chip.is-effect {
  border-color: rgba(124, 58, 237, 0.35);
  background: rgba(124, 58, 237, 0.1);
  color: #7c3aed;
}

.patch-empty {
  color: var(--millus-ink-muted);
}

/* ==================== Toast ==================== */
.studio-toast {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 90;
  padding: 9px 15px;
  border-radius: 8px;
  background: #0f172a;
  color: #f8fafc;
  font-size: 13px;
  font-weight: 600;
  box-shadow: var(--millus-shadow-md);
  border: 1px solid rgba(255, 255, 255, 0.14);
}

.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.toast-fade-enter-from,
.toast-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

/* ==================== Mobile Collapse ==================== */
@media (max-width: 960px) {
  .studio-shell {
    height: auto;
    overflow: visible;
  }

  .studio-workspace {
    flex-direction: column;
    overflow: visible;
  }

  .pane-left {
    flex-basis: auto !important;
    min-width: 0;
    height: 380px;
    border-bottom: 1px solid var(--millus-border);
  }

  .split-handle {
    display: none;
  }

  .tb-theme-pills {
    display: none;
  }

  .stage-canvas-scroll {
    padding: 16px;
  }
}
</style>
