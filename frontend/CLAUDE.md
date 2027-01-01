# frontend

React + Vite renderer UI (TypeScript). There is no router library — `App.tsx` manages page state directly with `useState`.
Don't introduce a router even as pages grow.

Details and history live in `notes/` (written in Korean) — read the note for the topic of the screen or file you're changing first.

## Notes

| Topic | Doc | When to read |
|---|---|---|
| Shared modules, App, helper modules | [Structure](notes/구조.md) | `App.tsx` (adding pages, keeping screens alive, sidebar, layout), `format.ts`·`api.ts`·`types.ts`·`brokers.ts`·`csv.ts`·`accountLabels.ts`·`marketInsights.ts`·`kbSync.ts`, upcoming-dividends / official-realized-P&L / KIS stock info / invested-principal cards, paper-trading accounts |
| Charts and display components | [Charts](notes/차트.md) | `HoldingsTable`·`DividendsChart`·`DonutChart`·`DonutDetailModal`·`MonthlyReturnChart`·`MonthlyInvestmentChart`·`NetWorthChart`·`TradesChart`·`.tooltip`, new charts (dataviz procedure) |
| Settings screen | [Settings page](notes/페이지-설정.md) | `Settings.tsx`·`settings/` — credential forms, account aliases and tax types, Korea Eximbank key, Google Sheets, backup/restore |
| Screen zoom | [Screen zoom](notes/화면-줌.md) | `useZoom.ts`, zoom wrapper, `position: fixed`, pointer coordinates, pinch and shortcuts |
| Shared patterns | [Shared patterns](notes/공용-패턴.md) | Error boundaries, exchange rates (`fx.ts`), `calc/`, `useCallback`, update notice, auto backup, tests, stale responses, dates, dividend ownership, deletion, broker/account selection, pagination, CSV, CSV-only branches, KB sync, Google Sheets |
| Screen UX cleanup | [Screen UX cleanup](notes/화면-UX-정리.md) | When building a new screen, card or table — `Hint`·`ActionMenu`·`SortButton`·`StockCell`·`AccountCell`·`SectionNav`·`useContainerWidth`, table alignment/tidiness rules |
| Data store, analysis, planning | [Data store and planning](notes/데이터-저장소-계획.md) | `overview/overviewStore.ts`, Analysis screen, quick search, `usePlanner`·`loadAllHoldings`, rebalancing and reports, print CSS |
| Screen file split | [Screen file split](notes/화면-파일-분할.md) | Finding which file (main file, subfolder, `calc/`) a feature currently lives in |
| Dashboard and Holdings | [Dashboard and Holdings pages](notes/페이지-대시보드-보유종목.md) | `Overview.tsx` (cumulative return, top cards, incl. dividends), `Dashboard.tsx` (1-minute refresh, CSV, all accounts, P&L incl. dividends) |
| Dividends and Trades | [Dividends and Trades pages](notes/페이지-배당-매매.md) | `Dividends.tsx` (API-sourced sync, after-tax/tax, accounts, conversion, inline edit), `Trades.tsx` (All mode, stock names, fees/taxes, manual entry, edit/delete) |
| Realized P&L, About, stock links, Watchlist | [Realized P&L and Watchlist pages](notes/페이지-실현손익-관심종목.md) | `RealizedGains.tsx`, `About.tsx`, `StockLinks.tsx`, `Watchlist.tsx`·`watchlist/WatchDetail.tsx` (daily candles, indicators, performance) |
| Development and build | [Development](notes/개발.md) | dev/build, Vite/React/TS versions, `base: './'`, CSP `<meta>`, CSV formula injection |

## File map

- `src/App.tsx` — left nav + `page` state (`Page` type, `PAGES`, `NAV_ITEMS`), keeping screens alive (`visited`, `PageActivity`), `React.lazy` chunks, `PageErrorBoundary`.
- `src/pageActivity.tsx` — whether a page is visible (`useResumeRefresh`, `useWhenActive`). `src/useZoom.ts` — single source of truth for the screen scale.
- `src/api.ts` — backend calls (port and token come from the URL hash), `markDataChanged()`, `BACKGROUND_WRITES`. `src/types.ts` — mirror of backend response types.
- `src/format.ts` — shared number/money/date formatting (`localToday`, `formatRatePct`, `formatMoneyIn`, …) and the hide-amounts mask; `src/hideAmounts.ts` — its persistence, shortcut and hook. `src/fx.ts`·`fxLoader.ts` — exchange-rate rules and fetching; `src/usdKrwOn.ts` — daily USD/KRW by date (time-weighted return, tax filing data).
- `src/brokers.ts` — broker names, order, `API_BROKER_IDS`, `CSV_ONLY_BROKER_IDS`. `src/accountLabels.ts` — account aliases and display numbers.
- `src/dividendOwnership.ts`·`dividendMatch.ts` — dividend row ownership rules, dividend ↔ holding-account matching. `src/kbSync.ts` — KB integration status.
- `src/csv.ts`·`importResult.ts` — CSV parser/serializer (formula-injection safe), import result messages. `src/stockLinks.ts` — resolves external stock links.
- `src/brokerSession.ts` — "in use on another device" (409 `BROKER_TOKEN_REVOKED`) state, pure + tested; `brokerReconnect.ts` reconnects (button or window focus only), `components/RevokedBanner.tsx` shows it.
- `src/marketInsights.ts` — buy-caution and market-status hooks. `src/usePlanner.ts` — plan and target values. `src/allHoldings.ts` — holdings of all accounts (`loadAllHoldings`).
- `src/etfComponents.ts` — ETF components already fetched by the dashboard card (the portfolio check reads them and never fetches).
- `src/calc/` — pure calculations (tests in `frontend/test/`). Screen files hold only state, fetching and rendering.
- `src/components/` — shared parts (`Hint`, `ActionMenu`, `SortButton`, `StockCell`, `AccountCell`, `SectionNav`, `CollapseToggle`, `QuickSearch`) and charts.
- `src/pages/` — screen main files + per-screen subfolders (`overview/`, `holdings/`, `dividends/`, `trades/`, `realized/`, `settings/`, `watchlist/`, `analysis/`) — table in [Screen file split](notes/화면-파일-분할.md).
- `src/styles.css` — layout, zoom wrapper, table rules, palette (`--series-1`–`6`, `--good`/`--critical`), print CSS. `vite.config.ts` — `base: './'`, CSP `cspMeta()`.

## ⚠ Pitfalls that span many tasks

- **New page**: add it to the `Page` type and to `PAGES`/`NAV_ITEMS`, and load it with `lazy(() => import(...))` (only the Dashboard loads eagerly, 2026-11-26).
- **Keeping screens alive (2026-11-16)**: opened pages are hidden with `display:none`. New pages and periodic jobs must cover all of: ① refresh when shown again (`useResumeRefresh`)
  ② pause while hidden ③ don't blank the screen (no `setLoading(true)` or selection reset inside `fn`).
- **The names `'overview'` (Dashboard, `Overview.tsx`) and `'dashboard'` (Holdings, `Dashboard.tsx`) are confusing** — keep the file names as they are.
- **Don't create `new Intl.NumberFormat(...)` per render or per row** — use the shared instances in `format.ts` (this actually happened in `HoldingsTable.tsx`).
- **Exchange rates go through `fx.ts`/`fxLoader.ts`** (2026-11-17, six screens) — don't use `manualFxRate ?? liveFxRate` directly. With no rate, show "rate not applied" (`환율 미적용`) and skip the totals.
- **Calculations go in pure `src/calc/` modules + tests**. `api.ts` reads `window`, so testable logic belongs in modules that don't import api.
- **Helpers used by useMemo are wrapped in `useCallback`, and the dependency list holds the helper itself** (2026-11-17). Zero lint warnings is the bar.
- **Discard late responses by comparing with the "current selection"** (2026-11-26, `selectionRef`, `isSelected`).
- **Hide amounts (2026-12-24)**: the default formatters in `format.ts` (`krw`, `usdFmt`, `qtyFmt`, `formatKrwValue`, …) return `•••••` while hiding — money and quantities go through them, never
  `toLocaleString`/own `Intl.NumberFormat`/bare `toFixed` (wrap hand-built text in `maskAmount()`). Public values (quotes, FX rates) and text put into inputs use `plain.*`/`formatPriceIn`, and the file
  must be listed in `test/hideAmounts.test.ts`. Toggling only re-renders (no remount — that would re-query brokers): memoize masked text with `useAmountMemo` instead of `useMemo` (the test scans for it). Details: [Structure](notes/구조.md).
- **"Today" and years use `localToday()`, `formatLocalDate()`, `currentYear()`, `recentYears()`** — `toISOString().slice(0,10)` is UTC (ESLint blocks it). Don't keep the year in a module constant.
- **In a broker `<select>`'s `onChange`, set `accountId` to `null` synchronously in the same commit** — resetting it inside an effect fires a fetch with a wrong combination.
  Effects that switch brokers clear the previous broker's data first.
- **"All accounts" (`ALL_ACCOUNTS`)**: the 1-minute auto refresh, manual refresh and post-CSV-import refetch must all take this branch — miss one and it silently falls back to the first account.
- **Don't swallow `loadAllHoldings()` failures with `.catch(() => null)`** — if `failedBrokers`, `failedAccounts` or `partialAccounts` is present, that day's net worth is not recorded (2026-11-26).
- **Paper-trading accounts (NH `paper`) are never mixed into totals or net-worth snapshots** — `includePaper` is only for Holdings, Trades and Settings.
- **`title` attribute tooltips don't show in Electron** — never put information only in `title` (`.name-tip.help-tip`, `NameTip`).
- **Status colors (`--good`/`--critical`) are for P&L only** — not for buy/sell amounts (TradesChart, rebalancing), high correlation or over-limit.
- **Account matching for P&L incl. dividends lives only in `dividendMatch.ts`** (shared by Holdings and Dashboard) — change one side only and the two screens' numbers diverge.
- **Writes fired automatically on entering a screen go into `BACKGROUND_WRITES` in `api.ts`** — otherwise they trigger heavy refetches on hidden screens.
- **Packaged-build CSP**: external fonts/images/scripts, libraries that inject `<style>`/`style=""` strings, and Web Workers work in dev but break once packaged.
- **Always serialize CSV with `toCsv`/`downloadCsv`** (formula-injection protection, 2026-11-16).
- **The Watchlist daily chart and `IndicatorChart` share the same `Y_AXIS`, `RIGHT` and candle width** — don't change only one. Prices are actual prices (`adjusted=false`).
- **In `DailyPriceChart`, only what changes on hover lives outside `staticLayer`** (2026-11-19 performance).

## Don't touch / decided against

- No router library. Keep the `Dashboard.tsx` (Holdings) file name and the `'dashboard'` page id.
- **Don't remove `base: './'` from `vite.config.ts`** — the packaged app opens via `file://`, so absolute paths give a white screen.
- In Trades, **don't unify the displayed settled amount (+ fees/taxes) with the raw `amount` sums in the chart and stat tiles** (different on purpose). The stored `amount` stays `quantity × price`.
- Inline edit/delete in Trades is for `CSV_ONLY_BROKER_IDS` rows only, and the manual add form is for CSV-only brokers only (API brokers get overwritten by write-through).
- The Dividends screen deliberately has no account filter dropdown. A dividend record's `name` is a snapshot from that time (not replaced via join).
- KB Securities is not polled every 60 seconds (once on entering the screen + manual refresh). The Settings screen has no manual KB sync button.
- Account aliases and tax types are edited **only on the Settings screen** (other screens just read them).
- Don't switch to layout zoom (`setZoomFactor`) — the user chose magnifier zoom (2026-10-27).
- Realized P&L is not an official tax document — always show "for reference" (`참고용`) with it. ISA/pension savings/IRP are excluded from the 22% calculation.
- No adjusted prices (return incl. dividends = actual price + accumulated dividends).

## Change together

- Net-worth, FX and cash math lives in `backend/src/shared/netWorth.ts` (imported by relative path, re-exported from `fx.ts`, `calc/overview.ts`, `calc/totalAssets.ts`) — the backend's daily record uses it too.
- `src/types.ts` ↔ `backend/brokers/src/types.ts` (keep the shapes), `src/brokers.ts` ↔ `backend/src/knownBrokers.ts`, `src/marketInsights.ts` ↔ backend `src/marketInsights.ts`.
- `src/dividendOwnership.ts` ↔ `isDividendSyncOwned` in backend `rowOwnership.ts` (must match).
- Screen zoom: `useZoom.ts` ↔ `electron/notes/로그-알림-줌.md`, section `화면 줌` (menu zoom removed, `setVisualZoomLevelLimits(1,1)`, `setZoomFactor(1)` — without them the two zooms multiply).
- CSP (`vite.config.ts` `cspMeta()`) ↔ `electron/notes/보안-하드닝.md`, section `보안 하드닝` — package the app to verify any change.
- Trades `name`: both branches — `mapStoredTrade` in single mode and `displayTrades` in "All" mode.
- Credential forms update automatically when only backend `credentialFields.ts` changes (no frontend change needed).
- Vite/React/TypeScript versions: why TypeScript 7 is on hold is in [the library's shared notes](../backend/brokers/notes/공통-토스-KIS.en.md), section "Shared (`src/`)" ("Stays on TypeScript 6.0"); the app-side `overrides` are in `backend/notes/증권사-어댑터.md`, section `TypeScript 버전`.

## Screen UX cleanup (2026-11-18) — use these first when building a new screen or card

Full text (incl. table alignment/tidiness rules and where each part is used): [Screen UX cleanup](notes/화면-UX-정리.md).

- Explanatory text uses `components/Hint.tsx` (one line + "More" (`자세히`)); a standalone notice at the top of a screen uses `<Hint card>`. Don't write new long `<p style>` paragraphs.
- Button groups (CSV, Google Sheets) use `components/ActionMenu.tsx`. Result messages go **outside** the menu.
- Table column sorting uses `components/SortButton.tsx` + `calc/sort.ts` (rows without a value always go last, whatever the direction). Keep sort state where the table doesn't unmount.
- Stock cells use `components/StockCell.tsx` (code on top, full name below — never truncated); account cells use `components/AccountCell.tsx` (number on top, alias below).
- Long screens use `components/SectionNav.tsx` + `section-anchor`. Chart width comes from `useContainerWidth()` (callback ref).
- Dialogs use `src/useDialog.ts` (focus, Tab trap, Esc). Labels are tied to inputs with an app-wide unique `id` (tested). Blue text is `--accent-text`, blue fills under white text `--accent-fill` — `--series-1` is for charts.
- Results on Settings cards go inside the card (`useCardNotice` + `components/CardNotice.tsx`).
- Tables reduce columns with `cell-sub` inside money cells. Only the first two columns are left-aligned (`num2` if the second is numeric). Screen titles are `<h2 className="page-title">`.

## Screen zoom (magnifier zoom)

Trackpad pinch, ⌘+wheel, ⌘`+`/`-`/`0`. **A single state in `src/useZoom.ts` is the single source of truth for the scale**, and `App.tsx` passes it down to `.app-shell` as `--z` —
don't derive it back from the DOM. It's magnifier zoom (CSS `transform: scale`), not layout zoom: the sidebar is outside the scale, and zooming in scrolls without reflow.
Wrappers: `.zoom-viewport` → `.zoom-sizer` (only its height is measured in JS) → `.main`.
⚠ **`position: fixed` goes in `createPortal(…, document.body)` or directly under `.app-shell`** — inside the zoom `transform` it becomes relative to `.main`.
`getBoundingClientRect()` and `clientX` are off by the scale factor (currently zero uses). Details: [Screen zoom](notes/화면-줌.md).

## Charts / visualization

New charts follow the dataviz skill procedure (form → color assignment → palette validation → marks → interaction → accessibility), with colors in a fixed per-purpose order — [Charts](notes/차트.md).

## Development

- `npm run dev` (Vite `localhost:5173`, usually via the root `npm run dev`), `npm run build` (`tsc` → `vite build`), tests `frontend/test/*.test.ts` (`npm run test -w frontend`).
- Vite 8 · React 19 · TypeScript 6.0 (2026-11-26) — details in [Development](notes/개발.md).
