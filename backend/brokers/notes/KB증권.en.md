# KB Securities Open API

[한국어](KB증권.md) | English

> Broker knowledge notes for this package. For the map and a summary of pitfalls, see [../CLAUDE.md](../CLAUDE.md).

Implementation: `src/kb/kbClient.ts` (query functions), `src/kb/kbSpec.gen.ts` (generated types). Live-server check is `check:kb` ([notes/명세감시.en.md](명세감시.en.md)).

Implemented against kbsecurities/kb-openapi (the official repository: `example/python/README.md` and
the 93 TR specs in `frontend/src/app/openapi-test/samples.generated.json`).
On 2026-08-17, calls with a real appKey confirmed authentication and the request format.

## App key bound to a single account

**A constraint fundamentally different from other brokers: the `appKey`/`appSecret` are already bound to one account at issuance.**
There is no TR that lists accounts as with Toss, nor a scheme that sends the account number in every request as with KIS (none of the 93 TR specs
has an account-number input field, and in practice, calling an account-related TR without an account number returns the data of the linked account).
Even if a person holds several KB accounts (general brokerage, pension savings, IRP, etc.), **only one of them is reachable through the API**.
There is no account number anywhere in the responses, so the API doesn't even tell you which account it is linked to.

So it does not implement `BrokerAdapter` (the model where `listAccounts()` returns multiple accounts) and is not registered in `registry.ts`.
The consumer calls the query functions in `src/kb/kbClient.ts` (holdings, trade history) directly.
The `kb` fields in `credentialFields.ts` are `appKey`, `appSecret`, `accountId` — **`accountId` is not sent to KB.**
Since the API doesn't know which account is linked, it is just a label by which the consumer decides "which account id to attach the results to"
(read by `getKbLinkedAccountId()`).

## Authentication

- `POST /oauth2/token`, OAuth2 client_credentials. Requests and responses are all wrapped as `{dataHeader:{ipAddr,macAddr}, dataBody:{...}}`
  (official example `auth_example.py`). `access_token` is `dataBody.access_token`.
- TR call headers are `appKey` and `Authorization: bearer <token>` — **always lowercase `bearer`** (unlike KIS's `Bearer`).
- **If `ipAddr`/`macAddr` are sent as empty strings, account-related TRs are rejected** (observed, "입력 전문 [dataHeader.ipAddr]를 확인해 주세요" (please check input message [dataHeader.ipAddr])).
  The example README's "can be left empty when calling from a server" was about the investment information (quotes) category. Account data needs placeholders
  that merely match the format (`127.0.0.1`/`00:00:00:00:00:00`) (the actual values do not appear to be validated).
- `expires_in` doesn't show up explicitly in the response, so 55 minutes is used as a conservative default, and for the same reason as KIS the token is persisted in `kb-token.json`.
- The official docs give no rate-limit figures, so it starts at 2 tps, more conservative than KIS (4 tps) (`kbLimiter`). Adjust when evidence appears.

## TRs used

Only those among the 93 confirmed in practice to be callable without an account number.

- `SSQM2952` (account asset valuation, `/api/v1/ssqm2952`) — holdings + valuation. Maps `is_cd`/`is_nm`/`hld_q`/`byng_amt`/`now_prc`/
  `byng_avr_prc`/`val_amt`/`val_pl`/`val_yld`/`crncy_cd` to `HoldingPosition` (`val_yld` is assumed to follow the same convention as KIS's `evlu_pfls_rt`
  and divided by 100). The only input needed is `excg_mktpr_ccd` (exchange quote classification code, required). Rows with zero quantity (`hld_q`) are left out — only when the value is present and really zero, because the field is unverified.
- `SWQA2301` (account ledger transaction history, `/api/v1/swqa2301`) — trade history. It was the only candidate that supports period queries via `strt_dt`/`end_dt`
  (`SSQM2341`, for the same purpose, was rejected in practice without `ordr_dt` (a single date), so it doesn't suit period queries).
  `inq_clsf5`/`inq_clsf6` are set to `'1'` so the server filters to buys/sells only, and side is determined from the Korean text "매수" (buy)/"매도" (sell)
  in `smry_nm` (description name) (the exact meaning of the numeric code `dl_typ_cd` couldn't be confirmed in practice — trust the label KB already provides).
  Because it is an account ledger, rows such as deposits, withdrawals and interest can be mixed in, so **only rows whose `smry_nm` contains "매수"/"매도" and that have a stock code (`stnd_is_cd`)**
  count as trades. Zero fees or taxes are returned as `null`.
  The continuation key `nxt_key` (input/output) is in the spec, but continuation isn't implemented (with 0 rows it couldn't be confirmed) — a single page is fetched, and **if the response
  has an `nxt_key`, it throws `KbHasMorePagesError` instead of returning a truncated list** (a publicly exported subclass of `KbApiError` carrying `from`/`to` — the consumer splits the period and calls again).
  `check:kb` also warns (WARN) if an `nxt_key` arrives.

## Responses without a result (`dataBody`)

`kbPost` throws `KbApiError` when an HTTP 200 response has no `dataBody` (treated as an error envelope). It used to fall through `?? []` and read as "0 holdings, 0 trades",
which could make the consumer delete existing records. Successful responses always carry `dataBody` (recorded 2026-11-17). The success value of `dataHeader.resultCode` isn't in the
official material, so it isn't used as a check — the message carries the result code and text, masked with `redactText`.

## Account TRs dropped from the public spec (2026-09-14)

An official repository commit "불필요 sample 삭제" (remove unnecessary samples, `a8ac610`) took it from 93 → 31 TRs (29 after a later "소스 정리" (source cleanup) commit), and only "투자정보" (investment information) remains. So spec watching and generated types
use the last public version before that, `159480c` (2026-07-29), as a fixed baseline (kb in `spec/watch.json`, `spec/snapshots/kb.json`,
`src/kb/kbSpec.gen.ts` — `kbPost<TR>` types the request and response). The spec is a flat list, and everything after `grid_cnt1` is the repeated row
(`dataBody.Record1`).

2026-11-17 `check:kb -- --record`: the API still responds and the summary fields are **exactly the same** as the fixed baseline (only the envelope
`o_lngth·o_clsf·o_msg` is extra). What the generated types caught: the market of a holding was read from `mkt_clsf`, which isn't in the spec, so it was **always null** →
now determined from the currency (`marketFromCurrency`, KRW→KR, USD→US).

## Verification status

The mapping above has been verified against the official TR specs and, with a real appKey, up to authentication and request format (2026-08-17). But **the linked account
had zero holdings and zero trades at the time, so field-level verification with real non-zero values was not possible.** In particular, it wasn't even confirmed whether `is_cd`/`stnd_is_cd` (symbol code) is
the 6-digit short code or the 12-digit standard (ISIN) code, so it is returned unconverted. Once real holdings and trades exist,
be sure to recheck that the values are correct.

## TRs that fail for lack of permission

`SWQM2302` (cash balance inquiry, `/api/v1/swqm2302`, field `tfnd_amt`) — it is in the 93 TR specs, and the pattern of calling it without an account number is the same as the two TRs above,
but **an actual call is rejected with `I446 "API 사용 권한이 없습니다"` (no permission to use the API) (HTTP 500)** (observed, 2026-08-19). Being in the spec doesn't mean
it works — only TRs whose permission was opened when the account was registered can be called. So cash balance is not supported for KB (same precedent as `SSQM0005`).
