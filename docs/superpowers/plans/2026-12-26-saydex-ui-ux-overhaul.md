# Saydex Full Frontend UI/UX Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Overhaul Saydex's frontend UI/UX across mobile (`375px`), laptop (`1280px`), and desktop (`1440px+`) using Approach A (Unified Terminal Shell), adding Web3-native Login/Signup (`Web3AuthModal`), `SendCard`, `BridgeCard`, responsive navigation, and a bento `PortfolioView` with searchable transaction history.

**Architecture:** Preserve Saydex's single-page React 19 + Vite + Tailwind CSS v4 architecture (`ProtocolContext` + `WalletContext`) while elevating `src/index.css` with Dark Obsidian (`#090B0E`) + Electric Teal (`#00D2B4`) glassmorphic surfaces, adding `isReadOnly`/Passkey/SIWE session state to `WalletContext`, unifying `Swap | Send | Bridge` in `SwapTerminalView`, and upgrading `Navbar`, `MobileNav`, `WalletModal`, and `PortfolioView`.

**Tech Stack:** React 19, TypeScript (~5.8), Vite 6, Tailwind CSS v4, `motion/react` (v12), `lucide-react`, `recharts` (v3).

**Spec:** [2026-12-26-saydex-ui-ux-overhaul-design.md](file:///w:/sayed/docs/superpowers/specs/2026-12-26-saydex-ui-ux-overhaul-design.md)

## Global Constraints
- Preserve all CSS custom properties in `src/index.css` (`--bg-app`, `--bg-surface`, `--primary: #00D2B4`, etc.) for both Dark (default) and Light modes.
- Respect `prefers-reduced-motion: reduce` across all new animations and transitions.
- Keep `Cmd/Ctrl+K` command palette and existing `Explore`, `Pools`, and `Docs` views working without regression.
- Do not add external Reown/WalletConnect v2 SDKs or external bridge aggregator API dependencies; keep `WalletConnect` mobile-browser fallback and use simulated cross-chain quotes for `BridgeCard`.
- Enforce strict `0x` + 40-hex character validation in `SendCard` and gate `Swap`, `Send`, and `Bridge` execution when `isReadOnly` (Watch Mode) is active.

## Review Focus
- **Invalid watch or recipient address:** Entering a malformed `0x` string or empty input in Watch Mode or `SendCard` must show inline validation feedback and never call `sendTransaction` or `refreshBalances`.
- **Read-only Watch Mode execution attempt:** When `isReadOnly === true`, `SwapCard`, `SendCard`, and `BridgeCard` must disable submission and offer a clear "Connect Signing Wallet" CTA instead of throwing an unhandled extension error.
- **Same-chain selection in BridgeCard:** Selecting the same source and destination chain must auto-swap or disable submission with a clear message.
- **Mobile viewport (`375px`) overflow:** Navbar, segmented tabs, holdings cards, and transaction history rows must not cause horizontal page overflow (`scrollWidth <= innerWidth`).
- **Missing browser wallet extension:** Clicking MetaMask/Rabby/Coinbase/Phantom in `Web3AuthModal` when not installed must show a clean inline install prompt rather than failing silently.

---

### Task 1: Dependencies & Visual System Elevation (`src/index.css`)

**Files:**
- Modify: `w:\sayed\src\index.css`

**Interfaces:**
- Produces: CSS utility classes `.saydex-ambient-bg`, `.saydex-glass-panel`, `.saydex-card-elevated`, `.pb-safe`, and `prefers-reduced-motion` rules in `src/index.css`.

- [ ] **Step 1: Install dependencies and verify baseline build**

Run: `npm install; npm run lint; npm run build`
Expected: `npm run lint` exits 0 (`tsc --noEmit` passes) and `npm run build` produces `dist/` with exit code 0.

- [ ] **Step 2: Elevate `src/index.css` with obsidian ambient glow, glassmorphism, focus rings, and safe-area utilities**

Add to `w:\sayed\src\index.css`:
- `.saydex-ambient-bg`: subtle radial gradient (`rgba(0, 210, 180, 0.08)` top-center + `rgba(56, 189, 248, 0.05)` top-right) over `var(--bg-app)`.
- `.saydex-glass-panel`: `background: color-mix(in srgb, var(--bg-surface) 82%, transparent); backdrop-filter: blur(14px); border: 1px solid var(--border-app);`
- `.saydex-card-elevated`: `background: var(--bg-surface); border: 1px solid var(--border-app); box-shadow: var(--shadow-card);` with hover border highlight (`var(--border-strong)`).
- `.pb-safe`: `padding-bottom: env(safe-area-inset-bottom, 0px);`
- `@media (prefers-reduced-motion: reduce)` rule disabling transition/animation durations.

- [ ] **Step 3: Verify TypeScript & Vite build**

Run: `npm run lint; npm run build`
Expected: Exit code 0 with no CSS or TypeScript errors.

- [ ] **Step 4: Commit**

```bash
git add src/index.css
git commit -m "style: elevate obsidian ambient background and glassmorphic utilities"
```

---

### Task 2: Web3-Native Auth & Read-Only Watch Mode (`WalletContext` + `Web3AuthModal`)

**Files:**
- Modify: `w:\sayed\src\context\WalletContext.tsx`
- Create: `w:\sayed\src\components\auth\Web3AuthModal.tsx`

**Interfaces:**
- Consumes: `WalletContext` (`connectWallet`, `testWalletSignature`, `refreshBalances`, `selectedChain`, `detectedExtensions`).
- Produces on `WalletContextType`:
  - `isReadOnly: boolean`
  - `authMode: 'wallet' | 'passkey' | 'watch' | null`
  - `profileAlias: string | null`
  - `isVerifiedSession: boolean`
  - `connectWatchAddress: (address: string) => Promise<void>`
  - `connectPasskeyPreview: (alias: string) => void`
  - `setProfileAlias: (alias: string) => void`
  - `verifySessionSiwe: () => Promise<boolean>`
- Produces component: `Web3AuthModal({ isOpen, onClose, initialTab?: 'signin' | 'signup' })`.

- [ ] **Step 1: Extend `WalletContextType` and provider state in `src/context/WalletContext.tsx`**

Add `isReadOnly`, `authMode`, `profileAlias`, `isVerifiedSession`, `connectWatchAddress`, `connectPasskeyPreview`, `setProfileAlias`, and `verifySessionSiwe`:
- `connectWatchAddress(addr)`: validates `/^0x[a-fA-F0-9]{40}$/`, sets `address`, `isConnected = true`, `isReadOnly = true`, `authMode = 'watch'`, persists to `localStorage` (`saydex_watch_address`), and triggers `refreshBalances(true, selectedChain.id, addr)`.
- `connectPasskeyPreview(alias)`: creates/restores a deterministic local preview `0x` address in `localStorage` (`saydex_passkey_session`), sets `isConnected = true`, `isReadOnly = true`, `authMode = 'passkey'`, `profileAlias = alias`.
- `verifySessionSiwe()`: calls `testWalletSignature()` when `authMode === 'wallet'`, sets `isVerifiedSession = true` on success.
- `disconnectWallet()`: clears `isReadOnly`, `authMode`, `isVerifiedSession`, and watch/passkey `localStorage` keys.

- [ ] **Step 2: Create `src/components/auth/Web3AuthModal.tsx`**

Implement a responsive modal using `Modal` + `motion/react`:
- Animated segmented tabs: **Sign In** | **Create Account**.
- **Sign In tab:**
  - Wallet extension buttons (MetaMask, Rabby, Coinbase, Phantom, WalletConnect fallback) with `Detected` badge from `detectedExtensions`.
  - **Passkey / Biometric Preview** quick-connect button.
  - **Watch Address** collapsible input (`0x...` validation + "Explore Portfolio" submit).
- **Create Account tab:**
  - Display Alias input, default network selector (`getAllChains()`), and "Create Passkey Preview" or guided links to install MetaMask/Rabby/Coinbase.

- [ ] **Step 3: Verify TypeScript & Vite build**

Run: `npm run lint; npm run build`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add src/context/WalletContext.tsx src/components/auth/Web3AuthModal.tsx
git commit -m "feat(auth): add Web3-native auth modal, passkey preview, and read-only watch mode"
```

---

### Task 3: Upgrade `WalletModal` for Connected Sessions

**Files:**
- Modify: `w:\sayed\src\components\wallet\WalletModal.tsx`

**Interfaces:**
- Consumes: `WalletContext` (`isReadOnly`, `authMode`, `profileAlias`, `isVerifiedSession`, `verifySessionSiwe`, `disconnectWallet`, `isChainMismatch`), `ProtocolContext` (`setActiveView`).

- [ ] **Step 1: Enhance `WalletModal.tsx` Overview & Header**

Update `WalletModal.tsx`:
- Display `profileAlias` (if set), `authMode` badge (`Extension`, `Passkey Preview`, or `Read-Only Watch`), and `SIWE Verified` pill (or "Verify Ownership" button calling `verifySessionSiwe()` when `authMode === 'wallet'` and `!isVerifiedSession`).
- Add quick-action row in `Overview`: **Swap**, **Send** (navigates to `swap` view and dispatches `saydex_trade_tab` custom event `'send'`), **Copy Address**, and **Disconnect**.
- Ensure all tabs (`overview`, `tokens`, `chains`, `rpc`) wrap cleanly on `375px` mobile without horizontal overflow.

- [ ] **Step 2: Verify TypeScript & Vite build**

Run: `npm run lint; npm run build`
Expected: Exit code 0.

- [ ] **Step 3: Commit**

```bash
git add src/components/wallet/WalletModal.tsx
git commit -m "feat(wallet): add session badges, SIWE verification, and quick actions to WalletModal"
```

---

### Task 4: Responsive Navigation Shell (`Navbar`, `MobileNav`, `Footer`, `App.tsx`)

**Files:**
- Modify: `w:\sayed\src\components\layout\Navbar.tsx`
- Modify: `w:\sayed\src\components\layout\MobileNav.tsx`
- Modify: `w:\sayed\src\components\layout\Footer.tsx`
- Modify: `w:\sayed\src\App.tsx`

**Interfaces:**
- Consumes: `Web3AuthModal` from Task 2, `WalletContext` (`isConnected`, `isReadOnly`, `authMode`, `profileAlias`), `ProtocolContext` (`activeView`, `setActiveView`).

- [ ] **Step 1: Upgrade `Navbar.tsx` with `Web3AuthModal`, animated nav pills, and mobile slide-out drawer**

- Replace disconnected "Connect Wallet" button with a sleek **Sign In** button that opens `Web3AuthModal` (while connected state still opens `WalletModal`, showing `profileAlias` or `formatAddress(address)` + Watch/Passkey indicator).
- Add `motion/react` `layoutId="navbar-active-pill"` on desktop nav items (`Trade`, `Explore`, `Pools`, `Portfolio`, `Docs`).
- Add a mobile menu button (`lg:hidden`) opening an animated slide-out drawer with `Cmd+K` search, Theme toggle, Settings, and quick links.

- [ ] **Step 2: Upgrade `MobileNav.tsx` and `App.tsx` shell**

- In `MobileNav.tsx`, add `.saydex-glass-panel`, `.pb-safe`, and an animated top active bar (`layoutId="mobile-nav-indicator"`).
- In `App.tsx`, apply `.saydex-ambient-bg` to the root container and ensure `pb-20 lg:pb-0` so content never hides behind `MobileNav`.

- [ ] **Step 3: Verify TypeScript & Vite build**

Run: `npm run lint; npm run build`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add src/components/layout/Navbar.tsx src/components/layout/MobileNav.tsx src/components/layout/Footer.tsx src/App.tsx
git commit -m "feat(nav): upgrade responsive navbar, mobile drawer, bottom bar, and ambient layout"
```

---

### Task 5: Send & Bridge Interfaces (`SendCard` & `BridgeCard`)

**Files:**
- Create: `w:\sayed\src\components\swap\SendCard.tsx`
- Create: `w:\sayed\src\components\swap\BridgeCard.tsx`

**Interfaces:**
- Consumes: `WalletContext` (`isConnected`, `isReadOnly`, `selectedChain`, `getTokenBalance`, `getNativeBalanceForChain`, `sendTransaction`, `address`), `ProtocolContext` (`tokens`, `addToast`, `addTransaction` or transaction state).
- Produces: `SendCard` and `BridgeCard` components, plus `Web3AuthModal` trigger prop `onOpenAuth?: () => void`.

- [ ] **Step 1: Check `ProtocolContext` transaction logging API**

Inspect `w:\sayed\src\context\ProtocolContext.tsx` around `transactions` / `setTransactions` / `addTransaction` to use the exact existing method/type (`ProtocolTransaction`).

- [ ] **Step 2: Create `src/components/swap/SendCard.tsx`**

Implement:
- Asset selector (native currency + chain tokens) showing live balance and USD value.
- Amount input with `25%`, `50%`, `MAX` quick-fill buttons.
- Recipient `0x...` address input with strict `/^0x[a-fA-F0-9]{40}$/` validation, paste button, and recent-recipients chips.
- Estimated gas fee preview + `Send` CTA:
  - Disconnected -> opens `Web3AuthModal`.
  - `isReadOnly` -> disabled with "Read-only Watch Mode — Connect a signing wallet to send" prompt.
  - Connected wallet -> calls `sendTransaction(...)`, shows toast, and records transaction.

- [ ] **Step 3: Create `src/components/swap/BridgeCard.tsx`**

Implement:
- **From Chain** and **To Chain** selectors (`getAllChains()`) with animated swap-chains button (prevents From === To).
- Asset selector + amount input + `MAX` button.
- Simulated Cross-Chain Quote card: route (`Saydex HyperBridge`), estimated time (`~1–3 min`), bridge fee, and min received.
- Submit runs an animated 3-step progress stepper (`Locking -> Relaying -> Minting`) via `motion/react`, shows completion toast, and logs a bridge entry in `ProtocolContext` transactions (gated when `!isConnected` or `isReadOnly`).

- [ ] **Step 4: Verify TypeScript & Vite build**

Run: `npm run lint; npm run build`
Expected: Exit code 0.

- [ ] **Step 5: Commit**

```bash
git add src/components/swap/SendCard.tsx src/components/swap/BridgeCard.tsx
git commit -m "feat(trade): add SendCard and simulated cross-chain BridgeCard"
```

---

### Task 6: Unified Trade Hub (`SwapTerminalView` & `SwapCard`)

**Files:**
- Modify: `w:\sayed\src\components\swap\SwapTerminalView.tsx`
- Modify: `w:\sayed\src\components\swap\SwapCard.tsx`

**Interfaces:**
- Consumes: `SendCard`, `BridgeCard`, `Web3AuthModal`, `WalletContext.isReadOnly`.

- [ ] **Step 1: Add `Swap | Send | Bridge` segmented mode switcher to `SwapTerminalView.tsx`**

- Add `tradeMode` state (`'swap' | 'send' | 'bridge'`) with `motion/react` `layoutId="trade-mode-pill"`.
- Listen to `saydex_trade_tab` window custom event so `WalletModal` and `PortfolioView` quick actions can jump directly to `Send` or `Bridge`.
- Render `SwapCard`, `SendCard`, or `BridgeCard` inside `AnimatePresence mode="wait"`, keeping the responsive 2-column grid (Terminal + `PriceChart` on desktop/laptop, stacked on mobile).

- [ ] **Step 2: Gate `SwapCard.tsx` in Read-Only Watch Mode & polish spacing**

- When `isReadOnly` is true, disable swap execution with a clear "Connect Signing Wallet" CTA button that opens `Web3AuthModal`.
- Ensure `SwapCard` padding and token selector buttons fit cleanly on `375px` viewports.

- [ ] **Step 3: Verify TypeScript & Vite build**

Run: `npm run lint; npm run build`
Expected: Exit code 0.

- [ ] **Step 4: Commit**

```bash
git add src/components/swap/SwapTerminalView.tsx src/components/swap/SwapCard.tsx
git commit -m "feat(swap): unify Swap, Send, and Bridge modes in SwapTerminalView"
```

---

### Task 7: Bento Dashboard & Searchable Transaction History (`PortfolioView`)

**Files:**
- Modify: `w:\sayed\src\components\portfolio\PortfolioView.tsx`

**Interfaces:**
- Consumes: `WalletContext` (`isConnected`, `isReadOnly`, `authMode`, `profileAlias`, `isVerifiedSession`, `tokenBalances`, `selectedChain`), `ProtocolContext` (`transactions`, `userPositions`, `setActiveView`), `Web3AuthModal`.

- [ ] **Step 1: Upgrade `PortfolioView.tsx` Bento KPI Header & Disconnected State**

- Disconnected state: Web3-native "Sign In to View Portfolio" card opening `Web3AuthModal` (including Watch Address option).
- Connected state: Bento grid with Total Net Worth, `Read-Only` / `SIWE Verified` badge, quick-action buttons (`Swap`, `Send`, `Bridge`, `Refresh`), and interactive Recharts Donut allocation chart.
- Responsive holdings: structured table on `md:`+ and stacked asset cards on `< md`.

- [ ] **Step 2: Add Searchable & Filterable Transaction History Panel**

- Add search input (matches tx hash, token symbol, or recipient/type) and filter pills (`All`, `Swap`, `Send`, `Bridge`, `Liquidity`).
- Render status pills (`Confirmed`, `Pending`, `Failed`), formatted timestamp, amount summary, and block explorer link.

- [ ] **Step 3: Final Verification (`lint` + `build` + Responsive Check)**

Run: `npm run lint; npm run build`
Expected: Exit code 0, zero TypeScript errors, clean Vite production bundle.

- [ ] **Step 4: Commit**

```bash
git add src/components/portfolio/PortfolioView.tsx
git commit -m "feat(portfolio): upgrade bento dashboard, responsive holdings, and filterable tx history"
```
