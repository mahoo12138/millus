import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitepress";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const base = process.env.VITEPRESS_BASE || "/millus/";

export default defineConfig({
  lang: "zh-CN",
  title: "millus",
  description:
    "声明式 AI 技术插画与逐步讲解框架，专为 Markdown / MDX 技术博客打造的零依赖 Web Component 运行时。",
  base,
  cleanUrls: true,
  markdown: {
    theme: {
      light: "github-light",
      dark: "github-dark-dimmed",
    },
    lineNumbers: true,
  },
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: `${base}logo.svg` }],
  ],
  themeConfig: {
    logo: "/logo.svg",
    siteTitle: "millus",
    nav: [
      { text: "指南", link: "/guide/getting-started", activeMatch: "/guide/" },
      { text: "逐步动画", link: "/guide/steps" },
      { text: "Playground", link: "/playground" },
    ],
    sidebar: {
      "/guide/": [
        {
          text: "使用指南",
          items: [
            { text: "快速开始", link: "/guide/getting-started" },
            { text: "图元与子锚点", link: "/guide/primitives" },
            { text: "逐步讲解与动画", link: "/guide/steps" },
            { text: "主题响应与画风预设", link: "/guide/theming" },
          ],
        },
      ],
    },
    socialLinks: [
      { icon: "github", link: "https://github.com/mahoo12138/millus" },
    ],
    outline: {
      label: "本页目录",
      level: [2, 3],
    },
    docFooter: {
      prev: "上一篇",
      next: "下一篇",
    },
    darkModeSwitchLabel: "主题切换",
    sidebarMenuLabel: "目录",
    returnToTopLabel: "返回顶部",
    footer: {
      message: "基于 MIT 协议开源 · 零运行时依赖",
      copyright: "millus — AI Technical Illustration Runtime",
    },
  },
  vue: {
    template: {
      compilerOptions: {
        isCustomElement: (tag) => tag === "ai-illustration",
      },
    },
  },
  vite: {
    resolve: {
      alias: {
        "@millus": path.resolve(repoRoot, "src/index.ts"),
        "@millus-prompt": path.resolve(repoRoot, "src/schema/ai-prompt.ts"),
        "@millus-examples": path.resolve(repoRoot, "examples"),
      },
    },
    server: {
      fs: {
        allow: [repoRoot],
      },
    },
  },
});
