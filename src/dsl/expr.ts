/**
 * millus/dsl/expr — Zero-Dependency Safe Reactive Expression & Template Evaluator
 *
 * Evaluates declarative conditions (`when`), template interpolations (`${cwnd * 1460}`),
 * and control state bindings without `eval` or `new Function` (100% CSP-safe & XSS-proof).
 */

import type {
  ArrayElementSpec,
  ArrayItemSpec,
  ArrayPointerSpec,
  BitfieldElementSpec,
  ConnectionSpec,
  ControlOptionSpec,
  ControlSpec,
  ElementSpec,
  IllustrationSpec,
  SequenceElementSpec,
  StateRecord,
  StateValue,
  StepDeltaOpSpec,
  StepEffectSpec,
  StepSpec,
  TableCellInput,
  TableElementSpec,
  TerminalElementSpec,
} from "../schema/spec.ts";

const FORBIDDEN_IDENTIFIERS = new Set([
  "__proto__",
  "prototype",
  "constructor",
  "window",
  "document",
  "globalThis",
  "Function",
  "eval",
]);

type ExprValue = StateValue | null | undefined | ExprValue[];

type ExprToken =
  | { kind: "num"; value: number }
  | { kind: "str"; value: string }
  | { kind: "ident"; value: string }
  | { kind: "op"; value: string }
  | { kind: "punct"; value: "(" | ")" | "[" | "]" | "," | "?" | ":" }
  | { kind: "eof" };

function tokenizeExpr(src: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let val = "";
      while (i < n && src[i] !== quote) {
        if (src[i] === "\\" && i + 1 < n) {
          const next = src[i + 1];
          if (next === "n") val += "\n";
          else if (next === "t") val += "\t";
          else val += next;
          i += 2;
          continue;
        }
        val += src[i];
        i++;
      }
      if (i >= n) {
        throw new Error(`Unterminated string literal in expression: ${src}`);
      }
      i++; // consume closing quote
      tokens.push({ kind: "str", value: val });
      continue;
    }

    // Number literal
    if (
      (ch >= "0" && ch <= "9") ||
      (ch === "." && i + 1 < n && src[i + 1] >= "0" && src[i + 1] <= "9")
    ) {
      const start = i;
      i++;
      while (i < n && ((src[i] >= "0" && src[i] <= "9") || src[i] === ".")) {
        i++;
      }
      const num = Number(src.slice(start, i));
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid number literal in expression: ${src}`);
      }
      tokens.push({ kind: "num", value: num });
      continue;
    }

    // Punctuation
    if (
      ch === "(" ||
      ch === ")" ||
      ch === "[" ||
      ch === "]" ||
      ch === "," ||
      ch === "?" ||
      ch === ":"
    ) {
      tokens.push({ kind: "punct", value: ch });
      i++;
      continue;
    }

    // Multi-char operators
    const three = src.slice(i, i + 3);
    if (three === "===" || three === "!==") {
      tokens.push({ kind: "op", value: three });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (
      two === "==" ||
      two === "!=" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||"
    ) {
      tokens.push({ kind: "op", value: two });
      i += 2;
      continue;
    }

    // Single-char operators
    if (
      ch === "+" ||
      ch === "-" ||
      ch === "*" ||
      ch === "/" ||
      ch === "%" ||
      ch === "<" ||
      ch === ">" ||
      ch === "!"
    ) {
      tokens.push({ kind: "op", value: ch });
      i++;
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      i++;
      while (i < n && /[A-Za-z0-9_$-]/.test(src[i])) {
        i++;
      }
      const ident = src.slice(start, i);
      if (ident === "in") {
        tokens.push({ kind: "op", value: "in" });
      } else {
        tokens.push({ kind: "ident", value: ident });
      }
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in expression: ${src}`);
  }

  tokens.push({ kind: "eof" });
  return tokens;
}

interface EvalContext {
  state: Readonly<StateRecord>;
  unknownIdents: string[];
}

function toTruthy(val: ExprValue): boolean {
  if (Array.isArray(val)) return val.length > 0;
  return Boolean(val);
}

function toNumber(val: ExprValue): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val === "boolean") return val ? 1 : 0;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function invokeSafeBuiltin(name: string, args: ExprValue[]): ExprValue {
  switch (name) {
    case "min":
      return args.length === 0 ? 0 : Math.min(...args.map(toNumber));
    case "max":
      return args.length === 0 ? 0 : Math.max(...args.map(toNumber));
    case "abs":
      return Math.abs(toNumber(args[0]));
    case "round":
      return Math.round(toNumber(args[0]));
    case "floor":
      return Math.floor(toNumber(args[0]));
    case "ceil":
      return Math.ceil(toNumber(args[0]));
    case "clamp": {
      const v = toNumber(args[0]);
      const lo = toNumber(args[1]);
      const hi = toNumber(args[2]);
      return Math.max(lo, Math.min(hi, v));
    }
    case "len": {
      const a0 = args[0];
      if (typeof a0 === "string" || Array.isArray(a0)) return a0.length;
      return 0;
    }
    case "str":
      return args[0] === null || args[0] === undefined ? "" : String(args[0]);
    case "num":
      return toNumber(args[0]);
    default:
      throw new Error(`Unknown function "${name}()" in expression.`);
  }
}

class ExprParser {
  private tokens: ExprToken[];
  private pos = 0;
  private ctx: EvalContext;

  constructor(tokens: ExprToken[], ctx: EvalContext) {
    this.tokens = tokens;
    this.ctx = ctx;
  }

  peek(): ExprToken {
    return this.tokens[this.pos] || { kind: "eof" };
  }

  consume(): ExprToken {
    const tok = this.peek();
    if (tok.kind !== "eof") this.pos++;
    return tok;
  }

  parseExpression(): ExprValue {
    return this.parseTernary();
  }

  private parseTernary(): ExprValue {
    const cond = this.parseOr();
    const tok = this.peek();
    if (tok.kind === "punct" && tok.value === "?") {
      this.consume();
      const thenVal = this.parseTernary();
      const colon = this.consume();
      if (colon.kind !== "punct" || colon.value !== ":") {
        throw new Error("Expected ':' in ternary expression.");
      }
      const elseVal = this.parseTernary();
      return toTruthy(cond) ? thenVal : elseVal;
    }
    return cond;
  }

  private parseOr(): ExprValue {
    let left = this.parseAnd();
    while (this.peek().kind === "op" && (this.peek() as { value: string }).value === "||") {
      this.consume();
      const right = this.parseAnd();
      left = toTruthy(left) ? left : right;
    }
    return left;
  }

  private parseAnd(): ExprValue {
    let left = this.parseEquality();
    while (this.peek().kind === "op" && (this.peek() as { value: string }).value === "&&") {
      this.consume();
      const right = this.parseEquality();
      left = toTruthy(left) ? right : left;
    }
    return left;
  }

  private parseEquality(): ExprValue {
    let left = this.parseRelational();
    while (this.peek().kind === "op") {
      const op = (this.peek() as { value: string }).value;
      if (op !== "==" && op !== "!=" && op !== "===" && op !== "!==") break;
      this.consume();
      const right = this.parseRelational();
      const eq =
        op === "===" || op === "!=="
          ? left === right
          : left == right; // intentional loose primitive equality for "2" == 2 convenience
      left = op === "!=" || op === "!==" ? !eq : eq;
    }
    return left;
  }

  private parseRelational(): ExprValue {
    let left = this.parseAdditive();
    while (this.peek().kind === "op") {
      const op = (this.peek() as { value: string }).value;
      if (op !== "<" && op !== "<=" && op !== ">" && op !== ">=" && op !== "in") {
        break;
      }
      this.consume();
      const right = this.parseAdditive();
      if (op === "in") {
        if (Array.isArray(right)) {
          left = right.some((item) => item === left);
        } else if (typeof right === "string") {
          left = right.includes(String(left ?? ""));
        } else {
          left = false;
        }
      } else {
        const ln = toNumber(left);
        const rn = toNumber(right);
        if (op === "<") left = ln < rn;
        else if (op === "<=") left = ln <= rn;
        else if (op === ">") left = ln > rn;
        else left = ln >= rn;
      }
    }
    return left;
  }

  private parseAdditive(): ExprValue {
    let left = this.parseMultiplicative();
    while (this.peek().kind === "op") {
      const op = (this.peek() as { value: string }).value;
      if (op !== "+" && op !== "-") break;
      this.consume();
      const right = this.parseMultiplicative();
      if (op === "+") {
        if (typeof left === "string" || typeof right === "string") {
          left = `${left ?? ""}${right ?? ""}`;
        } else {
          left = toNumber(left) + toNumber(right);
        }
      } else {
        left = toNumber(left) - toNumber(right);
      }
    }
    return left;
  }

  private parseMultiplicative(): ExprValue {
    let left = this.parseUnary();
    while (this.peek().kind === "op") {
      const op = (this.peek() as { value: string }).value;
      if (op !== "*" && op !== "/" && op !== "%") break;
      this.consume();
      const right = this.parseUnary();
      const ln = toNumber(left);
      const rn = toNumber(right);
      if (op === "*") left = ln * rn;
      else if (op === "/") left = rn === 0 ? 0 : ln / rn;
      else left = rn === 0 ? 0 : ln % rn;
    }
    return left;
  }

  private parseUnary(): ExprValue {
    const tok = this.peek();
    if (tok.kind === "op" && (tok.value === "!" || tok.value === "-" || tok.value === "+")) {
      this.consume();
      const operand = this.parseUnary();
      if (tok.value === "!") return !toTruthy(operand);
      if (tok.value === "-") return -toNumber(operand);
      return toNumber(operand);
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprValue {
    const tok = this.consume();
    if (tok.kind === "num" || tok.kind === "str") {
      return tok.value;
    }
    if (tok.kind === "ident") {
      if (tok.value === "true") return true;
      if (tok.value === "false") return false;
      if (tok.value === "null" || tok.value === "undefined") return null;
      if (FORBIDDEN_IDENTIFIERS.has(tok.value)) {
        throw new Error(`Forbidden identifier "${tok.value}" in expression.`);
      }

      // Function call
      const nxt = this.peek();
      if (nxt.kind === "punct" && nxt.value === "(") {
        this.consume(); // "("
        const args: ExprValue[] = [];
        if (!(this.peek().kind === "punct" && (this.peek() as { value: string }).value === ")")) {
          while (true) {
            args.push(this.parseExpression());
            const sep = this.peek();
            if (sep.kind === "punct" && sep.value === ",") {
              this.consume();
              continue;
            }
            break;
          }
        }
        const close = this.consume();
        if (close.kind !== "punct" || close.value !== ")") {
          throw new Error(`Expected ')' after call to ${tok.value}(...).`);
        }
        return invokeSafeBuiltin(tok.value, args);
      }

      if (Object.prototype.hasOwnProperty.call(this.ctx.state, tok.value)) {
        return this.ctx.state[tok.value];
      }
      this.ctx.unknownIdents.push(tok.value);
      return undefined;
    }

    if (tok.kind === "punct" && tok.value === "(") {
      const inner = this.parseExpression();
      const close = this.consume();
      if (close.kind !== "punct" || close.value !== ")") {
        throw new Error("Expected closing ')'.");
      }
      return inner;
    }

    if (tok.kind === "punct" && tok.value === "[") {
      const items: ExprValue[] = [];
      if (!(this.peek().kind === "punct" && (this.peek() as { value: string }).value === "]")) {
        while (true) {
          items.push(this.parseExpression());
          const sep = this.peek();
          if (sep.kind === "punct" && sep.value === ",") {
            this.consume();
            continue;
          }
          break;
        }
      }
      const close = this.consume();
      if (close.kind !== "punct" || close.value !== "]") {
        throw new Error("Expected closing ']'.");
      }
      return items;
    }

    throw new Error(`Unexpected token in expression.`);
  }
}

export function evaluateExpressionWithMeta(
  expr: string,
  state: Readonly<StateRecord>
): { value: ExprValue; unknownIdents: string[] } {
  const trimmed = expr.trim();
  if (!trimmed) return { value: undefined, unknownIdents: [] };
  const tokens = tokenizeExpr(trimmed);
  const ctx: EvalContext = { state, unknownIdents: [] };
  const parser = new ExprParser(tokens, ctx);
  const value = parser.parseExpression();
  if (parser.peek().kind !== "eof") {
    throw new Error(`Unexpected trailing tokens in expression: ${expr}`);
  }
  return { value, unknownIdents: ctx.unknownIdents };
}

/**
 * Evaluates a safe scalar/boolean expression against `state`.
 */
export function evaluateExpression(
  expr: string,
  state: Readonly<StateRecord>
): ExprValue {
  return evaluateExpressionWithMeta(expr, state).value;
}

/**
 * Evaluates a `when` guard expression. Returns `true` if `whenExpr` is empty/undefined.
 */
export function evaluateCondition(
  whenExpr: string | undefined,
  state: Readonly<StateRecord>
): boolean {
  if (!whenExpr || !whenExpr.trim()) return true;
  try {
    return toTruthy(evaluateExpression(whenExpr, state));
  } catch {
    return false;
  }
}

/**
 * Interpolates `${expr}` segments inside a string against `state`.
 * Preserves `${...}` verbatim if it references unknown variables (e.g. shell `${HOME}`).
 */
export function interpolateTemplate(
  text: string,
  state: Readonly<StateRecord>
): string {
  if (!text || !text.includes("${")) return text;

  let out = "";
  let i = 0;
  const n = text.length;

  while (i < n) {
    if (text[i] === "\\" && text.slice(i + 1, i + 3) === "${") {
      out += "${";
      i += 3;
      continue;
    }
    if (text[i] === "$" && text[i + 1] === "{") {
      let j = i + 2;
      let depth = 1;
      let quote: '"' | "'" | null = null;
      while (j < n && depth > 0) {
        const c = text[j];
        if (quote) {
          if (c === "\\" && j + 1 < n) {
            j += 2;
            continue;
          }
          if (c === quote) quote = null;
        } else {
          if (c === '"' || c === "'") quote = c;
          else if (c === "{") depth++;
          else if (c === "}") depth--;
        }
        j++;
      }

      if (depth === 0) {
        const inner = text.slice(i + 2, j - 1);
        try {
          const { value, unknownIdents } = evaluateExpressionWithMeta(inner, state);
          if (unknownIdents.length > 0 || value === undefined) {
            out += text.slice(i, j);
          } else if (typeof value === "number") {
            out += Number.isInteger(value)
              ? String(value)
              : Number(value.toFixed(2)).toString();
          } else {
            out += value === null ? "" : String(value);
          }
        } catch {
          out += text.slice(i, j);
        }
        i = j;
        continue;
      }
    }

    out += text[i];
    i++;
  }

  return out;
}

export function normalizeControlOption(
  opt: string | ControlOptionSpec
): ControlOptionSpec {
  if (typeof opt === "string") {
    return { value: opt, label: opt };
  }
  return {
    value: String(opt.value),
    label: String(opt.label ?? opt.value),
  };
}

/**
 * Resolves initial reactive state from `controls` merged with optional user `overrides`.
 */
export function resolveInitialControlState(
  controls: readonly ControlSpec[] | undefined,
  overrides?: Readonly<StateRecord>
): StateRecord {
  const state: StateRecord = {};

  if (Array.isArray(controls)) {
    for (const ctrl of controls) {
      if (!ctrl || typeof ctrl !== "object" || !ctrl.id) continue;
      if (ctrl.type === "tabs" || ctrl.type === "select") {
        const opts: ControlOptionSpec[] = (ctrl.options ?? []).map(
          normalizeControlOption
        );
        const def =
          ctrl.default !== undefined &&
          opts.some((o: ControlOptionSpec) => o.value === ctrl.default)
            ? ctrl.default
            : opts[0]?.value ?? "";
        state[ctrl.id] = def;
      } else if (ctrl.type === "slider") {
        const lo = Number.isFinite(ctrl.min) ? ctrl.min : 0;
        const hi = Number.isFinite(ctrl.max) ? Math.max(lo, ctrl.max) : lo;
        const raw = Number.isFinite(ctrl.default) ? (ctrl.default as number) : lo;
        state[ctrl.id] = Math.max(lo, Math.min(hi, raw));
      } else if (ctrl.type === "toggle") {
        state[ctrl.id] = Boolean(ctrl.default ?? false);
      }
    }
  }

  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      if (FORBIDDEN_IDENTIFIERS.has(k)) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        const matched = controls?.find((c) => c.id === k);
        if (matched?.type === "slider") {
          const num = Number(v);
          if (Number.isFinite(num)) {
            state[k] = Math.max(matched.min, Math.min(matched.max, num));
          }
        } else if (matched?.type === "toggle") {
          state[k] = Boolean(v);
        } else {
          state[k] = v;
        }
      }
    }
  }

  return state;
}

function specHasConditionalGuards(spec: IllustrationSpec): boolean {
  const checkEls = (els: readonly ElementSpec[] | undefined): boolean => {
    if (!els) return false;
    for (const el of els) {
      if (el.when) return true;
      if (el.type === "array") {
        for (const it of el.items) {
          if (typeof it === "object" && (it.activeWhen || it.dimmedWhen)) {
            return true;
          }
        }
      }
      if ("children" in el && Array.isArray(el.children) && checkEls(el.children)) {
        return true;
      }
    }
    return false;
  };
  if (checkEls(spec.elements)) return true;
  if (spec.connections?.some((c) => Boolean(c.when))) return true;
  if (spec.steps?.some((s) => Boolean(s.when))) return true;
  return false;
}

function cloneSafe<T>(val: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(val);
    } catch {
      // Fallback for reactive Proxy objects
    }
  }
  return JSON.parse(JSON.stringify(val)) as T;
}

function interpolateElementInPlace(el: ElementSpec, state: Readonly<StateRecord>): void {
  const interp = (s: string | undefined): string | undefined =>
    typeof s === "string" ? interpolateTemplate(s, state) : s;

  switch (el.type) {
    case "rect":
    case "diamond":
    case "circle":
    case "ellipse":
    case "cylinder":
    case "queue":
      el.label = interp(el.label);
      el.sublabel = interp(el.sublabel);
      break;
    case "polygon":
      el.label = interp(el.label);
      break;
    case "text":
      el.text = interpolateTemplate(el.text, state);
      break;
    case "icon":
      el.label = interp(el.label);
      break;
    case "badge":
      el.text = interpolateTemplate(el.text, state);
      break;
    case "callout":
      el.text = interpolateTemplate(el.text, state);
      el.target = interp(el.target);
      break;
    case "group":
    case "window":
      el.title = interp(el.title);
      el.subtitle = interp(el.subtitle);
      el.url = interp(el.url);
      break;
    case "card":
      el.title = interpolateTemplate(el.title, state);
      el.subtitle = interp(el.subtitle);
      el.badge = interp(el.badge);
      el.body = interp(el.body);
      break;
    case "code-block":
      // Deliberately do NOT interpolate el.code so JS/TS `${...}` literals stay intact
      el.title = interp(el.title);
      break;
    case "terminal": {
      const term = el as TerminalElementSpec;
      term.title = interp(term.title);
      term.lines = term.lines.map((ln) => {
        if (typeof ln === "string") return interpolateTemplate(ln, state);
        return {
          ...ln,
          prompt: interp(ln.prompt),
          cmd: interp(ln.cmd),
          output: interp(ln.output),
        };
      });
      break;
    }
    case "table": {
      const tbl = el as TableElementSpec;
      tbl.title = interp(tbl.title);
      if (tbl.headers) {
        tbl.headers = tbl.headers.map((h) => interpolateTemplate(h, state));
      }
      tbl.rows = tbl.rows.map((row) =>
        row.map((cell): TableCellInput => {
          if (typeof cell === "string") return interpolateTemplate(cell, state);
          return {
            ...cell,
            text: interpolateTemplate(cell.text, state),
          };
        })
      );
      break;
    }
    case "bitfield": {
      const bf = el as BitfieldElementSpec;
      bf.title = interp(bf.title);
      bf.fields = bf.fields.map((f) => ({
        ...f,
        name: interpolateTemplate(f.name, state),
        value: interp(f.value),
      }));
      break;
    }
    case "sequence": {
      const seq = el as SequenceElementSpec;
      seq.title = interp(seq.title);
      seq.actors = seq.actors.map((a) => ({
        ...a,
        label: interpolateTemplate(a.label, state),
        sublabel: interp(a.sublabel),
      }));
      seq.messages = seq.messages.map((m) => ({
        ...m,
        label: interpolateTemplate(m.label, state),
        note: interp(m.note),
      }));
      break;
    }
    case "array": {
      const arr = el as ArrayElementSpec;
      arr.title = interp(arr.title);
      arr.emptyText = interp(arr.emptyText);
      const itemKeys = new Set<string>();
      arr.items = arr.items.map((rawIt, idx): string | ArrayItemSpec => {
        if (typeof rawIt === "string") {
          itemKeys.add(String(idx));
          return interpolateTemplate(rawIt, state);
        }
        itemKeys.add(rawIt.key);
        const nextIt: ArrayItemSpec = {
          ...rawIt,
          value: interpolateTemplate(rawIt.value, state),
          label: interp(rawIt.label),
        };
        if (rawIt.activeWhen) {
          nextIt.active = evaluateCondition(rawIt.activeWhen, state);
        }
        if (rawIt.dimmedWhen) {
          nextIt.dimmed = evaluateCondition(rawIt.dimmedWhen, state);
        }
        return nextIt;
      });
      if (arr.pointers) {
        arr.pointers = arr.pointers.map((p): ArrayPointerSpec => {
          let nextAt: string | number = p.at;
          if (typeof p.at === "string") {
            const evaluated = interpolateTemplate(p.at, state);
            if (!itemKeys.has(evaluated) && /^\d+$/.test(evaluated)) {
              nextAt = Number(evaluated);
            } else {
              nextAt = evaluated;
            }
          }
          return {
            ...p,
            name: interpolateTemplate(p.name, state),
            at: nextAt,
          };
        });
      }
      break;
    }
    case "path":
      break;
  }
}

function interpolateEffects(
  effects: StepEffectSpec[] | undefined,
  state: Readonly<StateRecord>
): StepEffectSpec[] | undefined {
  if (!effects) return undefined;
  return effects.map((eff) => {
    if ("travel" in eff && eff.token?.label) {
      return {
        ...eff,
        token: {
          ...eff.token,
          label: interpolateTemplate(eff.token.label, state),
        },
      };
    }
    return eff;
  });
}

function interpolateDeltaOp(
  op: StepDeltaOpSpec,
  state: Readonly<StateRecord>
): StepDeltaOpSpec {
  if ((op.op === "push" || op.op === "unshift") && op.item !== undefined) {
    if (typeof op.item === "string") {
      return { ...op, item: interpolateTemplate(op.item, state) };
    }
    return {
      ...op,
      item: {
        ...op.item,
        value: interpolateTemplate(op.item.value, state),
        label: op.item.label ? interpolateTemplate(op.item.label, state) : op.item.label,
      },
    };
  }
  if (op.op === "setPointer") {
    return {
      ...op,
      pointer: {
        ...op.pointer,
        name: interpolateTemplate(op.pointer.name, state),
        at:
          typeof op.pointer.at === "string"
            ? interpolateTemplate(op.pointer.at, state)
            : op.pointer.at,
      },
    };
  }
  if (op.op === "appendRow") {
    return {
      ...op,
      row: op.row.map((c) =>
        typeof c === "string"
          ? interpolateTemplate(c, state)
          : { ...c, text: interpolateTemplate(c.text, state) }
      ),
    };
  }
  return op;
}

/**
 * Evaluates a parameterized `IllustrationSpec` against reactive control `state`,
 * filtering `when` branches, interpolating `${expr}` templates, and pruning orphan edges/callouts.
 */
export function evaluateReactiveSpec(
  baseSpec: IllustrationSpec,
  overrides?: Readonly<StateRecord>
): { spec: IllustrationSpec; state: StateRecord } {
  const state = resolveInitialControlState(baseSpec.controls, overrides);
  const hasStateKeys = Object.keys(state).length > 0;
  if (!hasStateKeys && !specHasConditionalGuards(baseSpec)) {
    return { spec: baseSpec, state };
  }

  const spec = cloneSafe(baseSpec);
  if (spec.title) {
    spec.title = interpolateTemplate(spec.title, state);
  }

  const survivingIds = new Set<string>();

  const filterAndInterpolateElements = (els: ElementSpec[]): ElementSpec[] => {
    const out: ElementSpec[] = [];
    const seenSiblingIds = new Set<string>();

    for (const el of els) {
      if (!evaluateCondition(el.when, state)) continue;
      if (el.id) {
        // When conditional sibling variants share an ID, first matching `when` branch wins
        if (seenSiblingIds.has(el.id)) continue;
        seenSiblingIds.add(el.id);
        survivingIds.add(el.id);
      }
      interpolateElementInPlace(el, state);
      if ("children" in el && Array.isArray(el.children)) {
        el.children = filterAndInterpolateElements(el.children);
      }
      out.push(el);
    }
    return out;
  };

  spec.elements = filterAndInterpolateElements(spec.elements || []);

  // Also include IDs added dynamically in surviving steps so connections targeting step-added nodes stay alive
  if (Array.isArray(spec.steps)) {
    spec.steps = spec.steps
      .filter((st) => evaluateCondition(st.when, state))
      .map((st): StepSpec => {
        const nextSt: StepSpec = {
          ...st,
          title: st.title ? interpolateTemplate(st.title, state) : st.title,
          chapter: st.chapter ? interpolateTemplate(st.chapter, state) : st.chapter,
          caption: st.caption ? interpolateTemplate(st.caption, state) : st.caption,
          effects: interpolateEffects(st.effects, state),
          ops: st.ops?.map((op) => interpolateDeltaOp(op, state)),
        };
        if (Array.isArray(nextSt.add)) {
          nextSt.add = nextSt.add.filter((item) => {
            const maybeWhen = (item as { when?: string }).when;
            if (!evaluateCondition(maybeWhen, state)) return false;
            if ("type" in item && typeof item.id === "string" && item.id) {
              survivingIds.add(item.id);
            }
            return true;
          });
        }
        if (nextSt.update && hasStateKeys) {
          for (const patch of Object.values(nextSt.update)) {
            if (!patch || typeof patch !== "object") continue;
            for (const [pk, pv] of Object.entries(patch)) {
              if (typeof pv === "string") {
                patch[pk] = interpolateTemplate(pv, state);
              }
            }
          }
        }
        return nextSt;
      });
  }

  // Prune orphan callouts pointing to filtered-out nodes
  const pruneCallouts = (els: ElementSpec[]): ElementSpec[] =>
    els.filter((el) => {
      if (el.type === "callout" && el.target) {
        const baseTarget = el.target.split("@")[0].split(".")[0].trim();
        if (!survivingIds.has(baseTarget)) return false;
      }
      if ("children" in el && Array.isArray(el.children)) {
        el.children = pruneCallouts(el.children);
      }
      return true;
    });

  spec.elements = pruneCallouts(spec.elements);

  if (Array.isArray(spec.connections)) {
    spec.connections = spec.connections
      .filter((conn: ConnectionSpec) => {
        if (!evaluateCondition(conn.when, state)) return false;
        const fromBase = conn.from.split("@")[0].split(".")[0].trim();
        const toBase = conn.to.split("@")[0].split(".")[0].trim();
        return survivingIds.has(fromBase) && survivingIds.has(toBase);
      })
      .map((conn) => ({
        ...conn,
        label: conn.label ? interpolateTemplate(conn.label, state) : conn.label,
      }));
  }

  return { spec, state };
}
