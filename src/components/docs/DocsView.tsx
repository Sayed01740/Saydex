import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, Search, X } from 'lucide-react';
import { useProtocol } from '../../context/ProtocolContext';
import { SUPPORT_EMAIL, X_HANDLE, X_URL } from '../../config/links';
import { BrandHero } from '../common/BrandLogo';
import { Button } from '../common/Button';
import { XIcon } from '../common/XIcon';
import { DOC_GROUPS, DOC_PAGES, DocPage } from './pages';
import { H, slug } from './parts';

/** All the words of a page, read from the elements it is written with. */
function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (!React.isValidElement(node)) return '';
  const p = (node as React.ReactElement<Record<string, unknown>>).props;
  return [p.children, p.items, p.head, p.rows, p.name, p.note, p.address].map(textOf).join(' ');
}

function headingsOf(node: React.ReactNode): string[] {
  return React.Children.toArray(node).flatMap((c) => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(c)) return [];
    return c.type === H ? [String(c.props.children)] : c.type === React.Fragment ? headingsOf(c.props.children) : [];
  });
}

const INDEX = DOC_PAGES.map((page) => ({ page, text: textOf(page.body).replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1') }));

function find(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return INDEX.flatMap(({ page, text }) => {
    const title = page.title.toLowerCase();
    const all = `${title} ${page.summary} ${text}`.toLowerCase();
    if (!words.every((w) => all.includes(w))) return [];
    const at = text.toLowerCase().indexOf(words[0]);
    const start = at < 0 ? 0 : text.lastIndexOf(' ', Math.max(0, at - 40)) + 1;
    const snippet = at < 0 ? page.summary : `${start > 0 ? '…' : ''}${text.slice(start, start + 130).trim()}…`;
    return [{ page, snippet, score: words.filter((w) => title.includes(w)).length }];
  }).sort((a, b) => b.score - a.score);
}

const pageFromPath = () => {
  const id = window.location.pathname.toLowerCase().split('/').filter(Boolean)[1];
  return DOC_PAGES.find((p) => p.id === id) ?? null;
};

const FEATURES: [string, string, string][] = [
  ['swap', 'Swap', 'Saydex Route finds the best pool'],
  ['bridge', 'Bridge', 'Relay, including to Solana and Bitcoin'],
  ['send', 'Send', 'Straight from your wallet'],
  ['price-targets', 'Price targets', 'Tells you, does not trade for you'],
  ['pools', 'Pools', 'Earn a share of the trading fees'],
];

export const DocsView: React.FC = () => {
  const { setActiveView } = useProtocol();
  const [page, setPage] = useState(pageFromPath);
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const deferred = useDeferredValue(query);
  const results = useMemo(() => find(deferred), [deferred]);
  const headings = useMemo(() => (page ? headingsOf(page.body) : []), [page]);
  const index = page ? DOC_PAGES.findIndex((p) => p.id === page.id) : -1;

  const go = (id: string | null) => {
    const path = id ? `/docs/${id}` : '/docs';
    if (window.location.pathname !== path || window.location.hash) window.history.pushState({ view: 'docs' }, '', path);
    setPage(pageFromPath());
    setQuery('');
    setMenuOpen(false);
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    const sync = () => {
      const next = pageFromPath();
      setPage(next);
      setQuery('');
    };
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('saydex_path', sync);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('saydex_path', sync);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    const before = document.title;
    document.title = page ? `${page.title} | Saydex docs` : 'Saydex docs';
    return () => {
      document.title = before;
    };
  }, [page]);

  useEffect(() => {
    setCurrent('');
    // The page change also scrolls to the top, so a linked heading is reached just after it.
    const id = decodeURIComponent(window.location.hash.slice(1));
    const jump = id ? window.setTimeout(() => document.getElementById(id)?.scrollIntoView(), 80) : 0;
    const seen = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && setCurrent(e.target.id)), { rootMargin: '-80px 0px -65% 0px' });
    headings.forEach((h) => {
      const el = document.getElementById(slug(h));
      if (el) seen.observe(el);
    });
    return () => {
      window.clearTimeout(jump);
      seen.disconnect();
    };
  }, [headings]);

  /** Links to docs pages stay in the app. A click meant for a new tab is left alone. */
  const onLinkClick = (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const href = (e.target as HTMLElement).closest('a')?.getAttribute('href');
    if (!href?.startsWith('/docs')) return;
    e.preventDefault();
    go(href.split('/')[2] || null);
  };

  const openScreen = (open: NonNullable<DocPage['open']>) => {
    setActiveView(open.view);
    if (open.tab) window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: open.tab }));
  };

  const searchBox = (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)] pointer-events-none" />
      <input
        ref={input}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setQuery('');
          if (e.key === 'Enter' && results[0]) go(results[0].page.id);
        }}
        placeholder="Search docs"
        aria-label="Search docs"
        className="w-full h-11 pl-9 pr-10 rounded-xl bg-[var(--bg-input)] border border-[var(--border-app)] text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--primary)] [&::-webkit-search-cancel-button]:hidden"
      />
      {query ? (
        <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="tap-area !absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      ) : (
        <kbd className="hidden sm:block absolute right-3 top-1/2 -translate-y-1/2 px-1.5 rounded border border-[var(--border-app)] text-xs text-[var(--text-tertiary)]">/</kbd>
      )}
    </div>
  );

  const nav = (
    <nav aria-label="Docs" className="space-y-6">
      {DOC_GROUPS.map((g) => (
        <div key={g.title}>
          <p className="px-3 mb-1 text-sm font-semibold text-[var(--text-primary)]">{g.title}</p>
          <ul>
            {g.pages.map((p) => (
              <li key={p.id}>
                <a
                  href={`/docs/${p.id}`}
                  aria-current={page?.id === p.id ? 'page' : undefined}
                  className={`tap flex items-center px-3 py-1.5 rounded-lg text-sm transition-colors ${
                    page?.id === p.id ? 'bg-[var(--primary-subtle)] font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {p.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  const contact = (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
      <span className="text-[var(--text-secondary)]">Something unclear or wrong? Tell us.</span>
      {SUPPORT_EMAIL && (
        <a href={`mailto:${SUPPORT_EMAIL}`} className="tap-area font-medium text-[var(--text-primary)] hover:underline underline-offset-4">
          {SUPPORT_EMAIL}
        </a>
      )}
      <a href={X_URL} target="_blank" rel="noopener noreferrer" className="tap-area inline-flex items-center gap-2 font-medium text-[var(--text-primary)] hover:underline underline-offset-4">
        <XIcon /> {X_HANDLE}
      </a>
    </div>
  );

  const found = (
    <section aria-live="polite">
      <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
        {results.length ? `Results for “${deferred.trim()}”` : `Nothing found for “${deferred.trim()}”`}
      </h1>
      {results.length ? (
        <ul className="mt-6 divide-y divide-[var(--border-app)] border-y border-[var(--border-app)]">
          {results.map(({ page: p, snippet }) => (
            <li key={p.id}>
              <a href={`/docs/${p.id}`} className="block py-4 group">
                <span className="font-medium text-[var(--text-primary)] group-hover:underline underline-offset-4">{p.title}</span>
                <span className="ml-2 text-xs text-[var(--text-tertiary)]">{p.group}</span>
                <span className="block mt-1 text-sm text-[var(--text-secondary)] break-words">{snippet}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[var(--text-secondary)]">Try a shorter word, such as “fee” or “bridge”.</p>
      )}
    </section>
  );

  const home = (
    <>
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-6">
        <div className="min-w-0">
          <h1 className="text-4xl sm:text-5xl font-semibold leading-[1.1] text-[var(--text-primary)]">
            Saydex <span className="landing-gradient">/docs</span>
          </h1>
          <p className="mt-4 max-w-[55ch] text-[var(--text-secondary)] leading-relaxed">Swap, bridge and send tokens from your own wallet. These pages explain each step, what it costs and what can go wrong.</p>
        </div>
        <div className="shrink-0" aria-hidden="true">
          <BrandHero />
        </div>
      </div>

      <div className="mt-10 grid sm:grid-cols-2 gap-3">
        {[
          ['quick-start', 'Make your first swap', 'Connect a wallet and trade in six steps.'],
          ['bridge', 'Move to another network', 'Send a token across and see it arrive.'],
          ['ink', 'Trade on Ink', 'What runs through our own contract there.'],
          ['security', 'Stay safe', 'What protects you, and what does not.'],
        ].map(([id, title, text]) => (
          <a key={id} href={`/docs/${id}`} className="landing-card group p-5 flex items-start justify-between gap-4">
            <span>
              <span className="block font-semibold text-[var(--text-primary)]">{title}</span>
              <span className="block mt-1 text-sm text-[var(--text-secondary)]">{text}</span>
            </span>
            <ArrowRight className="w-4 h-4 mt-1 shrink-0 text-[var(--text-tertiary)] transition-transform group-hover:translate-x-1" />
          </a>
        ))}
      </div>

      <h2 className="mt-14 text-xl sm:text-2xl font-semibold text-[var(--text-primary)]">What you can do</h2>
      <ul className="mt-4 divide-y divide-[var(--border-app)] border-y border-[var(--border-app)]">
        {FEATURES.map(([id, name, how]) => (
          <li key={id}>
            <a href={`/docs/${id}`} className="py-3.5 flex flex-col sm:flex-row sm:items-center gap-x-6 group">
              <span className="sm:w-40 shrink-0 font-medium text-[var(--text-primary)] group-hover:underline underline-offset-4">{name}</span>
              <span className="text-sm text-[var(--text-secondary)]">{how}</span>
            </a>
          </li>
        ))}
      </ul>

      <h2 className="mt-14 text-xl sm:text-2xl font-semibold text-[var(--text-primary)]">All pages</h2>
      <div className="mt-6 grid sm:grid-cols-2 gap-x-12 gap-y-10">
        {DOC_GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="pb-2 border-b border-[var(--border-app)] font-semibold text-[var(--text-primary)]">{g.title}</h3>
            <ul>
              {g.pages.map((p) => (
                <li key={p.id}>
                  <a href={`/docs/${p.id}`} className="block py-2.5 group">
                    <span className="block text-sm font-medium text-[var(--text-primary)] group-hover:underline underline-offset-4">{p.title}</span>
                    <span className="block text-sm text-[var(--text-secondary)]">{p.summary}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </>
  );

  const article = page && (
    <article key={page.id} className="page-rise">
      <nav aria-label="Breadcrumb" className="text-sm text-[var(--text-tertiary)]">
        <a href="/docs" className="tap-area hover:text-[var(--text-primary)]">Docs</a> / {DOC_PAGES[index].group}
      </nav>
      <header className="mt-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl sm:text-4xl font-semibold leading-tight text-[var(--text-primary)]">{page.title}</h1>
          <p className="mt-2 text-base sm:text-lg text-[var(--text-secondary)]">{page.summary}</p>
        </div>
        {page.open && (
          <Button variant="secondary" size="md" className="shrink-0 self-start" onClick={() => openScreen(page.open!)}>
            {page.open.label}
          </Button>
        )}
      </header>
      <div className="mt-8 space-y-4 leading-relaxed text-[var(--text-secondary)]">{page.body}</div>
      <div className="mt-14 grid sm:grid-cols-2 gap-3">
        {index > 0 ? (
          <a href={`/docs/${DOC_PAGES[index - 1].id}`} className="landing-card p-4 flex items-center gap-3">
            <ArrowLeft className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
            <span>
              <span className="block text-xs text-[var(--text-tertiary)]">Previous</span>
              <span className="block text-sm font-medium text-[var(--text-primary)]">{DOC_PAGES[index - 1].title}</span>
            </span>
          </a>
        ) : (
          <span className="hidden sm:block" />
        )}
        {index < DOC_PAGES.length - 1 && (
          <a href={`/docs/${DOC_PAGES[index + 1].id}`} className="landing-card p-4 flex items-center justify-end gap-3 text-right">
            <span>
              <span className="block text-xs text-[var(--text-tertiary)]">Next</span>
              <span className="block text-sm font-medium text-[var(--text-primary)]">{DOC_PAGES[index + 1].title}</span>
            </span>
            <ArrowRight className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
          </a>
        )}
      </div>
    </article>
  );

  const searching = deferred.trim() !== '';
  const showContents = !searching && headings.length > 1;

  return (
    <div onClick={onLinkClick} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 pb-16 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_190px] gap-10 xl:gap-14">
      <aside className="lg:sticky lg:top-24 lg:self-start lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto no-scrollbar lg:pb-6">
        {searchBox}
        <button
          type="button"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
          className="tap lg:hidden mt-2 w-full px-3 flex items-center justify-between rounded-xl border border-[var(--border-app)] text-sm font-medium text-[var(--text-primary)] cursor-pointer"
        >
          {page?.title ?? 'All pages'}
          <ChevronDown className={`w-4 h-4 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
        </button>
        <div className={`mt-5 ${menuOpen ? 'block' : 'hidden'} lg:block`}>{nav}</div>
      </aside>

      <div className="min-w-0 max-w-3xl mt-8 lg:mt-0">
        {searching ? found : (article ?? home)}
        <div className="mt-14 pt-6 border-t border-[var(--border-app)]">{contact}</div>
      </div>

      {showContents && (
        <aside className="hidden xl:block sticky top-24 self-start">
          <p className="text-sm font-semibold text-[var(--text-primary)]">On this page</p>
          <ul className="mt-3 space-y-2.5 border-l border-[var(--border-app)]">
            {headings.map((h) => (
              <li key={h}>
                <a
                  href={`#${slug(h)}`}
                  className={`block -ml-px pl-4 border-l text-sm transition-colors ${
                    current === slug(h) ? 'border-[var(--primary)] text-[var(--text-primary)]' : 'border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {h}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
};
