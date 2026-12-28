import React, { useEffect, useRef } from 'react';
import { useTheme } from '../../context/ThemeContext';

type Point = [number, number];

/** Each fan joins two slowly drifting curves with straight strings; the crossings draw the curved edge. */
const FANS: Array<{ strings: number; from: (u: number, t: number) => Point; to: (u: number, t: number) => Point }> = [
  {
    strings: 72,
    from: (u, t) => [0.5 + 0.62 * u, -0.08 + 0.1 * Math.sin(t * 0.5 + u * 2.4)],
    to: (u, t) => [1.12 - 0.12 * Math.cos(t * 0.35 + u * 1.5), 0.02 + 0.78 * u + 0.05 * Math.sin(t * 0.45)],
  },
  {
    strings: 54,
    from: (u, t) => [0.16 + 0.44 * u + 0.03 * Math.sin(t * 0.4), 0.02 + 0.3 * u * u],
    to: (u, t) => [0.43 + 0.2 * u + 0.03 * Math.cos(t * 0.5 + u * 3), 1.06 - 0.12 * Math.sin(u * Math.PI + t * 0.3)],
  },
];

export const StringField: React.FC<{ className?: string }> = ({ className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const rgb = theme === 'dark' ? '176, 176, 176' : '93, 93, 93';
    const alpha = theme === 'dark' ? 0.34 : 0.2;
    let frame = 0;
    let width = 0;
    let height = 0;
    let lastPaint = 0;
    let time = 4;
    let lastScroll = -1000;
    const onScroll = () => {
      lastScroll = performance.now();
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.lineWidth = 1;
      // Phones get half the strings: the same shape with half the work.
      const density = width < 700 ? 0.55 : 1;
      for (const fan of FANS) {
        const count = Math.round(fan.strings * density);
        for (let i = 0; i <= count; i++) {
          const u = i / count;
          const [x1, y1] = fan.from(u, time);
          const [x2, y2] = fan.to(u, time);
          ctx.strokeStyle = `rgba(${rgb}, ${alpha * (0.35 + 0.65 * Math.abs(Math.sin(u * 3 + time * 0.4)))})`;
          ctx.beginPath();
          ctx.moveTo(x1 * width, y1 * height);
          ctx.lineTo(x2 * width, y2 * height);
          ctx.stroke();
        }
      }
    };

    const fit = () => {
      // Thin, faint lines look the same at 1.5x, with far fewer pixels to fill.
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (width === canvas.offsetWidth && height === canvas.offsetHeight) return;
      width = canvas.offsetWidth;
      height = canvas.offsetHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };

    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      // 30 fps is plenty for a slow drift. While the page scrolls, the scroll gets every frame.
      if (now - lastPaint < 32 || now - lastScroll < 140) return;
      time += lastPaint ? Math.min(now - lastPaint, 100) / 1000 : 0;
      lastPaint = now;
      draw();
    };

    // Run only while on screen, in a visible tab, and with motion allowed.
    let onScreen = true;
    const sync = () => {
      cancelAnimationFrame(frame);
      lastPaint = 0;
      if (onScreen && !document.hidden && !reduceMotion.matches) frame = requestAnimationFrame(loop);
    };
    const visibility = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    const size = new ResizeObserver(fit);
    visibility.observe(canvas);
    size.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('scroll', onScroll, { passive: true });
    reduceMotion.addEventListener('change', sync);

    return () => {
      cancelAnimationFrame(frame);
      visibility.disconnect();
      size.disconnect();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('scroll', onScroll);
      reduceMotion.removeEventListener('change', sync);
    };
  }, [theme]);

  return <canvas ref={canvasRef} aria-hidden="true" className={`pointer-events-none ${className}`} />;
};
