/**
 * Monaco, bundled with the app (no CDN): only the editor core, its one worker and the syntax
 * definitions of the four languages CodeLens runs. No language service runs here, and nothing typed
 * in the editor leaves the browser except through the workspace's own Run and Analyze requests.
 */
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/editor/editor.api';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import 'monaco-editor/languages/definitions/cpp/register';
import 'monaco-editor/languages/definitions/python/register';
import 'monaco-editor/languages/definitions/java/register';
import 'monaco-editor/languages/definitions/javascript/register';
import type { Theme } from '../../theme/theme';
import type { LanguageId } from '../types';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

// The editor sits on --editor-background in both themes (theme.css): a deep ink on Porcelain, the
// near-black graphite on Graphite Metal.
monaco.editor.defineTheme('codelens-porcelain', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '8592a6', fontStyle: 'italic' },
    { token: 'keyword', foreground: '93a8ff' },
    { token: 'string', foreground: '7fd6b8' },
    { token: 'number', foreground: 'f2c27b' },
    { token: 'type', foreground: '9fd4ff' },
  ],
  colors: {
    'editor.background': '#111827',
    'editor.foreground': '#e6ebf4',
    'editorLineNumber.foreground': '#5b6578',
    'editorLineNumber.activeForeground': '#c6cfdd',
    'editor.lineHighlightBackground': '#1a2334',
    'editor.selectionBackground': '#3557d566',
    'editorCursor.foreground': '#93a8ff',
    'editorIndentGuide.background1': '#222c3d',
  },
});
// Graphite Metal: monochrome silver on near-black, with the theme's muted sage and brass for
// strings and numbers so code stays readable without any saturated accent.
monaco.editor.defineTheme('codelens-graphite', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: '', foreground: 'e8eaed' },
    { token: 'comment', foreground: '7e8791', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'e0e4e8', fontStyle: 'bold' },
    { token: 'string', foreground: '9eb1a5' },
    { token: 'number', foreground: 'c6ae83' },
    { token: 'type', foreground: 'b8c0c9' },
    { token: 'delimiter', foreground: 'adb3ba' },
  ],
  colors: {
    'editor.background': '#090c10',
    'editor.foreground': '#e8eaed',
    'editorLineNumber.foreground': '#4a525c',
    'editorLineNumber.activeForeground': '#adb3ba',
    'editor.lineHighlightBackground': '#111316',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#b8c0c933',
    'editor.inactiveSelectionBackground': '#b8c0c91f',
    'editorCursor.foreground': '#e0e4e8',
    'editorIndentGuide.background1': '#1c2025',
    'editorIndentGuide.activeBackground1': '#30353b',
    'editorWidget.background': '#171a1e',
    'editorWidget.border': '#30353b',
    'scrollbarSlider.background': '#30353b80',
    'scrollbarSlider.hoverBackground': '#444b54aa',
    'focusBorder': '#b8c0c9',
  },
});

export const MONACO_LANGUAGE: Record<LanguageId, string> = { cpp: 'cpp', python: 'python', java: 'java', javascript: 'javascript' };
export const editorTheme = (theme: Theme) => (theme === 'dark' ? 'codelens-graphite' : 'codelens-porcelain');

/**
 * Syntax-highlighted HTML for a code excerpt, from Monaco's tokenizer (which escapes the text). Its token
 * classes take their colors from Monaco's active theme, so that is set first: a page with no editor
 * (a shared snapshot) would otherwise color dark-theme excerpts with Monaco's default light theme.
 */
export function colorize(code: string, language: LanguageId, theme: Theme): Promise<string> {
  monaco.editor.setTheme(editorTheme(theme));
  return monaco.editor.colorize(code, MONACO_LANGUAGE[language], { tabSize: 4 });
}

/** What the workspace may do with the editor. It never edits the code: changes go through the workspace's state. */
export interface EditorHandle {
  /** Shows a line and selects it (the report's line references). */
  revealLine: (line: number) => void;
  /** Marks a range of lines without moving the cursor or selection (the lab's line references). */
  highlight: (start: number, end: number) => void;
  clearHighlight: () => void;
  /** The selected lines, or the cursor's line when nothing is selected. */
  selectedLines: () => { start: number; end: number } | null;
}


export { monaco };
