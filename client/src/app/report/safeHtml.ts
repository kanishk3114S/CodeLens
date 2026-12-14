/**
 * A last check on syntax-highlighted HTML before it is inserted into the page.
 *
 * Monaco's colorizer escapes the text it highlights, and its output only ever contains <div>, <span>
 * (with a class or an inline colour style) and <br/>. Excerpts can hold text quoted by the AI, so
 * instead of trusting that, the markup is checked against exactly that shape: any other tag, any
 * other attribute, an unescaped "<", or a style that could load something makes the caller fall back
 * to plain text. Pure module with no imports: the client tests import it directly.
 */

const TAG = /<\/?([a-zA-Z0-9]+)((?:\s+[a-zA-Z-]+="[^"<>]*")*)\s*\/?>/g;
const ATTR = /\s+([a-zA-Z-]+)="([^"<>]*)"/g;
const ALLOWED_TAGS = new Set(['div', 'span', 'br']);
// Monaco's inline styles are colours and font styles only; nothing that fetches or runs anything.
const SAFE_STYLE = /^[a-zA-Z0-9#:;,.%()\s-]*$/;
const UNSAFE_STYLE = /url\s*\(|expression\s*\(|image|import|@|\\/i;

/** The markup when it is exactly highlighted, escaped text; null otherwise. */
export function safeHighlightHtml(html: string): string | null {
  let ok = true;
  const stripped = html.replace(TAG, (_whole, name: string, attrs: string) => {
    if (!ALLOWED_TAGS.has(name.toLowerCase())) ok = false;
    for (const [, attr, value] of attrs.matchAll(ATTR)) {
      const a = attr.toLowerCase();
      if (a === 'class') {
        if (!/^[a-zA-Z0-9_\s-]*$/.test(value)) ok = false;
      } else if (a === 'style') {
        if (!SAFE_STYLE.test(value) || UNSAFE_STYLE.test(value)) ok = false;
      } else ok = false;
    }
    return '';
  });
  // What is left is the text between tags: any "<" or ">" there is markup that did not parse as allowed.
  if (!ok || /[<>]/.test(stripped)) return null;
  // Text may contain only well-formed entities, never a bare "&" that starts something else.
  if (/&(?!(?:[a-zA-Z]{2,8}|#\d{1,6}|#x[0-9a-fA-F]{1,6});)/.test(stripped)) return null;
  return html;
}
