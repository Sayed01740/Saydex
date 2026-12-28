import React, { useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import { useProtocol } from '../../context/ProtocolContext';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../common/Button';
import { ALL_CHAINS } from '../../config/chains';
import {
  ArrowRight,
  Layers,
  Sparkles,
  ArrowLeftRight,
  Send,
  Wallet,
} from 'lucide-react';

export const HeroSection: React.FC = () => {
  const { setActiveView, tokens } = useProtocol();
  const { theme } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const handleLaunchTerminal = (tab: 'swap' | 'send' | 'bridge' = 'swap') => {
    setActiveView('swap');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: tab }));
      const el =
        document.getElementById('swap-terminal-section') ||
        document.getElementById('swap-card-container');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const mainnetCount = ALL_CHAINS.filter((c) => !c.testnet).length;
  const testnetCount = ALL_CHAINS.length - mainnetCount;

  // Subtle animated canvas of liquidity paths, market routes, and traveling particles (Section 15, 16)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const rgb = theme === 'dark' ? '0, 210, 180' : '0, 120, 106';
    let width = 0;
    let height = 0;

    const fitCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.offsetWidth || 1200;
      height = canvas.offsetHeight || 400;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fitCanvas();

    const initNodes = (w: number, h: number) =>
      Array.from({ length: 14 }, (_, i) => ({
        x: (w * (i + 1)) / 15 + (Math.random() - 0.5) * 40,
        y: h * 0.3 + (Math.random() - 0.5) * (h * 0.45),
        radius: Math.random() * 2.5 + 2,
        pulse: Math.random() * Math.PI * 2,
      }));

    let nodes = initNodes(width, height);

    const handleResize = () => {
      // Mobile browsers fire resize while the address bar hides; only width matters.
      if (canvas.offsetWidth === width) return;
      fitCanvas();
      nodes = initNodes(width, height);
      if (!animationFrameId) draw();
    };

    window.addEventListener('resize', handleResize);

    // Traveling liquidity particles
    const particles = Array.from({ length: 22 }, () => ({
      fromIndex: Math.floor(Math.random() * nodes.length),
      toIndex: Math.floor(Math.random() * nodes.length),
      progress: Math.random(),
      speed: 0.003 + Math.random() * 0.004,
    }));

    let time = 0;

    const draw = () => {
      time += 0.015;
      ctx.clearRect(0, 0, width, height);

      // Draw subtle connective routing lines
      ctx.lineWidth = 1;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          if (dist < width * 0.32) {
            const alpha = Math.max(0, (1 - dist / (width * 0.32)) * 0.12);
            ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[j].x, nodes[j].y);
            ctx.stroke();
          }
        }
      }

      // Draw nodes
      nodes.forEach((node) => {
        const pulseFactor = Math.sin(time + node.pulse) * 0.3 + 0.7;
        ctx.fillStyle = `rgba(${rgb}, ${0.35 * pulseFactor})`;
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius * pulseFactor, 0, Math.PI * 2);
        ctx.fill();
      });

      // Draw traveling particles
      particles.forEach((p) => {
        p.progress += p.speed;
        if (p.progress >= 1) {
          p.progress = 0;
          p.fromIndex = Math.floor(Math.random() * nodes.length);
          p.toIndex = (p.fromIndex + 1 + Math.floor(Math.random() * (nodes.length - 1))) % nodes.length;
        }

        const from = nodes[p.fromIndex];
        const to = nodes[p.toIndex];
        const px = from.x + (to.x - from.x) * p.progress;
        const py = from.y + (to.y - from.y) * p.progress;

        ctx.fillStyle = `rgba(${rgb}, 0.75)`;
        ctx.beginPath();
        ctx.arc(px, py, 1.8, 0, Math.PI * 2);
        ctx.fill();
      });

    };

    const loop = () => {
      draw();
      animationFrameId = requestAnimationFrame(loop);
    };

    // Run only while the canvas is on screen, the tab is visible and motion is allowed.
    let onScreen = true;
    const sync = () => {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = 0;
      if (onScreen && !document.hidden && !reduceMotion.matches) loop();
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    reduceMotion.addEventListener('change', sync);
    draw();

    return () => {
      cancelAnimationFrame(animationFrameId);
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reduceMotion.removeEventListener('change', sync);
      window.removeEventListener('resize', handleResize);
    };
  }, [theme]);

  return (
    <div className="relative overflow-hidden pt-10 pb-20 sm:pt-14 sm:pb-24">
      {/* Background Interactive Route Flow Canvas */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full pointer-events-none opacity-45 dark:opacity-35"
      />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10 sm:space-y-14">
        {/* Hero Split / Centered Stage */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="text-center space-y-7 max-w-4xl mx-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.08, duration: 0.3 }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--primary-subtle)] border border-[var(--primary)]/30 text-xs font-semibold text-[var(--primary)] shadow-xs"
          >
            <span className="w-2 h-2 rounded-full bg-[var(--primary)] animate-pulse" />
            <span>Uniswap V3 and V4 routing</span>
            <Sparkles className="w-3.5 h-3.5" />
          </motion.div>

          <div className="space-y-4">
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-[1.08] text-heading-gradient">
              Swap and send tokens on{' '}
              <span className="text-brand-gradient">{mainnetCount} networks</span>
            </h1>
            <p className="text-sm sm:text-lg text-[var(--text-secondary)] max-w-2xl mx-auto leading-relaxed">
              Get a quote from the pool, check the token's contract, and sign from your own wallet. Saydex never holds your funds.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <Button
              variant="primary"
              size="lg"
              onClick={() => handleLaunchTerminal('swap')}
              rightIcon={<ArrowRight className="w-4 h-4" />}
              className="w-full sm:w-auto shadow-lg shadow-[var(--primary)]/15 spring-tactile"
            >
              Start trading
            </Button>

            <Button
              variant="secondary"
              size="lg"
              onClick={() => setActiveView('explore')}
              className="w-full sm:w-auto spring-tactile"
            >
              Explore tokens
            </Button>
          </div>
        </motion.div>

        {/* Animated Live Metrics Strip */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.16, duration: 0.4 }}
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 max-w-5xl mx-auto"
        >
          {[
            { label: 'Networks', value: String(mainnetCount), sub: `plus ${testnetCount} testnets` },
            { label: 'Tokens listed', value: String(tokens.length), sub: 'Uniswap token lists' },
            { label: 'Fee tiers', value: '4', sub: '0.01% to 1%' },
            { label: 'Custody', value: 'Yours', sub: 'You sign every trade' },
          ].map((stat) => (
            <motion.div
              key={stat.label}
              whileHover={{ y: -3 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              className="saydex-card-elevated rounded-2xl p-4 text-left"
            >
              <span className="text-xs text-[var(--text-tertiary)] font-semibold">
                {stat.label}
              </span>
              <div className="text-xl sm:text-2xl font-bold font-mono text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
                <span>{stat.value}</span>
              </div>
              <div className="text-xs mt-1 text-[var(--text-secondary)]">{stat.sub}</div>
            </motion.div>
          ))}
        </motion.div>

        {/* Bento Feature Showcase */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.24, duration: 0.45 }}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 max-w-6xl mx-auto"
        >
          {[
            {
              title: 'Swap',
              desc: 'On-chain quotes, limit orders and price history for every pair.',
              icon: ArrowLeftRight,
              action: () => handleLaunchTerminal('swap'),
              cta: 'Open swap',
            },
            {
              title: 'Bridge preview',
              desc: 'Walk through a cross-chain transfer. This is a simulation for now.',
              icon: Layers,
              action: () => handleLaunchTerminal('bridge'),
              cta: 'Try the preview',
            },
            {
              title: 'Send',
              desc: 'Transfer tokens to any address, with saved and recent recipients.',
              icon: Send,
              action: () => handleLaunchTerminal('send'),
              cta: 'Open send',
            },
            {
              title: 'Portfolio',
              desc: 'See balances and activity, or watch any address without connecting.',
              icon: Wallet,
              action: () => setActiveView('portfolio'),
              cta: 'View portfolio',
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <motion.button
                key={card.title}
                type="button"
                onClick={card.action}
                whileHover={{ y: -4 }}
                className="saydex-card-elevated rounded-2xl p-5 text-left flex flex-col justify-between gap-4 cursor-pointer group"
              >
                <div className="space-y-3">
                  <div className="w-10 h-10 rounded-xl bg-[var(--primary-subtle)] border border-[var(--primary)]/25 flex items-center justify-center text-[var(--primary)] group-hover:scale-105 transition-transform">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">{card.title}</h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{card.desc}</p>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--primary)]">
                  {card.cta} <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </span>
              </motion.button>
            );
          })}
        </motion.div>

      </div>
    </div>
  );
};
