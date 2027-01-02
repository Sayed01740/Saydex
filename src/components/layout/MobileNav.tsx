import React from 'react';
import { motion } from 'motion/react';
import { useProtocol } from '../../context/ProtocolContext';
import { ArrowLeftRight, Compass, Droplets, Wallet, BookOpen, Trophy } from 'lucide-react';

export const MobileNav: React.FC = () => {
  const { activeView, setActiveView } = useProtocol();

  const items = [
    { id: 'swap', label: 'Trade', icon: ArrowLeftRight },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'pools', label: 'Pools', icon: Droplets },
    { id: 'portfolio', label: 'Portfolio', icon: Wallet },
    { id: 'points', label: 'Points', icon: Trophy },
    { id: 'docs', label: 'Docs', icon: BookOpen },
  ] as const;

  return (
    <nav
      aria-label="Main"
      className="bottom-nav lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-surface)] border-t border-[var(--border-app)] px-1 pt-1.5 pb-safe grid grid-cols-6"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeView === item.id || (item.id === 'pools' && activeView === 'positions');
        return (
          <button
            key={item.id}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            onClick={() => setActiveView(item.id)}
            className={`relative flex flex-col items-center justify-center min-h-[52px] rounded-xl transition-colors cursor-pointer spring-tactile ${
              isActive
                ? 'text-[var(--primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="mobile-nav-indicator"
                transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                className="absolute -top-1.5 w-6 h-0.5 rounded-full bg-[var(--primary)]"
              />
            )}
            <Icon className="w-5 h-5" />
            <span className="text-[11px] mt-1">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
