import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tossHeldShareClass } from '../src';
import { classifyTossTransactions, TAX_REFUND_MEMO } from '../src/toss/tossDividendSync';
import { classifyKisRights } from '../src/kis/kisDividendSync';
import { type TossTransaction } from '../src/toss/tossClient';
import { type KisPeriodRight } from '../src/kis/kisClient';
import { KIS_LIVE_FIELDS } from '../src/kis/kisSpec.gen';
import { useMemoryBrokers } from './helpers';

useMemoryBrokers();

// 거래 한 건을 만든다 — 테스트에 필요한 필드만 덮어쓴다(값은 모두 가상).
function tx(over: Partial<TossTransaction>): TossTransaction {
  return {
    transactionType: 'DIVIDEND',
    marketCountry: 'US',
    currency: 'USD',
    symbol: 'AAA',
    assetClass: 'STOCK',
    isinCode: null,
    amount: '1.00',
    tax: '0',
    netAmount: '1.00',
    exchangeRate: null,
    settlementDate: '2026-01-15',
    settled: true,
    transactionTime: '2026-01-15T10:00:00+09:00',
    isCancellation: false,
    commission: '0',
    filledPrice: null,
    quantity: null,
    ...over,
  };
}

test('토스 분류: 배당은 세후(netAmount)·세금·결제일, 메모 없음', () => {
  const { candidates } = classifyTossTransactions([
    tx({ currency: 'KRW', marketCountry: 'KR', symbol: '000001', amount: '19005', tax: '2920', netAmount: '16085' }),
  ]);
  assert.deepEqual(candidates, [
    { symbol: '000001', currency: 'KRW', amount: 16085, tax: 2920, paidDate: '2026-01-15', kind: 'dividend', memo: null },
  ]);
});

test('토스 분류: 종목 붙은 원화 입금은 국내 ETF 분배금, 달러 입금은 외화세금환급(메모)', () => {
  const { candidates } = classifyTossTransactions([
    tx({ transactionType: 'DEPOSIT', currency: 'KRW', symbol: '100000', netAmount: '160' }),
    tx({ transactionType: 'DEPOSIT', currency: 'USD', symbol: 'BBB', netAmount: '0.01' }),
  ]);
  assert.equal(candidates[0].kind, 'etfDistribution');
  assert.equal(candidates[0].memo, null);
  assert.equal(candidates[1].kind, 'taxRefund');
  assert.equal(candidates[1].memo, TAX_REFUND_MEMO);
});

test('토스 분류: 종목 없는 입금(은행 입금)·미결제·취소·다른 유형은 건너뛴다', async () => {
  const r = classifyTossTransactions([
    tx({ transactionType: 'DEPOSIT', currency: 'KRW', symbol: null, netAmount: '1000000' }),
    tx({ settled: false }),
    tx({ isCancellation: true }),
    tx({ transactionType: 'INTEREST' }),
  ]);
  assert.equal(r.candidates.length, 0);
  assert.deepEqual(r.skipped, { unsettled: 1, cancellation: 1, other: 2 });
});

test('tossHeldShareClass: API의 보통주 코드를 사용자가 보유·매매한 우선주 코드로 바꾼다', async () => {
  assert.equal(tossHeldShareClass('123450', new Set(['123455'])), '123455');
  // 보유·매매가 우선 — 배당 기록에 두 코드가 섞여 있어도 매매한 코드를 쓴다(실데이터 사례)
  assert.equal(tossHeldShareClass('123450', new Set(['123455']), new Set(['123450', '123455'])), '123455');
  // 보유·매매에 없으면 배당 기록에서 찾는다
  assert.equal(tossHeldShareClass('123450', new Set(), new Set(['123455'])), '123455');
  // 보통주·우선주를 둘 다 매매했으면 어느 쪽인지 알 수 없어 그대로 둔다
  assert.equal(tossHeldShareClass('123450', new Set(['123450', '123455'])), '123450');
  // 보유·매매에 둘 이상이면 배당 기록은 보지 않는다
  assert.equal(tossHeldShareClass('123450', new Set(['123450', '123455']), new Set(['123455'])), '123450');
  // 보유·매매에 없고 배당 기록에도 둘 이상이면 그대로
  assert.equal(tossHeldShareClass('123450', new Set(), new Set(['123450', '123455'])), '123450');
  // 해외 티커·모르는 종목은 그대로
  assert.equal(tossHeldShareClass('AAPL', new Set(['AAPL1'])), 'AAPL');
  assert.equal(tossHeldShareClass('123450', new Set()), '123450');
});

// 기간별권리 한 줄 — 패키지가 안 읽는 칸은 실제 응답 기록(KIS_LIVE_FIELDS)의 필드 목록으로 빈 문자열을 채운다(필드가 늘어도 그대로).
const BLANK_RIGHT = Object.fromEntries(KIS_LIVE_FIELDS.CTRGA011R.output.map((k) => [k, ''])) as KisPeriodRight;
function right(over: Partial<KisPeriodRight>): KisPeriodRight {
  return {
    ...BLANK_RIGHT,
    rght_type_cd: '32',
    bass_dt: '20260131',
    pdno: '000002',
    shtn_pdno: '000002',
    prdt_name: '가상 ETF',
    last_alct_amt: '1000',
    tax_amt: '0',
    cash_dfrm_dt: '20260203',
    ...over,
  };
}

test('KIS 분류: 세후 = 배정금액(세전) − 세금, 지급일은 현금지급일, 32는 ETF 분배금', () => {
  const { candidates } = classifyKisRights(
    [right({}), right({ rght_type_cd: '03', last_alct_amt: '8340', tax_amt: '1270', cash_dfrm_dt: '20260519' })],
    '2026-11-09'
  );
  assert.deepEqual(candidates[0], { symbol: '000002', name: '가상 ETF', amount: 1000, tax: 0, paidDate: '2026-02-03', kind: 'etfDistribution' });
  assert.equal(candidates[1].amount, 7070);
  assert.equal(candidates[1].tax, 1270);
  assert.equal(candidates[1].kind, 'dividend');
});

test('KIS 분류: 지급 예정(오늘 이후)·현금 배정 없는 권리는 넣지 않는다', async () => {
  const r = classifyKisRights(
    [right({ cash_dfrm_dt: '20261127' }), right({ last_alct_amt: '0' }), right({ cash_dfrm_dt: '' })],
    '2026-11-09'
  );
  assert.equal(r.candidates.length, 0);
  assert.equal(r.upcoming, 1);
});
