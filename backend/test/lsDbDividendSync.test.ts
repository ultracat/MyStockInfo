import { DATA_DIR, resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setCredentialFields } from '../src/credentials';
import { syncLsDividends } from '../src/dividendSync/ls';
import { syncDbDividends } from '../src/dividendSync/db';
import { listDividends } from '../src/db/dividends';

// LS·DB 배당 동기화(앱의 로컬 저장소에 쓰는 쪽) — 브로커 쪽 응답 해석·HTTP 흐름은 brokers/test/lsDbClient.test.ts.
// 가짜 서버 응답은 최소한이고 계좌번호는 가짜 값이다.
const LS_ACCOUNT = '12345678901';

interface Call { host: string; path: string; headers: Record<string, string>; body: any; form: URLSearchParams | null }
type Reply = { status?: number; body: unknown; headers?: Record<string, string> };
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
  return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...r.headers } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));

const token = () => ({ body: { access_token: `tok-${++tokenSeq}`, token_type: 'Bearer', expires_in: 86400, scope: 'oob' } });
/** 요청 기간(YYYYMMDD) 안의 줄만 — 동기화가 1년씩 나눠 부른다. */
const inRange = (rows: Array<Record<string, any>>, from: string, to: string, key = 'TrdDt') => rows.filter((r) => r[key] >= from && r[key] <= to);
const ledgerRow = (o: Record<string, unknown>) => ({ TrdDt: '20260310', TrdNo: 1, SmryNm: '', IsuNo: '', IsuNm: '', TrdQty: 0, TrdUprc: 0, TrdAmt: 0, CmsnAmt: 0, TaxSumAmt: 0, MnyDvdAmt: 0, CrcyCode: 'KRW', ...o });

let keySeq = 0;
beforeEach(async () => {
  resetDataDir();
  calls = [];
  keySeq++;
  await setCredentialFields('ls', { appKey: `ls-key-${keySeq}`, appSecret: 'ls-secret' });
  await setCredentialFields('db', { appKey: `db-key-${keySeq}`, appSecret: 'db-secret', accountNumber: '123-45-678901' });
  handlers = {
    '/oauth2/token': token,
    '/stock/accno#CSPAQ12200': () => ({ body: { CSPAQ12200OutBlock1: { RecCnt: 1, AcntNo: LS_ACCOUNT }, CSPAQ12200OutBlock2: { RecCnt: 1, Dps: 307 }, rsp_cd: '00000' } }),
    '/stock/accno#CDPCQ04700': () => ({ body: { CDPCQ04700OutBlock3: [], rsp_cd: '00200', rsp_msg: '조회내역이 없습니다.' } }),
    '/api/v1/trading/kr-stock/inquiry/trading-history': () => ({ body: { rsp_cd: '00000', Out: { AcntNm: '홍길동' }, Out1: [] } }),
    '/api/v1/trading/overseas-stock/inquiry/trading-history': () => ({ body: { rsp_cd: '00000', Out: [] } }),
    '/api/v1/trading/overseas-stock/inquiry/trade-history': () => ({ body: { rsp_cd: '00000', Out: [] } }),
  };
});
const at = (p: string, tr?: string) => calls.filter((c) => c.path === p && (!tr || c.headers.tr_cd === tr));

test('LS: 배당 동기화 — 입출금 중 배당 줄(원화)만, 세후 = 정산금액, 달러 기록은 건드리지 않는다', async () => {
  const rows = [
    ledgerRow({ SmryNm: '배당금입금', IsuNo: 'KR7005930003', IsuNm: '가짜전자', MnyDvdAmt: 1000, TrdAmt: 1000, TaxSumAmt: 154, AdjstAmt: 846 }),
    ledgerRow({ SmryNm: '이체입금', TrdAmt: 500000 }),
  ];
  handlers['/stock/accno#CDPCQ04700'] = (c) => {
    const i = c.body.CDPCQ04700InBlock1;
    return { body: { CDPCQ04700OutBlock3: inRange(rows, i.QrySrtDt, i.QryEndDt), rsp_cd: '00000' } };
  };
  const r = await syncLsDividends();
  assert.equal(r.total, 1);
  const recs = listDividends().filter((d) => d.broker === 'ls');
  assert.deepEqual(recs.map((d) => [d.symbol, d.amount, d.tax, d.currency, d.accountId]), [['005930', 846, 154, 'KRW', LS_ACCOUNT]]);
  assert.equal(at('/stock/accno', 'CDPCQ04700')[0].body.CDPCQ04700InBlock1.QryTp, '1');
});

test('DB: 해외 배당은 입금(세전)·세출금(원천세) 두 줄을 같은 날·종목끼리 짝지어 세후로, 국내·해외 모두 동기화', async () => {
  const ovrs = [
    { TrdDt: '20260401', SmryNm: '배당금입금(외화)', SymCode: 'T', AstkIsuNo: 'T.US', CrcyCode: 'USD', FcurrTrdAmt: '10.0000' },
    { TrdDt: '20260401', SmryNm: '배당세출금(외화)', SymCode: 'T', AstkIsuNo: 'T.US', CrcyCode: 'USD', FcurrTrdAmt: '1.5000' },
    { TrdDt: '20260402', SmryNm: '외화입금', CrcyCode: 'USD', FcurrTrdAmt: '100.0000' },
  ];
  handlers['/api/v1/trading/overseas-stock/inquiry/trade-history'] = (c) => ({ body: { rsp_cd: '00000', Out: inRange(ovrs, c.body.In.QrySrtDt, c.body.In.QryEndDt) } });
  const kr = [ledgerRow({ SmryNm: '배당금입금', IsuNo: 'A005930', IsuNm: '가짜전자', TrdAmt: 2000, AdjstAmt: 2000, MnyDvdAmt: 2000 })];
  handlers['/api/v1/trading/kr-stock/inquiry/trading-history'] = (c) => ({ body: { rsp_cd: '00000', Out1: inRange(kr, c.body.In.QrySrtDt, c.body.In.QryEndDt) } });
  const r = await syncDbDividends();
  assert.equal(r.total, 2);
  const recs = listDividends().filter((d) => d.broker === 'db').map((d) => [d.symbol, d.currency, d.amount, d.accountId]).sort();
  assert.deepEqual(recs, [['005930', 'KRW', 2000, '123-45-678901'], ['T', 'USD', 8.5, '123-45-678901']]);
});

// 조회 시작일(SYNC_SINCE = 2015-01-01)보다 이른 기록은 API가 보지 않은 기간이라 교체로 지우지 않는다 — 그 뒤 기록은 API 내용으로 바뀐다.
const seedOld = (broker: 'ls' | 'db') =>
  fs.writeFileSync(
    path.join(DATA_DIR, 'dividends.json'),
    JSON.stringify([
      { id: 'ancient', broker, accountId: null, symbol: '000660', name: '오래된기록', currency: 'KRW', amount: 1, tax: 0, paidDate: '2014-12-31', memo: null },
      { id: 'stale', broker, accountId: null, symbol: '000660', name: '교체될기록', currency: 'KRW', amount: 1, tax: 0, paidDate: '2020-01-01', memo: null },
    ])
  );

test('LS: 조회 시작일(2015-01-01)보다 이른 기록은 지우지 않는다', async () => {
  seedOld('ls');
  // API가 0건이면 아예 지우지 않으므로(replaceSyncedDividends) 한 건은 돌려준다
  const rows = [ledgerRow({ SmryNm: '배당금입금', IsuNo: 'KR7005930003', IsuNm: '가짜전자', MnyDvdAmt: 1000, TrdAmt: 1000, TaxSumAmt: 154, AdjstAmt: 846 })];
  handlers['/stock/accno#CDPCQ04700'] = (c) => {
    const i = c.body.CDPCQ04700InBlock1;
    return { body: { CDPCQ04700OutBlock3: inRange(rows, i.QrySrtDt, i.QryEndDt), rsp_cd: '00000' } };
  };
  const r = await syncLsDividends();
  assert.deepEqual([r.added, r.removed], [1, 1]);
  const ls = listDividends().filter((d) => d.broker === 'ls');
  assert.ok(ls.some((d) => d.id === 'ancient'), '2015년 이전 기록은 남는다');
  assert.ok(!ls.some((d) => d.id === 'stale'), '조회 범위 안의 기록은 API 내용으로 바뀐다');
});

test('DB: 조회 시작일(2015-01-01)보다 이른 기록은 지우지 않는다', async () => {
  seedOld('db');
  const kr = [ledgerRow({ SmryNm: '배당금입금', IsuNo: 'A005930', IsuNm: '가짜전자', TrdAmt: 2000, AdjstAmt: 2000, MnyDvdAmt: 2000 })];
  handlers['/api/v1/trading/kr-stock/inquiry/trading-history'] = (c) => ({ body: { rsp_cd: '00000', Out1: inRange(kr, c.body.In.QrySrtDt, c.body.In.QryEndDt) } });
  const r = await syncDbDividends();
  assert.deepEqual([r.added, r.removed], [1, 1]);
  const db = listDividends().filter((d) => d.broker === 'db');
  assert.ok(db.some((d) => d.id === 'ancient'), '2015년 이전 기록은 남는다');
  assert.ok(!db.some((d) => d.id === 'stale'), '조회 범위 안의 기록은 API 내용으로 바뀐다');
});
