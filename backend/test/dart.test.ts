import { DATA_DIR, readJson, resetDataDir } from './setup';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { classifyDisclosure } from '../src/dart/dartClassify';
import { checkDartFilings, dartFilingsStatus, dartPollingTime, dartStockCode } from '../src/dart/dartFilings';
import { clearDartKey, getDartKey, setDartKey } from '../src/dart/dartKey';
import { checkDisclosures, setNotifier } from '../src/alerts';
import { upsertWatchlistEntry } from '../src/db/watchlist';
import { updatePlanner } from '../src/db/planner';
import { createApp } from '../src/server';

// OpenDART 공시 — 가짜 list.json 서버(전역 fetch 바꿔 끼움). 키·회사·접수번호는 지어낸 것.
const KEY = 'f'.repeat(40);
const realFetch = globalThis.fetch;
type Raw = { rcept_no: string; stock_code: string; corp_name: string; report_nm: string; rcept_dt: string };
let days: Record<string, Raw[]> = {};
let status = '000';
let boom = false;
const calls: URL[] = [];

const filing = (day: string, seq: number, stock = '', report = '사업보고서'): Raw => ({
  rcept_no: `${day}${String(seq).padStart(6, '0')}`, stock_code: stock || ' ', corp_name: stock ? '가짜전자' : '비상장', report_nm: report, rcept_dt: day,
});

const got: string[] = [];
const logs: string[] = [];
const realWarn = console.warn;
let server: Server;
let base = '';

before(async () => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname !== 'opendart.fss.or.kr') return realFetch(input, init);
    calls.push(url);
    if (boom) throw new Error(`fetch failed: ${url}`);
    if (status !== '000') return Response.json({ status, message: 'x' });
    const list = days[url.searchParams.get('bgn_de')!] ?? [];
    if (!list.length) return Response.json({ status: '013', message: '조회된 데이타가 없습니다.' });
    const size = Number(url.searchParams.get('page_count'));
    const page = Number(url.searchParams.get('page_no'));
    return Response.json({ status, message: '정상', page_no: page, page_count: size, total_count: list.length, total_page: Math.ceil(list.length / size), list: list.slice((page - 1) * size, page * size) });
  }) as typeof fetch;
  console.warn = (...a: unknown[]) => void logs.push(a.join(' '));
  server = createApp({ apiToken: 't' }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/dart`;
});
after(() => {
  globalThis.fetch = realFetch;
  console.warn = realWarn;
  server.close();
});

beforeEach(async () => {
  resetDataDir();
  days = {};
  status = '000';
  boom = false;
  calls.length = got.length = logs.length = 0;
  setNotifier((title, body) => void got.push(`${title}|${body}`));
  await setDartKey(KEY);
  upsertWatchlistEntry({ symbol: '123450', name: '가짜전자', market: null, currency: 'KRW' });
});

const T = Date.parse('2026-11-17T01:00:00Z'); // 화 10시(KST)
const min = (n: number) => T + n * 60_000;

test('공시 제목 분류: 중요한 것만, 가운뎃점·공백·정정 표시와 상관없이', () => {
  const cases: Array<[string, string | null]> = [
    ['주요사항보고서(유상증자결정)', '유상증자·무상증자'],
    ['주요사항보고서(유무상증자결정)', '유상증자·무상증자'],
    ['[기재정정]현금ㆍ현물배당결정', '배당'],
    ['현금ㆍ현물배당을위한주주명부폐쇄(기준일)결정', '배당'],
    ['주요사항보고서(감자결정)', '감자'],
    ['주요사항보고서(회사합병결정)', '합병·분할'],
    ['주요사항보고서(회사분할결정)', '합병·분할'],
    ['주식분할결정', '주식 분할·병합'],
    ['주권매매거래정지 (상장폐지 사유 발생)', '상장폐지·관리종목'],
    ['주권매매거래정지', '거래정지'],
    ['관리종목지정', '상장폐지·관리종목'],
    ['주요사항보고서(자기주식취득신탁계약체결결정)', '자기주식'],
    ['주식소각결정', '자기주식'],
    ['최대주주변경', '최대주주 변경'],
    ['횡령ㆍ배임혐의발생', '횡령·배임'],
    ['단일판매ㆍ공급계약체결(자율공시)', '공급계약'],
    ['주요사항보고서(전환사채권발행결정)', '전환사채 등 발행'],
    // 중요하지 않거나 이미 알린 결정의 뒤처리
    ['분기보고서 (2026.09)', null],
    ['임원ㆍ주요주주특정증권등소유상황보고서', null],
    ['최대주주등소유주식변동신고서', null],
    ['자기주식취득결과보고서', null],
    ['유상증자또는주식관련사채등의발행결과(자율공시)', null],
    ['유상증자또는주식관련사채등의청약결과(자율공시)', null],
    ['유상증자신주발행가액결정', null],
    ['유상증자최종발행가액확정', null],
    ['[첨부정정]주요사항보고서(유상증자결정)', null],
    ['합병등종료보고서(합병)', null],
    ['', null],
  ];
  for (const [title, want] of cases) assert.equal(classifyDisclosure(title), want, title);
});

test('종목코드: 우선주는 보통주 코드로, 미국 종목은 제외. 확인 시간은 평일 7~20시', () => {
  assert.equal(dartStockCode('123455'), '123450');
  assert.equal(dartStockCode('12345K'), '123450');
  assert.equal(dartStockCode('123450'), '123450');
  assert.equal(dartStockCode('AAPL'), null);
  const kst = (s: string) => Date.parse(`${s}+09:00`);
  assert.equal(dartPollingTime(kst('2026-11-17T06:59:00')), false);
  assert.equal(dartPollingTime(kst('2026-11-17T07:00:00')), true);
  assert.equal(dartPollingTime(kst('2026-11-17T20:00:00')), false);
  assert.equal(dartPollingTime(kst('2026-11-21T10:00:00')), false); // 토
});

test('처음엔 기록만, 다음부터 새 중요 공시만 알린다. 이미 본 곳에서 멈추고 보유 종목은 보내지 않는다', async () => {
  days['20261117'] = [filing('20261117', 900, '123450', '주요사항보고서(감자결정)'), ...Array.from({ length: 250 }, (_, i) => filing('20261117', 500 - i))];
  assert.equal(await checkDisclosures(T), 0);
  assert.equal(calls.length, 3, '처음엔 끝까지');
  assert.deepEqual(dartFilingsStatus().filings.map((f) => [f.symbol, f.category]), [['123450', '감자']]);

  calls.length = 0;
  // 번호가 더 작은(다른 접수처) 새 공시도 찾는다
  days['20261117'] = [filing('20261117', 100, '123450', '현금ㆍ현물배당결정'), filing('20261117', 901, '123450', '분기보고서 (2026.09)'), ...days['20261117']];
  assert.equal(await checkDisclosures(min(10)), 1);
  assert.equal(calls.length, 1, '새것은 첫 쪽에 — 한 번으로 끝');
  assert.deepEqual(got, ['공시 — 가짜전자|배당: 현금ㆍ현물배당결정']);
  assert.equal(dartFilingsStatus().filings.length, 3, '중요하지 않은 것도 목록에는 남는다');
  assert.equal(await checkDisclosures(min(20)), 0);
  for (const u of calls) assert.ok(!u.search.includes('123450') && !u.searchParams.has('corp_code'));
});

test('꺼져 있던 날도 이어서 본다(지난번 마지막 날 저녁 공시 포함), 지난 날짜의 본 번호는 버린다', async () => {
  days['20261117'] = [filing('20261117', 1)];
  await checkDisclosures(T);
  days['20261117'].unshift(filing('20261117', 2, '123450', '최대주주변경'));
  days['20261119'] = [filing('20261119', 1, '123450', '관리종목지정')];
  assert.equal(await checkDisclosures(T + 2 * 864e5), 2);
  assert.deepEqual(Object.keys(readJson<{ seen: object }>('dart-filings.json').seen), ['20261119'].map(() => '2026-11-19'));
  assert.deepEqual(dartFilingsStatus().filings.map((f) => f.receivedOn), ['2026-11-19', '2026-11-17']);
});

test('오류: 한도 초과는 다음 날, 키 오류는 키를 다시 넣을 때까지 쉰다. 키는 로그·상태에 남지 않는다', async () => {
  status = '020';
  await checkDisclosures(T);
  assert.match(dartFilingsStatus().error!, /한도/);
  await checkDisclosures(min(300));
  assert.equal(calls.length, 1);
  status = '000';
  days['20261118'] = [filing('20261118', 1, '123450', '감자결정')];
  assert.equal(await checkDisclosures(T + 864e5), 0, '첫 확인이 실패했으니 이번이 처음 — 기록만');
  assert.equal(dartFilingsStatus().error, null);

  boom = true;
  await checkDartFilings(T + 864e5 + 600_000);
  assert.match(dartFilingsStatus().error!, /받지 못했습니다/);
  boom = false;
  calls.length = 0;
  await checkDartFilings(T + 864e5 + 660_000);
  assert.equal(calls.length, 0, '10분 쉰다');
  await checkDartFilings(T + 864e5 + 1_260_000);
  assert.equal(calls.length, 1);
  assert.ok(!logs.join('\n').includes(KEY));
  assert.ok(!JSON.stringify(readJson('dart-filings.json')).includes(KEY));
});

test('쪽 넘기기: 목록에 중복이 있어도 매번 끝까지 가지 않고, 지워진 것이 있어도 뒤쪽의 새 공시를 찾는다', async () => {
  const list = Array.from({ length: 350 }, (_, i) => filing('20261117', 500 - i));
  list.push({ ...list[300] });
  days['20261117'] = list;
  await checkDisclosures(T);
  assert.equal(calls.length, 4);
  calls.length = 0;
  await checkDisclosures(min(10));
  await checkDisclosures(min(20));
  assert.equal(calls.length, 2, '중복이 있어도 한 번에 한 쪽');

  list.splice(200, 2);
  list.splice(150, 0, filing('20261117', 900, '123450', '감자결정'));
  assert.equal(await checkDisclosures(min(30)), 1);
  calls.length = 0;
  await checkDisclosures(min(40));
  assert.equal(calls.length, 1);

  // 100건 넘게 새로 올라오면 다음 쪽까지
  list.unshift(...Array.from({ length: 120 }, (_, i) => filing('20261117', 1200 - i)));
  calls.length = 0;
  await checkDisclosures(min(50));
  assert.equal(calls.length, 2);
});

test('건수가 그대로라 놓친 공시는 날이 바뀌면 지난 날을 한 번 끝까지 읽어 찾는다', async () => {
  const list = Array.from({ length: 250 }, (_, i) => filing('20261117', 500 - i));
  days['20261117'] = list;
  await checkDisclosures(T);
  list.splice(240, 1);
  list.splice(150, 0, filing('20261117', 900, '123450', '감자결정'));
  assert.equal(await checkDisclosures(min(10)), 0, '전체 건수가 같아 첫 쪽에서 멈춘다');
  const nextDay = min(24 * 60);
  calls.length = 0;
  assert.equal(await checkDisclosures(nextDay), 1);
  assert.equal(calls.length, 4, '지난 날 3쪽 + 오늘 1쪽');
  calls.length = 0;
  assert.equal(await checkDisclosures(nextDay + 600_000), 0);
  assert.deepEqual(calls.map((u) => u.searchParams.get('bgn_de')), ['20261118'], '지난 날은 다시 읽지 않는다');
});

test('앱이 정한 하루 횟수를 다 쓰면 OpenDART 한도와 다른 문구로 알리고 더 부르지 않는다', async () => {
  await checkDisclosures(T);
  const file = path.join(DATA_DIR, 'dart-filings.json');
  fs.writeFileSync(file, JSON.stringify({ ...readJson<object>('dart-filings.json'), requests: { day: '2026-11-17', count: 3000 } }));
  calls.length = 0;
  await checkDisclosures(min(10));
  assert.equal(calls.length, 0);
  assert.match(dartFilingsStatus().error!, /앱이 정한 하루 조회 횟수/);
});

test('키가 없거나, 알림을 끄거나, 국내 종목이 없으면 부르지 않는다', async () => {
  updatePlanner({ alerts: { disclosures: false } });
  await checkDisclosures(T);
  updatePlanner({ alerts: { disclosures: true } });
  clearDartKey();
  await checkDisclosures(T);
  await setDartKey(KEY);
  resetDataDir();
  await setDartKey(KEY);
  await checkDisclosures(T);
  assert.equal(calls.length, 0);
});

test('많으면 한 번에 묶고, "종목·금액 숨기기"면 종류만', async () => {
  await checkDisclosures(T);
  days['20261117'] = [1, 2, 3, 4].map((n) => filing('20261117', n, '123450', '단일판매ㆍ공급계약체결'));
  updatePlanner({ alerts: { hideDetails: true } });
  assert.equal(await checkDisclosures(min(10)), 4);
  assert.deepEqual(got, ['공시|MyStock에서 확인하세요.']);
});

test('라우트: 형식 검사, 거부된 키는 저장하지 않음, 값은 돌려주지 않음, 지우기', async () => {
  clearDartKey();
  const call = (method: string, path: string, body?: unknown) =>
    realFetch(`${base}${path}`, { method, headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  assert.equal((await call('POST', '/key', { authKey: 'short' })).status, 400);
  status = '010';
  assert.equal((await call('POST', '/key', { authKey: KEY })).status, 400);
  assert.equal(await getDartKey(), null);
  status = '000'; // 오늘 공시가 없으면 013 — 키는 맞다
  const ok = await call('POST', '/key', { authKey: KEY });
  const text = await ok.text();
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(text).verified, true);
  assert.ok(!text.includes(KEY));
  const list = (await (await call('GET', '/filings')).json()) as { configured: boolean; enabled: boolean; filings: unknown[] };
  assert.deepEqual([list.configured, list.enabled, list.filings], [true, true, []]);
  assert.deepEqual(await (await call('DELETE', '/key')).json(), { configured: false });
  assert.equal(await getDartKey(), null);
});
