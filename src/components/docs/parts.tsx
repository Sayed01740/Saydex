import React from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, Info } from 'lucide-react';

/** The blocks a docs page is written with. The search and the page's contents list read the same elements. */

export const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const H: React.FC<{ children: string }> = ({ children }) => {
  const id = slug(children);
  return (
    <h2 id={id} className="group scroll-mt-24 pt-6 text-xl sm:text-2xl font-semibold text-[var(--text-primary)]">
      {children}
      <a href={`#${id}`} aria-label={`Link to ${children}`} className="ml-2 text-[var(--text-tertiary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
        #
      </a>
    </h2>
  );
};

export const P: React.FC<{ children: React.ReactNode }> = ({ children }) => <p>{children}</p>;

export const B: React.FC<{ children: React.ReactNode }> = ({ children }) => <strong className="font-semibold text-[var(--text-primary)]">{children}</strong>;

export const Steps: React.FC<{ items: React.ReactNode[] }> = ({ items }) => (
  <ol className="space-y-3">
    {items.map((item, i) => (
      <li key={i} className="flex gap-3">
        <span className="shrink-0 w-6 h-6 rounded-full border border-[var(--border-strong)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-center tabular-nums">{i + 1}</span>
        <span className="min-w-0">{item}</span>
      </li>
    ))}
  </ol>
);

export const List: React.FC<{ items: React.ReactNode[] }> = ({ items }) => (
  <ul className="space-y-2 list-disc pl-5 marker:text-[var(--text-tertiary)]">
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ul>
);

export const Note: React.FC<{ warn?: boolean; children: React.ReactNode }> = ({ warn, children }) => (
  <div role="note" className={`flex items-start gap-3 p-4 rounded-xl text-[var(--text-primary)] ${warn ? 'bg-[var(--warning-subtle)]' : 'bg-[var(--bg-surface-elevated)] border border-[var(--border-app)]'}`}>
    {warn ? <AlertTriangle className="w-4 h-4 mt-1 shrink-0 text-[var(--warning)]" /> : <Info className="w-4 h-4 mt-1 shrink-0 text-[var(--text-secondary)]" />}
    <div className="min-w-0">{children}</div>
  </div>
);

export const Table: React.FC<{ head: string[]; rows: React.ReactNode[][] }> = ({ head, rows }) => (
  <div className="overflow-x-auto rounded-xl border border-[var(--border-app)]" tabIndex={0} role="group" aria-label={`Table: ${head.join(', ')}`}>
    <table className="w-full text-left text-sm">
      <thead className="bg-[var(--bg-subtle)] text-xs text-[var(--text-tertiary)]">
        <tr>
          {head.map((h) => (
            <th key={h} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-app)]">
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j} className={`px-4 py-3 align-top ${j === 0 ? 'font-medium text-[var(--text-primary)]' : ''}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const Ext: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 decoration-[var(--border-strong)] hover:decoration-current text-[var(--text-primary)]">
    {children}
  </a>
);

/** A link to another docs page. DocsView turns the click into an in-app move. */
export const Doc: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <a href={`/docs/${to}`} className="underline underline-offset-4 decoration-[var(--border-strong)] hover:decoration-current text-[var(--text-primary)]">
    {children}
  </a>
);

export const Address: React.FC<{ name: string; note: string; address: string; explorer: string }> = ({ name, note, address, explorer }) => {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  };
  return (
    <div className="py-4 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <div className="font-medium text-[var(--text-primary)]">{name}</div>
        <div className="text-sm">{note}</div>
        <div className="mt-1 font-mono text-xs text-[var(--text-primary)] break-all">{address}</div>
      </div>
      <div className="flex items-center gap-4 shrink-0 pt-1 text-[var(--text-tertiary)]">
        <button type="button" onClick={() => void copy()} aria-label={`Copy the ${name} address`} className="tap-area hover:text-[var(--text-primary)] cursor-pointer">
          {copied ? <Check className="w-4 h-4 text-[var(--success)]" /> : <Copy className="w-4 h-4" />}
        </button>
        <a href={`${explorer}/address/${address}`} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name} in the block explorer`} className="tap-area hover:text-[var(--text-primary)]">
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>
    </div>
  );
};
