# Saydex Full Frontend UI/UX Overhaul — Design Specification

**Date:** 2026-12-26  
**Project:** Saydex Protocol (`@saydex/interface`)  
**Approach:** Approach A — Unified Terminal Shell  

---

## 1. Intent & Why
Elevate Saydex across **mobile (`375px`), laptop (`1280px`), and desktop (`1440px+`)** into a cohesive, institutional-grade DeFi terminal while preserving its **Dark Obsidian (`#090B0E`) + Electric Teal (`#00D2B4`)** identity. Beyond visual and responsive polish, this overhaul closes three functional UX gaps found in the current frontend:
1. A **Web3-native Login / Signup & Onboarding** experience (replacing bare wallet-only prompts).
2. Dedicated **Send** and **Bridge** interfaces alongside **Swap**.
3. An upgraded **Dashboard & Transaction History** experience with filtering, search, and clearer data visualization.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Cohesive Visual System:** Elevate `src/index.css` and component surfaces with layered obsidian neutrals, subtle radial teal ambient lighting, crisp `1px` borders, `tabular-nums` financial typography, and `motion/react` micro-interactions.
- **Full Responsive Parity:** Clean, non-overflowing layouts on mobile (`375px`), tablet (`768px`), laptop (`1280px`), and wide desktop (`1440px+`).
- **Unified Trade Hub:** Seamless `Swap | Send | Bridge` segmented mode switching inside `SwapTerminalView`.
- **Web3-Native Auth:** Clean Sign-In (Wallet Connect + optional SIWE signature) and Create Account / Onboarding flow (Wallet setup guide, Passkey preview, local profile alias).
- **Actionable Dashboard:** Bento-grid `PortfolioView` with KPI summary, interactive allocation visualization, responsive holdings list, and searchable/filterable transaction history.

### Non-Goals
- Building a centralized backend server or traditional email/password database.
- Replacing existing `WalletContext` or `ProtocolContext` on-chain/RPC architecture.
- Deploying new smart contracts.

### Anti-Goals
- Excessive neon clutter, heavy blur that hurts mobile scroll performance, or hidden/unclickable controls on smaller viewports.
- Breaking existing `Swap`, `Pools`, `Explore`, or `Docs` functionality.

---

## 3. Constraints
- **Stack:** React 19, Vite 6, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), `motion/react`, `lucide-react`, `recharts`.
- **Theme Tokens:** Must preserve CSS custom properties in `src/index.css` (`--bg-app`, `--bg-surface`, `--primary`, etc.) for both Dark (default) and Light modes.
- **Accessibility:** Respect `prefers-reduced-motion: reduce`, maintain keyboard focus rings, and keep `Cmd/Ctrl+K` command palette working.

---

## 4. Approaches Considered

| Approach | Summary | Tradeoffs | Decision |
| :--- | :--- | :--- | :--- |
| **A. Unified Terminal Shell** | Keep single-page terminal architecture; add `Swap \| Send \| Bridge` segmented tabs, Web3-native Auth modal, bento Portfolio + History, and responsive nav drawer. | Preserves 1-click DEX speed and existing context state; zero routing friction. | **Selected** |
| **B. Hero Landing + Separate Routes** | Full marketing landing page gating separate full-screen routes for Auth, Swap, Send, Bridge, and Portfolio. | Strong agency showcase feel, but adds extra clicks before trading and requires router refactoring. | Rejected |
| **C. Pro Sidebar Cockpit** | Collapsible left sidebar on desktop/laptop + bottom bar on mobile. | Power-user density, but consumes horizontal width on 13" laptops and alters Saydex's top-nav identity. | Rejected |

---

## 5. Detailed Design (Approach A)

### 5.1 Visual System & Elevation (`src/index.css`)
- **Obsidian Depth & Ambient Glow:** Add subtle, non-intrusive radial teal/sky ambient gradient backdrop utilities and glassmorphic panel classes (`backdrop-blur-md`, `1px solid var(--border-app)`).
- **Interactive States:** Consistent hover elevation, active press scale (`active:scale-[0.98]`), and focus-visible teal rings across all buttons and inputs.
- **Motion:** Shared `motion/react` transition presets (snappy `150ms–220ms` micro-interactions, `layoutId` pill indicators for tabs, smooth modal/drawer springs).

### 5.2 Navigation & Responsive Shell (`Navbar`, `MobileNav`, `Footer`)
- **Desktop / Laptop (`lg:`+):** Sticky glassmorphic `Navbar` with Brand logo, primary nav pills (`Trade`, `Explore`, `Pools`, `Portfolio`, `Docs`) using animated active indicator, `Cmd+K` search button, Chain selector dropdown, Theme toggle, and unified **Sign In / Account** button.
- **Mobile / Tablet (`< lg`):**
  - Compact top header: Brand logo, Chain pill, **Sign In / Account** pill, and a slide-out **Mobile Drawer** button for secondary actions (Theme, Settings, `Cmd+K`, Docs).
  - Upgraded `MobileNav` bottom bar: 5 primary tabs (`Trade`, `Explore`, `Pools`, `Portfolio`, `Docs`) with active top-indicator bar, haptic-style scale, and safe-area bottom padding.

### 5.3 Web3-Native Auth & Wallet Connection (`Web3AuthModal` & `WalletModal`)
- **Disconnected State ("Sign In / Get Started"):**
  - Two clean tabs inside the auth modal: **Sign In** and **Create Account**.
  - **Sign In Tab:**
    - Instant Wallet Connect options (MetaMask, Rabby, Coinbase Wallet, Phantom, and WalletConnect keeping the existing mobile-wallet-browser fallback without adding external Reown SDK dependencies) with detected-extension badges.
    - **Passkey / Biometric Sign-In** (local smart-account session UI preview stored in `localStorage` without requiring a backend or WebAuthn server) and **Watch / Demo Address** quick-connect (`isReadOnly: true` in `WalletContext` that fetches real on-chain balances for any `0x...` address while disabling `Swap`, `Send`, and `Bridge` execution).
    - Optional **Verify Ownership (SIWE)** step using `testWalletSignature` to grant a "Verified Session" badge.
  - **Create Account Tab:**
    - Guided Web3 onboarding: choose a display alias (stored locally per address), pick default network, and either connect a newly created wallet or follow quick-install links for supported wallets.
- **Connected State (`WalletModal`):**
  - Upgraded multi-tab modal (`Overview`, `Tokens`, `Chains`, `RPC`) with quick action buttons (`Send`, `Swap`, `Copy Address`, `Verify SIWE`, `Disconnect`), live balance summary, and chain-mismatch recovery banner.

### 5.4 Unified Trade Hub (`Swap` | `Send` | `Bridge`)
Inside `SwapTerminalView`, the main terminal card features a `layoutId`-animated segmented switcher: **`Swap` | `Send` | `Bridge`**.
- **Swap (`SwapCard`):** Existing swap flow refined with cleaner token/amount alignment, animated flip button, inline route & slippage summary, and responsive 2-column layout (Terminal + collapsible/side `PriceChart` on desktop/laptop, stacked on mobile).
- **Send (`SendCard`):**
  - Asset selector (native currency + wallet tokens on the active chain) with balance display and `25% / 50% / MAX` quick-fill buttons.
  - Recipient address input with strict `0x...` (40-hex) address validation, paste button, and quick-pick from recent recipients (disabled with clear prompt when in read-only watch mode).
  - Live USD value calculation, estimated gas fee preview, and confirmation review state wired to `WalletContext.sendTransaction` (with clear feedback/toast & transaction history entry).
- **Bridge (`BridgeCard`):**
  - **From Chain** and **To Chain** selectors (sourced from `getAllChains()`), with an animated swap-chains button.
  - Asset selector + amount input + `MAX` button.
  - Simulated Cross-Chain Quote card: computes realistic arrival time (`~1–3 min`), bridge protocol route, estimated fee, and minimum received from active chain/token prices (no external bridge aggregator API required).
  - Submit triggers an animated cross-chain progress stepper (`Locking -> Relaying -> Minting`) and records the bridge transaction in `ProtocolContext` history (disabled when in read-only watch mode).

### 5.5 Dashboard & Transaction History (`PortfolioView`)
- **Bento KPI Header:** Total Net Worth (USD), 24h change pill, Wallet/SIWE verified status, and quick-action buttons (`Swap`, `Send`, `Bridge`, `Refresh`).
- **Allocation & Holdings:**
  - Interactive Recharts Donut chart with custom dark tooltip and legend.
  - Responsive holdings view: structured table on `md:`+ and clean stacked asset cards on mobile (`< md`).
- **Transaction History Panel:**
  - Search input (by hash, token symbol, or address).
  - Filter pills: `All`, `Swap`, `Send`, `Bridge`, `Liquidity`.
  - Status badges (`Confirmed`, `Pending`, `Failed`), timestamp, amount summary, and block explorer external link.
- **Disconnected Empty State:** Clear Web3-native "Sign In to View Portfolio" CTA card that opens the Auth modal.

---

## 6. What's Left to the Builder
- Exact Tailwind v4 class compositions, internal component file organization (e.g., `src/components/auth/Web3AuthModal.tsx`, `src/components/swap/SendCard.tsx`, `src/components/swap/BridgeCard.tsx`).
- Writing unit/component or build verification checks (`npm run lint` / `npm run build`) and verifying responsive layouts across mobile, laptop, and desktop viewports.
