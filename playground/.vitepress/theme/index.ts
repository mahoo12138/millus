import DefaultTheme from "vitepress/theme";
import type { Theme } from "vitepress";
import { registerAiIllustrationElement } from "@millus";
import MillusDemo from "./components/MillusDemo.vue";
import LandingHome from "./components/LandingHome.vue";
import PlaygroundWorkspace from "./components/PlaygroundWorkspace.vue";
import HighlightedCode from "./components/HighlightedCode.vue";
import "./custom.css";

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    if (typeof window !== "undefined") {
      registerAiIllustrationElement();
    }
    app.component("MillusDemo", MillusDemo);
    app.component("LandingHome", LandingHome);
    app.component("PlaygroundWorkspace", PlaygroundWorkspace);
    app.component("HighlightedCode", HighlightedCode);
  },
} satisfies Theme;
