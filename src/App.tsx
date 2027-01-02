import React, { Suspense, lazy, useEffect } from 'react';
import { useProtocol } from './context/ProtocolContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { MobileNav } from './components/layout/MobileNav';
import { ToastContainer } from './components/common/ToastContainer';
import { preloadCommonModals } from './components/common/lazyModals';
import { motion, MotionConfig } from 'motion/react';
import './utils/tradeTab';
import { StringField } from './components/landing/StringField';

const loadTrade = () => import('./components/swap/SwapTerminalView');
const SwapTerminalView = lazy(() => loadTrade().then((m) => ({ default: m.SwapTerminalView })));
const HeroSection = lazy(() =>
  import('./components/landing/HeroSection').then((m) => ({ default: m.HeroSection }))
);
const loadExplore = () => import('./components/explore/ExploreView');
const ExploreView = lazy(() => loadExplore().then((m) => ({ default: m.ExploreView })));
const loadPools = () => import('./components/pools/PoolsView');
const PoolsView = lazy(() => loadPools().then((m) => ({ default: m.PoolsView })));
const loadPortfolio = () => import('./components/portfolio/PortfolioView');
const PortfolioView = lazy(() => loadPortfolio().then((m) => ({ default: m.PortfolioView })));
const loadPoints = () => import('./components/points/PointsView');
const PointsView = lazy(() => loadPoints().then((m) => ({ default: m.PointsView })));
const loadDocs = () => import('./components/docs/DocsView');
const DocsView = lazy(() => loadDocs().then((m) => ({ default: m.DocsView })));
const InkView = lazy(() => import('./components/ink/InkView').then((m) => ({ default: m.InkView })));

const ViewSkeleton = () => (
  <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
    <div className="h-10 w-64 rounded-xl bg-[var(--bg-surface)] shimmer-wave border border-[var(--border-app)]" />
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-36 rounded-2xl bg-[var(--bg-surface)] shimmer-wave border border-[var(--border-app)]"
        />
      ))}
    </div>
    <div className="h-64 rounded-2xl bg-[var(--bg-surface)] shimmer-wave border border-[var(--border-app)]" />
  </div>
);

export default function App() {
  const { activeView } = useProtocol();
  const viewKey = activeView === 'positions' ? 'pools' : activeView;

  useEffect(() => {
    let stopped = false;
    const id = window.setTimeout(async () => {
      loadTrade().catch(() => {});
      preloadCommonModals();
      // Then the other pages, one at a time, so a tap on the menu opens at once.
      if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
      for (const load of [loadExplore, loadPools, loadPortfolio, loadPoints, loadDocs]) {
        await new Promise((resolve) => window.setTimeout(resolve, 400));
        if (stopped) return;
        await load().catch(() => {});
      }
    }, 2500);
    return () => {
      stopped = true;
      window.clearTimeout(id);
    };
  }, []);

  // A new page starts at its top instead of keeping the last page's scroll position.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [viewKey]);

  const renderActiveView = () => {
    switch (activeView) {
      case 'landing':
        return <HeroSection />;
      case 'swap':
        return <SwapTerminalView />;
      case 'explore':
        return <ExploreView />;
      case 'pools':
      case 'positions':
        return <PoolsView />;
      case 'portfolio':
        return <PortfolioView />;
      case 'points':
        return <PointsView />;
      case 'ink':
        return <InkView />;
      case 'docs':
        return <DocsView />;
      default:
        return <SwapTerminalView />;
    }
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-dvh saydex-ambient-bg text-[var(--text-primary)] font-sans flex flex-col selection:bg-[var(--primary)] selection:text-[var(--on-primary)]">
      {/* Top Protocol Navbar */}
      <Navbar />

      {/* Main Content Area with View Transition */}
      <main className="relative flex-1">
        {/* The home page draws its own, larger field. */}
        {viewKey !== 'landing' && (
          <StringField className="landing-strings absolute inset-x-0 top-0 w-full h-[420px] opacity-60" />
        )}
        <motion.div
          className="relative"
          key={viewKey}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
          <Suspense fallback={<ViewSkeleton />}>{renderActiveView()}</Suspense>
        </motion.div>
      </main>

      {/* Footer */}
      <Footer />

      {/* Mobile Bottom Navigation Bar */}
      <MobileNav />

      {/* Global Toast Notifications Container */}
      <ToastContainer />
    </div>
    </MotionConfig>
  );
}
