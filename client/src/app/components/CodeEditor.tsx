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
        const marks = editor.createDecorationsCollection();
        const clamp = (line: number) => Math.min(Math.max(1, line), editor.getModel()?.getLineCount() ?? 1);
        readyRef.current?.({
          revealLine: (line) => {
            const model = editor.getModel();
            if (!model) return;
            const n = clamp(line);
            editor.revealLineInCenter(n);
            editor.setSelection(new monaco.Selection(n, 1, n, model.getLineMaxColumn(n)));
            editor.focus();
          },
          highlight: (start, end) => {
            const a = clamp(Math.min(start, end));
            const b = clamp(Math.max(start, end));
            marks.set([
              {
                range: new monaco.Range(a, 1, b, 1),
                options: { isWholeLine: true, className: 'editor-mark', linesDecorationsClassName: 'editor-mark-gutter' },
              },
            ]);
            editor.revealLinesInCenterIfOutsideViewport(a, b);
          },
          clearHighlight: () => marks.clear(),
          selectedLines: () => {
            const sel = editor.getSelection();
            if (!sel) return null;
            // a selection ending at column 1 of a line does not include that line
            const end = sel.endColumn === 1 && sel.endLineNumber > sel.startLineNumber ? sel.endLineNumber - 1 : sel.endLineNumber;
            return { start: sel.startLineNumber, end };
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
