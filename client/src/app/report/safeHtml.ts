/**
 * A last check on syntax-highlighted HTML before it is inserted into the page.
 *
 * Monaco's colorizer escapes the text it highlights, and its output only ever contains <div>, <span>
 * (with a class or an inline colour style) and <br/>. Excerpts can hold text quoted by the AI, so
 * instead of trusting that, the markup is checked against exactly that shape: any other tag, any
 * other attribute, an unescaped "<", or a style beyond colour and font formatting makes the caller fall back
 * to plain text. Pure module with no imports: the client tests import it directly.
 */

const TAG = /<\/?([a-zA-Z0-9]+)((?:\s+[a-zA-Z-]+="[^"<>]*")*)\s*\/?>/g;
const ATTR = /\s+([a-zA-Z-]+)="([^"<>]*)"/g;
const ALLOWED_TAGS = new Set(['div', 'span', 'br']);
// Monaco's inline styles are a colour plus font style, weight and decoration. Each declaration must
// be one of these formatting properties with a plain value: nothing that positions, sizes, overlays
// or fetches anything.
const COLOR = /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|[a-z]{3,20})$/i;
const STYLE_VALUES: Record<string, RegExp> = {
  color: COLOR,
  'background-color': COLOR,
  'font-style': /^(normal|italic|oblique)$/i,
  'font-weight': /^(normal|bold|bolder|lighter|[1-9]00)$/i,
  'text-decoration': /^(none|underline|line-through|overline)(\s+(underline|line-through|overline))*$/i,
};

function safeStyle(style: string): boolean {
  for (const declaration of style.split(';')) {
    if (!declaration.trim()) continue;
    const colon = declaration.indexOf(':');
    if (colon === -1) return false;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim();
    const allowed = STYLE_VALUES[property];
    if (!allowed || !allowed.test(value)) return false;
  }
  return true;
}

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
        if (!safeStyle(value)) ok = false;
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
