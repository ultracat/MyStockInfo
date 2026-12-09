import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stockReturnsDividendScope, yearDividendBasis } from '../src/calc/dividendBasis';

test('yearDividendBasis — 올해면 "올해 받은 배당금"이고 기간은 오늘까지', () => {
  assert.deepEqual(yearDividendBasis(2026, 2026), {
    title: '올해 받은 배당금',
    badge: '2026년',
    range: '1월 1일 ~ 오늘 · 모든 계좌·매도한 종목 포함',
  });
});

test('yearDividendBasis — 지난 연도를 고르면 그해 이름과 12월 31일까지', () => {
  assert.deepEqual(yearDividendBasis(2025, 2026), {
    title: '2025년 받은 배당금',
    badge: '2025년',
    range: '1월 1일 ~ 12월 31일 · 모든 계좌·매도한 종목 포함',
  });
});

test('stockReturnsDividendScope — 매도 종목 포함 여부가 범위 문구에 드러난다', () => {
  assert.equal(stockReturnsDividendScope(true), '종목 기준 · 모든 계좌·매도한 종목 포함');
  assert.equal(stockReturnsDividendScope(false), '종목 기준 · 지금 보유 종목, 모든 계좌');
});
