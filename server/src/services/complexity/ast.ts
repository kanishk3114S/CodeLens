import { createRequire } from 'node:module';
import { Language, Parser, type Node, type TreeCursor } from 'web-tree-sitter';
import { lineOf, matchBracket } from './source.js';

/**
 * The syntax-tree side of the complexity analyzer (PRD 9.2). Real tree-sitter grammars, loaded from
 * the WebAssembly files shipped in node_modules (never fetched), find the program's structure:
 * function and method scopes (nested functions, class methods, named lambdas and closures), loops and
 * their headers however they are laid out across lines, comprehensions, decorators, the call sites of
 * each function and the names each scope declares. The cost rules in analyzer.ts then read that
 * structure instead of guessing it from the text.
 *
 * The grammars load once, when this module is first imported (top-level await), so analyzing stays
 * synchronous and no request pays for loading them. If they cannot load, astReady() is false and the
 * analyzer falls back to its text rules, saying so in its limitations.
 */

export type AstLanguage = 'cpp' | 'python' | 'java' | 'javascript';
export type LoopKind = 'for' | 'while' | 'foreach' | 'comprehension' | 'callback';

export interface AstFn {
  name: string;
  /** Start of the function's name (C family) or of its def keyword (Python). */
  start: number;
  bodyStart: number;
  bodyEnd: number;
  memoDecorated: boolean;
  /** Called by the language rather than by name (C++ operators and destructors): always counted as reachable. */
  implicit: boolean;
}
export interface AstLoop {
  start: number;
  bodyStart: number;
  bodyEnd: number;
  header: string;
  kind: LoopKind;
  /** A generator expression: it yields one item at a time instead of building a collection. */
  lazy?: boolean;
}
export interface AstCall {
  /** Start of the call: its this. / self. prefix when there is one, else the callee's name. */
  pos: number;
  name: string;
  argsStart: number;
  argsEnd: number;
}
/** A name a scope declares: a local variable, a parameter or a loop variable. */
export interface AstDecl {
  name: string;
  pos: number;
}
export type AstStructure =
  | { ok: true; fns: AstFn[]; loops: AstLoop[]; calls: AstCall[]; decls: AstDecl[] }
  | { ok: false; errorLine: number };

const LANGUAGES: AstLanguage[] = ['cpp', 'python', 'java', 'javascript'];
const parsers = new Map<AstLanguage, Parser>();
let loadError: string | null = null;

try {
  const require = createRequire(import.meta.url);
  await Parser.init();
  const loaded = await Promise.all(LANGUAGES.map((l) => Language.load(require.resolve(`tree-sitter-${l}/tree-sitter-${l}.wasm`))));
  LANGUAGES.forEach((l, i) => {
    const parser = new Parser();
    parser.setLanguage(loaded[i]);
    parsers.set(l, parser);
  });
} catch (err) {
  parsers.clear();
  loadError = err instanceof Error ? err.message : String(err);
}

/** Whether the grammars loaded; when they did not, why. */
export const astReady = (): boolean => parsers.size === LANGUAGES.length;
export const astLoadError = (): string | null => loadError;

const HOF = new Set(['forEach', 'map', 'filter', 'reduce', 'some', 'every', 'find', 'findIndex', 'flatMap', 'sum', 'anyMatch', 'allMatch']);
const FUNCTION_VALUES = new Set(['arrow_function', 'function_expression', 'function', 'generator_function', 'lambda_expression', 'lambda']);
const COMPREHENSIONS = new Set(['list_comprehension', 'set_comprehension', 'dictionary_comprehension', 'generator_expression']);

const INTERESTING: Record<AstLanguage, Set<string>> = {
  python: new Set(['function_definition', 'assignment', 'for_statement', 'while_statement', 'call', 'parameters', 'lambda_parameters', ...COMPREHENSIONS]),
  javascript: new Set([
    'function_declaration', 'generator_function_declaration', 'method_definition', 'variable_declarator', 'assignment_expression',
    'field_definition', 'pair', 'for_statement', 'for_in_statement', 'while_statement', 'do_statement', 'call_expression', 'formal_parameters',
  ]),
  java: new Set([
    'method_declaration', 'constructor_declaration', 'for_statement', 'enhanced_for_statement', 'while_statement', 'do_statement',
    'method_invocation', 'variable_declarator', 'formal_parameter',
  ]),
  cpp: new Set([
    'function_definition', 'init_declarator', 'assignment_expression', 'for_statement', 'for_range_loop', 'while_statement', 'do_statement',
    'call_expression', 'declaration', 'parameter_declaration',
  ]),
};

/**
 * Reads the structure of `source`. `text` is the same source with comments and strings blanked
 * (offsets match), used for header text so string contents never look like code. Returns null when
 * the grammars are unavailable or the language is not supported, and { ok: false } when the code does
 * not parse cleanly (the analyzer then uses its text rules and says where parsing stopped).
 */
export function readStructure(language: string, source: string, text: string): AstStructure | null {
  const parser = parsers.get(language as AstLanguage);
  if (!parser) return null;
  const tree = parser.parse(source);
  if (!tree) return null;
  try {
    const root = tree.rootNode;
    if (root.hasError) return { ok: false, errorLine: lineOf(text, firstErrorAt(root)) };
    const out = { fns: [] as AstFn[], loops: [] as AstLoop[], calls: [] as AstCall[], decls: [] as AstDecl[] };
    const visit = VISITORS[language as AstLanguage];
    const wanted = INTERESTING[language as AstLanguage];
    walk(tree.walk(), (type, cursor) => {
      if (wanted.has(type)) visit(cursor.currentNode, type, { source, text, ...out });
    });
    return { ok: true, ...out };
  } finally {
    tree.delete();
  }
}

/** Pre-order walk of every node; the callback reads the type before a node object is made. */
function walk(cursor: TreeCursor, visit: (type: string, cursor: TreeCursor) => void): void {
  try {
    for (;;) {
      visit(cursor.nodeType, cursor);
      if (cursor.gotoFirstChild()) continue;
      while (!cursor.gotoNextSibling()) if (!cursor.gotoParent()) return;
    }
  } finally {
    cursor.delete();
  }
}

function firstErrorAt(root: Node): number {
  let node: Node = root;
  for (;;) {
    const next = node.children.find((c) => c && (c.isError || c.isMissing || c.hasError));
    if (!next) return node.startIndex;
    if (next.isError || next.isMissing) return next.startIndex;
    node = next;
  }
}

interface Sink {
  source: string;
  text: string;
  fns: AstFn[];
  loops: AstLoop[];
  calls: AstCall[];
  decls: AstDecl[];
}
type Visitor = (node: Node, type: string, sink: Sink) => void;

const field = (node: Node, name: string): Node | null => node.childForFieldName(name);
const braced = (node: Node, text: string) => text[node.startIndex] === '{';

/** [bodyStart, bodyEnd) of a function or loop body: inside the braces of a block, else the node itself. */
const bodyRange = (body: Node, text: string): [number, number] =>
  braced(body, text) ? [body.startIndex + 1, body.endIndex - 1] : [body.startIndex, body.endIndex];

/** A C-family loop: its header is the text inside the parentheses after the keyword. */
function cLoop(node: Node, kind: LoopKind, sink: Sink): void {
  const body = field(node, 'body');
  if (!body) return;
  const start = node.startIndex;
  let header = '';
  if (node.type === 'do_statement') {
    const after = /^\s*while\s*\(/.exec(sink.text.slice(body.endIndex));
    if (after) {
      const open = body.endIndex + after[0].length - 1;
      const close = matchBracket(sink.text, open);
      if (close !== -1) header = sink.text.slice(open + 1, close);
    }
  } else {
    const open = sink.text.indexOf('(', start);
    const close = open === -1 || open > body.startIndex ? -1 : matchBracket(sink.text, open);
    if (close !== -1) header = sink.text.slice(open + 1, close);
  }
  const [bodyStart, bodyEnd] = bodyRange(body, sink.text);
  // A braced do-while body ends at its closing brace; any other loop body ends after its statement.
  const end = node.type === 'do_statement' ? bodyEnd : body.endIndex;
  sink.loops.push({ start, bodyStart, bodyEnd: end, header, kind });
}

function addFn(sink: Sink, name: Node | null, label: string | null, body: Node | null, extra: Partial<AstFn> = {}): void {
  if (!name || !body) return;
  const [bodyStart, bodyEnd] = bodyRange(body, sink.text);
  sink.fns.push({ name: label ?? name.text, start: name.startIndex, bodyStart, bodyEnd, memoDecorated: false, implicit: false, ...extra });
}

/** A C-family call: the callee's name, unless it is called on another object (only this.f() / this->f() count). */
function cCall(sink: Sink, callee: Node | null, args: Node | null): void {
  if (!callee || !args) return;
  let nameNode: Node | null = null;
  let pos = callee.startIndex;
  const t = callee.type;
  if (t === 'identifier') nameNode = callee;
  else if (t === 'qualified_identifier') {
    let n: Node | null = callee;
    while (n && n.type === 'qualified_identifier') n = field(n, 'name');
    if (n?.type === 'template_function') n = field(n, 'name');
    if (n?.type === 'identifier') nameNode = n;
  } else if (t === 'template_function') {
    const n = field(callee, 'name');
    if (n?.type === 'identifier') nameNode = n;
  } else if (t === 'member_expression' || t === 'field_expression') {
    const object = field(callee, t === 'member_expression' ? 'object' : 'argument');
    const prop = field(callee, t === 'member_expression' ? 'property' : 'field');
    if (object?.type === 'this' && prop) {
      nameNode = prop;
      pos = object.startIndex;
    }
  }
  if (!nameNode) return;
  sink.calls.push({ pos, name: nameNode.text, argsStart: args.startIndex + 1, argsEnd: Math.max(args.startIndex + 1, args.endIndex - 1) });
}

/** Callback iteration: arr.forEach(x => ...), list.stream().map(...). Its body is the call's argument list. */
function callbackLoop(sink: Sink, member: Node | null, method: Node | null, args: Node | null, needsFunction: boolean): void {
  if (!member || !method || !args || !HOF.has(method.text)) return;
  if (needsFunction && !args.namedChildren.some((a) => a && FUNCTION_VALUES.has(a.type))) return;
  const dot = member.children.find((c) => c?.type === '.' || c?.type === '?.');
  if (!dot) return;
  sink.loops.push({ start: dot.startIndex, bodyStart: args.startIndex + 1, bodyEnd: args.endIndex - 1, header: `.${method.text}(...)`, kind: 'callback' });
}

/** The identifier a (possibly wrapped) declarator declares. */
function declaredIdentifier(node: Node | null): Node | null {
  for (let n = node, depth = 0; n && depth < 8; depth++) {
    if (n.type === 'identifier') return n;
    n = field(n, 'declarator') ?? field(n, 'name') ?? n.namedChildren.find((c) => c?.type === 'identifier' || /declarator$/.test(c?.type ?? '')) ?? null;
  }
  return null;
}

const decl = (sink: Sink, id: Node | null) => {
  if (id?.type === 'identifier') sink.decls.push({ name: id.text, pos: id.startIndex });
};

const VISITORS: Record<AstLanguage, Visitor> = {
  python(node, type, sink) {
    switch (type) {
      case 'function_definition': {
        const name = field(node, 'name');
        const body = field(node, 'body');
        if (!name || !body) return;
        const colon = node.children.filter((c) => c?.type === ':').pop();
        const def = node.children.find((c) => c?.type === 'def');
        const decorators = node.parent?.type === 'decorated_definition' ? node.parent.children.filter((c) => c?.type === 'decorator') : [];
        sink.fns.push({
          name: name.text,
          start: def?.startIndex ?? node.startIndex,
          bodyStart: colon ? colon.endIndex : body.startIndex,
          bodyEnd: body.endIndex,
          memoDecorated: decorators.some((d) => d && /^@\s*(functools\s*\.\s*)?(lru_cache|cache)\b/.test(sink.source.slice(d.startIndex, d.endIndex))),
          implicit: false,
        });
        return;
      }
      case 'assignment': {
        const left = field(node, 'left');
        const right = field(node, 'right');
        if (left?.type === 'identifier' && right?.type === 'lambda') {
          const body = field(right, 'body');
          const colon = right.children.find((c) => c?.type === ':');
          if (body) sink.fns.push({ name: left.text, start: left.startIndex, bodyStart: colon ? colon.endIndex : body.startIndex, bodyEnd: body.endIndex, memoDecorated: false, implicit: false });
        }
        const targets = left?.type === 'identifier' ? [left] : (left?.namedChildren ?? []).filter((c) => c?.type === 'identifier');
        for (const t of targets) decl(sink, t);
        return;
      }
      case 'parameters':
      case 'lambda_parameters':
        for (const p of node.namedChildren) decl(sink, p?.type === 'identifier' ? p : (p && (field(p, 'name') ?? p.namedChildren.find((c) => c?.type === 'identifier'))) ?? null);
        return;
      case 'for_statement':
      case 'while_statement': {
        const body = field(node, 'body');
        const kw = node.children.find((c) => c?.type === 'for' || c?.type === 'while');
        const colon = node.children.find((c) => c?.type === ':');
        if (!body || !kw || !colon) return;
        sink.loops.push({
          start: kw.startIndex,
          bodyStart: colon.endIndex,
          bodyEnd: body.endIndex,
          header: sink.text.slice(kw.endIndex, colon.startIndex).trim(),
          kind: type === 'while_statement' ? 'while' : 'foreach',
        });
        if (type === 'for_statement') {
          const left = field(node, 'left');
          for (const t of left?.type === 'identifier' ? [left] : (left?.namedChildren ?? [])) decl(sink, t);
        }
        return;
      }
      case 'call': {
        const fn = field(node, 'function');
        const args = field(node, 'arguments');
        if (!fn || !args) return;
        let pos = fn.startIndex;
        let name: Node | null = null;
        if (fn.type === 'identifier') name = fn;
        else if (fn.type === 'attribute' && field(fn, 'object')?.text === 'self') {
          name = field(fn, 'attribute');
          pos = fn.startIndex;
        }
        if (name) sink.calls.push({ pos, name: name.text, argsStart: args.startIndex + 1, argsEnd: Math.max(args.startIndex + 1, args.endIndex - 1) });
        return;
      }
      default: {
        if (!COMPREHENSIONS.has(type)) return;
        // The first for clause owns the whole bracket; each later clause nests inside it.
        let first = true;
        for (const clause of node.namedChildren) {
          if (clause?.type !== 'for_in_clause') continue;
          const kw = clause.children.find((c) => c?.type === 'for');
          if (!kw) continue;
          const header = sink.text.slice(kw.endIndex, clause.endIndex).trim();
          const lazy = type === 'generator_expression';
          if (first) sink.loops.push({ start: node.startIndex, bodyStart: node.startIndex + 1, bodyEnd: node.endIndex - 1, header, kind: 'comprehension', lazy });
          else sink.loops.push({ start: kw.startIndex, bodyStart: kw.endIndex, bodyEnd: node.endIndex - 1, header, kind: 'comprehension', lazy });
          first = false;
        }
      }
    }
  },

  javascript(node, type, sink) {
    switch (type) {
      case 'function_declaration':
      case 'generator_function_declaration':
      case 'method_definition':
        return addFn(sink, field(node, 'name'), null, field(node, 'body'));
      case 'variable_declarator': {
        const name = field(node, 'name');
        const value = field(node, 'value');
        if (name?.type === 'identifier' && value && FUNCTION_VALUES.has(value.type)) addFn(sink, name, null, field(value, 'body'));
        return decl(sink, name);
      }
      case 'assignment_expression': {
        const left = field(node, 'left');
        const right = field(node, 'right');
        if (left?.type === 'identifier' && right && FUNCTION_VALUES.has(right.type)) addFn(sink, left, null, field(right, 'body'));
        return;
      }
      case 'field_definition':
      case 'pair': {
        const name = field(node, type === 'pair' ? 'key' : 'property');
        const value = field(node, 'value');
        if (name && /identifier$/.test(name.type) && value && FUNCTION_VALUES.has(value.type)) addFn(sink, name, null, field(value, 'body'));
        return;
      }
      case 'formal_parameters':
        for (const p of node.namedChildren) decl(sink, p?.type === 'identifier' ? p : p?.type === 'assignment_pattern' ? field(p, 'left') : null);
        return;
      case 'for_statement':
        return cLoop(node, 'for', sink);
      case 'for_in_statement':
        return cLoop(node, 'foreach', sink);
      case 'while_statement':
      case 'do_statement':
        return cLoop(node, 'while', sink);
      case 'call_expression': {
        const fn = field(node, 'function');
        const args = field(node, 'arguments');
        cCall(sink, fn, args);
        if (fn?.type === 'member_expression') callbackLoop(sink, fn, field(fn, 'property'), args, true);
        return;
      }
    }
  },

  java(node, type, sink) {
    switch (type) {
      case 'method_declaration':
      case 'constructor_declaration':
        return addFn(sink, field(node, 'name'), null, field(node, 'body'));
      case 'variable_declarator':
      case 'formal_parameter':
        return decl(sink, field(node, 'name'));
      case 'for_statement':
        return cLoop(node, 'for', sink);
      case 'enhanced_for_statement':
        decl(sink, field(node, 'name'));
        return cLoop(node, 'foreach', sink);
      case 'while_statement':
      case 'do_statement':
        return cLoop(node, 'while', sink);
      case 'method_invocation': {
        const object = field(node, 'object');
        const name = field(node, 'name');
        const args = field(node, 'arguments');
        if (name && args && (!object || object.type === 'this')) {
          sink.calls.push({ pos: object ? object.startIndex : name.startIndex, name: name.text, argsStart: args.startIndex + 1, argsEnd: Math.max(args.startIndex + 1, args.endIndex - 1) });
        }
        if (object) callbackLoop(sink, node, name, args, false);
        return;
      }
    }
  },

  cpp(node, type, sink) {
    switch (type) {
      case 'function_definition': {
        let d = field(node, 'declarator');
        while (d && d.type !== 'function_declarator') d = field(d, 'declarator');
        let name = d ? field(d, 'declarator') : null;
        while (name && (name.type === 'qualified_identifier' || name.type === 'template_function')) name = field(name, 'name');
        if (!name) return;
        const implicit = name.type === 'operator_name' || name.type === 'destructor_name';
        if (!implicit && name.type !== 'identifier' && name.type !== 'field_identifier') return;
        return addFn(sink, name, null, field(node, 'body'), { implicit });
      }
      case 'init_declarator': {
        const name = field(node, 'declarator');
        const value = field(node, 'value');
        if (name?.type === 'identifier' && value?.type === 'lambda_expression') addFn(sink, name, null, field(value, 'body'));
        return decl(sink, declaredIdentifier(name));
      }
      case 'assignment_expression': {
        const left = field(node, 'left');
        const right = field(node, 'right');
        if (left?.type === 'identifier' && right?.type === 'lambda_expression') addFn(sink, left, null, field(right, 'body'));
        return;
      }
      case 'declaration':
        for (const d of node.childrenForFieldName('declarator')) if (d && d.type !== 'init_declarator') decl(sink, declaredIdentifier(d));
        return;
      case 'parameter_declaration':
        return decl(sink, declaredIdentifier(field(node, 'declarator')));
      case 'for_statement':
        return cLoop(node, 'for', sink);
      case 'for_range_loop':
        decl(sink, declaredIdentifier(field(node, 'declarator')));
        return cLoop(node, 'foreach', sink);
      case 'while_statement':
      case 'do_statement':
        return cLoop(node, 'while', sink);
      case 'call_expression':
        return cCall(sink, field(node, 'function'), field(node, 'arguments'));
    }
  },
};
