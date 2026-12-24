import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dividendsPcFxNote, holdingsFallbackLines, pcBasisFxNote, pcBasisTotalNote } from '../src/view/pcBasis';

// "PC 기준" 문구 — 값은 지어낸 것. 시각은 이 기기 시간대 기준으로 만든다.
const AT = new Date(2026, 11, 22, 15, 5).toISOString();
const NOW = new Date(2026, 11, 23, 9, 0).getTime();
/** PC가 내보낸 환율 */
const PC = { at: AT, source: undefined };
const DAY = 24 * 60 * 60_000;

test('pcBasisTotalNote: 대체한 증권사가 있으면 이름을, 환율만 PC 기준이면 그 문구를, 둘 다 없으면 null', () => {
  assert.equal(pcBasisTotalNote({ toss: AT, kis: AT }, null, {}), '합계에 PC 기준 값이 들어 있습니다(토스증권·한국투자증권).');
  assert.equal(pcBasisTotalNote({}, PC, {}), '합계의 달러 환산은 PC 기준 환율입니다.');
  assert.equal(pcBasisTotalNote({}, null, {}), null);
});

test('pcBasisFxNote: PC 환율이면 내보낸 시각, 7일 넘으면 (오래됨)', () => {
  assert.equal(pcBasisFxNote(null, NOW), null);
  assert.equal(pcBasisFxNote(PC, NOW), '환율: PC 기준 · 12월 22일 오후 3:05 내보냄');
  assert.equal(pcBasisFxNote(PC, new Date(AT).getTime() + 8 * DAY), '환율: PC 기준 · 12월 22일 오후 3:05 내보냄 (오래됨)');
});

test('holdingsFallbackLines: PC가 증권사에서 받은 시각이면 "내보냄"이 아니라 "조회"', () => {
  const at = (source: 'pc-fetched' | undefined) => holdingsFallbackLines('toss', { exportedAt: AT, reason: 'no-key', error: null, source }, NOW);
  assert.match(at('pc-fetched').notice, /PC 기준 · .+ 조회 \(이 휴대폰에는 키가 없음\)$/);
  assert.match(at(undefined).notice, / 내보냄 \(/);
  assert.equal(at('pc-fetched').basisNote, 'PC 기준 값');
});

test('holdingsFallbackLines: 이유를 붙이고, 허용 IP 막힘이면 IP 안내를 따로', () => {
  const noKey = holdingsFallbackLines('toss', { exportedAt: AT, reason: 'no-key', error: null, source: undefined }, NOW);
  assert.equal(noKey.notice, '토스증권 — PC 기준 · 12월 22일 오후 3:05 내보냄 (이 휴대폰에는 키가 없음)');
  assert.equal(noKey.ipHint, null);
  const ip = holdingsFallbackLines('toss', { exportedAt: AT, reason: 'failed', error: 'ip-not-allowed', source: undefined }, NOW);
  assert.match(ip.notice, /\(지금 실시간으로 받지 못함\)$/);
  assert.match(ip.ipHint ?? '', /허용 IP/);
  assert.equal(holdingsFallbackLines('toss', { exportedAt: AT, reason: 'failed', error: '네트워크 오류', source: undefined }, NOW).ipHint, null);
});

test('마지막 조회 값: 보유 화면 문구는 "PC 기준"이 아니라 "마지막 조회 시각 (지난 시간)", 요약 아래 한 줄도 다르다', () => {
  const fetched = new Date(2026, 11, 23, 6, 30).toISOString();
  const last = holdingsFallbackLines('toss', { exportedAt: fetched, reason: 'failed', error: 'ip-not-allowed', source: 'last-live' }, NOW);
  assert.equal(last.notice, '토스증권 — 마지막 조회 06:30 (2시간 전) · 지금 실시간으로 받지 못함');
  assert.equal(last.basisNote, '마지막 조회 값');
  assert.match(last.ipHint ?? '', /허용 IP/);
  assert.equal(holdingsFallbackLines('toss', { exportedAt: AT, reason: 'failed', error: null, source: undefined }, NOW).basisNote, 'PC 기준 값');
});

test('pcBasisTotalNote: 마지막 조회 값으로 채운 증권사는 PC 기준과 따로 적는다', () => {
  assert.equal(pcBasisTotalNote({}, null, { toss: AT }), '합계에 마지막 조회 값이 들어 있습니다(토스증권).');
  assert.equal(pcBasisTotalNote({ kis: AT }, PC, { toss: AT }), '합계에 PC 기준 값(한국투자증권)과 마지막 조회 값(토스증권)이 들어 있습니다.');
  assert.equal(pcBasisTotalNote({}, null, {}), null);
});

test('dividendsPcFxNote: 그 해 달러 배당 중 월평균 환율이 없는 달이 있고 오늘 환율이 PC 기준일 때만', () => {
  const recs = [
    { currency: 'USD', paidDate: '2026-03-15' },
    { currency: 'KRW', paidDate: '2026-04-15' },
  ];
  assert.equal(dividendsPcFxNote(recs, 2026, () => false, PC, NOW), '달러 배당 일부 — 환율: PC 기준 · 12월 22일 오후 3:05 내보냄');
  assert.equal(dividendsPcFxNote(recs, 2026, () => true, PC, NOW), null, '월평균 환율이 다 있으면 PC 환율을 안 씀');
  assert.equal(dividendsPcFxNote(recs, 2026, () => false, null, NOW), null, '실시간·수동 환율');
  assert.equal(dividendsPcFxNote(recs, 2025, () => false, PC, NOW), null, '그 해 달러 배당 없음');
});

test('마지막 조회 환율: PC 기준도 실시간도 아닌 "마지막 조회 시각"으로 — 대시보드·보유·배당', () => {
  const last = { at: new Date(2026, 11, 23, 6, 30).toISOString(), source: 'last-live' as const };
  assert.equal(pcBasisFxNote(last, NOW), '환율: 마지막 조회 06:30 (2시간 전)');
  assert.equal(pcBasisTotalNote({}, last, {}), '합계의 달러 환산은 마지막 조회 환율입니다.');
  assert.equal(
    dividendsPcFxNote([{ currency: 'USD', paidDate: '2026-03-15' }], 2026, () => false, last, NOW),
    '달러 배당 일부 — 환율: 마지막 조회 06:30 (2시간 전)',
  );
});
