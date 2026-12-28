import React, { Suspense, lazy, useRef } from 'react';

// The project has no React type definitions, so component props cannot be inferred here.
type DialogProps = { isOpen: boolean; onClose: () => void; [prop: string]: any };

/**
 * Loads a dialog the first time it opens, then keeps it mounted so it can animate out.
 * `preload` fetches the code early without rendering anything.
 */
function lazyModal(load: () => Promise<any>) {
  const Loaded = lazy(() => load().then((component) => ({ default: component })));
  const LazyModal = (props: DialogProps) => {
    const opened = useRef(false);
    if (props.isOpen) opened.current = true;
    if (!opened.current) return null;
    return (
      <Suspense fallback={null}>
        <Loaded {...props} />
      </Suspense>
    );
  };
  return Object.assign(LazyModal, { preload: () => void load().catch(() => {}) });
}

export const WalletModal = lazyModal(() => import('../wallet/WalletModal').then((m) => m.WalletModal));
export const Web3AuthModal = lazyModal(() => import('../auth/Web3AuthModal').then((m) => m.Web3AuthModal));
export const ChainsModal = lazyModal(() => import('../chains/ChainsModal').then((m) => m.ChainsModal));
export const SwapSettingsModal = lazyModal(() => import('../swap/SwapSettingsModal').then((m) => m.SwapSettingsModal));
export const SwapReviewModal = lazyModal(() => import('../swap/SwapReviewModal').then((m) => m.SwapReviewModal));
export const TokenSelectorModal = lazyModal(() => import('../swap/TokenSelectorModal').then((m) => m.TokenSelectorModal));
export const FiatOnRampModal = lazyModal(() => import('./FiatOnRampModal').then((m) => m.FiatOnRampModal));
export const CommandPaletteModal = lazyModal(() => import('./CommandPaletteModal').then((m) => m.CommandPaletteModal));

/** Fetch the dialogs people open most once the page has settled. */
export function preloadCommonModals() {
  TokenSelectorModal.preload();
  Web3AuthModal.preload();
  WalletModal.preload();
}
