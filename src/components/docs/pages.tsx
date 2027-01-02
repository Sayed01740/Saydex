import React from 'react';
import { ALL_CHAINS, ink, swapsThroughRelay } from '../../config/chains';
import { getUniswapV3Deployment } from '../../config/uniswapV3Contracts';
import { poolContractsName } from '../../config/brand';
import { ROUTER_TARGETS, SAYDEX_ROUTERS } from '../../config/saydexRouter';
import { POINTS } from '../../config/points';
import { BRIDGE_FEE_BPS, BRIDGE_FEE_TEXT, REFERRAL_FEE_BPS } from '../../config/fees';
import { SUPPORT_EMAIL, X_HANDLE, X_URL } from '../../config/links';
import { ActiveView } from '../../context/ProtocolContext';
import { TradeTab } from '../../utils/tradeTab';
import { Address, B, Doc, Ext, H, List, Note, P, Steps, Table } from './parts';

export interface DocPage {
  id: string;
  title: string;
  summary: string;
  /** The screen this page is about, for its "Open" button. */
  open?: { label: string; view: ActiveView; tab?: TradeTab };
  body: React.ReactNode;
}

const swapsBy = (id: number) => (swapsThroughRelay(id) ? 'Relay' : getUniswapV3Deployment(id) ? poolContractsName(id) : 'Not available');

const networkRows = (testnet: boolean) =>
  ALL_CHAINS.filter((c) => !!c.testnet === testnet).map((c) => [
    c.name,
    <span className="tabular-nums">{String(c.id)}</span>,
    c.nativeCurrency.symbol,
    swapsBy(c.id),
    getUniswapV3Deployment(c.id) ? 'Yes' : 'No',
    <Ext href={c.blockExplorerUrl}>{c.blockExplorerUrl.replace(/^https?:\/\//, '')}</Ext>,
  ]);

const inkRouter = SAYDEX_ROUTERS[ink.id];

const PoolAddresses: React.FC = () => {
  const [id, setId] = React.useState(1);
  const chain = ALL_CHAINS.find((c) => c.id === id)!;
  const d = getUniswapV3Deployment(id)!;
  return (
    <div>
      <label className="flex flex-wrap items-center gap-3 text-sm text-[var(--text-primary)]">
        Network
        <select value={id} onChange={(e) => setId(Number(e.target.value))} className="tap rounded-lg border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2 text-base sm:text-sm cursor-pointer">
          {ALL_CHAINS.filter((c) => getUniswapV3Deployment(c.id)).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-3 divide-y divide-[var(--border-app)] border-y border-[var(--border-app)]">
        <Address name="SwapRouter02" note="Carries out swaps. This is the contract you approve." address={d.swapRouter02} explorer={chain.blockExplorerUrl} />
        <Address name="QuoterV2" note="Works out what a swap would pay." address={d.quoterV2} explorer={chain.blockExplorerUrl} />
        <Address name="NonfungiblePositionManager" note="Opens, holds and closes pool positions." address={d.nonfungiblePositionManager} explorer={chain.blockExplorerUrl} />
        <Address name="Factory" note="Creates pools and knows where each one is." address={d.factory} explorer={chain.blockExplorerUrl} />
      </div>
    </div>
  );
};

export const DOC_GROUPS: { title: string; pages: DocPage[] }[] = [
  {
    title: 'Get started',
    pages: [
      {
        id: 'quick-start',
        title: 'Quick start',
        summary: 'Connect a wallet and make your first swap.',
        open: { label: 'Open swap', view: 'swap', tab: 'swap' },
        body: (
          <>
            <P>Saydex runs in your browser. There is no account to make and no deposit: you trade straight from your own wallet.</P>
            <H>What you need</H>
            <List
              items={[
                <>A browser wallet such as MetaMask or Rabby. See <Doc to="wallets">Wallets</Doc>.</>,
                <>A token to trade on one of the <Doc to="networks">supported networks</Doc>.</>,
                <>A little of that network's own coin, such as ETH, for the network fee. Keep some back when you trade the coin itself.</>,
              ]}
            />
            <H>Make your first swap</H>
            <Steps
              items={[
                <>Press <B>Sign In</B> at the top and choose your wallet.</>,
                <>Pick your network at the top of the page.</>,
                <>On <B>Trade</B>, choose the token you pay with and the token you want, then enter an amount.</>,
                <>Read the review: the least you will receive, the price impact and the network fee.</>,
                <>Confirm in your wallet. Some tokens ask for an approval first, so you may see two requests.</>,
                <>Open the transaction link to see it on the block explorer.</>,
              ]}
            />
            <Note>New here? Start with a small amount. Transactions cannot be undone once the network confirms them.</Note>
          </>
        ),
      },
      {
        id: 'wallets',
        title: 'Wallets',
        summary: 'Which wallets work, and what each request in them means.',
        body: (
          <>
            <P>Saydex works with wallets that run as a browser extension or have a browser built in. It finds the ones you have installed and lists them when you press Sign In.</P>
            <H>Ways to connect</H>
            <Table
              head={['Option', 'What it does']}
              rows={[
                ['MetaMask, Rabby, Coinbase Wallet, Phantom', 'Connects the installed wallet. You can trade and send.'],
                ['Other installed wallets', 'Shown when they announce themselves to the page, as most current wallets do.'],
                ['Watch address', 'Shows the balances of any address. You cannot trade or send with it.'],
                ['WalletConnect', 'Not available yet. On a phone, open Saydex in the browser inside your wallet app.'],
              ]}
            />
            <H>What your wallet asks you</H>
            <Table
              head={['Request', 'Meaning']}
              rows={[
                ['Connect', 'Saydex may see your address. It cannot move anything.'],
                ['Switch or add network', 'The trade is on another network than your wallet is on.'],
                ['Approve', 'Lets one contract take the exact amount you are trading, not more.'],
                ['Confirm transaction', 'Carries out the trade or transfer. This is the step that moves tokens.'],
              ]}
            />
            <Note warn>Saydex never asks for your seed phrase or private key. Anyone who does is trying to steal from you.</Note>
          </>
        ),
      },
      {
        id: 'networks',
        title: 'Networks',
        summary: 'Where you can swap, send and provide liquidity.',
        body: (
          <>
            <P>Choose the network at the top of the page. If your wallet does not know it yet, Saydex asks the wallet to add it.</P>
            <H>Main networks</H>
            <Table head={['Network', 'Chain ID', 'Fee coin', 'Swap contracts', 'Pools', 'Explorer']} rows={networkRows(false)} />
            <H>Test networks</H>
            <P>Tokens on these networks have no value. Pools are small, so prices can be far from the market.</P>
            <Table head={['Network', 'Chain ID', 'Fee coin', 'Swap contracts', 'Pools', 'Explorer']} rows={networkRows(true)} />
            <H>Networks for the bridge</H>
            <P>
              The <Doc to="bridge">bridge</Doc> has a longer list than this page, because it covers the networks Relay supports. You see the current list when you choose a token there.
            </P>
          </>
        ),
      },
    ],
  },
  {
    title: 'Trade',
    pages: [
      {
        id: 'swap',
        title: 'Swap',
        summary: 'Trade one token for another on the same network.',
        open: { label: 'Open swap', view: 'swap', tab: 'swap' },
        body: (
          <>
            <P>A swap trades one token for another on one network. To end up on a different network, use the <Doc to="bridge">bridge</Doc>.</P>
            <H>How the price is found</H>
            <P>
              <B>Saydex Route</B> is our own price search. It asks each pool for your pair what it would pay, and also tries routes with one token in between. It takes the one that pays the most. The pools it trades in are listed under <Doc to="contracts">Contracts</Doc>. A trade is not split over several routes.
            </P>
            <P>
              On the main networks Saydex also asks Relay for a price and compares it with Saydex Route after the network fee. Relay is chosen when it leaves you with at least 0.05% more. Open the details under the price to see both. If Relay does not answer or does not serve the network, the swap uses Saydex Route.
            </P>
            <P>On Ink the price comes from Relay alone, because the Uniswap V3 pools there are very small. See <Doc to="ink">Saydex on Ink</Doc>.</P>
            <P>Only these sources are compared, so another app may sometimes find a better price.</P>
            <H>Slippage</H>
            <P>
              The price can move between your confirmation and the moment the network carries out the swap. Slippage is how much worse it may get before the swap is cancelled. The default is 0.5%. With a quote of 1,000 USDC that means you get at least 995 USDC, or nothing is traded.
            </P>
            <P>You can change it under <B>Trade settings</B>. If a swap is cancelled this way you keep your tokens but still pay the network fee.</P>
            <H>Price impact</H>
            <P>Price impact is how much your own trade moves the price. It grows when a pool is small for your amount.</P>
            <Table
              head={['Price impact', 'What Saydex does']}
              rows={[
                ['Under 3%', 'Shows it in the quote.'],
                ['3% or more', 'Warns you and suggests a smaller amount.'],
                ['10% or more, or unknown', 'You must tick a box to accept the loss before you can swap.'],
              ]}
            />
            <H>Tokens that are not listed</H>
            <P>
              Paste a token's contract address into the token search. Anyone can create a token with any name, so get the address from the project itself. Saydex shows warnings from a token scanner where it has results. No warning does not mean a token is safe.
            </P>
            <H>Deadline</H>
            <P>A swap that waits longer than 20 minutes is cancelled by the contract. You can set 1 to 180 minutes under Trade settings.</P>
          </>
        ),
      },
      {
        id: 'price-targets',
        title: 'Price targets',
        summary: 'Get told when a price is reached, then swap.',
        open: { label: 'Open trade', view: 'swap', tab: 'swap' },
        body: (
          <>
            <P>On the <B>Limit</B> tab you choose the price you want. Saydex watches it and tells you when the market gets there. You then open the swap, see a fresh quote and confirm it.</P>
            <Note warn>This is not an automatic order. Nothing is traded until you confirm in your wallet.</Note>
            <H>Good to know</H>
            <List
              items={[
                'The price is watched only while Saydex is open in your browser.',
                'Targets are saved in this browser. You will not see them on another device.',
                'A target ends after 7 days unless you choose another time or no end.',
                'Your tokens stay in your wallet the whole time.',
                'The price can move again before you confirm, so the quote may differ from your target.',
              ]}
            />
          </>
        ),
      },
      {
        id: 'send',
        title: 'Send',
        summary: 'Pay any wallet address on the same network.',
        open: { label: 'Open send', view: 'swap', tab: 'send' },
        body: (
          <>
            <P>Send moves a token from your wallet straight to another address. No Saydex contract is involved.</P>
            <H>Send a token</H>
            <Steps
              items={[
                <>Open <B>Trade</B> and choose <B>Send</B>.</>,
                'Choose the token and enter the amount.',
                <>Paste the recipient's address. Ask which network they expect, because the same address on another network may not help them.</>,
                'Check the address in the review, then confirm in your wallet.',
              ]}
            />
            <H>What is checked first</H>
            <List
              items={[
                'The address is complete and has no typing mistake that its checksum reveals.',
                'It is not a token contract or an address nobody can use.',
                'You have enough of the token, and enough of the network coin for the fee.',
                'A test run of the transfer succeeds.',
              ]}
            />
            <Note warn>Saydex cannot tell whether an address belongs to the right person. Nobody can bring a confirmed transfer back.</Note>
          </>
        ),
      },
      {
        id: 'bridge',
        title: 'Bridge',
        summary: 'Move tokens to another network, and swap on the way.',
        open: { label: 'Open bridge', view: 'swap', tab: 'bridge' },
        body: (
          <>
            <P>
              The bridge takes a token on one network and delivers a token on another. They can be different tokens. Transfers are carried out by <Ext href="https://relay.link">Relay</Ext>, a separate service.
            </P>
            <H>Bridge a token</H>
            <Steps
              items={[
                <>Open <B>Trade</B> and choose <B>Bridge</B>.</>,
                'Choose the token and network you pay from, then the token and network you want.',
                <>Check <B>You receive at least</B>, the costs and the estimated time.</>,
                'Confirm in your wallet. The transfer starts after the first network confirms it.',
                'Follow it on the page. You can close Saydex, the transfer continues without it.',
              ]}
            />
            <H>Options</H>
            <Table
              head={['Option', 'What it does']}
              rows={[
                ['Another address', 'Delivers to an address you enter instead of your own.'],
                ['Solana and Bitcoin', 'You can send to these networks. Enter an address there, because your current wallet has none.'],
                ['Gas top-up', 'Where offered, also delivers a little of the network coin, so you can pay fees on the new network.'],
                ['Slippage', 'Auto, 0.5%, 1% or 3%. Auto lets Relay choose.'],
              ]}
            />
            <H>Losing 5% or more</H>
            <P>Small amounts can lose a large share to fixed costs, and rare tokens to a poor price. If a transfer costs you 5% or more of its value, you must tick a box to accept that.</P>
            <H>If a transfer does not arrive</H>
            <Steps
              items={[
                'Wait a few minutes past the estimated time. Do not send again.',
                <>Open <B>Transfer page</B> next to the transfer to see where Relay has it.</>,
                'If it cannot be completed, Relay refunds your wallet on the first network, minus the network fee.',
                <>Still stuck? Contact Relay from that page, or <Doc to="support">ask us</Doc> with the link.</>,
              ]}
            />
          </>
        ),
      },
      {
        id: 'ink',
        title: 'Saydex on Ink',
        summary: 'How swaps and bridges work on Ink, and our contract there.',
        open: { label: 'Open the Ink page', view: 'ink' },
        body: (
          <>
            <P>Ink is an Ethereum layer 2 network started by Kraken, with one second blocks and low fees. Its fee coin is ETH.</P>
            <H>What goes where</H>
            <Table
              head={['Action', 'Contract used']}
              rows={[
                ['Swap on Ink', 'SaydexRouter, which passes the trade on to Relay'],
                ['Bridge from Ink to another network', 'SaydexRouter, which passes the deposit on to Relay'],
                ['Bridge from another network to Ink', 'Relay directly, because your transaction is on the other network'],
                ['Send on Ink', 'None, it goes from wallet to wallet'],
                ['ETH to WETH and back', 'The WETH contract directly'],
              ]}
            />
            <P>If a trade would fail through SaydexRouter, Saydex sends it to Relay directly instead. The review shows which contract is used before you sign.</P>
            <H>The SaydexRouter contract</H>
            {inkRouter && <Address name="SaydexRouter" note="On Ink. Source code verified on the explorer." address={inkRouter} explorer={ink.blockExplorerUrl} />}
            <List
              items={[
                'It has no owner, takes no fee and cannot be changed.',
                'It takes only the exact amount of your trade, and only from the person who sends the transaction.',
                'It can call only the three Relay contracts it was created with.',
                'It returns anything left over in the same transaction.',
              ]}
            />
            <Note warn>Verified means everyone can read the code that is running. It does not mean audited. No outside firm has audited this contract.</Note>
          </>
        ),
      },
    ],
  },
  {
    title: 'Earn',
    pages: [
      {
        id: 'pools',
        title: 'Pools',
        summary: 'Provide liquidity and earn trading fees.',
        open: { label: 'Open pools', view: 'pools' },
        body: (
          <>
            <P>A pool holds two tokens that others trade against. If you add tokens, you earn a share of the fees. On the main networks these pools are Uniswap V3 contracts, so your deposit also earns from trades made in other apps. Saydex Pools, our own, run on GIWA Sepolia, a test network.</P>
            <H>Add liquidity</H>
            <Steps
              items={[
                <>Open <B>Pools</B> and choose a pool, or create one if the pair has none.</>,
                'Choose the fee tier and your price range.',
                'Enter an amount. The other token is worked out from the range.',
                'Approve the tokens, then confirm the deposit.',
              ]}
            />
            <H>Create and share a pool</H>
            <P>
              Anyone can create a pool. The person who creates it pays the network fee and brings the first tokens; Saydex adds no money to it. With the range <B>Only</B> one token, you can start with just that token. Swaps on Saydex check Uniswap V3 pools directly, so a new pool can be used as soon as it has liquidity. On Ink, swaps go through Relay, which decides for itself which pools it uses.
            </P>
            <P>
              A new pool stays in the list of the browser that created it, marked <B>Yours</B>. Everyone else sees it in the same list, marked <B>Community</B>, within a few minutes. You can also copy its link, or let others paste the pool or token address into the search box.
            </P>
            <P>
              Community pools are made by other people, and Saydex does not check who they are. A pool appears once it has liquidity at its current price. One with an <B>Unlisted token</B> shows only the value of its listed token, and no volume or APR, because both are easy to fake. Tokens that copy the symbol of a listed one are left out of the list.
            </P>
            <H>Price range</H>
            <P>
              You earn only while the market price is inside your range. A narrow range earns more per dollar while it is in range, but leaves it sooner. Outside the range you hold just one of the two tokens and earn nothing until the price returns.
            </P>
            <H>Fee tiers</H>
            <Table
              head={['Fee', 'Tick spacing', 'Often used for']}
              rows={[
                ['0.01%', '1', 'Stablecoins against each other. Not open on Zora and GIWA'],
                ['0.05%', '10', 'Large, busy pairs such as ETH and USDC'],
                ['0.30%', '60', 'Most other pairs'],
                ['1.00%', '200', 'Rare or very volatile tokens'],
              ]}
            />
            <H>Take your money out</H>
            <P>Open your position to collect fees or withdraw all or part of it. Unclaimed fees are always included in a withdrawal. Each position is an NFT in your wallet: whoever holds it controls the money in it.</P>
            <H>Risks</H>
            <List
              items={[
                <><B>Impermanent loss.</B> When the two prices move apart, you can end up with less than if you had just kept the tokens. Fees may not make up for it.</>,
                <><B>Bad tokens.</B> If one token becomes worthless, the pool fills up with it.</>,
                <><B>New pools.</B> The first deposit sets the price. A wrong price is an instant loss to traders.</>,
              ]}
            />
          </>
        ),
      },
      {
        id: 'points',
        title: 'Points',
        summary: 'What earns points and when they arrive.',
        open: { label: 'Open points', view: 'points' },
        body: (
          <>
            <P>Points show how much you have used Saydex. They are not money or a token, cannot be sold or moved, and promise no reward.</P>
            <H>What earns points</H>
            <Table
              head={['Action', 'Points']}
              rows={[
                ['Bridge', `${POINTS.bridge} for each $1`],
                ['Swap through Relay', `${POINTS.swap} for each $1`],
                [`First bridge of $${POINTS.firstBridgeUsd} or more`, `${POINTS.firstBridge}, once per wallet`],
                ["A friend's trade through your link", `${POINTS.referralPercent}% of the points it earns`],
                ['Swap through Saydex Route', 'None for now'],
                ['Wrapping a coin, sending, pools', 'None'],
              ]}
            />
            <P>The dollar amount comes from Relay. Of what you sent and what arrived, the smaller one counts, and points are rounded down. A trade that failed or was refunded earns nothing.</P>
            <H>Invite friends</H>
            <Steps
              items={[
                <>Open <B>Points</B> with your wallet connected and choose <B>Get my link</B>.</>,
                'Share the link. The first invite link a person opens stays in that browser.',
                'When they bridge or swap through Relay, you get points. They keep all of theirs.',
              ]}
            />
            {BRIDGE_FEE_TEXT && (
              <P>
                You also get {(REFERRAL_FEE_BPS / BRIDGE_FEE_BPS) * 100}% of the Saydex fee on their bridges: $0.20 for each $1,000. Relay keeps it for you in USDC, and you withdraw it at <Ext href="https://relay.link/claim-app-fees">relay.link</Ext> with the same wallet. Relay takes the network fee out of the amount, so let it add up first.
              </P>
            )}
            <P>Your own trades do not count through your own link. If someone clears their browser or moves to another device, they need to open the link again.</P>
            <H>When they arrive</H>
            <P>Usually within a few minutes of the trade finishing, while Saydex is open. If you close it sooner, come back within 7 days in the same browser and the trade is counted then. Trades made before points began on 2 January 2027 are not counted.</P>
          </>
        ),
      },
    ],
  },
  {
    title: 'Reference',
    pages: [
      {
        id: 'fees',
        title: 'Fees',
        summary: 'Everything a trade can cost you.',
        body: (
          <>
            <P>{BRIDGE_FEE_TEXT ? `Saydex adds ${BRIDGE_FEE_TEXT} to transfers between networks and nothing to anything else. The review lists it as the Saydex fee. If you came through a friend's invite link, ${(REFERRAL_FEE_BPS / BRIDGE_FEE_BPS) * 100}% of that fee goes to them. You pay the same either way.` : 'Saydex adds no fee of its own.'} The rest of what you pay goes to the network, to pool owners and, for bridging and swaps through Relay, to Relay.</P>
            <H>Costs by action</H>
            <Table
              head={['Action', 'Network fee', 'Other costs']}
              rows={[
                ['Swap', 'Yes', "The pool fee, 0.01% to 1%, or Relay's costs, already counted in the quote"],
                ['Swap on Ink', 'Yes', "Relay's costs, already counted in the quote"],
                ['Bridge', 'Yes, on the first network', `Relay's fee and the delivery cost${BRIDGE_FEE_TEXT ? `, and the Saydex fee of ${BRIDGE_FEE_TEXT}` : ''}, listed in the review`],
                ['Send', 'Yes', 'None'],
                ['Approve a token', 'Yes', 'None'],
                ['Add or withdraw liquidity', 'Yes', 'None'],
              ]}
            />
            <H>Network fees</H>
            <P>Network fees are paid in the network's own coin and change with demand. Your wallet shows the final amount. A transaction that fails still costs a network fee, so Saydex tests each one before your wallet opens.</P>
          </>
        ),
      },
      {
        id: 'contracts',
        title: 'Contracts',
        summary: 'The addresses your wallet should show.',
        body: (
          <>
            <P>Compare these with the address in your wallet before you confirm.</P>
            <H>Saydex on Ink</H>
            <P>The only contract of our own on a main network. <Doc to="ink">What it does</Doc>.</P>
            {inkRouter && (
              <div className="divide-y divide-[var(--border-app)] border-y border-[var(--border-app)]">
                <Address name="SaydexRouter" note="Passes swaps on Ink and bridges out of Ink to Relay." address={inkRouter} explorer={ink.blockExplorerUrl} />
              </div>
            )}
            <H>Pools and swaps</H>
            <P>Addresses differ from network to network, so choose yours. These are Uniswap V3 contracts, except on GIWA Sepolia, a test network. There they are Saydex Pools, which we deployed ourselves from the same open source code.</P>
            <PoolAddresses />
            <H>Relay on Ink</H>
            <P>
              The three contracts SaydexRouter may call. For other networks see <Ext href="https://docs.relay.link">Relay's documentation</Ext>.
            </P>
            <div className="divide-y divide-[var(--border-app)] border-y border-[var(--border-app)]">
              {['Relay router', 'Relay approval proxy', 'Relay depository'].map((name, i) => (
                <Address key={name} name={name} note={['Carries out swaps.', 'Takes approved tokens for a swap.', 'Receives bridge deposits.'][i]} address={ROUTER_TARGETS[ink.id][i]} explorer={ink.blockExplorerUrl} />
              ))}
            </div>
          </>
        ),
      },
      {
        id: 'how-it-works',
        title: 'How it works',
        summary: 'What happens between your click and the network.',
        body: (
          <>
            <P>Saydex is a website that prepares transactions. Your wallet signs them and public contracts carry them out. Saydex never holds your tokens.</P>
            <H>The parts</H>
            <Table
              head={['Part', 'Job']}
              rows={[
                ['Saydex website', 'Reads prices and balances, prepares and tests transactions'],
                ['Your wallet', 'Holds your keys and signs. Nothing moves without it'],
                ['Saydex Route', 'Our price search. It compares the pools and picks the best path'],
                ['Pool contracts', 'Carry out swaps and hold the pools. Uniswap V3 on the main networks'],
                ['Relay', 'Carries out bridge transfers, swaps on Ink, and other swaps when its price is better'],
                ['SaydexRouter', 'Passes trades that start on Ink on to Relay'],
              ]}
            />
            <H>From click to confirmation</H>
            <Steps
              items={[
                'Saydex asks for a quote and refreshes it while you decide.',
                'If the token needs an approval, your wallet asks for exactly the amount of this trade.',
                'Saydex runs the transaction as a test on the network. If the test fails, your wallet does not open and you pay nothing.',
                'Your wallet shows the transaction. You confirm it or refuse it.',
                'Saydex waits for the network and tells you whether it went through.',
              ]}
            />
            <H>What is stored</H>
            <P>Your settings, price targets and transfers in progress are saved in your browser. Quotes from Relay, for bridging and for swaps, are requested through our server, which passes your address and the trade details to Relay.</P>
            <P>When a trade through Relay goes through, our server saves your public wallet address, the amount in dollars and the date, to count points. If you make an invite link, it also saves which wallet the link belongs to. When you trade after opening a friend's link, the link's code and your friend's wallet go to Relay with the trade, and your friend sees that someone they invited traded, when, and the points it brought them. When you create a pool, our server saves the pool's address and the transaction that made it, for the public list. Our server saves no name, email or IP address with any of this. The top 100 on the Points page shows wallets with a shortened address, and anyone who enters a wallet's full address can see its points.</P>
          </>
        ),
      },
      {
        id: 'security',
        title: 'Security and risks',
        summary: 'What protects you, and what does not.',
        body: (
          <>
            <Note warn>Saydex and its SaydexRouter contract have not been audited. Do not trade more than you can afford to lose.</Note>
            <H>What protects you</H>
            <List
              items={[
                <><B>Your keys stay with you.</B> Saydex cannot move anything without your signature.</>,
                <><B>Exact approvals.</B> A contract may take only the amount of this trade, so nothing is left open afterwards.</>,
                <><B>A least amount.</B> If a swap would pay less than the minimum you saw, it is cancelled.</>,
                <><B>A test first.</B> Transactions that would fail are caught before your wallet opens.</>,
              ]}
            />
            <H>What can still go wrong</H>
            <List
              items={[
                <><B>Bad tokens.</B> Some tokens cannot be sold again or take a tax on each trade. A scanner cannot catch all of them.</>,
                <><B>Bots.</B> Transactions are public before they are confirmed, so a bot can trade around yours. Low slippage leaves it less to take.</>,
                <><B>Other services.</B> Uniswap, Relay, the networks and your wallet can have faults that Saydex cannot fix.</>,
                <><B>Mistakes.</B> A transfer to a wrong address cannot be undone.</>,
              ]}
            />
            <H>Quantum computers</H>
            <P>No quantum computer today is known to break wallet keys, but a large enough one could. This is where things stand.</P>
            <List
              items={[
                <><B>Your connection to Saydex.</B> It uses post-quantum encryption when your browser supports it, so traffic recorded today cannot be opened later. Keep your browser up to date.</>,
                <><B>Our router.</B> SaydexRouter has no owner and no admin key, so there is no such key to break.</>,
                <><B>Your wallet.</B> Ethereum and similar networks still sign with ECDSA, which is not quantum-safe. No website can change that. Ethereum is working on new signatures.</>,
                <><B>What you can do.</B> An address shows its public key after its first transaction. Keep long-term savings in an address that has never sent or signed anything, and follow your wallet maker for upgrades.</>,
                <><B>Scams.</B> Nobody needs your seed phrase to make your wallet "quantum-safe". Anyone who asks for it is stealing.</>,
              ]}
            />
            <H>Avoid fake sites</H>
            <List
              items={[
                <>The only address is <B>www.saydex.site</B>. Save it as a bookmark.</>,
                <>Our only X account is <Ext href={X_URL}>{X_HANDLE}</Ext>.</>,
                'We never write to you first, and never ask for a seed phrase, private key or payment.',
              ]}
            />
            <H>Report a problem</H>
            <P>If you found a weakness, please tell us privately before you publish it. See <Doc to="support">Support</Doc>.</P>
          </>
        ),
      },
    ],
  },
  {
    title: 'Help',
    pages: [
      {
        id: 'troubleshooting',
        title: 'Troubleshooting',
        summary: 'Common messages and what to do about them.',
        body: (
          <>
            <H>Before you sign</H>
            <Table
              head={['What you see', 'Why', 'What to do']}
              rows={[
                ['No price for the pair', 'There is no pool for it, or the pool is too small', 'Try a smaller amount or another token'],
                ['There is not enough of the network coin', 'The fee is paid in that coin, and you have too little', 'Add some of the coin, or trade a little less of it'],
                ['The price moved more than your slippage allows', 'The market moved while you were deciding', 'Get a new quote. Raise slippage a little only if it keeps happening'],
                ['The token could not be moved', 'Your balance is too low, or the token blocks or taxes transfers', 'Check your balance. Be careful with a token that cannot be moved'],
                ['The network says this transaction would fail', 'A test run failed, so nothing was sent', 'Get a new quote. If it stays, try another amount or token'],
                ['My wallet is not listed', 'The extension is off, or was installed after the page opened', 'Turn it on and reload the page'],
                ['A quote could not be loaded', 'Too many requests, or the network is not answering', 'Wait a minute and try again'],
              ]}
            />
            <H>After you sign</H>
            <Table
              head={['What you see', 'Why', 'What to do']}
              rows={[
                ['The network has not confirmed this yet', 'The network is slow, or the fee was low', 'Do not send again. Check the transaction link first'],
                ['Failed on the network', 'Something changed after the test, usually the price', 'Your tokens stay with you, only the network fee is gone. Get a new quote'],
                ['"Too little received" on the explorer', 'The price moved past your slippage', 'Get a new quote and confirm sooner'],
                ['"Transaction too old" on the explorer', 'It waited past its deadline', 'Get a new quote and confirm sooner'],
                ['The new token is not in my wallet', 'Wallets hide tokens they do not know', "Add the token's contract address in your wallet"],
              ]}
            />
            <H>Bridge transfers</H>
            <P>See <Doc to="bridge">If a transfer does not arrive</Doc>.</P>
          </>
        ),
      },
      {
        id: 'faq',
        title: 'Questions',
        summary: 'Short answers to what people ask most.',
        body: (
          <>
            <H>Do I need an account?</H>
            <P>No. Your wallet is all you need.</P>
            <H>Does Saydex hold my money?</H>
            <P>No. Tokens go from your wallet to the contracts of Uniswap or Relay and back to you.</P>
            <H>What does Saydex charge?</H>
            <P>{BRIDGE_FEE_TEXT ? `${BRIDGE_FEE_TEXT} on transfers between networks, and nothing on top of anything else.` : 'Nothing on top at the moment.'} You also pay network, pool and bridge costs. See <Doc to="fees">Fees</Doc>.</P>
            <H>Why do I sign twice?</H>
            <P>The first request approves the token, the second one trades it. Network coins such as ETH need no approval.</P>
            <H>Can I cancel a transaction?</H>
            <P>Not from Saydex. While it is still waiting, some wallets can replace it. Once confirmed, it is final.</P>
            <H>Does it work on a phone?</H>
            <P>Yes. Open www.saydex.site in the browser inside your wallet app.</P>
            <H>Is there a SAYDEX token?</H>
            <P>There is no SAYDEX token on a main network. Anyone selling one is not us.</P>
          </>
        ),
      },
      {
        id: 'glossary',
        title: 'Glossary',
        summary: 'The words used on Saydex, in plain language.',
        body: (
          <Table
            head={['Word', 'Meaning']}
            rows={[
              ['Approval', 'Permission for a contract to take a set amount of one token from your wallet.'],
              ['Block explorer', 'A website that shows every transaction on a network.'],
              ['Bridge', 'A service that moves value from one network to another.'],
              ['Contract', 'A program on the network that anyone can use and check.'],
              ['Gas, network fee', "What the network charges for a transaction, paid in its own coin."],
              ['Impermanent loss', 'What a pool deposit loses compared with just keeping the tokens.'],
              ['Layer 2', 'A cheaper, faster network that settles on Ethereum.'],
              ['Liquidity', 'The tokens available to trade against. More of it means better prices.'],
              ['Price impact', 'How much your own trade moves the price.'],
              ['Seed phrase', 'The words that restore your wallet. Whoever has them owns it.'],
              ['Slippage', 'How much worse the price may get before a swap is cancelled.'],
              ['Stablecoin', 'A token meant to stay at the value of a currency, such as USDC.'],
              ['Wrapped coin', 'A network coin in token form, such as WETH for ETH. One is always worth one.'],
            ]}
          />
        ),
      },
      {
        id: 'support',
        title: 'Support',
        summary: 'Where to ask, and what to include.',
        body: (
          <>
            <H>Contact us</H>
            <List
              items={[
                ...(SUPPORT_EMAIL ? [<>Email: <Ext href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</Ext></>] : []),
                <>X: <Ext href={X_URL}>{X_HANDLE}</Ext></>,
              ]}
            />
            <H>What to include</H>
            <List
              items={[
                'The transaction link, or the Transfer page link for a bridge.',
                'The network, the two tokens and the amount.',
                'The exact message you saw, or a screenshot of it.',
                'Your browser and wallet.',
              ]}
            />
            <Note warn>Never send your seed phrase or private key to anyone, us included. We do not need it to help you.</Note>
            <H>Who can help with what</H>
            <Table
              head={['Problem', 'Best place']}
              rows={[
                ['The Saydex website', 'Us'],
                ['A bridge transfer that is stuck', "Relay, through the link on the transfer page. We can help you read it"],
                ['Your wallet or seed phrase', "Your wallet's own support"],
              ]}
            />
          </>
        ),
      },
    ],
  },
];

export const DOC_PAGES = DOC_GROUPS.flatMap((g) => g.pages.map((p) => ({ ...p, group: g.title })));
