# Kiwoom, NH, LS and DB Securities

[한국어](키움-NH-LS-DB.md) | English

> Broker knowledge notes for this package. For the map and a summary of pitfalls, see [../CLAUDE.md](../CLAUDE.md).

## Common to the four brokers: continuation, partial results, error shapes

- **When the same continuation key comes back, they stop instead of throwing** (Toss and KIS throw) — deliberately. NH's official SDK does the same, and at NH `cts` was observed
  on the last page too, so a repeated key may be the normal end signal. Kiwoom, LS and DB haven't been checked with real keys — if real keys show that a repeat really means truncation, switch to throwing.
  All four throw at the 200-page cap (the broker error class, `body` ''). Kiwoom, LS and DB also throw when the flag says "more" (Y) but the next key is empty (`status` 502, 2026-12-09 —
  there is no way to request the next page, so stopping quietly would return a truncated list). Failures the library decides on an HTTP 200 response (parse failure, business error, KB next page) carry `status` 502. NH, LS and DB wrap connection failures of data requests as `status` 0 errors (timeouts are not wrapped — they pass through as `FetchTimeoutError`, 2026-12-08);
  at Kiwoom and in LS/DB token issuance (`xingFamily.ts`), Node `fetch`'s `TypeError` and `FetchTimeoutError` pass through (NH token issuance wraps connection errors as `status` 0 but lets timeouts through).
- **Partial results when only overseas fails**: `getPortfolio` returns the domestic part with `failedMarkets: ['US']` (Kiwoom, NH, LS and DB). For `getTradeHistory` (a `TradeRecord[]`),
  NH and DB return domestic trades only when the overseas history fails and report it once through the `onFailedMarkets(['US'])` option (plus `console.warn`; KIS too). Kiwoom gets domestic and US from one TR (`kt00015`),
  so it doesn't apply; LS only ignores a failed overseas balance (used for ISIN → ticker mapping).

## Kiwoom Securities REST API (`src/kiwoom/`)

**⚠⚠ Never called with a real key** (2026-11-09 — the developer has no Kiwoom account, so it was implemented from the spec and GitHub alone). **When you get a key,
run `npm run check:kiwoom` first** and fix the FAILs and WARNs (it is built to automatically judge even the after-tax dividend assumption, the realized P&L formula and the interpretation of trade rows).
Source of truth: `kiwoom/_data/kiwoom_api_spec.json` in the official repository `github.com/Kiwoom-Securities/Kiwoom-REST-API` (337 API specs +
request/response examples) + the official SDK `kiwoom/core/client.py` and `auth.py`. The portal guide pages only have token issuance information.

- **Conventions**: every API is `POST` + JSON, headers `api-id` (TR, e.g. `kt00018`) + `authorization: Bearer`. Domestic account TRs are at `/api/dostk/acnt`,
  US at `/api/us/acnt`. **Business errors are also HTTP 200**, so success is judged by `return_code` (0 = OK) in the body (same as the SDK). Continuation uses response **headers**
  `cont-yn` (Y)/`next-key` → into the next request's headers (header-based like NH), and stops if the same next-key comes again.
- **Token**: `POST /oauth2/token` JSON (`grant_type`, `appkey`, `secretkey`) → `token`, `expires_dt` (YYYYMMDDHHmmss, interpreted as KST —
  ⚠ confirm the time zone with a real key). Stored in `kiwoom-token.json` (app key hash) and reused. Reissue conditions: 8005 (invalid token — the SDK says it can also come as `return_code=3` +
  message "[8005:"), **8010 (token-issuing IP ≠ request IP)**, 401. Limit exceeded 1700/1701/1702 and 429 are retried with backoff.
- **IP registration**: the IP of the PC you use must be registered on the portal (up to 10, according to external posts). If the IP changes you get 8010 → if a new token doesn't fix it either, it's a portal registration problem.
- **App key = one account**: account number inquiry (`ka00001`) returns a single `acctNo`, and balance/transaction TR requests have no account-number field. Since there is one account,
  `getPortfolio`/`getTradeHistory` don't use accountId. Multiple Kiwoom accounts = multiple key sets → not supported by the one-key-set-per-broker structure.
  Only live-trading keys are supported (paper trading keys are issued separately and use the domain `mockapi.kiwoom.com` — not supported).
- **Numbers**: "000000017598258", "-00000000196888", "+61.28", "56,900", "156464.6701" — all read with one `kwNum`. Domestic symbols are
  "A005930" (prefix A stock / J ELW / Q ETN) → 6 digits via `kwSymbol`. Price fields may carry a sign relative to the previous day, so take the absolute value.
- **Holdings**: `kt00018` (`qry_tp=1` aggregated, `dmst_stex_tp=KRX`) — the summary is at the top level of the body, per-stock rows in `acnt_evlt_remn_indv_tot`. **Even the official example
  has the same stock on two rows** (cash, credit, etc.), so rows are merged per stock and average price and return are recomputed. Cash is `kt00001.entr`, US is `ust21070`
  `result_list` (USD only), dollar cash is `fc_entra` in the USD row of `ust21110`. Cash and US are isolated from domestic even if they fail (a failed US balance sets `failedMarkets: ['US']`).
  `return_msg` in error messages goes through `redactText` (the raw text stays in `body`).
- **Consolidated brokerage transaction history `kt00015` is the source for trades, dividends and deposits/withdrawals**: `tp` 4 buy, 5 sell (direction comes from the request code — no description parsing needed), 6 deposit, 1 deposits/withdrawals,
  2 securities in/out, `gds_tp=0` all. Unique transaction number `trde_no` → id `kw-{trde_dt}-{trde_no}`. KRW rows = domestic, USD rows = US. The spec states no query period limit,
  so it is called **in 1-year chunks** (`yearWindows`, ⚠ confirm the limit with a real key). For US rows the unit price `trde_unit` ("거래단가/환율" (trade unit price/exchange rate)) is ambiguous, so
  it is computed as foreign-currency trade amount ÷ quantity.
- **Dividends**: deposits (6) whose description is dividend/distribution (⚠ assumption) — KRW `exct_amt` (settlement amount) = after tax, `incm_resi_tax` = tax; USD `fc_exct_amt` = after tax,
  `frgn_pay_txam` (foreign tax paid) = tax. Both KRW and USD can be fetched per account. Query start date 2015-01-01.
  `check:kiwoom` judges the after-tax assumption via "trade amount = settlement amount + income/resident tax".
- **Official realized P&L**: domestic `ka10073` (per sell) — per the official example, `tdy_sel_pl` = sell − buy − fees − taxes
  (158200 − 97602.96 − 500 − 284 = 59813.04, pinned by a test). US `ust21530` (`fc_krw_tp=1` KRW) `pl_amt`.
- **Deposit-based principal**: only the deposits and withdrawals from `tp` 1 (judged by the deposit/withdrawal type name and description), excluding dividends, interest, FX conversion etc., KRW only. Securities-in count comes from securities in/out (2).
- **Types and continuation**: request bodies and response list rows come from `kiwoomSpec.gen.ts` generated from the official spec (`KiwoomRequests`, `KiwoomListRow<TR, field>`) —
  per the spec, everything is a string and optional. Continuation stops on an already-received next-key and throws at the 200-page cap (same reason as NH).
- **Tests**: `test/kiwoomClient.test.ts` — responses run on **the official response examples from the spec** (`test/fixtures/kiwoom-spec-examples.json`, with only the
  missing commas in the example JSON fixed). Dividend and deposit/withdrawal rows have no example in the spec, so those values are made up.

## NH Investment & Securities (Namuh) Open API (`src/nh/`)

**⚠ Not verified with real data (row interpretation)** — with a real key, authentication, the account list and every query endpoint (live and paper trading) were confirmed to respond normally
(2026-11-09), but the linked accounts had no holdings, trades or deposit/withdrawal records. Recheck with `npm run check:nh` once trades exist.
Spec sources of truth: portal `llms-full.txt` + per-asset-class `www.nhplug.com/openapi-docs/{common,krstock,gbstock}/llms-full.txt` and `README.md` (2026-12-03 revision —
the per-asset-class `openapi.json` files were removed then, so the spec watch reads the Markdown; the fields of the APIs in use were unchanged), official SDK
`github.com/PLUG-OpenAPI/nhplug-sdk` (`nhplug/client.py`, `auth.py`). All field names come from there.

- **Conventions**: everything is `POST` + `{"Input_0": {...}}`, responses `Output_0`/`Output_1` (may be an object or an array; with 0 rows the block is absent —
  `rowsOf`) + `rsp_cd`/`rsp_msg`. The auth header is a single `Bearer`. **HTTP 200 doesn't mean success, and the normal `rsp_cd` differs per API**, so
  success isn't judged by code — only non-200 (IGW*) throws, and for balances, where a summary block must always come, a missing block throws with `rsp_msg` included.
  Numeric fields are JSON numbers in practice (as in the spec), and `nhNum` also accepts strings.
- **Token**: `POST /oauth2/token` (query `appkey`, `appsecretkey`, form header, production domain only). 24 hours, and **every reissue sends the account holder a security
  alert** → stored in `nh-token.json` (key changes detected via app key hash `keyHash`, the key itself isn't stored). Concurrent requests share one issuance, and
  reissue happens only on 401, IGW40043 ("유효하지 않은 token" (invalid token)), IGW40044 ("기간이 만료된 token" (expired token), official error code table www.nhplug.com/testbed-howto), or
  body text "유효하지 않은 token" (invalid token) (the SDK's check) (not on 429). **Requests that got 401 at the same time reissue only once** —
  `getToken(staleToken)` uses the cached token if it has already changed (previously the side that got the 401 later issued again, so the security alert went out twice).
  Issuance retries twice more on connection errors and IGW40054 (temporary auth server failure). **A timeout is not retried** — the request may already have reached
  the server, and sending it again could issue twice and send the security alert more than once.
- **Continuation**: response **headers** `cts`/`cts_flag` (not the body). If there's no flag, continue when the response code is `00165`/`00218`/`XA109` (values observed in the SDK).
  **Stops when an already-received cts comes again** (full-string comparison against everything seen — covers cases where only the last 2–3 characters change, and A→B→A cycles). **Throws when it hits the 200-page
  cap** — previously it silently cut off at 50, so a dividend query fetching from 2000 onward could return a truncated list as if it were a normal result
  (2026-11-17 SDK comparison; the SDK defaults to unlimited). For balances, the spec says "the summary is filled only after querying to the end", so the last page's `Output_0` is used as the summary.
  Observed: `cts` still arrives on the last page, with `cts_flag=N`.
- **Rate**: spec says 5 per second → limiter at 4 per second (SDK default). IGW42901–3/HTTP 429 are retried with backoff (using `Retry-After` if present) +
  `penalizeUntil`. **15-second limit** per request (SDK uses 10) — if there's no response, every call waiting on the same cache key stalls.
- **Error messages**: include the gateway `error_code`/`error_description` or the business `rsp_cd`/`rsp_msg` (same order as the SDK, `redactText`).
- **Types**: request `Input_0` and response rows come from `nhSpec.gen.ts` generated from the official spec (`NhInput<path>`, `NhRow<path, 'Output_0'|'Output_1'>`) —
  if a mapper (`nhMappers.ts`, `nhCashFlows.ts`) reads a field not in the spec, it's a compile error. Spec watching is in [notes/명세감시.en.md](명세감시.en.md).
- **Accounts**: `/n2/acctinfo` returns a mix of the accounts linked to the app key — `01` regular, `02` order agent (production), `03` paper trading. Observed: live accounts and
  paper trading accounts come together. Unknown types are discarded. Putting live accounts first makes the first account the default selection.
- **Paper trading (03)**: only queryable via `moapi.nhplug.com:8443` (using an 03 account on the production domain fails). The token obtained from production works
  as-is (observed). Per-account functions pick the domain with `baseFor(accountNo)`. Paper trading accounts are returned only with `listAccounts({ includePaper: true })`
  and are marked `BrokerAccount.paper=true`. Dividends, principal and official realized P&L target live accounts only (the `fetchNhAccounts()` default).
- **Holdings**: domestic `krstock/inquiry/v1/balance` (`qut_dit_cd=UNT` market + `aly_qut_cd=1` regular session — since the 2026-09 spec **both are required**,
  on different axes). There's no purchase amount field, so `eal_amt − eal_pls_amt`. US `gbstock/inquiry/v1/balance` (`200`, USD only), dollar cash `fc_dca`.
  Overseas failures are isolated from domestic.
- **Trades**: domestic uses the consolidated transaction history (`common/inquiry/v1/totalTransaction`, `act_trd_dtl_cd=03`) — `dailyOrderExecution` was not used because it **only queries one order date
  at a time**, which makes period queries expensive. Buy/sell is split by **the words "매수" (buy)/"매도" (sell) in the description (`sps_cd_krl_anm`)** (⚠ assumption, the spec has no value
  list). There's no execution number, so id = `nh-{date}-{symbol}-{side}-{sequence that day}`. US uses the overseas daily transaction history (`dailyTransaction`, `05` buy/`06` sell
  — direction comes from the request code, no description parsing needed), id `nh-ovrs-{trd_dt}-{trd_sno}`. The currency filter is `isUsdName` (USD or "미국" (US) —
  looking only at "달러" (dollar) also catches Hong Kong dollars, a bug the tests caught).
- **Dividends**: domestic = dividend/distribution descriptions among deposits/withdrawals (`01`) in the consolidated transaction history; US = dividend descriptions among deposits (`01`) in the overseas daily transaction history. NH provides overseas dividends
  per account too, so both KRW and USD can be fetched via the API (unlike KIS). ⚠ Assumption: `trd_amt`/`fc_trd_amt` is the after-tax deposit amount,
  `tax_sum`/`fc_tax_sum` is the tax — `check:nh` pairs them with rights status (pre-tax `rit_aloc_amt` from `rightsHeld`) and judges automatically.
  If the overseas query fails, the whole dividend query fails (returning a partial result as normal would drop the dollar dividends).
- **Official realized P&L**: the combined domestic/overseas `/common/inquiry/v1/tradingPnl` (HTS 8229), queried for domestic only (domestic/overseas code `1`, country `000`) —
  **one row per stock with the period total** (KIS is per sell). Overseas period P&L is the combined `/common/inquiry/v1/periodPnl` (HTS 8224, per order date, no symbol).
  - On 2026-12-21 NH removed domestic `/krstock/inquiry/v1/tradingPnl` and overseas `/gbstock/inquiry/v1/periodPnl` from its docs and moved them to the combined APIs
    (spec watch flagged them as "not found in the spec", library issue #12). ⚠ In the combined APIs **the list is `Output_0` (array) and the totals are `Output_1` (object)** —
    the reverse of before. Required inputs grew (balance type `bnc_tp_cd`, domestic/overseas code, query basis `iqr_dit`, country code) and field names changed
    (`sll_qty`→`sll_dcp_cns_qty`, `sll_amt`→`sll_dcp_cns_amt`, `pls_amt`→`rzt_pls_amt` realized P&L / `sby_pls_amt` trading P&L; there is no separate tax field —
    `sll_xns_amt` sell costs, `sdr_xps1` total costs). Official docs: computed from assumed fee rates, so it can differ from the actual figures.
  - Called with overseas (`2`), the combined `tradingPnl` also returns **per-stock overseas rows** (the old overseas `periodPnl` had none) — `fetchNhOverseasTradingPnl` (0.3.0, US, USD, KRW basis, `iem_cd` = ticker).
  - 2026-12-21 real-key record: both combined `tradingPnl` and `periodPnl` answer with an `Output_0` array and an `Output_1` object (the 9 total fields match the docs). List rows not measured yet (no sells).
  - Whether the old paths still answer on the server, and the new APIs' real response shape, are not yet checked with real keys (`check:nh -- --record`).
- **Deposit-based principal**: deposits and withdrawals from the deposit/withdrawal history (`depositWithdrawal`, HTS 8207) — excluded if the type name (`act_trd_tp_nm`) or description contains dividend, distribution, interest, refund,
  tax, fee, usage fee, cancellation or correction (⚠ assumption); there's no currency field, so it's treated as KRW. The count of transfers in from other brokers comes from the
  "입고" (securities in) description in securities in/out (`02`) of the consolidated transaction history. Same `CashFlowSummary` shape as Toss.
- Not used: confirmed upcoming dividends (`rightsScheduled` has only ratios, no amounts), and all order APIs.

## LS Securities and DB Securities (`src/ls/`, `src/db/`, shared `src/xingFamily.ts`, 2026-11-17)

**⚠⚠ Neither has ever been called with a real key** (the developer has no accounts) — when you get keys, **start with `npm run check:ls|check:db -- --record`** (it judges the assumptions
as PASS/WARN and records the response shapes in `<broker>-live.json`) → `spec:types` → `build`. The two companies run systems from the same family (TR codes such as
`CDPCQ04700` overlap, and the token and response envelope are the same), so the shared parts live in `xingFamily.ts`: token file cache (`createXingTokenCache` — form
`appkey`, `appsecretkey`, `scope=oob`, response `access_token|token`, `expires_in|expire_in`), numbers (`xNum` — integers are JSON numbers, decimals are decimal strings),
symbols (`krSymbol` — `A005930`, ISIN `KR7005930003`), account transaction history interpretation (`mapLedgerTrades`, `classifyLedgerDividends` — descriptions "매수/매도/배당" (buy/sell/dividend),
⚠ assumption: after-tax dividend = settlement amount `AdjstAmt`). **Return is computed directly as valuation P&L ÷ purchase amount** (DB uses ratios vs. percentages differently per API).

- **Both: app key = one account** (no account list TR). For LS, the C-series response `OutBlock1.AcntNo` echoes back the account number, so it's read from there (like Kiwoom).
  DB has no response that reveals the account number, so the credential `accountNumber` (like KB's accountId, a display label chosen by the consumer) is used as the account id.
- **LS** (`openapi.ls-sec.co.kr:8080`, all POST, headers `tr_cd`, `tr_cont`, `tr_cont_key`, request `<TR>InBlock(1)`, response `<TR>OutBlockN`):
  holdings `t0424` (body `cts_expcode` continuation), cash and account `CSPAQ12200`, overseas `COSOQ00201` (OutBlock4 stocks, OutBlock3 foreign-currency cash per currency — the spec
  says object but the official example is an array), trades and deposits/withdrawals `CDPCQ04700` (header continuation, one year at a time). If the symbol in an overseas trade row is an ISIN, it's mapped via the overseas balance's ISIN→short code.
  Gateway IGW codes (reissue on invalid token, retry on call limit) are judged the same way as DB (`xingFamily.classifyXingFailure`, assuming the shared system — unverified with real keys). The overseas balance `COSOQ00201`
  is also paged to the end with the C-series header continuation (the spec doesn't say per TR whether it pages). ⚠ There's no error code table, so **an `rsp_cd` starting with 0 is assumed OK** (00000, 00001, 00136, 00133 continue, 00200 no results). Overseas dividends couldn't be
  confirmed in this table, so only KRW dividends are fetched per account (same as KIS; dollar dividends must be checked manually). The portal's "시작하기" (getting started) example (tr_id, GET, CANO) differs from
  the spec — follow only the spec and TR guide.
- **DB** (`openapi.dbsec.co.kr:8443`, POST, headers `cont_yn`, `cont_key`, request `{"In":{…}}`, responses `Out`, `Out1`…): domestic balance `CSPAQ03420` (⚠ no average price
  field, so purchase amount ÷ quantity), cash `CDPCQ00100`, overseas `CAZCQ00400` (Out2 stocks, Out1 per currency), domestic trades and deposits/withdrawals `CDPCQ04700` (max 12 months → one year at a time),
  overseas trades `CAZCQ00200` (direction 2 buy, 1 sell; no fill sequence field, so the id is order date + order number + settlement date + quantity + price — never the position in the response), overseas dividends `CAZCQ01600` (**two rows, "배당금입금(외화)" (dividend deposit, foreign currency) pre-tax + "배당세출금(외화)" (dividend tax withdrawal, foreign currency) withholding tax**, paired by same date and stock
  to get after-tax). Success = `rsp_cd 00000`, 2679 (no results) is 0 rows, IGW00121/00123 invalid token → reissue once, IGW00201 call limit exceeded → retry. Token issuance is
  **1 per minute**, and reissuing within the validity period returns the same token (official). Both KRW and USD dividends are fetched per account. ⚠ **The portal response examples (resExample) contain values that look like
  real customer data**, so they're not kept in the repository — spec watching keeps structure only (`db.json`), and tests use made-up values.
- **Spec watching**: LS `tr-guides.json` (official download), DB portal TR field spec JSON (`guide/tr/property/{trId}` — not documented as a public API) →
  `spec/snapshots/ls.json`, `db.json` → `src/ls/lsSpec.gen.ts`, `src/db/dbSpec.gen.ts` (shared generator `genBlockTypes`). Procedure in [notes/명세감시.en.md](명세감시.en.md).
  Tests: `test/lsDbClient.test.ts` (LS uses the official TR guide response examples `test/fixtures/ls-spec-examples.json` — account numbers and account names replaced with fakes).
- Not implemented yet: official realized P&L comparison and deposit-based principal — both companies have APIs for them (LS `FOCCQ33600`, DB `CSPAQ07800`, `CAZCQ00300`, `FOCCQ10800`).
