import React from 'react';
import { ShieldCheck, BookOpen, Mail } from 'lucide-react';
import { useProtocol } from '../../context/ProtocolContext';
import { SUPPORT_EMAIL, X_HANDLE, X_URL } from '../../config/links';
import { XIcon } from '../common/XIcon';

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
            <a href="/docs/contracts" className="hover:text-[var(--text-primary)] hover:underline">Contracts Saydex uses</a>
          </div>
        </div>

        {/* Links & Audits */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
          <a href={X_URL} target="_blank" rel="noopener noreferrer" className="tap flex items-center gap-1.5 hover:text-[var(--text-primary)] font-medium">
            <XIcon className="w-3 h-3" />
            <span>{X_HANDLE}</span>
          </a>
          {SUPPORT_EMAIL && (
            <a href={`mailto:${SUPPORT_EMAIL}`} className="tap flex items-center gap-1.5 hover:text-[var(--text-primary)] font-medium">
              <Mail className="w-3.5 h-3.5" />
              <span>{SUPPORT_EMAIL}</span>
            </a>
          )}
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
            Saydex Protocol
          </span>
        </div>
      </div>
    </footer>
  );
};
