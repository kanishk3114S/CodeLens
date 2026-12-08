/**
 * The code editor. Monaco itself is set up in ./monaco (bundled, no CDN, no language services).
 */
import Editor from '@monaco-editor/react';
import { useEffect, useRef, useState } from 'react';
import { currentTheme, type Theme } from '../../theme/theme';
import type { LanguageId } from '../types';
import { editorTheme, monaco, MONACO_LANGUAGE, type EditorHandle } from './monaco';

interface Props {
  language: LanguageId;
  value: string;
  onChange: (value: string) => void;
  /** Ctrl/Cmd+Enter inside the editor. */
  onRun?: () => void;
  label: string;
  onReady?: (handle: EditorHandle | null) => void;
}

export default function CodeEditor({ language, value, onChange, onRun, label, onReady }: Props) {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  // the shortcut is bound once, on mount; it calls whatever onRun is current
  const runRef = useRef(onRun);
  useEffect(() => {
    runRef.current = onRun;
  }, [onRun]);
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  }, [onReady]);
  useEffect(() => () => readyRef.current?.(null), []);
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
        readyRef.current?.({
          revealLine: (line) => {
            const model = editor.getModel();
            if (!model) return;
            const n = Math.min(Math.max(1, line), model.getLineCount());
            editor.revealLineInCenter(n);
            editor.setSelection(new monaco.Selection(n, 1, n, model.getLineMaxColumn(n)));
            editor.focus();
          },
        });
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
