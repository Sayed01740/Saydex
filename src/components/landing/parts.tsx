import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';

const EASE = [0.16, 1, 0.3, 1] as const;

/** Fades content up out of a blur the first time it scrolls into view. */
export const Reveal: React.FC<{ children?: React.ReactNode; delay?: number; className?: string }> = ({
  children,
  delay = 0,
  className,
}) => (
  <motion.div
    initial={{ opacity: 0, y: 28, filter: 'blur(8px)' }}
    whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
    viewport={{ once: true, margin: '0px 0px -12% 0px' }}
    transition={{ duration: 0.7, delay, ease: EASE }}
    className={className}
  >
    {children}
  </motion.div>
);

export const SectionTag: React.FC<{ index: string; label: string }> = ({ index, label }) => (
  <p className="landing-display text-sm font-medium text-[var(--text-tertiary)]">
    [ {index} ] <span className="text-[var(--primary)]">/{label}</span>
  </p>
);

/** Filled label inside a darker pill; the arrow slides out on hover. */
export const PillButton: React.FC<{ onClick: () => void; children?: React.ReactNode }> = ({ onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    className="group inline-flex items-center rounded-full p-1.5 bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] cursor-pointer spring-tactile"
  >
    <span className="landing-display inline-flex items-center min-h-[40px] px-5 rounded-full bg-[var(--primary)] group-hover:bg-[var(--primary-hover)] text-[var(--on-primary)] text-base font-semibold transition-colors">
      {children}
    </span>
    <span className="w-11 flex justify-center text-[var(--text-primary)]">
      <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1" />
    </span>
  </button>
);

const GLYPHS = {
  swap: ['.##..', '...#.', '#####', '.#...', '..##.'],
  shield: ['#####', '#...#', '#.#.#', '.#.#.', '..#..'],
  send: ['....#', '..###', '#####', '..###', '....#'],
  wallet: ['####.', '#...#', '#.###', '#...#', '#####'],
};

/** A 5 by 5 dot icon whose lit dots ripple. */
export const DotGlyph: React.FC<{ name: keyof typeof GLYPHS }> = ({ name }) => (
  <svg viewBox="0 0 50 50" className="w-9 h-9" aria-hidden="true">
    {GLYPHS[name].flatMap((row, y) =>
      row.split('').map((cell, x) => (
        <circle
          key={`${x}-${y}`}
          cx={5 + x * 10}
          cy={5 + y * 10}
          r={4}
          fill="var(--primary)"
          opacity={cell === '#' ? 1 : 0.14}
          className={cell === '#' ? 'landing-dot' : undefined}
          style={cell === '#' ? { animationDelay: `${(x + y) * 0.14}s` } : undefined}
        />
      ))
    )}
  </svg>
);
