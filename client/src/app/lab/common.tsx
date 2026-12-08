/* Small components shared by the lab panels. */
import type { ReactNode } from 'react';
import type { LabStatus, LineRange } from '../types';
import { rangeText } from './util';

/** A line reference that marks the lines in the editor, or plain text when the code has changed. */
export function LineButton({ range, onShow }: { range: LineRange | null; onShow?: (r: LineRange) => void }) {
  if (!range) return null;
  const text = rangeText(range);
  if (!onShow) return <span className="line-ref">{text}</span>;
  return (
    <button type="button" className="line-ref line-ref--button" onClick={() => onShow(range)} title="Mark these lines in the editor">
      {text}
    </button>
  );
}

const STATUS_TEXT: Record<Exclude<LabStatus, 'ready'>, string> = {
  unconfigured: 'is not configured on this server',
  unavailable: 'is unreachable right now',
};

/** Shown instead of a feature's controls when the service it needs is missing. */
export function ServiceNote({ status, what, env }: { status: LabStatus | undefined; what: string; env: string }) {
  if (status === 'ready') return null;
  if (!status) {
    return <p className="notice notice--warning">This server does not offer {what}. It may be running an older version of CodeLens.</p>;
  }
  return (
    <div className="notice notice--warning">
      <p className="notice__title">
        {what[0].toUpperCase() + what.slice(1)} {STATUS_TEXT[status]}.
      </p>
      {status === 'unconfigured' && <p>The server administrator can enable it with {env}.</p>}
    </div>
  );
}

export function Section({ id, title, aside, children }: { id?: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="lab-section" id={id} aria-label={title}>
      <div className="lab-section__head">
        <h3 className="lab-section__title">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

