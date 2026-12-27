import React, { Suspense, lazy } from 'react';
import { useProtocol } from './context/ProtocolContext';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { MobileNav } from './components/layout/MobileNav';
import { ToastContainer } from './components/common/ToastContainer';
import { SwapTerminalView } from './components/swap/SwapTerminalView';
import { motion, AnimatePresence } from 'motion/react';

const HeroSection = lazy(() =>
  import('./components/landing/HeroSection').then((m) => ({ default: m.HeroSection }))
);
const ExploreView = lazy(() =>
  import('./components/explore/ExploreView').then((m) => ({ default: m.ExploreView }))
);
const PoolsView = lazy(() =>
  import('./components/pools/PoolsView').then((m) => ({ default: m.PoolsView }))
);
const PortfolioView = lazy(() =>
  import('./components/portfolio/PortfolioView').then((m) => ({ default: m.PortfolioView }))
);
const DocsView = lazy(() =>
  import('./components/docs/DocsView').then((m) => ({ default: m.DocsView }))
);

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
      case 'docs':
        return <DocsView />;
      default:
        return <SwapTerminalView />;
    }
  };

  return (
    <div className="min-h-screen saydex-ambient-bg text-[var(--text-primary)] font-sans flex flex-col justify-between selection:bg-[var(--primary)] selection:text-[#090B0E]">
      {/* Top Protocol Navbar */}
      <Navbar />

      {/* Main Content Area with View Transition */}
      <main className="flex-1 pb-20 lg:pb-0">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeView === 'positions' ? 'pools' : activeView}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.12, ease: 'easeOut' }}
          >
            <Suspense fallback={<ViewSkeleton />}>
              {renderActiveView()}
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Footer */}
      <Footer />

      {/* Mobile Bottom Navigation Bar */}
      <MobileNav />

      {/* Global Toast Notifications Container */}
      <ToastContainer />
    </div>
  );
}
