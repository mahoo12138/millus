<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useData } from "vitepress";

const props = withDefaults(
  defineProps<{
    modelValue: string;
    language?: "millus" | "yaml" | "json";
  }>(),
  {
    language: "millus",
  }
);

const emit = defineEmits<{
  (e: "update:modelValue", value: string): void;
  (e: "cursor", pos: { line: number; col: number }): void;
}>();

const { isDark } = useData();
const mountRef = ref<HTMLDivElement | null>(null);

let editorView: any = null;
let languageCompartment: any = null;
let themeCompartment: any = null;
let jsonExtFactory: any = null;
let yamlExtFactory: any = null;
let lightThemeExt: any = null;
let darkThemeExt: any = null;
let isSyncingFromProp = false;

let initStarted = false;

async function initEditor() {
  if (initStarted || editorView || !mountRef.value || typeof window === "undefined") {
    return;
  }
  initStarted = true;

  const [
    cmMod,
    stateMod,
    viewMod,
    langMod,
    highlightMod,
    jsonMod,
    yamlMod,
  ] = await Promise.all([
    import("codemirror"),
    import("@codemirror/state"),
    import("@codemirror/view"),
    import("@codemirror/language"),
    import("@lezer/highlight"),
    import("@codemirror/lang-json"),
    import("@codemirror/lang-yaml"),
  ]);

  if (!mountRef.value) {
    initStarted = false;
    return;
  }

  const { basicSetup } = cmMod;
  const { Compartment, EditorState } = stateMod;
  const { EditorView, keymap } = viewMod;
  const { HighlightStyle, syntaxHighlighting } = langMod;
  const { tags } = highlightMod;
  jsonExtFactory = jsonMod.json;
  yamlExtFactory = yamlMod.yaml;

  languageCompartment = new Compartment();
  themeCompartment = new Compartment();

  // GitHub Light syntax palette matching Shiki github-light
  const lightHighlight = HighlightStyle.define([
    { tag: tags.propertyName, color: "#0550ae" },
    { tag: tags.string, color: "#0a3069" },
    { tag: tags.number, color: "#0550ae" },
    { tag: [tags.bool, tags.null, tags.atom], color: "#cf222e", fontWeight: "600" },
    { tag: tags.keyword, color: "#cf222e" },
    { tag: tags.comment, color: "#6e7781", fontStyle: "italic" },
    { tag: tags.punctuation, color: "#57606a" },
    { tag: tags.bracket, color: "#24292f" },
  ]);

  // GitHub Dark Dimmed syntax palette matching Shiki github-dark-dimmed
  const darkHighlight = HighlightStyle.define([
    { tag: tags.propertyName, color: "#6cb6ff" },
    { tag: tags.string, color: "#96d0ff" },
    { tag: tags.number, color: "#6cb6ff" },
    { tag: [tags.bool, tags.null, tags.atom], color: "#f47067", fontWeight: "600" },
    { tag: tags.keyword, color: "#f47067" },
    { tag: tags.comment, color: "#768390", fontStyle: "italic" },
    { tag: tags.punctuation, color: "#8b949e" },
    { tag: tags.bracket, color: "#adbac7" },
  ]);

  const baseUiTheme = EditorView.theme({
    "&": {
      height: "100%",
      fontSize: "12.5px",
      fontFamily:
        '"JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace',
    },
    ".cm-scroller": {
      overflow: "auto",
      lineHeight: "1.62",
      fontFamily: "inherit",
    },
    ".cm-content": {
      padding: "12px 0 28px",
      caretColor: "var(--millus-accent)",
    },
    ".cm-line": {
      padding: "0 14px 0 10px",
    },
    ".cm-gutters": {
      borderRight: "1px solid var(--millus-border)",
      minWidth: "42px",
      userSelect: "none",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 8px 0 10px",
      fontSize: "11.5px",
    },
    ".cm-foldGutter .cm-gutterElement": {
      padding: "0 4px",
      cursor: "pointer",
    },
    "&.cm-focused": {
      outline: "none",
    },
  });

  lightThemeExt = [
    EditorView.theme(
      {
        "&": { backgroundColor: "#ffffff", color: "#24292f" },
        ".cm-gutters": { backgroundColor: "#f8fafc", color: "#8c959f" },
        ".cm-activeLine": { backgroundColor: "rgba(29, 111, 242, 0.055)" },
        ".cm-activeLineGutter": {
          backgroundColor: "rgba(29, 111, 242, 0.08)",
          color: "#1d6ff2",
          fontWeight: "600",
        },
        ".cm-selectionBackground, ::selection": {
          backgroundColor: "rgba(29, 111, 242, 0.18) !important",
        },
        ".cm-matchingBracket": {
          backgroundColor: "rgba(29, 111, 242, 0.16)",
          outline: "1px solid rgba(29, 111, 242, 0.45)",
        },
      },
      { dark: false }
    ),
    syntaxHighlighting(lightHighlight),
  ];

  darkThemeExt = [
    EditorView.theme(
      {
        "&": { backgroundColor: "#0e1525", color: "#cdd9e5" },
        ".cm-gutters": { backgroundColor: "#0b1120", color: "#636e7b" },
        ".cm-activeLine": { backgroundColor: "rgba(76, 145, 255, 0.08)" },
        ".cm-activeLineGutter": {
          backgroundColor: "rgba(76, 145, 255, 0.14)",
          color: "#6cb6ff",
          fontWeight: "600",
        },
        ".cm-selectionBackground, ::selection": {
          backgroundColor: "rgba(76, 145, 255, 0.28) !important",
        },
        ".cm-matchingBracket": {
          backgroundColor: "rgba(76, 145, 255, 0.24)",
          outline: "1px solid rgba(108, 182, 255, 0.55)",
        },
        ".cm-panels": {
          backgroundColor: "#111827",
          color: "#e2e8f0",
          borderTop: "1px solid #1f2d45",
        },
        ".cm-textfield": {
          backgroundColor: "#0b1120",
          color: "#f1f5f9",
          border: "1px solid #2e405f",
        },
      },
      { dark: true }
    ),
    syntaxHighlighting(darkHighlight),
  ];

  const tabInsert = keymap.of([
    {
      key: "Tab",
      run(view) {
        view.dispatch(view.state.replaceSelection("  "));
        return true;
      },
    },
  ]);

  const updateListener = EditorView.updateListener.of((update) => {
    if (update.selectionSet || update.docChanged) {
      const head = update.state.selection.main.head;
      const lineObj = update.state.doc.lineAt(head);
      emit("cursor", {
        line: lineObj.number,
        col: head - lineObj.from + 1,
      });
    }
    if (update.docChanged && !isSyncingFromProp) {
      emit("update:modelValue", update.state.doc.toString());
    }
  });

  const startState = EditorState.create({
    doc: props.modelValue,
    extensions: [
      basicSetup,
      baseUiTheme,
      tabInsert,
      EditorView.lineWrapping,
      languageCompartment.of(
        props.language === "json" ? jsonExtFactory() : yamlExtFactory()
      ),
      themeCompartment.of(isDark.value ? darkThemeExt : lightThemeExt),
      updateListener,
    ],
  });

  editorView = new EditorView({
    state: startState,
    parent: mountRef.value,
  });
}

function insertAtCursor(snippet: string) {
  if (!editorView) return;
  const sel = editorView.state.selection.main;
  editorView.dispatch({
    changes: { from: sel.from, to: sel.to, insert: snippet },
    selection: { anchor: sel.from + snippet.length },
  });
  editorView.focus();
}

defineExpose({
  insertAtCursor,
});

watch(
  () => props.modelValue,
  (nextVal) => {
    if (!editorView) return;
    const current = editorView.state.doc.toString();
    if (nextVal === current) return;
    isSyncingFromProp = true;
    editorView.dispatch({
      changes: { from: 0, to: current.length, insert: nextVal },
    });
    isSyncingFromProp = false;
  }
);

watch(
  () => props.language,
  (lang) => {
    if (!editorView || !languageCompartment) return;
    editorView.dispatch({
      effects: languageCompartment.reconfigure(
        lang === "json" ? jsonExtFactory() : yamlExtFactory()
      ),
    });
  }
);

watch(isDark, (dark) => {
  if (!editorView || !themeCompartment) return;
  editorView.dispatch({
    effects: themeCompartment.reconfigure(dark ? darkThemeExt : lightThemeExt),
  });
});

watch(
  mountRef,
  (el) => {
    if (el && !editorView) {
      initEditor();
    }
  },
  { immediate: true, flush: "post" }
);

onMounted(() => {
  initEditor();
});

onBeforeUnmount(() => {
  editorView?.destroy();
  editorView = null;
  initStarted = false;
});
</script>

<template>
  <ClientOnly>
    <div ref="mountRef" class="cm-host" />
    <template #fallback>
      <pre class="cm-ssr-fallback"><code>{{ modelValue }}</code></pre>
    </template>
  </ClientOnly>
</template>

<style scoped>
.cm-host {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.cm-ssr-fallback {
  margin: 0;
  padding: 14px 16px;
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  line-height: 1.6;
  overflow: auto;
  height: 100%;
}
</style>
