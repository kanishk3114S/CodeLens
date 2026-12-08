/**
 * The two charts of the Complexity Visualizer, kept visibly apart:
 *  - GrowthChart: the mathematical shape of the analyzer's Big-O class. Nothing is measured.
 *  - BenchmarkChart: real timings from the execution service, median with the min–max range.
 * No curve is fitted to the measurements and no Big-O is read from them.
 *
 * Colour: one highlighted series in var(--accent) (solid, 2.5px), reference curves in var(--text-muted)
 * (dashed, 1.5px, direct-labelled), so they differ by more than colour; all text in
 * text tokens. Both charts have a hover/focus tooltip and a table view.
 */
import { useCallback, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { BenchmarkPoint } from '../types';
import { classLabel, formatCount, formatN, growthSeries, log10Growth, MAX_LOG10, N_MAX, N_MIN, niceMax, REFERENCE_CLASSES, sameClass, type GrowthClass } from './growth';
import { fmtKb, fmtMs } from './util';

// The SVG is drawn at its real pixel width (measured), so text stays at its CSS size on any screen.
const H = 300;
const M = { top: 16, bottom: 44, left: 64 };
const IH = H - M.top - M.bottom;
const rightMargin = (w: number) => (w < 440 ? 86 : 100);
const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const pow10 = (e: number) => (e === 0 ? '1' : `10${String(e).split('').map((d) => SUPERSCRIPT[Number(d)]).join('')}`);

function useWidth(): [(el: HTMLDivElement | null) => void, number] {
  const [width, setWidth] = useState(640);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(300, Math.round(entry.contentRect.width))));
    ro.observe(el);
    observer.current = ro;
  }, []);
  return [ref, width];
}

/** Spreads direct labels vertically so none overlap (keeps their order, at least `gap` px apart). */
function spread<T extends { y: number }>(labels: T[], gap = 13, min = M.top, max = M.top + IH): T[] {
  const out = [...labels].sort((a, b) => a.y - b.y).map((l) => ({ ...l }));
  for (let i = 0; i < out.length; i++) out[i].y = Math.max(out[i].y, i ? out[i - 1].y + gap : min);
  const overflow = out.length ? out[out.length - 1].y - max : 0;
  if (overflow > 0) for (let i = out.length - 1; i >= 0; i--) out[i].y = Math.min(out[i].y - overflow, i < out.length - 1 ? out[i + 1].y - gap : max);
  return out;
}

/* ---------------------------------------------------------------- theoretical growth */

const LX0 = Math.log10(N_MIN);
const LX1 = Math.log10(N_MAX);
const gy = (log10: number) => M.top + IH - (log10 / MAX_LOG10) * IH;
const X_TICKS = [10, 100, 1000, 10_000, 100_000, 1_000_000];
const Y_TICKS = [0, 3, 6, 9, 12, 15, 18];
const TABLE_NS = [10, 100, 1000, 10_000, 100_000, 1_000_000];

export function GrowthChart({ cls, label }: { cls: GrowthClass; label: string }) {
  const [hoverN, setHoverN] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const titleId = useId();
  const refs = useMemo(() => REFERENCE_CLASSES.filter((r) => !sameClass(r, cls)).map((r) => ({ cls: r, ...growthSeries(r) })), [cls]);
  const main = useMemo(() => growthSeries(cls), [cls]);
  const [plotRef, W] = useWidth();
  const IW = W - M.left - rightMargin(W);
  const gx = (n: number) => M.left + ((Math.log10(n) - LX0) / (LX1 - LX0)) * IW;
  const path = (pts: Array<{ n: number; log10: number }>) => pts.map((p, i) => `${i ? 'L' : 'M'}${gx(p.n).toFixed(1)},${gy(p.log10).toFixed(1)}`).join('');
  // labels of curves that reach the right edge are spread apart there; a curve cut early is labelled where it stops
  const edge = spread(
    [{ text: label, y: main.points.length ? gy(main.points[main.points.length - 1].log10) : M.top, main: true, cut: main.cutAt !== null }, ...refs.map((r) => ({ text: classLabel(r.cls), y: r.points.length ? gy(r.points[r.points.length - 1].log10) : M.top, main: false, cut: r.cutAt !== null }))].filter((l) => !l.cut),
  );

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    const t = Math.min(1, Math.max(0, (x - M.left) / IW));
    setHoverN(Math.max(N_MIN, Math.round(10 ** (LX0 + t * (LX1 - LX0)))));
  };
  const valueAt = (c: GrowthClass, n: number) => {
    const v = log10Growth(c, n);
    return v > MAX_LOG10 ? 'beyond 10¹⁸' : formatCount(v);
  };
  const hoverLog = hoverN === null ? null : log10Growth(cls, hoverN);

  return (
    <figure className="chart">
      <div className="chart__head">
        <figcaption id={titleId} className="chart__title">
          Theoretical growth of {label}
        </figcaption>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? 'Show chart' : 'Show table'}
        </button>
      </div>
      <ul className="legend" aria-label="Legend">
        <li className="legend__item">
          <span className="legend__swatch legend__swatch--main" aria-hidden="true" /> This code: {label}
        </li>
        <li className="legend__item">
          <span className="legend__swatch legend__swatch--faint" aria-hidden="true" /> Reference classes
        </li>
      </ul>
      {table ? (
        <div className="table-wrap">
          <table className="data-table">
            <caption className="sr-only">f(n) for each class at several input sizes</caption>
            <thead>
              <tr>
                <th scope="col">n</th>
                <th scope="col">{label} (this code)</th>
                {refs.map((r) => (
                  <th key={classLabel(r.cls)} scope="col">
                    {classLabel(r.cls)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {TABLE_NS.map((n) => (
                <tr key={n}>
                  <th scope="row" className="mono">
                    {n.toLocaleString('en-US')}
                  </th>
                  <td className="mono">{valueAt(cls, n)}</td>
                  {refs.map((r) => (
                    <td key={classLabel(r.cls)} className="mono">
                      {valueAt(r.cls, n)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart__plot" ref={plotRef}>
          <svg ref={svgRef} width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="chart__svg" role="img" aria-labelledby={titleId}>
            {Y_TICKS.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={M.left + IW} y1={gy(t)} y2={gy(t)} className="chart__grid" />
                <text x={M.left - 8} y={gy(t)} className="chart__tick" textAnchor="end" dominantBaseline="middle">
                  {pow10(t)}
                </text>
              </g>
            ))}
            {X_TICKS.map((n) => (
              <text key={n} x={gx(n)} y={M.top + IH + 18} className="chart__tick" textAnchor="middle">
                {formatN(n)}
              </text>
            ))}
            <line x1={M.left} x2={M.left + IW} y1={M.top + IH} y2={M.top + IH} className="chart__axis" />
            <text x={M.left + IW / 2} y={H - 6} className="chart__axis-label" textAnchor="middle">
              Input size n (log scale)
            </text>
            <text transform={`translate(14 ${M.top + IH / 2}) rotate(-90)`} className="chart__axis-label" textAnchor="middle">
              f(n), log scale
            </text>
            {refs.map((r) => (
              <path key={classLabel(r.cls)} d={path(r.points)} className="chart__line chart__line--faint" />
            ))}
            <path d={path(main.points)} className="chart__line chart__line--main" />
            {edge.map((l) => (
              <text key={l.text} x={M.left + IW + 6} y={l.y} className={l.main ? 'chart__direct' : 'chart__direct chart__direct--faint'} dominantBaseline="middle">
                {l.text}
              </text>
            ))}
            {[{ s: main, text: label, main: true }, ...refs.map((r) => ({ s: r, text: classLabel(r.cls), main: false }))]
              .filter((x) => x.s.cutAt !== null && x.s.points.length > 0)
              .map((x) => {
                const last = x.s.points[x.s.points.length - 1];
                return (
                  <text key={x.text} x={gx(last.n) + 6} y={M.top + 6} className={x.main ? 'chart__direct' : 'chart__direct chart__direct--faint'} dominantBaseline="middle">
                    {x.text} ↑
                  </text>
                );
              })}
            {hoverN !== null && hoverLog !== null && (
              <g pointerEvents="none">
                <line x1={gx(hoverN)} x2={gx(hoverN)} y1={M.top} y2={M.top + IH} className="chart__crosshair" />
                {hoverLog <= MAX_LOG10 && <circle cx={gx(hoverN)} cy={gy(hoverLog)} r={5} className="chart__dot" />}
              </g>
            )}
            <rect x={M.left} y={M.top} width={IW} height={IH} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHoverN(null)} />
          </svg>
          {hoverN !== null && (
            <div className="chart__tip" style={{ left: `${(gx(hoverN) / W) * 100}%` }} role="status">
              <span className="chart__tip-n">n = {hoverN.toLocaleString('en-US')}</span>
              <span>
                {label}: {valueAt(cls, hoverN)}
              </span>
            </div>
          )}
        </div>
      )}
      <p className="fine">
        The mathematical shape of the class, not a measurement. Constant factors and lower-order terms are ignored, so only the shape is meaningful.
        {main.cutAt !== null && ` The curve leaves the chart near n = ${main.cutAt.toLocaleString('en-US')}.`}
      </p>
    </figure>
  );
}

/* ---------------------------------------------------------------- measured benchmark */

export function BenchmarkChart({ points, title }: { points: BenchmarkPoint[]; title: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const titleId = useId();
  const [plotRef, W] = useWidth();
  const IW = W - M.left - 24;
  const sizes = points.map((p) => p.size);
  const xMin = Math.min(...sizes, 0);
  const xMax = Math.max(...sizes, 1);
  const plotted = points.filter((p) => p.medianTimeMs !== null && (p.status === 'measured' || p.status === 'below_resolution'));
  const yMax = niceMax(Math.max(1, ...plotted.map((p) => p.maxTimeMs ?? p.medianTimeMs ?? 0)));
  const bx = (s: number) => M.left + ((s - xMin) / (xMax - xMin || 1)) * IW;
  const by = (ms: number) => M.top + IH - (ms / yMax) * IH;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax);
  const line = plotted.map((p, i) => `${i ? 'L' : 'M'}${bx(p.size).toFixed(1)},${by(p.medianTimeMs!).toFixed(1)}`).join('');
  const hp = hover === null ? null : points[hover];

  return (
    <figure className="chart">
      <div className="chart__head">
        <figcaption id={titleId} className="chart__title">
          {title}
        </figcaption>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setTable((t) => !t)} aria-pressed={table}>
          {table ? 'Show chart' : 'Show table'}
        </button>
      </div>
      {table ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Size</th>
                <th scope="col">Status</th>
                <th scope="col">Median</th>
                <th scope="col">Min</th>
                <th scope="col">Max</th>
                <th scope="col">Memory</th>
                <th scope="col">Runs</th>
                <th scope="col">Input</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.size}>
                  <th scope="row" className="mono">
                    {p.size.toLocaleString('en-US')}
                  </th>
                  <td>
                    {p.status.replace('_', ' ')}
                    {p.note && <p className="fine">{p.note}</p>}
                  </td>
                  <td className="mono">{fmtMs(p.medianTimeMs)}</td>
                  <td className="mono">{fmtMs(p.minTimeMs)}</td>
                  <td className="mono">{fmtMs(p.maxTimeMs)}</td>
                  <td className="mono">{fmtKb(p.medianMemoryKb)}</td>
                  <td className="mono">
                    {p.runs.length}
                    {p.outliers.length ? ` (${p.outliers.length} outlier${p.outliers.length === 1 ? '' : 's'})` : ''}
                  </td>
                  <td className="mono">{p.inputBytes.toLocaleString('en-US')} B</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart__plot" ref={plotRef}>
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="chart__svg" role="img" aria-labelledby={titleId}>
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={M.left} x2={M.left + IW} y1={by(t)} y2={by(t)} className="chart__grid" />
                <text x={M.left - 8} y={by(t)} className="chart__tick" textAnchor="end" dominantBaseline="middle">
                  {Number.isInteger(t) ? t : t.toFixed(1)} ms
                </text>
              </g>
            ))}
            {/* on a linear axis small sizes sit close together: a label too near the one before is left to the tooltip and table */}
            {points
              .reduce<number[]>((shown, p) => (shown.length && bx(p.size) - bx(shown[shown.length - 1]) < 40 ? shown : [...shown, p.size]), [])
              .map((size) => (
                <text key={size} x={bx(size)} y={M.top + IH + 18} className="chart__tick" textAnchor="middle">
                  {formatN(size)}
                </text>
              ))}
            <line x1={M.left} x2={M.left + IW} y1={M.top + IH} y2={M.top + IH} className="chart__axis" />
            <text x={M.left + IW / 2} y={H - 6} className="chart__axis-label" textAnchor="middle">
              Input size ({points.length} sizes, linear scale)
            </text>
            <text transform={`translate(14 ${M.top + IH / 2}) rotate(-90)`} className="chart__axis-label" textAnchor="middle">
              Median CPU time
            </text>
            {line && <path d={line} className="chart__line chart__line--main" />}
            {points.map((p, i) => {
              const x = bx(p.size);
              if (p.medianTimeMs === null || !(p.status === 'measured' || p.status === 'below_resolution')) {
                return (
                  <g key={p.size} tabIndex={0} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} aria-label={`Size ${p.size}: ${p.status}`}>
                    <rect x={x - 12} y={M.top + IH - 24} width={24} height={24} fill="transparent" />
                    <text x={x} y={M.top + IH - 8} className="chart__miss" textAnchor="middle">
                      ×
                    </text>
                  </g>
                );
              }
              const lo = p.minTimeMs ?? p.medianTimeMs;
              const hi = p.maxTimeMs ?? p.medianTimeMs;
              return (
                <g
                  key={p.size}
                  tabIndex={0}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(null)}
                  aria-label={`Size ${p.size}: median ${p.medianTimeMs} ms, range ${lo} to ${hi} ms`}
                >
                  {hi !== lo && (
                    <>
                      <line x1={x} x2={x} y1={by(lo)} y2={by(hi)} className="chart__whisker" />
                      <line x1={x - 5} x2={x + 5} y1={by(lo)} y2={by(lo)} className="chart__whisker" />
                      <line x1={x - 5} x2={x + 5} y1={by(hi)} y2={by(hi)} className="chart__whisker" />
                    </>
                  )}
                  <circle cx={x} cy={by(p.medianTimeMs)} r={5} className={p.status === 'measured' ? 'chart__dot' : 'chart__dot chart__dot--hollow'} />
                  <circle cx={x} cy={by(p.medianTimeMs)} r={16} fill="transparent" />
                </g>
              );
            })}
          </svg>
          {hp && (
            <div className="chart__tip" style={{ left: `${(bx(hp.size) / W) * 100}%` }} role="status">
              <span className="chart__tip-n">size {hp.size.toLocaleString('en-US')}</span>
              {hp.medianTimeMs !== null && (hp.status === 'measured' || hp.status === 'below_resolution') ? (
                <>
                  <span>median {fmtMs(hp.medianTimeMs)}</span>
                  <span>
                    range {fmtMs(hp.minTimeMs)} – {fmtMs(hp.maxTimeMs)}
                  </span>
                  {hp.status === 'below_resolution' && <span>below timer resolution</span>}
                </>
              ) : (
                <span>{hp.status === 'skipped' ? 'not run (a smaller size failed)' : 'no valid measurement'}</span>
              )}
            </div>
          )}
        </div>
      )}
      <p className="fine">Dots are medians; bars show the fastest and slowest run. A hollow dot is below the timer’s resolution, a cross marks a size with no valid measurement.</p>
    </figure>
  );
}
