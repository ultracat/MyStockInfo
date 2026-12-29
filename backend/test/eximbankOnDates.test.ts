import { resetDataDir } from './setup';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ensureDesktopPlatform } from '../src/desktopPlatform';
import { setEximbankAuthKey } from '../src/fx/eximbankKey';
import { fetchEximbankUsdKrwRatesOnDates } from '../src/fx/eximbankClient';

// 날짜별 환율(주말·연휴는 직전 영업일) — 가짜 수출입은행 서버. 환율은 지어낸 값.
let answer: (ymd: string) => unknown = () => [];
let calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string | URL) => {
  const ymd = new URL(String(url)).searchParams.get('searchdate')!;
  calls.push(ymd);
  return new Response(JSON.stringify(answer(ymd)), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
process.on('exit', () => (globalThis.fetch = realFetch));
const usd = (rate: string) => [{ result: 1, cur_unit: 'USD', deal_bas_r: rate }];

beforeEach(() => {
  resetDataDir();
  ensureDesktopPlatform();
  calls = [];
});

test('키가 없으면 부르지 않고 null', async () => {
  assert.deepEqual(await fetchEximbankUsdKrwRatesOnDates(['2020-01-31']), { '2020-01-31': null });
  assert.equal(calls.length, 0);
});

test('주말은 부르지 않고 직전 영업일로, 휴일(빈 응답)은 하루씩 앞으로, 지난 날짜는 다시 부르지 않는다', async () => {
  await setEximbankAuthKey('FAKEKEY1234567890');
  answer = (d) => (d === '20210528' ? usd('1,111.5') : d === '20210430' ? [] : usd('1,100'));
  const r = await fetchEximbankUsdKrwRatesOnDates(['2021-05-30', '2021-04-30']); // 일요일, 휴일이라 치는 금요일
  assert.deepEqual(r, { '2021-05-30': { rate: 1111.5, asOf: '2021-05-28' }, '2021-04-30': { rate: 1100, asOf: '2021-04-29' } });
  assert.deepEqual([...calls].sort(), ['20210429', '20210430', '20210528']);
  calls = [];
  await fetchEximbankUsdKrwRatesOnDates(['2021-05-30', '2021-04-30']);
  assert.equal(calls.length, 0);
});

test('한도 마감이면 앞 날짜로 대신하지 않고, 한 묶음이 다 실패하면 나머지는 부르지 않는다', async () => {
  await setEximbankAuthKey('FAKEKEY1234567890');
  answer = () => [{ result: 4 }];
  const dates = Array.from({ length: 20 }, (_, i) => `2019-${String((i % 12) + 1).padStart(2, '0')}-${i < 12 ? '10' : '20'}`);
  const r = await fetchEximbankUsdKrwRatesOnDates(dates);
  assert.ok(Object.values(r).every((v) => v === null));
  assert.equal(Object.keys(r).length, 20);
  assert.ok(calls.length <= 6, `${calls.length}회`);
});
