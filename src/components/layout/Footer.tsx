import React from 'react';
import { ShieldCheck, BookOpen } from 'lucide-react';
import { useProtocol } from '../../context/ProtocolContext';

export const Footer: React.FC = () => {
  const { setActiveView } = useProtocol();

  return (
    <footer className="w-full border-t border-[var(--border-app)] bg-[var(--bg-app)] text-xs text-[var(--text-tertiary)] pt-8 mt-auto pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row items-center justify-between gap-4">
        {/* Protocol Health Bar */}
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="text-[var(--text-secondary)]">You keep custody of your funds</span>

          <span className="text-[var(--border-strong)] hidden sm:inline">•</span>

          <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--primary)]" />
            <span>Uniswap V3 pools, Relay bridge</span>
          </div>
        </div>

        {/* Links & Audits */}
        <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
          <button onClick={() => setActiveView('ink')} className="tap hover:text-[var(--text-primary)] cursor-pointer font-medium">
            Saydex on Ink
          </button>
          <button
            onClick={() => setActiveView('docs')}
            className="tap flex items-center gap-1.5 text-[var(--primary)] hover:underline cursor-pointer font-medium"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Documentation</span>
          </button>
          <span className="text-[var(--border-strong)]">•</span>
          <span className="text-xs text-[var(--text-tertiary)]">
            SAYDEX Protocol v3
          </span>
        </div>
      </div>
    </footer>
  );
};
