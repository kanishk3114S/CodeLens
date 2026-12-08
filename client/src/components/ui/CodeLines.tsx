import type { ReactNode } from 'react';
import type { CodeLine } from '../../content/samples';

type Props = { lines: readonly CodeLine[] };

// Brackets are punctuation tokens of their own, as an editor colours them. This also keeps a
// subscript such as nums[i] out of one text node, which the kit's runtime guard (system.js) would
// otherwise read as a [bracketed placeholder] and outline in red.
function plain(text: string, key: string): ReactNode[] {
  return text.split(/([[\]])/).filter(Boolean).map((part, i) =>
    part === '[' || part === ']' ? (
      <span key={`${key}-${i}`} className="p">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/**
 * Code in the kit's editor style (assets/ui/code/fragment.css): numbered lines, ink-tint tokens and
 * the accent on one marked line. Static markup only: no data-ui, so the kit starts no loop on it.
 */
export default function CodeLines({ lines }: Props) {
  return (
    <pre className="ui-code__pre">
      <code>
        {lines.map((line) => (
          <span key={line.n} className={line.mark ? 'ui-code__ln is-mark' : 'ui-code__ln'} data-n={line.n}>
            {line.tokens.length === 0
              ? ' '
              : line.tokens.flatMap((token, i) =>
                  typeof token === 'string' ? (
                    plain(token, String(i))
                  ) : (
                    <span key={i} className={token[0]}>
                      {token[1]}
                    </span>
                  ),
                )}
          </span>
        ))}
      </code>
    </pre>
  );
}
