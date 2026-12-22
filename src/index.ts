/**
 * millus - Main Entry Point (Runtime, Compiler & Spec Schema)
 * For build-time Remark/MDX plugin, import from "millus/remark".
 * For AI System Prompt & JSON Schema, import from "millus/prompt".
 */

export * from "./schema/spec.ts";
export * from "./dsl/index.ts";
export * from "./compiler/index.ts";
export * from "./compiler/step-compiler.ts";
export * from "./compiler/layout-solver.ts";
export * from "./compiler/edge-router.ts";
export * from "./compiler/adjacency-builder.ts";
export * from "./runtime/theme-observer.ts";
export * from "./runtime/text-measurer.ts";
export * from "./runtime/rough-adapter.ts";
export * from "./runtime/svg-dom-renderer.ts";
export * from "./runtime/step-animator.ts";
export * from "./runtime/web-component.ts";

import { registerAiIllustrationElement } from "./runtime/web-component.ts";

// Auto-register <ai-illustration> in browser environments
registerAiIllustrationElement();
