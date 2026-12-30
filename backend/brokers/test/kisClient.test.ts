import { readStoredCache, readStoredSecret, resetStores, setTestCredentials, useMemoryBrokers, writeStoredSecret } from './helpers';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fetchKisBusinessDays, fetchKisDividendSchedule, fetchKisOverseasDividendRights, fetchKisOverseasIceRights, fetchKisPeriodRights } from '../src';
import { KisApiError } from '../src/kis/kisClient';
import { kisAdapter, kisPreviousClose } from '../src/kis/kisAdapter';

useMemoryBrokers();

// 한국투자증권 클라이언트의 HTTP 흐름을 가짜 서버(fetch 대체)로 확인한다 — 실키 없이 도는 테스트.
// 요청 모양(TR ID·헤더·쿼리)은 koreainvestment/open-trading-api 공식 예제 기준, 응답은 그 필드명으로 지은 가짜 값.
// 실서버 대상 점검은 `npm run check:kis`.
// ⚠ KIS 토큰은 1분에 1회만 발급되고 잦은 재발급 자제를 안내한다 — 그래서 "파일에 저장한 토큰을 재사용하는지"가 가장 중요한 확인 항목이다.

interface Call {
  path: string;
  headers: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown> | null;
}
type Reply = { status?: number; body: unknown; headers?: Record<string, string> };
type Handler = (call: Call, nth: number) => Reply;

let calls: Call[] = [];
let handlers: Record<string, Handler> = {};
let tokenSeq = 0;

const ok = (extra: Record<string, unknown>) => ({ rt_cd: '0', msg_cd: 'KIOK0000', msg1: '정상처리 되었습니다.', ...extra });

const BALANCE = '/uapi/domestic-stock/v1/trading/inquire-balance';
const OVERSEAS_BALANCE = '/uapi/overseas-stock/v1/trading/inquire-present-balance';
const DAILY_CCLD = '/uapi/domestic-stock/v1/trading/inquire-daily-ccld';
const OVERSEAS_CCNL = '/uapi/overseas-stock/v1/trading/inquire-ccnl';
const PERIOD_RIGHTS = '/uapi/domestic-stock/v1/trading/period-rights';

const defaultHandlers = (): Record<string, Handler> => ({
  '/oauth2/tokenP': () => ({ body: { access_token: `kis-tok-${++tokenSeq}`, token_type: 'Bearer', expires_in: 86400 } }),
  [BALANCE]: () => ({
    body: ok({
      output1: [
        { pdno: '005930', prdt_name: '가짜전자', hldg_qty: '10', ord_psbl_qty: '10', pchs_avg_pric: '50000', pchs_amt: '500000', prpr: '60000', evlu_amt: '600000', evlu_pfls_amt: '100000', evlu_pfls_rt: '20.00' },
      ],
      output2: [{ pchs_amt_smtl_amt: '500000', evlu_amt_smtl_amt: '600000', evlu_pfls_smtl_amt: '100000', scts_evlu_amt: '600000', dnca_tot_amt: '12345', tot_evlu_amt: '612345' }],
    }),
  }),
  [OVERSEAS_BALANCE]: () => ({
    body: ok({
      output1: [{ pdno: 'AAPL', prdt_name: '가짜애플', cblc_qty13: '2', avg_unpr3: '150', ovrs_now_pric1: '180', frcr_pchs_amt: '300', frcr_evlu_amt2: '360', evlu_pfls_amt2: '60', evlu_pfls_rt1: '20', buy_crcy_cd: 'USD' }],
      output2: [{ crcy_cd: 'USD', frcr_dncl_amt_2: '42.5' }],
    }),
  }),
  [DAILY_CCLD]: () => ({ body: ok({ output1: [] }) }),
  [OVERSEAS_CCNL]: () => ({ body: ok({ output: [] }) }),
});

const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = new URL(String(url));
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : null;
  const call: Call = { path: u.pathname, headers, query: u.searchParams, body };
  calls.push(call);
  const h = handlers[u.pathname];
  if (!h) return new Response(JSON.stringify({ rt_cd: '1', msg1: `no handler ${u.pathname}` }), { status: 404 });
  const nth = calls.filter((c) => c.path === u.pathname).length;
  const r = h(call, nth);
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...r.headers } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

let keySeq = 0;
beforeEach(async () => {
  resetStores();
  calls = [];
  handlers = defaultHandlers();
  setTestCredentials('kis', { appKey: `kis-app-${++keySeq}`, appSecret: 'kis-secret', accountNumber: '12345678', accountProductCode: '01' });
});
const pathCalls = (p: string) => calls.filter((c) => c.path === p);

test('KIS 토큰: 파일(kis-token.json)에 저장된 유효 토큰이 있으면 발급하지 않는다(발급 제한 보호)', async () => {
  // 프로세스 재시작 직후 상황 — 메모리 캐시는 비었고 파일만 있다. 다른 테스트가 메모리에 토큰을 남겼을 수 있어
  // 파일 토큰을 그보다 늦게 만료되게 써서, 어느 쪽이든 "새 발급 0회"를 확인한다.
  writeStoredSecret('kis-token.json', { accessToken: 'from-file', expiresAt: Date.now() + 3600_000 });
  await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.equal(pathCalls('/oauth2/tokenP').length, 0, '토큰을 새로 받지 않는다');
  assert.match(pathCalls(BALANCE)[0].headers.authorization, /^Bearer /);
});

test('KIS 토큰: 만료됐으면 한 번 발급해 파일에 저장, 동시에 들어온 호출들도 발급은 한 번만 한다', async () => {
  writeStoredSecret('kis-token.json', { accessToken: 'expired', expiresAt: Date.now() - 1000 });
  // 테스트마다 앱키가 달라 이전 테스트의 메모리 토큰은 키 해시로 걸러진다(tokenManager.ts) — 예전엔 그걸 401로 억지로 무효화했다.
  await Promise.all([
    kisAdapter.getPortfolio('12345678-01', { forceRefresh: true }),
    kisAdapter.getPortfolio('12345678-01', { forceRefresh: true }),
  ]);
  const tokenCalls = pathCalls('/oauth2/tokenP');
  assert.equal(tokenCalls.length, 1, '동시 호출도 발급은 한 번');
  assert.deepEqual(
    { grant: tokenCalls[0].body?.grant_type, key: tokenCalls[0].body?.appkey, secret: tokenCalls[0].body?.appsecret },
    { grant: 'client_credentials', key: `kis-app-${keySeq}`, secret: 'kis-secret' }
  );
  const stored = readStoredSecret<{ accessToken: string; expiresAt: number }>('kis-token.json')!;
  assert.equal(stored.accessToken, `kis-tok-${tokenSeq}`);
  assert.ok(stored.expiresAt > Date.now() + 23 * 3600_000);
});

test('KIS 조회 헤더: appkey·appsecret·tr_id·custtype=P·Bearer, 잔고 TR(TTTC8434R) 필수 쿼리', async () => {
  await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  const c = pathCalls(BALANCE)[0];
  assert.equal(c.headers.appkey, `kis-app-${keySeq}`);
  assert.equal(c.headers.appsecret, 'kis-secret');
  assert.equal(c.headers.tr_id, 'TTTC8434R');
  assert.equal(c.headers.custtype, 'P');
  assert.equal(c.query.get('CANO'), '12345678');
  assert.equal(c.query.get('ACNT_PRDT_CD'), '01');
  assert.equal(c.query.get('INQR_DVSN'), '01');
  assert.equal(pathCalls(OVERSEAS_BALANCE)[0].headers.tr_id, 'CTRP6504R');
});

test('KIS 잔고 매핑: 퍼센트 수익률을 소수로, 예수금 dnca_tot_amt, 미국 보유·달러 예수금', async () => {
  const p = await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.equal(p.cashBalanceKrw, 12345);
  assert.equal(p.cashBalanceUsd, 42.5);
  assert.equal(p.totalPurchaseAmountKrw, 500000);
  assert.equal(p.profitLossRate, 0.2);
  assert.deepEqual(
    p.positions.map((x) => [x.symbol, x.currency, x.profitLossRate]),
    [['005930', 'KRW', 0.2], ['AAPL', 'USD', 0.2]]
  );
  assert.equal(p.totalMarketValueUsd, 360);
});

test('KIS 국내 잔고: 보유수량 0 줄(당일 전량 매도)은 보유 종목에서 빼고 합계·예수금은 그대로', async () => {
  const base = defaultHandlers()[BALANCE]({} as never, 1).body as { output1: Record<string, string>[] };
  const sold = { ...base.output1[0], pdno: '000001', prdt_name: '가짜전량매도', hldg_qty: '0', pchs_avg_pric: '0', pchs_amt: '0', evlu_amt: '0', evlu_pfls_amt: '0', evlu_pfls_rt: '0.00' };
  handlers[BALANCE] = () => ({ body: { ...base, output1: [sold, base.output1[0]] } });
  const p = await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.deepEqual(p.positions.map((x) => x.symbol), ['005930', 'AAPL']);
  assert.equal(p.totalPurchaseAmountKrw, 500000);
  assert.equal(p.totalMarketValueKrw, 600000);
  assert.equal(p.totalProfitLossKrw, 100000);
  assert.equal(p.cashBalanceKrw, 12345);
  // 수량 값이 없으면 뺄 근거가 없다 — 줄을 남긴다
  handlers[BALANCE] = () => ({ body: { ...base, output1: [{ ...sold, hldg_qty: '' }, base.output1[0]] } });
  assert.deepEqual((await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true })).positions.map((x) => x.symbol), ['000001', '005930', 'AAPL']);
});

test('KIS 해외 잔고가 실패해도 국내 보유는 보여준다', async () => {
  handlers[OVERSEAS_BALANCE] = () => ({ body: { rt_cd: '1', msg_cd: 'OPSQ0001', msg1: '해외 오류' } });
  const p = await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.equal(p.positions.length, 1);
  assert.equal(p.cashBalanceUsd, null);
  assert.equal(p.totalMarketValueUsd, null);
  assert.deepEqual(p.failedMarkets, ['US'], '부분 결과 표시 — 저장하는 쪽이 미국 행을 지우지 않게');
});

test('KIS 업무 오류(rt_cd≠0)는 msg_cd를 담은 KisApiError — 라우트가 502로 바꾸는 모양', async () => {
  handlers[BALANCE] = () => ({ body: { rt_cd: '1', msg_cd: 'OPSQ0002', msg1: '계좌번호를 확인하세요' } });
  await assert.rejects(kisAdapter.getPortfolio('12345678-01', { forceRefresh: true }), (err: unknown) => {
    assert.ok(err instanceof KisApiError);
    assert.match(err.message, /OPSQ0002/);
    assert.equal(typeof err.status, 'number');
    assert.match(err.body, /계좌번호/);
    return true;
  });
});

test('KIS 초당 건수 초과(EGW00201)는 쉬었다가 같은 호출을 재시도한다(HTTP 500으로 와도)', async () => {
  handlers[BALANCE] = (call, nth) =>
    nth === 1 ? { status: 500, body: { rt_cd: '1', msg_cd: 'EGW00201', msg1: '초당 거래건수를 초과하였습니다.' } } : defaultHandlers()[BALANCE](call, nth);
  const p = await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.equal(p.positions.length, 2);
  assert.equal(pathCalls(BALANCE).length, 2);
});

test('KIS 매매내역: 3개월 이전/이내 TR 분할, tr_cont=M이면 ctx_area 키로 다음 페이지, 체결수량 0·국내/해외 합치기', async () => {
  const day = (offsetDays: number) => new Date(Date.now() - offsetDays * 864e5).toISOString().slice(0, 10);
  handlers[DAILY_CCLD] = (call, nth) => {
    const tr = call.headers.tr_id;
    if (tr === 'TTTC0081R' && !call.query.get('CTX_AREA_FK100')) {
      return {
        body: ok({ output1: [{ ord_dt: '20260105', odno: '0001', pdno: '005930', prdt_name: '가짜전자', sll_buy_dvsn_cd: '02', tot_ccld_qty: '3', avg_prvs: '100', tot_ccld_amt: '300' }], ctx_area_fk100: 'FK1', ctx_area_nk100: 'NK1' }),
        headers: { tr_cont: 'M' },
      };
    }
    if (tr === 'TTTC0081R') {
      return { body: ok({ output1: [{ ord_dt: '20260106', odno: '0002', pdno: '005930', prdt_name: '가짜전자', sll_buy_dvsn_cd: '01', tot_ccld_qty: '0', avg_prvs: '0', tot_ccld_amt: '0' }] }), headers: { tr_cont: 'D' } };
    }
    return { body: ok({ output1: [{ ord_dt: '20250105', odno: '0009', pdno: '000660', prdt_name: '가짜하이', sll_buy_dvsn_cd: '01', tot_ccld_qty: '1', avg_prvs: '10', tot_ccld_amt: '10' }] }) };
  };
  handlers[OVERSEAS_CCNL] = () => ({
    body: ok({ output: [{ ord_dt: '20260107', odno: '7', pdno: 'AAPL', prdt_name: '가짜애플', sll_buy_dvsn_cd: '02', ft_ccld_qty: '1', ft_ccld_unpr3: '200', ft_ccld_amt3: '200', tr_crcy_cd: 'USD' }] }),
  });
  const t = await kisAdapter.getTradeHistory!('12345678-01', { from: day(200), to: day(0) }, { forceRefresh: true });

  const trs = pathCalls(DAILY_CCLD).map((c) => c.headers.tr_id);
  assert.ok(trs.includes('CTSC9215R') && trs.includes('TTTC0081R'), '3개월 이전·이내 TR을 나눠 부른다');
  const second = pathCalls(DAILY_CCLD).find((c) => c.query.get('CTX_AREA_FK100') === 'FK1');
  assert.ok(second, '다음 페이지는 직전 ctx_area 키로');
  assert.equal(second!.headers.tr_cont, 'N');
  assert.equal(pathCalls(OVERSEAS_CCNL)[0].headers.tr_id, 'TTTS3035R');
  assert.deepEqual(
    t.map((x) => [x.id, x.side, x.currency]).sort(),
    [['20260105-0001', 'BUY', 'KRW'], ['20250105-0009', 'SELL', 'KRW'], ['ovrs-20260107-7', 'BUY', 'USD']].sort(),
    '체결수량 0은 뺀다, 국내는 주문일자-주문번호(주문번호가 영업일마다 새로 매겨짐), 해외는 접두어 id'
  );
});

test('KIS 매매내역: 해외만 실패하면 국내를 돌려주고 onFailedMarkets로 알린다, 다 받으면 부르지 않는다', async () => {
  const day = (offsetDays: number) => new Date(Date.now() - offsetDays * 864e5).toISOString().slice(0, 10);
  handlers[DAILY_CCLD] = () => ({
    body: ok({ output1: [{ ord_dt: '20260105', odno: '0001', pdno: '005930', prdt_name: '가짜전자', sll_buy_dvsn_cd: '02', tot_ccld_qty: '3', avg_prvs: '100', tot_ccld_amt: '300' }] }),
  });
  handlers[OVERSEAS_CCNL] = () => ({ body: { rt_cd: '1', msg_cd: 'TEST0001', msg1: '일시 오류' } });
  const range = { from: day(20), to: day(0) };
  const failed: string[][] = [];
  const onFailedMarkets = (m: string[]) => void failed.push(m);
  const partial = await kisAdapter.getTradeHistory!('12345678-01', range, { forceRefresh: true, onFailedMarkets });
  assert.deepEqual(partial.map((t) => t.symbol), ['005930']);
  assert.deepEqual(failed, [['US']]);
  // 옵션 없이도 예전처럼 국내만 돌려준다.
  assert.equal((await kisAdapter.getTradeHistory!('12345678-01', range, { forceRefresh: true })).length, 1);

  handlers[OVERSEAS_CCNL] = () => ({ body: ok({ output: [] }) });
  await kisAdapter.getTradeHistory!('12345678-01', range, { forceRefresh: true, onFailedMarkets });
  assert.equal(failed.length, 1);
});

test('KIS 권리현황(배당 원천): 연속조회 끝까지, CTRGA011R', async () => {
  handlers[PERIOD_RIGHTS] = (call, nth) =>
    nth === 1
      ? { body: ok({ output: [{ pdno: '005930', last_alct_amt: '1000' }], ctx_area_fk100: 'A', ctx_area_nk100: 'B' }), headers: { tr_cont: 'F' } }
      : { body: ok({ output: [{ pdno: '000660', last_alct_amt: '500' }] }) };
  const rows = await fetchKisPeriodRights();
  assert.equal(rows.length, 2);
  assert.equal(pathCalls(PERIOD_RIGHTS)[0].headers.tr_id, 'CTRGA011R');
  assert.equal(pathCalls(PERIOD_RIGHTS)[1].query.get('CTX_AREA_NK100'), 'B');
});

const OVERSEAS_RIGHTS = '/uapi/overseas-price/v1/quotations/period-rights';
const OVERSEAS_ICE = '/uapi/overseas-price/v1/quotations/rights-by-ice';

test('KIS 해외 권리종합(ICE): HHDFS78330900, 국가 US + 종목 + 기간', async () => {
  handlers[OVERSEAS_ICE] = () => ({ body: ok({ output1: [{ ca_title: '현금배당', record_dt: '20261130', pay_dt: '20261215', div_lock_dt: '20261130', anno_dt: '20261110' }] }) });
  const rows = await fetchKisOverseasIceRights('O', '2026-07-19', '2027-03-16');
  assert.equal(rows.length, 1);
  const q = pathCalls(OVERSEAS_ICE)[0];
  assert.equal(q.headers.tr_id, 'HHDFS78330900');
  assert.deepEqual([q.query.get('NCOD'), q.query.get('SYMB'), q.query.get('ST_YMD'), q.query.get('ED_YMD')], ['US', 'O', '20260719', '20270316']);
});

test('KIS 해외 기간별권리: 상품유형코드를 512→513→529로 찾아 저장하고, 다음엔 그 코드로 한 번만 부른다', async () => {
  // 실측: PDNO만 주거나 거래소 코드가 틀리면 rt_cd 0 + KIER2520 "조회된 자료가 없습니다"(빈 output).
  handlers[OVERSEAS_RIGHTS] = (call) =>
    call.query.get('PRDT_TYPE_CD') === '529'
      ? { body: ok({ output: [{ pdno: 'NVDY', rght_type_cd: '03', acpl_bass_dt: '20261112', alct_frcr_unpr: '0.05370', crcy_cd: 'USD', dfnt_yn: 'Y' }] }) }
      : { body: { rt_cd: '0', msg_cd: 'KIER2520', msg1: '조회된 자료가 없습니다', output: [] } };
  const rows = await fetchKisOverseasDividendRights('NVDY', '2025-10-12', '2027-03-16');
  assert.equal(rows.length, 1);
  assert.deepEqual(pathCalls(OVERSEAS_RIGHTS).map((c) => c.query.get('PRDT_TYPE_CD')), ['512', '513', '529']);
  const first = pathCalls(OVERSEAS_RIGHTS)[0];
  assert.equal(first.headers.tr_id, 'CTRGT011R');
  assert.deepEqual([first.query.get('PDNO'), first.query.get('INQR_DVSN_CD'), first.query.get('INQR_STRT_DT')], ['NVDY', '02', '20251012']);
  assert.equal(readStoredCache<Record<string, { code: string }>>('kis-overseas-product-types.json')!.NVDY.code, '529');

  calls = [];
  await fetchKisOverseasDividendRights('NVDY', '2025-10-12', '2027-03-16');
  assert.deepEqual(pathCalls(OVERSEAS_RIGHTS).map((c) => c.query.get('PRDT_TYPE_CD')), ['529']);
});

test('KIS 해외 기간별권리: 어느 코드로도 없으면 저장해 두고 한동안 다시 찾지 않는다', async () => {
  handlers[OVERSEAS_RIGHTS] = () => ({ body: { rt_cd: '0', msg_cd: 'KIER2520', msg1: '조회된 자료가 없습니다', output: [] } });
  assert.deepEqual(await fetchKisOverseasDividendRights('TSLA', '2025-10-12', '2027-03-16'), []);
  assert.equal(pathCalls(OVERSEAS_RIGHTS).length, 3);
  calls = [];
  assert.deepEqual(await fetchKisOverseasDividendRights('TSLA', '2025-10-12', '2027-03-16'), []);
  assert.equal(pathCalls(OVERSEAS_RIGHTS).length, 0);
});

test('KIS 해외 기간별권리: 저장된 코드로도 다른 코드로도 0건이면 저장된 코드를 지우지 않고, 다음 호출도 다시 조회한다', async () => {
  // 그 기간에 배당이 없었을 뿐인 종목 — "못 찾음"으로 덮어쓰면 7일 동안 어떤 기간을 물어도 빈 배열이 된다.
  handlers[OVERSEAS_RIGHTS] = (call) =>
    call.query.get('PRDT_TYPE_CD') === '513'
      ? { body: ok({ output: [{ pdno: 'KEEP', rght_type_cd: '03', acpl_bass_dt: '20261112', alct_frcr_unpr: '0.1', crcy_cd: 'USD', dfnt_yn: 'Y' }] }) }
      : { body: { rt_cd: '0', msg_cd: 'KIER2520', msg1: '조회된 자료가 없습니다', output: [] } };
  assert.equal((await fetchKisOverseasDividendRights('KEEP', '2026-01-01', '2026-12-31')).length, 1);
  assert.equal(readStoredCache<Record<string, { code: string | null }>>('kis-overseas-product-types.json')!.KEEP.code, '513');

  handlers[OVERSEAS_RIGHTS] = () => ({ body: { rt_cd: '0', msg_cd: 'KIER2520', msg1: '조회된 자료가 없습니다', output: [] } });
  calls = [];
  assert.deepEqual(await fetchKisOverseasDividendRights('KEEP', '2020-01-01', '2020-03-31'), []);
  assert.equal(readStoredCache<Record<string, { code: string | null }>>('kis-overseas-product-types.json')!.KEEP.code, '513');

  calls = [];
  assert.deepEqual(await fetchKisOverseasDividendRights('KEEP', '2020-01-01', '2020-03-31'), []);
  assert.equal(pathCalls(OVERSEAS_RIGHTS)[0]?.query.get('PRDT_TYPE_CD'), '513', '다음 호출도 저장된 코드로 다시 조회한다');
});

test('KIS 토큰 응답에 access_token이 없으면 KisApiError로 멈추고 저장하지 않는다', async () => {
  handlers['/oauth2/tokenP'] = () => ({ body: { error_description: '잠시 후 다시 시도하세요', error_code: 'EGW00133' } });
  await assert.rejects(kisAdapter.getPortfolio('12345678-01', { forceRefresh: true }), (err: unknown) => err instanceof KisApiError && /access_token/.test(err.message));
  assert.equal(readStoredSecret('kis-token.json'), null);
});


test('KIS 토큰 만료가 HTTP 200 + msg_cd EGW00123으로 오면(공식 예제 legacy/rest) 한 번만 다시 받아 재시도한다', async () => {
  handlers[BALANCE] = (_call, nth) =>
    nth === 1 ? { body: { rt_cd: '1', msg_cd: 'EGW00123', msg1: '기간이 만료된 token 입니다.' } } : defaultHandlers()[BALANCE](_call, nth);
  await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  const tokens = calls.filter((c) => c.path === '/oauth2/tokenP').length;
  assert.equal(tokens, 2, '처음 + 만료 뒤 재발급');
  assert.equal(calls.filter((c) => c.path === BALANCE).length, 2);
});

test('KIS 국내 잔고는 연속조회(tr_cont M/F)로 끝까지 받는다 — 첫 페이지만 받으면 빠진 종목이 매도된 것으로 보인다', async () => {
  const summary = [{ pchs_amt_smtl_amt: '0', evlu_amt_smtl_amt: '0', evlu_pfls_smtl_amt: '0', scts_evlu_amt: '0', dnca_tot_amt: '0', tot_evlu_amt: '0' }];
  const row = (pdno: string) => ({ pdno, prdt_name: '가짜', hldg_qty: '1', ord_psbl_qty: '1', pchs_avg_pric: '1', pchs_amt: '1', prpr: '1', evlu_amt: '1', evlu_pfls_amt: '0', evlu_pfls_rt: '0' });
  handlers[BALANCE] = (_call, nth) =>
    nth === 1
      ? { body: ok({ output1: [row('000001')], output2: summary, ctx_area_fk100: 'FK1', ctx_area_nk100: 'NK1' }), headers: { tr_cont: 'M' } }
      : { body: ok({ output1: [row('000002')], output2: summary, ctx_area_fk100: 'FK2', ctx_area_nk100: 'NK2' }), headers: { tr_cont: 'D' } };
  const p = await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.deepEqual(p.positions.filter((x) => x.market === 'KR').map((x) => x.symbol).sort(), ['000001', '000002']);
  const balanceCalls = calls.filter((c) => c.path === BALANCE);
  assert.equal(balanceCalls.length, 2);
  assert.equal(balanceCalls[1].headers['tr_cont'], 'N');
  assert.equal(balanceCalls[1].query.get('CTX_AREA_NK100'), 'NK1');
});

test('KIS 국내 잔고 연속조회 키가 반복되면 잘린 목록 대신 던진다', async () => {
  const summary = [{ pchs_amt_smtl_amt: '0', evlu_amt_smtl_amt: '0', evlu_pfls_smtl_amt: '0', scts_evlu_amt: '0', dnca_tot_amt: '0', tot_evlu_amt: '0' }];
  handlers[BALANCE] = () => ({ body: ok({ output1: [], output2: summary, ctx_area_fk100: 'FK', ctx_area_nk100: 'SAME' }), headers: { tr_cont: 'M' } });
  await assert.rejects(kisAdapter.getPortfolio('12345678-01', { forceRefresh: true }), /끝까지 받지 못했습니다/);
});

test('KIS 휴장일·배당일정·해외 권리: 연속조회가 끝나지 않으면(키 반복) 잘린 결과 대신 던진다', async () => {
  handlers['/uapi/domestic-stock/v1/quotations/chk-holiday'] = () => ({
    body: ok({ output: [{ bass_dt: '20260105', bzdy_yn: 'Y' }], ctx_area_fk: 'F', ctx_area_nk: 'SAME' }),
    headers: { tr_cont: 'M' },
  });
  await assert.rejects(fetchKisBusinessDays('2026-01-05', '2026-12-31'), /끝까지 받지 못했습니다/);
  assert.equal(readStoredCache('kis-holidays.json'), null, '덜 받은 휴장일을 오늘 것으로 저장하지 않는다');

  handlers['/uapi/domestic-stock/v1/ksdinfo/dividend'] = (_c, nth) => ({ body: ok({ output1: [] }), headers: { tr_cont: nth > 300 ? 'D' : 'M' } });
  await assert.rejects(fetchKisDividendSchedule('2026-01-01', '2026-12-31'), /끝까지 받지 못했습니다/);

  handlers['/uapi/overseas-price/v1/quotations/period-rights'] = () => ({
    body: ok({ output: [{ pdno: 'AAA' }], ctx_area_fk50: 'F', ctx_area_nk50: 'SAME' }),
    headers: { tr_cont: 'M' },
  });
  await assert.rejects(fetchKisOverseasDividendRights('AAA', '2026-01-01', '2026-12-31'), /끝까지 받지 못했습니다/);
});

test('KIS 업무 오류 메시지(msg1)에 섞인 긴 숫자열(계좌번호 등)은 가려서 message에 담는다', async () => {
  handlers[BALANCE] = () => ({ body: { rt_cd: '1', msg_cd: 'OPSQ0002', msg1: '계좌 1234567890123 확인' } });
  await assert.rejects(kisAdapter.getPortfolio('12345678-01', { forceRefresh: true }), (err: unknown) => {
    assert.ok(err instanceof KisApiError);
    assert.doesNotMatch(err.message, /1234567890123/);
    return true;
  });
});

test('KIS 국내 잔고의 전일 종가: 현재가 − 전일대비증감, 등락율과 맞지 않거나 값이 없으면 null', async () => {
  // 오른 날·내린 날·변동 없음
  assert.equal(kisPreviousClose({ prpr: '60000', bfdy_cprs_icdc: '1200', fltt_rt: '2.04' }), 58800);
  assert.equal(kisPreviousClose({ prpr: '58800', bfdy_cprs_icdc: '-1200', fltt_rt: '-2.00' }), 60000);
  assert.equal(kisPreviousClose({ prpr: '60000', bfdy_cprs_icdc: '0', fltt_rt: '0.00' }), 60000);
  // 부호 표기가 예상과 다르면(증감은 절댓값인데 등락율만 음수) 추정하지 않는다
  assert.equal(kisPreviousClose({ prpr: '58800', bfdy_cprs_icdc: '1200', fltt_rt: '-2.00' }), null);
  // 값이 비었거나 숫자가 아님
  assert.equal(kisPreviousClose({ prpr: '60000', bfdy_cprs_icdc: '', fltt_rt: '0.00' }), null);
  assert.equal(kisPreviousClose({ prpr: '60000' }), null);
  assert.equal(kisPreviousClose({ prpr: '0', bfdy_cprs_icdc: '0', fltt_rt: '0' }), null);

  const p0 = await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.equal(p0.positions[0].previousClose, null, '응답에 전일대비 필드가 없으면 null');
  assert.equal(p0.positions[1].previousClose, undefined, '해외 잔고 응답에는 전일 종가가 없다');

  const base = defaultHandlers()[BALANCE]({} as never, 1).body as { output1: Record<string, string>[] };
  handlers[BALANCE] = () => ({ body: { ...base, output1: [{ ...base.output1[0], bfdy_cprs_icdc: '-600', fltt_rt: '-0.99' }] } });
  const p1 = await kisAdapter.getPortfolio('12345678-01', { forceRefresh: true });
  assert.equal(p1.positions[0].previousClose, 60600);
});
