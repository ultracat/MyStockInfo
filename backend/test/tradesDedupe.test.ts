import { readJson, resetDataDir } from './setup';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { JsonStore } from '../src/jsonStore';
import { getDataDir } from '../src/paths';
import { listTrades, replaceAllTrades, updateTrade, upsertFromImport, upsertTrades } from '../src/db/tradesStore';
import type { StoredTrade } from '../src/db/tradesStore';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

function trade(id: string, overrides: Partial<StoredTrade> = {}): StoredTrade {
  return {
    broker: 'toss',
    accountId: 'T1',
    id,
    symbol: '005930',
    name: '삼성전자',
    side: 'BUY',
    quantity: 10,
    price: 70000,
    amount: 700000,
    currency: 'KRW',
    commission: null,
    tax: null,
    executedAt: '2026-10-19T10:00:00+09:00',
    ...overrides,
  };
}

// 이미 중복이 쌓인 파일 상태를 직접 만든다(upsertTrades는 쓰면서 중복을 지워버린다).
function writeTrades(trades: StoredTrade[]): void {
  new JsonStore<StoredTrade[]>('trades.json', getDataDir(), []).write(trades);
}

beforeEach(resetDataDir);

test('upsertFromImport: id 없는 행은 내용이 같은 기존 행의 id를 이어받아 중복을 만들지 않는다', () => {
  writeTrades([trade('ORDER-1')]);
  const { id: _id, ...noId } = trade('');

  upsertFromImport([noId]);

  assert.deepEqual(listTrades().map((t) => t.id), ['ORDER-1']);
});

test('upsertFromImport: 같은 내용의 행 두 개는 기존 행에 1:1로만 짝지어진다', () => {
  writeTrades([trade('ORDER-1')]);
  const { id: _id, ...noId } = trade('');

  upsertFromImport([noId, noId]);

  const ids = readJson<StoredTrade[]>('trades.json').map((t) => t.id);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], 'ORDER-1');
  assert.match(ids[1], /^[0-9a-f-]{36}$/); // 두 번째는 새 UUID
});

test('upsertTrades(실시간 조회): 같은 체결의 가져오기 UUID 사본을 지우고 브로커 id 행으로 대체한다', () => {
  writeTrades([trade(UUID_A), trade(UUID_B, { broker: 'samsung', accountId: 'S1' })]);
  const { broker: _b, accountId: _a, ...live } = trade('ORDER-1');

  upsertTrades('toss', 'T1', [live]);

  const keys = listTrades().map((t) => `${t.broker}/${t.id}`).sort();
  assert.deepEqual(keys, [`samsung/${UUID_B}`, 'toss/ORDER-1']); // 다른 계좌의 UUID 행은 그대로
});

// "매매내역 추가" 폼은 id를 새로 만들어 보낸다 — 같은 날 같은 수량·단가의 두 번째 체결이 첫 번째를 덮어쓰지 않게.
test('직접 추가: id가 다르면 내용이 같아도 두 건으로 남고, 수정·다시 가져오기·Sheets 교체 뒤에도 두 건이다', () => {
  const manual = { broker: 'kb' as const, accountId: '123-45-678901', executedAt: '2026-12-01' };
  upsertFromImport([trade(UUID_A, manual)]);
  upsertFromImport([trade(UUID_B, manual)]);
  assert.deepEqual(listTrades().map((t) => t.id), [UUID_A, UUID_B]);

  const exported = listTrades();
  upsertFromImport(exported); // 내보낸 CSV(id 있음)를 그대로 다시 가져오기
  upsertFromImport(exported.map(({ id: _id, ...row }) => row)); // id 없는 옛 CSV
  assert.deepEqual(listTrades().map((t) => t.id), [UUID_A, UUID_B]);

  replaceAllTrades(exported, () => false); // Sheets 가져오기
  assert.deepEqual(listTrades().map((t) => t.id), [UUID_A, UUID_B]);

  upsertFromImport([trade(UUID_B, { ...manual, quantity: 3 })]); // 인라인 수정
  assert.deepEqual(listTrades().map((t) => [t.id, t.quantity]), [[UUID_A, 10], [UUID_B, 3]]);
});

test('upsertTrades: 종목코드가 6자리(CSV)와 표준코드 KR7…(증권사)로 달라도 같은 거래면 하나 — 다른 종목·다른 수량은 남는다', () => {
  writeTrades([trade(UUID_A, { broker: 'kb' }), trade(UUID_B, { broker: 'kb', symbol: '000660' })]);
  upsertTrades('kb', 'T1', [trade('20261019-1', { broker: 'kb', symbol: 'KR7005930003' })]);
  assert.deepEqual(listTrades({ broker: 'kb' }).map((t) => t.id).sort(), [UUID_B, '20261019-1'].sort());
  // 저장값은 증권사가 준 그대로다(비교에만 6자리로 맞춘다).
  assert.equal(listTrades({ broker: 'kb' }).find((t) => t.id === '20261019-1')?.symbol, 'KR7005930003');
  upsertTrades('kb', 'T1', [trade('20261019-2', { broker: 'kb', symbol: 'KR7000660001', quantity: 9 })]);
  assert.equal(listTrades({ broker: 'kb' }).length, 3);
});

// 증권사가 알려 준 결제일 — 신고 자료의 연도와 환율이 달라지므로 조회·가져오기·수정에서 잃지 않는다.
test('결제일: 다시 조회하면 옛 행에 채워지고 중복이 없으며, 값을 주지 않은 조회가 지우지 않는다', () => {
  writeTrades([trade('ORDER-1', { name: '고친 이름' }), trade(UUID_A)]);
  const { broker: _b, accountId: _a, ...live } = trade('ORDER-1');
  const stored = () => listTrades().map((t) => [t.id, t.settlementDate ?? null]);

  upsertTrades('toss', 'T1', [{ ...live, settlementDate: '2026-10-21' }]);
  assert.deepEqual(stored(), [['ORDER-1', '2026-10-21']]);
  upsertTrades('toss', 'T1', [{ ...live, settlementDate: null }]);
  assert.deepEqual(stored(), [['ORDER-1', '2026-10-21']]);
  upsertTrades('toss', 'T1', [{ ...live, settlementDate: '2026-10-22' }]); // 예정일이 바뀌면 새 값
  assert.deepEqual(stored(), [['ORDER-1', '2026-10-22']]);
  upsertTrades('toss', 'T1', [live, { ...live, id: 'ORDER-2' }]); // 값이 없으면 항목도 없다
  assert.equal('settlementDate' in listTrades()[1], false);
});

test('결제일: 칸이 없는 CSV·시트를 다시 가져와도 같은 거래면 남고, 내용이 바뀌면 지운다', () => {
  const start = () => writeTrades([trade('ORDER-1', { settlementDate: '2026-10-21' })]);
  const { settlementDate: _s, ...row } = listTradesAfter(start);
  const dates = () => listTrades().map((t) => t.settlementDate ?? null);

  upsertFromImport([row]);
  assert.deepEqual(dates(), ['2026-10-21']);
  upsertFromImport([{ ...row, id: undefined }]); // id 칸이 없던 옛 파일
  assert.deepEqual(dates(), ['2026-10-21']);
  replaceAllTrades([row], () => false);
  assert.deepEqual(dates(), ['2026-10-21']);
  updateTrade({ ...row, commission: 5 });
  assert.deepEqual(dates(), ['2026-10-21']);
  updateTrade({ ...row, executedAt: '2026-10-20' });
  assert.deepEqual(dates(), [null]);
  start();
  upsertFromImport([{ ...row, quantity: 11 }]);
  assert.deepEqual(dates(), [null]);
});

function listTradesAfter(prepare: () => void): StoredTrade {
  prepare();
  return listTrades()[0];
}

test('체결 시각: 응답 그대로 저장하고, 결제일처럼 다시 가져오기·수정에서 남는다. null은 "물었는데 없음"으로 남긴다', () => {
  writeTrades([trade('ORDER-1', { executedAt: '2026-10-19' })]);
  const { broker: _b, accountId: _a, ...live } = trade('ORDER-1', { executedAt: '2026-10-19' });
  const at = '2026-10-19T23:31:00.000+09:00';
  const stored = () => listTrades().map((t) => [t.executedAt, t.filledAt]);

  upsertTrades('toss', 'T1', [live]);
  assert.equal('filledAt' in listTrades()[0], false);
  upsertTrades('toss', 'T1', [{ ...live, filledAt: null }]);
  assert.deepEqual(stored(), [['2026-10-19', null]]);
  upsertTrades('toss', 'T1', [{ ...live, filledAt: at }]);
  upsertTrades('toss', 'T1', [{ ...live, filledAt: null }]);
  assert.deepEqual(stored(), [['2026-10-19', at]]);

  const { filledAt: _f, ...row } = listTrades()[0];
  upsertFromImport([row]);
  upsertFromImport([{ ...row, id: undefined }]);
  replaceAllTrades([row], () => false);
  updateTrade({ ...row, commission: 5 });
  assert.deepEqual(stored(), [['2026-10-19', at]]);
  updateTrade({ ...row, price: 1 });
  assert.equal(listTrades()[0].filledAt, undefined);
});
