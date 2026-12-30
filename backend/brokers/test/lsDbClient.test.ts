import { readStoredSecret, resetStores, setTestCredentials, useMemoryBrokers } from './helpers';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lsAdapter } from '../src/ls/lsAdapter';
import { LsApiError, fetchLsOverseasBalance } from '../src/ls/lsClient';
import { dbAdapter } from '../src/db/dbAdapter';
import { DbApiError } from '../src/db/dbClient';
import { classifyDbOverseasDividends } from '../src/db/dbDividendSync';
import { mapDbOverseasTrades } from '../src/db/dbAdapter';
import { fetchLsDividendCandidates } from '../src/ls/lsDividendSync';
import { FetchTimeoutError } from '../src/util/fetchWithTimeout';
import { krSymbol, xNum } from '../src/xingFamily';

useMemoryBrokers();

// LS증권·DB증권 — 실키 없이 도는 테스트(2026-11-17, 두 회사 모두 실키 미확인). LS 응답은 **공식 TR 가이드의 응답 예시**
// (fixtures/ls-spec-examples.json — 계좌번호·계좌명은 가짜로 바꿈), 거래내역 줄은 예시가 비어 있어 명세 필드명으로 지어낸 값.
// DB 포털 예시는 실제 고객 데이터로 보이는 값이 있어 쓰지 않고, 명세 필드명으로 전부 지어낸 값이다. 실서버는 `check:ls`/`check:db`.

const LS_EX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ls-spec-examples.json'), 'utf-8')) as Record<string, any>;

interface Call { host: string; path: string; headers: Record<string, string>; body: any; form: URLSearchParams | null }
type Reply = { status?: number; body: unknown; headers?: Record<string, string>; raw?: string };
type Handler = (call: Call, nth: number) => Reply;
let calls: Call[] = [];
let handlers: Record<string, Handler> = {};
let tokenSeq = 0;

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  const form = init?.body instanceof URLSearchParams ? init.body : null;
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
  const call: Call = { host: u.host, path: u.pathname, headers, body, form };
  calls.push(call);
  const key = headers.tr_cd ? `${u.pathname}#${headers.tr_cd}` : u.pathname;
  const h = handlers[key];
  if (!h) return new Response(JSON.stringify({ rsp_cd: '99999', rsp_msg: `no handler ${key}` }), { status: 404 });
  const nth = calls.filter((c) => (c.headers.tr_cd ? `${c.path}#${c.headers.tr_cd}` : c.path) === key).length;
  const r = h(call, nth);
  return new Response(r.raw ?? JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...r.headers } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

const token = () => ({ body: { access_token: `tok-${++tokenSeq}`, token_type: 'Bearer', expires_in: 86400, scope: 'oob' } });
/** 요청 기간(YYYYMMDD) 안의 줄만 — 동기화가 1년씩 나눠 부른다. */
const inRange = (rows: Array<Record<string, any>>, from: string, to: string, key = 'TrdDt') => rows.filter((r) => r[key] >= from && r[key] <= to);
const ledgerRow = (o: Record<string, unknown>) => ({ TrdDt: '20260310', TrdNo: 1, SmryNm: '', IsuNo: '', IsuNm: '', TrdQty: 0, TrdUprc: 0, TrdAmt: 0, CmsnAmt: 0, TaxSumAmt: 0, MnyDvdAmt: 0, CrcyCode: 'KRW', ...o });

let keySeq = 0;
beforeEach(async () => {
  resetStores();
  calls = [];
  keySeq++;
  setTestCredentials('ls', { appKey: `ls-key-${keySeq}`, appSecret: 'ls-secret' });
  setTestCredentials('db', { appKey: `db-key-${keySeq}`, appSecret: 'db-secret', accountNumber: '123-45-678901' });
  handlers = {
    // LS — 경로가 같은 TR이 많아 tr_cd 헤더로 가른다.
    '/oauth2/token': token,
    '/stock/accno#CSPAQ12200': () => ({ body: LS_EX.CSPAQ12200 }),
    '/stock/accno#t0424': () => ({ body: LS_EX.t0424 }),
    '/overseas-stock/accno#COSOQ00201': () => ({ body: LS_EX.COSOQ00201 }),
    '/stock/accno#CDPCQ04700': () => ({ body: LS_EX.CDPCQ04700 }),
    // DB — 지어낸 값
    '/api/v1/trading/kr-stock/inquiry/balance': () => ({
      body: { rsp_cd: '00000', rsp_msg: '조회완료', Out: { TotBuyAmt: 1_000_000, TotEvalAmt: 1_100_000, TotEvalPnlAmt: 100_000, TotErnrat: '0.1000' }, Out1: [{ IsuNo: 'A005930', IsuNm: '가짜전자', BalQty: 10, BalQty0: 10, PchsAmt: 1_000_000, NowPrc: '110000.00', EvalAmt: 1_100_000, EvalPnlAmt: 100_000, Ernrat: '0.10000000', ExecPrc: '100000.00' }] },
    }),
    '/api/v1/trading/kr-stock/inquiry/acnt-deposit': () => ({ body: { rsp_cd: '00000', Out1: { DpsBalAmt: 50_000 } } }),
    '/api/v1/trading/overseas-stock/inquiry/balance-margin': () => ({
      body: { rsp_cd: '00000', Out1: [{ CrcyCode: 'USD', FcurrDps: '12.5000' }], Out2: [{ AstkIsuNo: 'T.US', SymCode: 'T', AstkHanglIsuNm: '가짜통신', CrcyCode: 'USD', AstkExecBaseQty: '10.000000', AstkAvrPchsPrc: '20.0000', AstkNowPrc: '25.0000', AstkBuyAmt: '200.0000', AstkEvalAmt: '250.0000', AstkEvalPnlAmt: '50.0000', EvalPnlRat: '25.00' }] },
    }),
    '/api/v1/trading/kr-stock/inquiry/trading-history': () => ({ body: { rsp_cd: '00000', Out: { AcntNm: '홍길동' }, Out1: [] } }),
    '/api/v1/trading/overseas-stock/inquiry/trading-history': () => ({ body: { rsp_cd: '00000', Out: [] } }),
    '/api/v1/trading/overseas-stock/inquiry/trade-history': () => ({ body: { rsp_cd: '00000', Out: [] } }),
  };
});
const at = (p: string, tr?: string) => calls.filter((c) => c.path === p && (!tr || c.headers.tr_cd === tr));

test('공용 숫자·종목코드: 숫자·소수 문자열·접두어·ISIN', () => {
  assert.equal(xNum('264000.00'), 264000);
  assert.equal(xNum(-1234), -1234);
  assert.equal(xNum('1,234'), 1234);
  assert.equal(xNum(''), 0);
  assert.equal(krSymbol('A005930'), '005930');
  assert.equal(krSymbol('KR7005930003'), '005930');
  assert.equal(krSymbol('Q500001'), '500001');
  assert.equal(krSymbol('005930'), '005930');
});

test('LS: 토큰은 form(appkey·appsecretkey·scope=oob)으로 한 번만, 계좌는 CSPAQ12200이 되돌려 준 AcntNo, 공식 예시로 보유·예수금 해석', async () => {
  const accounts = await lsAdapter.listAccounts({ forceRefresh: true });
  assert.deepEqual(accounts.map((a) => a.id), ['12345678901']);
  const p = await lsAdapter.getPortfolio('12345678901', { forceRefresh: true });
  const tok = at('/oauth2/token').filter((c) => c.host.includes('ls-sec'));
  assert.equal(tok.length, 1, '토큰은 한 번');
  assert.equal(tok[0].form?.get('appsecretkey'), 'ls-secret');
  assert.equal(tok[0].form?.get('scope'), 'oob');
  const t0424 = at('/stock/accno', 't0424')[0];
  assert.equal(t0424.headers.authorization, `Bearer tok-${tokenSeq}`);
  assert.equal(t0424.headers.tr_cont, 'N');
  assert.ok('t0424InBlock' in t0424.body, '요청 봉투 <TR>InBlock');
  const kr = p.positions.filter((x) => x.market === 'KR');
  assert.ok(kr.length > 0 && kr.every((x) => /^[0-9A-Z]{6}$/.test(x.symbol) && x.quantity > 0));
  assert.equal(p.totalPurchaseAmountKrw, LS_EX.t0424.t0424OutBlock.mamt);
  const tsla = p.positions.find((x) => x.symbol === 'TSLA');
  assert.ok(tsla, '해외 OutBlock4(배열로 온 블록) — 미국 종목');
  assert.equal(tsla!.quantity, 15);
  assert.equal(tsla!.currency, 'USD');
  assert.ok(Math.abs(tsla!.profitLossRate - 951 / 3300) < 1e-9, '수익률은 평가손익 ÷ 매입금액');
  assert.equal(typeof p.cashBalanceKrw, 'number');
  const stored = readStoredSecret<{ accessToken: string; keyHash: string }>('ls-token.json')!;
  assert.ok(stored.accessToken && !JSON.stringify(stored).includes('ls-key'), '토큰은 봉투 저장, 앱키 원문 없음');
});

test('LS: t0424는 본문 cts_expcode로 연속조회하고, 같은 값이 다시 오면 멈춘다', async () => {
  const page = (cts: string, code: string) => ({ ...LS_EX.t0424, t0424OutBlock: { ...LS_EX.t0424.t0424OutBlock, cts_expcode: cts }, t0424OutBlock1: [{ ...LS_EX.t0424.t0424OutBlock1[0], expcode: code }] });
  handlers['/stock/accno#t0424'] = (_c, nth) => ({ body: nth === 1 ? page('000660', '005930') : page('000660', '000660') });
  const p = await lsAdapter.getPortfolio('12345678901', { forceRefresh: true });
  const reqs = at('/stock/accno', 't0424');
  assert.equal(reqs.length, 2);
  assert.equal(reqs[1].body.t0424InBlock.cts_expcode, '000660');
  assert.equal(reqs[1].headers.tr_cont, 'Y');
  assert.deepEqual(p.positions.filter((x) => x.market === 'KR').map((x) => x.symbol), ['005930', '000660']);
});

test('LS: 거래내역(CDPCQ04700)은 헤더 tr_cont_key로 연속조회, 적요로 매수·매도, 해외 ISIN은 해외 잔고의 단축코드로', async () => {
  handlers['/stock/accno#CDPCQ04700'] = (_c, nth) =>
    nth === 1
      ? { body: { ...LS_EX.CDPCQ04700, rsp_cd: '00133', CDPCQ04700OutBlock3: [ledgerRow({ TrdNo: 1, SmryNm: '장내매수', IsuNo: 'KR7005930003', IsuNm: '가짜전자', TrdQty: 3, TrdUprc: 70000, TrdAmt: 210000, CmsnAmt: 30 })] }, headers: { tr_cont: 'Y', tr_cont_key: 'K1' } }
      : { body: { ...LS_EX.CDPCQ04700, CDPCQ04700OutBlock3: [ledgerRow({ TrdNo: 2, SmryNm: '해외주식매도', IsuNo: 'US88160R1014', TrdQty: 2, CrcyCode: 'USD', FcurrTrdAmt: '500.0000' }), ledgerRow({ TrdNo: 3, SmryNm: '장내매수취소', IsuNo: 'KR7005930003', TrdQty: 1 })] }, headers: { tr_cont: 'N', tr_cont_key: '' } };
  const trades = await lsAdapter.getTradeHistory!('12345678901', { from: '2026-03-01', to: '2026-03-31' }, { forceRefresh: true });
  const reqs = at('/stock/accno', 'CDPCQ04700');
  assert.equal(reqs.length, 2);
  assert.equal(reqs[1].headers.tr_cont_key, 'K1');
  assert.equal(reqs[0].body.CDPCQ04700InBlock1.QryTp, '3');
  assert.deepEqual(trades.map((t) => [t.symbol, t.side, t.currency, t.price]), [['005930', 'BUY', 'KRW', 70000], ['TSLA', 'SELL', 'USD', 250]]);
  assert.equal(trades[0].id, 'ls-20260310-1');
});

test('LS: rsp_cd가 0으로 시작하지 않으면 메시지를 담아 던지고, 00200(조회내역 없음)은 0건', async () => {
  handlers['/stock/accno#CDPCQ04700'] = () => ({ body: { rsp_cd: '00200', rsp_msg: '조회내역이 없습니다' } });
  assert.deepEqual(await lsAdapter.getTradeHistory!('12345678901', { from: '2026-01-01', to: '2026-01-31' }, { forceRefresh: true }), []);
  handlers['/stock/accno#t0424'] = () => ({ body: { rsp_cd: 'IGW00101', rsp_msg: '계좌 12345678901 오류' } });
  await assert.rejects(lsAdapter.getPortfolio('12345678901', { forceRefresh: true }), (e: unknown) => {
    assert.ok(e instanceof LsApiError);
    assert.match(e.message, /IGW00101/);
    assert.ok(!e.message.includes('12345678901'), '메시지의 계좌번호는 가린다');
    return true;
  });
});

test('DB: 계좌는 설정의 계좌번호, 봉투 {"In":…}, 국내·해외 보유·예수금 해석(수익률은 평가손익 ÷ 매입금액)', async () => {
  const accounts = await dbAdapter.listAccounts({ forceRefresh: true });
  assert.deepEqual(accounts.map((a) => a.id), ['123-45-678901']);
  const p = await dbAdapter.getPortfolio('123-45-678901', { forceRefresh: true });
  const bal = at('/api/v1/trading/kr-stock/inquiry/balance')[0];
  assert.deepEqual(bal.body, { In: { QryTpCode0: '0' } });
  assert.equal(bal.headers.cont_yn, 'N');
  assert.equal(at('/api/v1/trading/kr-stock/inquiry/acnt-deposit')[0].body.In && Object.keys(at('/api/v1/trading/kr-stock/inquiry/acnt-deposit')[0].body.In).length, 0, '입력 없는 TR도 {"In":{}}');
  const kr = p.positions.find((x) => x.symbol === '005930')!;
  assert.equal(kr.averagePurchasePrice, 100000, '평균단가 = 매입금액 ÷ 수량');
  assert.ok(Math.abs(kr.profitLossRate - 0.1) < 1e-9);
  const us = p.positions.find((x) => x.symbol === 'T')!;
  assert.equal(us.currency, 'USD');
  assert.ok(Math.abs(us.profitLossRate - 0.25) < 1e-9, '해외 EvalPnlRat(퍼센트)를 쓰지 않고 직접 계산');
  assert.equal(p.cashBalanceKrw, 50000);
  assert.equal(p.cashBalanceUsd, 12.5);
});

test('DB: 토큰 무효(IGW00121)면 한 번 재발급, 호출 초과는 재시도, 조회내역 없음(2679)은 0건, 그 밖의 rsp_cd는 던진다', async () => {
  handlers['/api/v1/trading/kr-stock/inquiry/balance'] = (c, nth) =>
    nth === 1 ? { status: 403, body: { rsp_cd: 'IGW00121', rsp_msg: '유효하지 않은 토큰' } } : { body: { rsp_cd: '00000', Out: { TotBuyAmt: 0 }, Out1: [] } };
  await dbAdapter.getPortfolio('123-45-678901', { forceRefresh: true });
  assert.equal(at('/oauth2/token').filter((c) => c.host.includes('dbsec')).length, 2, '처음 + 무효 뒤 재발급');
  handlers['/api/v1/trading/kr-stock/inquiry/trading-history'] = () => ({ body: { rsp_cd: '2679', rsp_msg: '조회내역이 없습니다' } });
  assert.deepEqual(await dbAdapter.getTradeHistory!('123-45-678901', { from: '2026-01-01', to: '2026-01-31' }, { forceRefresh: true }), []);
  handlers['/api/v1/trading/kr-stock/inquiry/balance'] = () => ({ body: { rsp_cd: '3024', rsp_msg: '계좌가 없습니다' } });
  await assert.rejects(dbAdapter.getPortfolio('123-45-678901', { forceRefresh: true }), (e: unknown) => e instanceof DbApiError && /3024/.test(e.message));
});

test('DB: 매매 — 국내는 계좌 거래내역(cont_key 연속조회), 미국은 CAZCQ00200(2 매수·1 매도)', async () => {
  handlers['/api/v1/trading/kr-stock/inquiry/trading-history'] = (_c, nth) =>
    nth === 1
      ? { body: { rsp_cd: '00000', Out1: [ledgerRow({ TrdNo: 7, SmryNm: '장내매수', IsuNo: 'A005930', IsuNm: '가짜전자', TrdQty: 2, TrdUprc: 70000, TrdAmt: 140000 })] }, headers: { cont_yn: 'Y', cont_key: 'C1' } }
      : { body: { rsp_cd: '00000', Out1: [] }, headers: { cont_yn: 'N', cont_key: '' } };
  handlers['/api/v1/trading/overseas-stock/inquiry/trading-history'] = () => ({
    body: { rsp_cd: '00000', Out: [{ OrdDt: '20260311', OrdNo: 9, SymCode: 'T', AstkIsuNo: 'T.US', AstkBnsTpCode: '2', AstkExecQty: '3.000000', AstkExecPrc: '25.0000', AstkExecAmt: '75.0000', AstkExecCmsn: '0.1000', CrcyCode: 'USD' }] },
  });
  const trades = await dbAdapter.getTradeHistory!('123-45-678901', { from: '2026-03-01', to: '2026-03-31' }, { forceRefresh: true });
  const ledger = at('/api/v1/trading/kr-stock/inquiry/trading-history');
  assert.equal(ledger.length, 2);
  assert.equal(ledger[1].headers.cont_key, 'C1');
  assert.equal(ledger[0].body.In.QryTp, '3');
  assert.deepEqual(trades.map((t) => [t.id, t.symbol, t.side, t.currency, t.amount]), [
    ['db-20260310-7', '005930', 'BUY', 'KRW', 140000],
    ['db-ovrs-20260311-9--q3-p25', 'T', 'BUY', 'USD', 75],
  ]);
});

test('DB: 해외 매매내역만 실패하면 국내를 돌려주고 onFailedMarkets로 알린다', async () => {
  handlers['/api/v1/trading/kr-stock/inquiry/trading-history'] = () => ({
    body: { rsp_cd: '00000', Out1: [ledgerRow({ TrdNo: 7, SmryNm: '장내매수', IsuNo: 'A005930', IsuNm: '가짜전자', TrdQty: 2, TrdUprc: 70000, TrdAmt: 140000 })] },
  });
  handlers['/api/v1/trading/overseas-stock/inquiry/trading-history'] = () => ({ body: { rsp_cd: '3024', rsp_msg: '일시 오류' } });
  const failed: string[][] = [];
  const trades = await dbAdapter.getTradeHistory!('123-45-678901', { from: '2026-03-01', to: '2026-03-31' }, { forceRefresh: true, onFailedMarkets: (m) => void failed.push(m) });
  assert.deepEqual(trades.map((t) => t.symbol), ['005930']);
  assert.deepEqual(failed, [['US']]);
});

test('DB: 해외 배당 분류 — 입금(세전)·세출금(원천세) 두 줄을 같은 날·종목끼리 짝지어 세후로', () => {
  const ovrs = [
    { TrdDt: '20260401', SmryNm: '배당금입금(외화)', SymCode: 'T', AstkIsuNo: 'T.US', CrcyCode: 'USD', FcurrTrdAmt: '10.0000' },
    { TrdDt: '20260401', SmryNm: '배당세출금(외화)', SymCode: 'T', AstkIsuNo: 'T.US', CrcyCode: 'USD', FcurrTrdAmt: '1.5000' },
    { TrdDt: '20260402', SmryNm: '외화입금', CrcyCode: 'USD', FcurrTrdAmt: '100.0000' },
  ];
  assert.deepEqual(classifyDbOverseasDividends(ovrs).map((d) => [d.symbol, d.amount, d.tax, d.paidDate]), [['T', 8.5, 1.5, '2026-04-01']]);
});

test('LS·DB 조회가 시간 초과면 연결 오류로 감싸지 않고 FetchTimeoutError 그대로 — isFetchTimeoutError로 가를 수 있게', async () => {
  const [lsAccount] = await lsAdapter.listAccounts({ forceRefresh: true });
  handlers['/stock/accno#CSPAQ12200'] = () => { throw new FetchTimeoutError('LS증권', 15_000); };
  handlers['/stock/accno#t0424'] = () => { throw new FetchTimeoutError('LS증권', 15_000); };
  await assert.rejects(lsAdapter.getPortfolio(lsAccount.id, { forceRefresh: true }), FetchTimeoutError);
  handlers['/api/v1/trading/kr-stock/inquiry/balance'] = () => { throw new FetchTimeoutError('DB증권', 15_000); };
  await assert.rejects(dbAdapter.getPortfolio('DB', { forceRefresh: true }), FetchTimeoutError);
});

// ── 2026-12 배포 전 리뷰 반영 ──────────────────────────────────────────────────
const lsTokenCalls = () => at('/oauth2/token').filter((c) => c.host.includes('ls-sec')).length;

test('LS: 게이트웨이 토큰 무효(HTTP 500 + IGW00121)면 한 번 재발급해 다시 부른다(DB와 같은 판정)', async () => {
  handlers['/stock/accno#t0424'] = (_c, nth) => (nth === 1 ? { status: 500, body: { rsp_cd: 'IGW00121', rsp_msg: '유효하지 않은 토큰' } } : { body: LS_EX.t0424 });
  const p = await lsAdapter.getPortfolio('12345678901', { forceRefresh: true });
  assert.ok(p.positions.length > 0);
  assert.equal(at('/stock/accno', 't0424').length, 2);
  assert.equal(lsTokenCalls(), 2, '처음 + 무효 뒤 재발급');
});

test('LS: 호출 건수 초과(IGW00201)는 토큰을 다시 받지 않고 쉬었다가 재시도한다', async () => {
  handlers['/stock/accno#t0424'] = (_c, nth) => (nth === 1 ? { status: 500, body: { rsp_cd: 'IGW00201', rsp_msg: '호출 건수 초과' } } : { body: LS_EX.t0424 });
  await lsAdapter.getPortfolio('12345678901', { forceRefresh: true });
  assert.equal(at('/stock/accno', 't0424').length, 2);
  assert.equal(lsTokenCalls(), 1);
});

const dbTokenCalls = () => at('/oauth2/token').filter((c) => c.host.includes('dbsec')).length;

test('DB: 게이트웨이 토큰 무효(HTTP 500 + IGW00121)면 한 번 재발급해 다시 부른다(LS와 같은 판정)', async () => {
  const balance = handlers['/api/v1/trading/kr-stock/inquiry/balance'];
  handlers['/api/v1/trading/kr-stock/inquiry/balance'] = (c, nth) => (nth === 1 ? { status: 500, body: { rsp_cd: 'IGW00121', rsp_msg: '유효하지 않은 토큰' } } : balance(c, nth));
  const p = await dbAdapter.getPortfolio('123-45-678901', { forceRefresh: true });
  assert.ok(p.positions.length > 0);
  assert.equal(at('/api/v1/trading/kr-stock/inquiry/balance').length, 2);
  assert.equal(dbTokenCalls(), 2, '처음 + 무효 뒤 재발급');
});

test('DB: 호출 건수 초과(IGW00201)는 토큰을 다시 받지 않고 쉬었다가 재시도한다', async () => {
  const balance = handlers['/api/v1/trading/kr-stock/inquiry/balance'];
  handlers['/api/v1/trading/kr-stock/inquiry/balance'] = (c, nth) => (nth === 1 ? { status: 500, body: { rsp_cd: 'IGW00201', rsp_msg: '호출 건수 초과' } } : balance(c, nth));
  const p = await dbAdapter.getPortfolio('123-45-678901', { forceRefresh: true });
  assert.ok(p.positions.length > 0);
  assert.equal(at('/api/v1/trading/kr-stock/inquiry/balance').length, 2);
  assert.equal(dbTokenCalls(), 1);
});

test('LS: 해외 잔고 연속조회에서 통화별 줄(OutBlock3)이 페이지마다 되풀이돼도 통화마다 첫 줄 하나만 — 외화예수금을 겹쳐 세지 않는다', async () => {
  const usd = { ...LS_EX.COSOQ00201.COSOQ00201OutBlock3[0], CrcyCode: 'USD', FcurrDps: '12.5000' };
  const hkd = { ...usd, CrcyCode: 'HKD', FcurrDps: '3.0000' };
  handlers['/overseas-stock/accno#COSOQ00201'] = (_c, nth) =>
    nth % 2 === 1 // 아래에서 두 번 조회한다 — 조회마다 1쪽(홀수 번째)·2쪽(짝수 번째)
      ? { body: { ...LS_EX.COSOQ00201, COSOQ00201OutBlock3: [usd] }, headers: { tr_cont: 'Y', tr_cont_key: 'O1' } }
      : { body: { ...LS_EX.COSOQ00201, COSOQ00201OutBlock3: [{ ...usd, FcurrDps: '99.0000' }, hkd] }, headers: { tr_cont: 'N', tr_cont_key: '' } };
  const bal = await fetchLsOverseasBalance({ forceRefresh: true });
  assert.deepEqual(bal.currencies.map((c) => [c.CrcyCode, c.FcurrDps]), [['USD', '12.5000'], ['HKD', '3.0000']]);
  const p = await lsAdapter.getPortfolio('12345678901', { forceRefresh: true });
  assert.equal(p.cashBalanceUsd, 12.5);
});

test('LS: 해외 잔고(COSOQ00201)도 헤더 tr_cont_key로 연속조회해 OutBlock4를 합친다', async () => {
  const row2 = { ...LS_EX.COSOQ00201.COSOQ00201OutBlock4[0], ShtnIsuNo: 'FAKE', IsuNo: 'US0000000001', JpnMktHanglIsuNm: '가짜회사' };
  handlers['/overseas-stock/accno#COSOQ00201'] = (_c, nth) =>
    nth === 1
      ? { body: LS_EX.COSOQ00201, headers: { tr_cont: 'Y', tr_cont_key: 'O1' } }
      : { body: { ...LS_EX.COSOQ00201, COSOQ00201OutBlock4: [row2] }, headers: { tr_cont: 'N', tr_cont_key: '' } };
  const p = await lsAdapter.getPortfolio('12345678901', { forceRefresh: true });
  const reqs = at('/overseas-stock/accno', 'COSOQ00201');
  assert.equal(reqs.length, 2);
  assert.equal(reqs[1].headers.tr_cont_key, 'O1');
  assert.deepEqual(p.positions.filter((x) => x.market === 'US').map((x) => x.symbol), ['TSLA', 'FAKE']);
  assert.equal(p.failedMarkets, undefined);
});

test('LS: 연속조회 표시(tr_cont=Y)인데 다음 키가 비어 있으면 잘린 목록 대신 LsApiError', async () => {
  handlers['/stock/accno#CDPCQ04700'] = () => ({ body: { ...LS_EX.CDPCQ04700, CDPCQ04700OutBlock3: [] }, headers: { tr_cont: 'Y', tr_cont_key: '' } });
  await assert.rejects(lsAdapter.getTradeHistory!('12345678901', { from: '2026-03-01', to: '2026-03-31' }, { forceRefresh: true }), (e: unknown) => {
    assert.ok(e instanceof LsApiError);
    assert.equal(e.status, 502);
    return true;
  });
});

test('DB: 연속조회 표시(cont_yn=Y)인데 다음 키가 비어 있으면 잘린 목록 대신 DbApiError', async () => {
  handlers['/api/v1/trading/kr-stock/inquiry/trading-history'] = () => ({ body: { rsp_cd: '00000', Out1: [] }, headers: { cont_yn: 'Y', cont_key: '' } });
  await assert.rejects(dbAdapter.getTradeHistory!('123-45-678901', { from: '2026-03-01', to: '2026-03-31' }, { forceRefresh: true }), (e: unknown) => {
    assert.ok(e instanceof DbApiError);
    assert.equal(e.status, 502);
    return true;
  });
});

test('LS·DB: HTTP 200인데 본문이 JSON이 아니면 status 502(성공 코드 200을 오류에 싣지 않는다)', async () => {
  handlers['/stock/accno#CSPAQ12200'] = () => ({ raw: '<html>oops</html>', body: null });
  await assert.rejects(lsAdapter.listAccounts({ forceRefresh: true }), (e: unknown) => e instanceof LsApiError && e.status === 502);
  handlers['/api/v1/trading/kr-stock/inquiry/balance'] = () => ({ raw: '<html>oops</html>', body: null });
  await assert.rejects(dbAdapter.getPortfolio('123-45-678901', { forceRefresh: true }), (e: unknown) => e instanceof DbApiError && e.status === 502);
});

test('LS·DB 토큰: HTTP 200인데 access_token이 없거나 JSON이 아니면 status 502', async () => {
  handlers['/oauth2/token'] = () => ({ body: { rsp_cd: '00000' } });
  await assert.rejects(lsAdapter.listAccounts({ forceRefresh: true }), (e: unknown) => (e as { status?: number }).status === 502 && /access_token/.test((e as Error).message));
  handlers['/oauth2/token'] = () => ({ raw: 'not json', body: null });
  await assert.rejects(dbAdapter.getPortfolio('123-45-678901', { forceRefresh: true }), (e: unknown) => (e as { status?: number }).status === 502);
});

test('DB 해외 매매: 같은 주문(주문일·주문번호)의 부분 체결 여러 줄도 id가 겹치지 않는다', () => {
  const fill = (qty: string) => ({ OrdDt: '20260311', OrdNo: 9, SymCode: 'T', AstkBnsTpCode: '2', AstkExecQty: qty, AstkExecPrc: '25.0000', AstkExecAmt: '25.0000', SettDt: '20260312', CrcyCode: 'USD' });
  const other = { ...fill('1.000000'), OrdNo: 10 };
  const ids = mapDbOverseasTrades([fill('1.000000'), fill('2.000000'), other]).map((t) => t.id);
  assert.equal(new Set(ids).size, 3, ids.join(','));
  assert.deepEqual(ids, ['db-ovrs-20260311-9-20260312-q1-p25', 'db-ovrs-20260311-9-20260312-q2-p25', 'db-ovrs-20260311-10-20260312-q1-p25']);
});

test('DB 해외 매매: 같은 체결은 조회 기간·줄 순서가 달라도 같은 id(응답 속 위치에 기대지 않는다)', () => {
  const base = { OrdDt: '20260311', OrdNo: 9, SymCode: 'T', AstkBnsTpCode: '2', AstkExecPrc: '25.0000', CrcyCode: 'USD' };
  const a = { ...base, AstkExecQty: '1.000000', AstkExecAmt: '25.0000', SettDt: '20260312' };
  const b = { ...base, AstkExecQty: '2.000000', AstkExecAmt: '50.0000', SettDt: '20260313' };
  const c = { ...base, OrdDt: '20260320', OrdNo: 4, AstkExecQty: '1.000000', AstkExecAmt: '25.0000', SettDt: '20260321' };
  const idOf = (rows: (typeof a)[]) => new Map(mapDbOverseasTrades(rows).map((t) => [`${t.quantity}@${t.executedAt}`, t.id]));
  const wide = idOf([a, b, c]); // 3월 전체
  const narrowReversed = idOf([b, a]); // 3월 1~15일, 줄 순서도 뒤집힘
  const onlyB = idOf([b]); // b만 걸리는 기간
  assert.equal(narrowReversed.get('1@2026-03-11'), wide.get('1@2026-03-11'));
  assert.equal(narrowReversed.get('2@2026-03-11'), wide.get('2@2026-03-11'));
  assert.equal(onlyB.get('2@2026-03-11'), wide.get('2@2026-03-11'));
  assert.equal(new Set(wide.values()).size, 3);
});

test('DB 해외 매매: 필드가 모두 같은 줄끼리만 번호를 붙여 가른다(첫 줄은 번호 없음)', () => {
  const row = { OrdDt: '20260311', OrdNo: 9, SymCode: 'T', AstkBnsTpCode: '2', AstkExecQty: '1', AstkExecPrc: '25', AstkExecAmt: '25', SettDt: '20260312', CrcyCode: 'USD' };
  const ids = mapDbOverseasTrades([row, { ...row, AstkExecQty: '3', AstkExecAmt: '75' }, { ...row }]).map((t) => t.id);
  assert.deepEqual(ids, ['db-ovrs-20260311-9-20260312-q1-p25', 'db-ovrs-20260311-9-20260312-q3-p25', 'db-ovrs-20260311-9-20260312-q1-p25-2']);
});

test('DB 해외 배당: 세금도 세후 금액처럼 센트 단위로 반올림(부동소수 합 0.1 + 0.2)', () => {
  const ovrs = [
    { TrdDt: '20260401', SmryNm: '배당금입금(외화)', SymCode: 'T', CrcyCode: 'USD', FcurrTrdAmt: '10.0000' },
    { TrdDt: '20260401', SmryNm: '배당세출금(외화)', SymCode: 'T', CrcyCode: 'USD', FcurrTrdAmt: '0.1000' },
    { TrdDt: '20260401', SmryNm: '배당세출금(외화)', SymCode: 'T', CrcyCode: 'USD', FcurrTrdAmt: '0.2000' },
  ];
  assert.deepEqual(classifyDbOverseasDividends(ovrs).map((d) => [d.amount, d.tax]), [[9.7, 0.3]]);
});

test('LS 배당 후보: 키움·DB와 같은 모양 { accountId, candidates }', async () => {
  // 2015년부터 1년씩 나눠 부른다 — 첫 구간에만 배당 한 줄
  handlers['/stock/accno#CDPCQ04700'] = (_c, nth) => ({ body: { ...LS_EX.CDPCQ04700, CDPCQ04700OutBlock3: nth > 1 ? [] : [ledgerRow({ TrdDt: '20150310', SmryNm: '배당금입금', IsuNo: 'A123456', IsuNm: '가짜리츠', TrdAmt: 1000, MnyDvdAmt: 1000, AdjstAmt: 1000 })] } });
  const r = await fetchLsDividendCandidates(() => false);
  assert.equal(r.accountId, '12345678901');
  assert.ok(!('accountNo' in r));
  assert.equal(r.candidates.length, 1);
});
