import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

export type SupportedHighlightLang =
  | "json"
  | "yaml"
  | "typescript"
  | "html"
  | "xml"
  | "markdown";

let highlighterPromise: Promise<HighlighterCore> | null = null;

export function getSiteHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      themes: [
        import("shiki/themes/github-light.mjs"),
        import("shiki/themes/github-dark-dimmed.mjs"),
      ],
      langs: [
        import("shiki/langs/json.mjs"),
        import("shiki/langs/yaml.mjs"),
        import("shiki/langs/typescript.mjs"),
        import("shiki/langs/html.mjs"),
        import("shiki/langs/xml.mjs"),
        import("shiki/langs/markdown.mjs"),
      ],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterPromise;
}

export async function highlightCodeToHtml(
  code: string,
  lang: SupportedHighlightLang,
  themeMode: "light" | "dark"
): Promise<string> {
  const hl = await getSiteHighlighter();
  const theme =
    themeMode === "dark" ? "github-dark-dimmed" : "github-light";
  return hl.codeToHtml(code, {
    lang,
    theme,
  });
}
