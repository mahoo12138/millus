<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useData } from "vitepress";
import {
  highlightCodeToHtml,
  type SupportedHighlightLang,
} from "../utils/highlighter";

const props = withDefaults(
  defineProps<{
    code: string;
    lang?: SupportedHighlightLang;
    filename?: string;
    badge?: string;
    copyable?: boolean;
    lineNumbers?: boolean;
    maxHeight?: string;
    themeOverride?: "light" | "dark";
    borderless?: boolean;
  }>(),
  {
    lang: "json",
    copyable: true,
    lineNumbers: true,
    maxHeight: "520px",
    borderless: false,
  }
);

const { isDark } = useData();
const highlightedHtml = ref<string>("");
const copied = ref<boolean>(false);

const effectiveTheme = computed<"light" | "dark">(() => {
  if (props.themeOverride) return props.themeOverride;
  return isDark.value ? "dark" : "light";
});

let renderSeq = 0;

async function runHighlight() {
  const seq = ++renderSeq;
  try {
    const html = await highlightCodeToHtml(
      props.code,
      props.lang,
      effectiveTheme.value
    );
    if (seq === renderSeq) {
      highlightedHtml.value = html;
    }
  } catch {
    if (seq === renderSeq) {
      highlightedHtml.value = "";
    }
  }
}

async function handleCopy() {
  try {
    await navigator.clipboard.writeText(props.code);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 1500);
  } catch {
    // ignore clipboard restrictions
  }
}

onMounted(() => {
  runHighlight();
});

watch(
  () => [props.code, props.lang, effectiveTheme.value],
  () => {
    runHighlight();
  }
);
</script>

<template>
  <div
    class="hl-code-box"
    :class="{
      'is-dark': effectiveTheme === 'dark',
      'is-borderless': borderless,
      'has-line-numbers': lineNumbers,
    }"
  >
    <div v-if="filename || badge || copyable" class="hl-header">
      <div class="hl-meta">
        <span v-if="filename" class="hl-filename">{{ filename }}</span>
        <span v-if="badge" class="hl-badge">{{ badge }}</span>
      </div>
      <button
        v-if="copyable"
        class="hl-copy-btn"
        type="button"
        @click="handleCopy"
      >
        {{ copied ? "已复制" : "复制" }}
      </button>
    </div>

    <div class="hl-scroll" :style="{ maxHeight }">
      <div
        v-if="highlightedHtml"
        class="hl-shiki-wrap"
        v-html="highlightedHtml"
      />
      <pre v-else class="hl-fallback"><code>{{ code }}</code></pre>
    </div>
  </div>
</template>

<style scoped>
.hl-code-box {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--millus-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--millus-hl-bg, #ffffff);
  color: var(--millus-hl-fg, #24292f);
  min-width: 0;
}

.hl-code-box.is-dark {
  background: #161b22;
  color: #adbac7;
  border-color: var(--millus-border);
}

.hl-code-box.is-borderless {
  border: none;
  border-radius: 0;
}

.hl-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--millus-border);
  background: var(--millus-hl-header-bg, var(--millus-surface-subtle));
  font-size: 12px;
  font-family: var(--vp-font-family-mono);
}

.hl-code-box.is-dark .hl-header {
  background: #1c2331;
  border-bottom-color: rgba(148, 163, 184, 0.16);
}

.hl-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.hl-filename {
  font-weight: 600;
  color: var(--millus-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hl-code-box.is-dark .hl-filename {
  color: #e2e8f0;
}

.hl-badge {
  font-size: 11px;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--millus-accent-soft);
  color: var(--millus-accent);
  font-weight: 600;
}

.hl-copy-btn {
  appearance: none;
  border: 1px solid var(--millus-border-strong);
  background: var(--millus-surface);
  color: var(--millus-ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
  font-family: var(--vp-font-family-base);
  padding: 3px 10px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, color 0.15s ease;
}

.hl-copy-btn:hover {
  border-color: var(--millus-accent);
  color: var(--millus-accent);
}

.hl-code-box.is-dark .hl-copy-btn {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(148, 163, 184, 0.28);
  color: #cbd5e1;
}

.hl-code-box.is-dark .hl-copy-btn:hover {
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}

.hl-scroll {
  overflow: auto;
  flex: 1;
}

.hl-fallback,
.hl-shiki-wrap :deep(pre.shiki) {
  margin: 0;
  padding: 14px 16px;
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  line-height: 1.65;
  background: transparent !important;
  overflow: visible;
}

.hl-shiki-wrap :deep(code) {
  display: block;
  counter-reset: shiki-line;
  min-width: max-content;
}

.has-line-numbers .hl-shiki-wrap :deep(.line) {
  display: inline-block;
  width: 100%;
}

.has-line-numbers .hl-shiki-wrap :deep(.line::before) {
  counter-increment: shiki-line;
  content: counter(shiki-line);
  display: inline-block;
  width: 2.2em;
  margin-right: 14px;
  text-align: right;
  color: var(--millus-ink-muted);
  opacity: 0.55;
  user-select: none;
}
</style>
