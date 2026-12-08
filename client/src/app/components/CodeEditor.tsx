/**
 * Monaco, bundled with the app (no CDN): only the editor core, its one worker and the syntax
 * definitions of the four languages CodeLens runs. No language service runs here, and nothing typed
 * in the editor leaves the browser except through the workspace's own Run and Analyze requests.
 */
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor/editor/editor.api';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import 'monaco-editor/languages/definitions/cpp/register';
import 'monaco-editor/languages/definitions/python/register';
import 'monaco-editor/languages/definitions/java/register';
import 'monaco-editor/languages/definitions/javascript/register';
import { useEffect, useRef, useState } from 'react';
import { currentTheme, type Theme } from '../../theme/theme';
import type { LanguageId } from '../types';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

// The editor sits on --editor-background in both themes (theme.css): a deep ink on Porcelain, the
// darker midnight on Midnight. Comments and keywords take each theme's accent family.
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
monaco.editor.defineTheme('codelens-midnight', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '7d8aa0', fontStyle: 'italic' },
    { token: 'keyword', foreground: '69d8cb' },
    { token: 'string', foreground: 'a8e3a0' },
    { token: 'number', foreground: 'e7b86a' },
    { token: 'type', foreground: '8ce6dc' },
  ],
  colors: {
    'editor.background': '#080e18',
    'editor.foreground': '#edf3fc',
    'editorLineNumber.foreground': '#4a5871',
    'editorLineNumber.activeForeground': '#a0aec3',
    'editor.lineHighlightBackground': '#0f1828',
    'editor.selectionBackground': '#69d8cb40',
    'editorCursor.foreground': '#69d8cb',
    'editorIndentGuide.background1': '#17243a',
  },
});

const MONACO_LANGUAGE: Record<LanguageId, string> = { cpp: 'cpp', python: 'python', java: 'java', javascript: 'javascript' };
const editorTheme = (theme: Theme) => (theme === 'dark' ? 'codelens-midnight' : 'codelens-porcelain');

interface Props {
  language: LanguageId;
  value: string;
  onChange: (value: string) => void;
  /** Ctrl/Cmd+Enter inside the editor. */
  onRun?: () => void;
  label: string;
}

export default function CodeEditor({ language, value, onChange, onRun, label }: Props) {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  // the shortcut is bound once, on mount; it calls whatever onRun is current
  const runRef = useRef(onRun);
  useEffect(() => {
    runRef.current = onRun;
  }, [onRun]);
  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    window.addEventListener('codelens:theme', sync);
    return () => window.removeEventListener('codelens:theme', sync);
  }, []);

  return (
    <Editor
      height="100%"
      language={MONACO_LANGUAGE[language]}
      value={value}
      theme={editorTheme(theme)}
      onChange={(next) => onChange(next ?? '')}
      loading={<div className="editor-loading">Loading the editor…</div>}
      onMount={(editor) => {
        editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current?.());
      }}
      options={{
        ariaLabel: label,
        fontFamily: '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace',
        fontSize: 14,
        lineHeight: 22,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        tabSize: 4,
        automaticLayout: true,
        padding: { top: 12, bottom: 12 },
        renderLineHighlight: 'line',
        smoothScrolling: true,
        wordWrap: 'off',
        fixedOverflowWidgets: true,
        accessibilitySupport: 'auto',
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
      }}
    />
  );
}
