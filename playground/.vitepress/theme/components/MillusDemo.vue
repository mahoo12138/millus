<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { IllustrationSpec, PresetStyle, StepSceneMeta } from "@millus";
import { EXAMPLE_MAP } from "../data/examples";

export interface StepChangeDetail {
  index: number;
  total: number;
  previousIndex: number;
  step?: StepSceneMeta;
}

type AiIllHost = HTMLElement & {
  spec?: unknown;
  goto?: (idx: number) => void;
  next?: () => void;
  prev?: () => void;
  play?: () => void;
  pause?: () => void;
  beginStream?: () => void;
  appendStreamChunk?: (chunk: string) => void;
  endStream?: () => void;
  resetState?: () => void;
  currentStep?: number;
  stepCount?: number;
};

const props = withDefaults(
  defineProps<{
    example?: string;
    spec?: IllustrationSpec | string | Record<string, unknown> | null;
    preset?: PresetStyle;
    responsive?: "reflow" | "scale";
    toolbar?: boolean;
    controls?: boolean;
    step?: number;
    autoplay?: boolean | "inview";
    loop?: boolean;
    dataTheme?: "light" | "dark";
  }>(),
  {
    responsive: "reflow",
    toolbar: true,
    controls: true,
    autoplay: false,
    loop: false,
  }
);

const emit = defineEmits<{
  (e: "stepchange", detail: StepChangeDetail): void;
}>();

const hostEl = ref<AiIllHost | null>(null);
let boundEl: AiIllHost | null = null;

const resolvedSpec = computed(() => {
  if (props.spec) return props.spec;
  if (props.example && EXAMPLE_MAP[props.example]) {
    return EXAMPLE_MAP[props.example].spec;
  }
  return null;
});

function onStepChange(ev: Event) {
  const custom = ev as CustomEvent<StepChangeDetail>;
  if (custom.detail) {
    emit("stepchange", custom.detail);
  }
}

function bindListeners(el: AiIllHost | null) {
  if (boundEl === el) return;
  if (boundEl) {
    boundEl.removeEventListener("stepchange", onStepChange);
  }
  boundEl = el;
  if (boundEl) {
    boundEl.addEventListener("stepchange", onStepChange);
  }
}

function syncElement() {
  const el = hostEl.value;
  bindListeners(el);
  if (!el) return;

  if (props.preset) {
    el.setAttribute("preset", props.preset);
  } else {
    el.removeAttribute("preset");
  }
  el.setAttribute("responsive", props.responsive);
  el.setAttribute("toolbar", props.toolbar ? "true" : "false");
  el.setAttribute("controls", props.controls ? "true" : "false");

  if (props.step !== undefined) {
    el.setAttribute("step", String(props.step));
  } else {
    el.removeAttribute("step");
  }

  if (props.autoplay === "inview") {
    el.setAttribute("autoplay", "inview");
  } else if (props.autoplay === true) {
    el.setAttribute("autoplay", "true");
  } else {
    el.removeAttribute("autoplay");
  }

  if (props.loop) {
    el.setAttribute("loop", "true");
  } else {
    el.removeAttribute("loop");
  }

  if (props.dataTheme) {
    el.setAttribute("data-theme", props.dataTheme);
  } else {
    el.removeAttribute("data-theme");
  }

  if (resolvedSpec.value) {
    el.spec = resolvedSpec.value;
  }
}

defineExpose({
  goto: (idx: number) => hostEl.value?.goto?.(idx),
  next: () => hostEl.value?.next?.(),
  prev: () => hostEl.value?.prev?.(),
  play: () => hostEl.value?.play?.(),
  pause: () => hostEl.value?.pause?.(),
  beginStream: () => hostEl.value?.beginStream?.(),
  appendStreamChunk: (chunk: string) => hostEl.value?.appendStreamChunk?.(chunk),
  endStream: () => hostEl.value?.endStream?.(),
  resetState: () => hostEl.value?.resetState?.(),
  getHostEl: () => hostEl.value,
});

onMounted(() => {
  syncElement();
});

onBeforeUnmount(() => {
  bindListeners(null);
});

watch(
  () => [
    hostEl.value,
    resolvedSpec.value,
    props.preset,
    props.responsive,
    props.toolbar,
    props.controls,
    props.step,
    props.autoplay,
    props.loop,
    props.dataTheme,
  ],
  () => {
    syncElement();
  },
  { flush: "post" }
);
</script>

<template>
  <ClientOnly>
    <ai-illustration ref="hostEl" />
    <template #fallback>
      <div class="millus-ssr-skeleton" aria-busy="true">正在加载插画运行时...</div>
    </template>
  </ClientOnly>
</template>

<style scoped>
.millus-ssr-skeleton {
  min-height: 180px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  border: 1px dashed var(--millus-border, #cbd5e1);
  color: var(--millus-ink-muted, #64748b);
  font-size: 13px;
}
</style>
