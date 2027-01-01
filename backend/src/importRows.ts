import type { BrokerId } from './brokerIds';
import type { ImportTradeInput } from './db/tradesStore';
import type { NewDividendInput } from './db/dividends';
import { BROKER_IDS } from './knownBrokers';

// CSV·Sheets 가져오기 행의 형식 검증 — 예전엔 routes/holdingsStore.ts·tradesStore.ts·dividends.ts 안에 있었다(express를 import하는 파일).
// 폰(mobile/src/sheets/sheetImport.ts)도 시트 행을 같은 규칙으로 검증해야 해서 코어에서 닿는 이 파일로 옮겼다(2026-12-22) —
// 여기는 순수 함수만(node:*·express 금지, test/coreNeutral.test.ts). 이름 조회·저장·행 소유 판단은 각 라우트에 그대로 있다.

export interface HoldingImportRow {
  broker: BrokerId;
  accountId: string;
  symbol: string;
  currency: 'KRW' | 'USD';
  quantity: number;
  averagePurchasePrice: number;
  market?: string | null;
  lastPrice?: number;
  purchaseAmount?: number;
  marketValue?: number;
  commission?: number | null;
  tax?: number | null;
  memo?: string | null;
}

// 국내(KR) 심볼은 6자리다 — CSV에 "5930"처럼 앞자리 0이 빠진 채로 입력되면
// 이름/현재가 자동조회(토스 API)가 못 찾는다. market이 KR이고 숫자만 6자리
// 이하면 0으로 채워 6자리로 맞춘다. 해외 심볼(예: AAPL)이나 market이 KR이
// 아닌 행은 그대로 둔다. 통화가 원화면 해외 시장(HK 등)이 적힌 행만 빼고 국내로 본다(`marketOf`) —
// 국내 시장은 코스피·국내·KOR·NXT 등 적는 말이 많아 다 셀 수 없다.
export function normalizeSymbol(symbol: string, market: string | null | undefined): string {
  if (market === 'KR' && /^\d{1,6}$/.test(symbol)) {
    return symbol.padStart(6, '0');
  }
  return symbol;
}

const FOREIGN_MARKET_RE =
  /^(US|USA|NAS|NASD|NASDAQ|NYS|NYSE|AMS|AMEX|ARCA|BATS|HK|HKG|HKS|HKEX|SEHK|JP|JPN|TSE|TYO|CN|CHN|SHS|SHA|SHAA|SSE|SZS|SHE|SZAA|SZSE|TW|TWN|TWSE|VN|VNM|HNX|HSX|HASE|HOSE|VNSE|SG|SGX|UK|GB|GBR|LSE|LON|DE|DEU|FR|FRA|EU|CA|CAN|TSX|AU|AUS|ASX|IN|IND)$|해외|외국|미국|나스닥|뉴욕|아멕스|홍콩|일본|도쿄|중국|상해|상하이|심천|선전|대만|베트남|싱가포르|영국|독일|프랑스|유럽|캐나다|호주|인도/i;

export function marketOf(market: unknown, currency: unknown): string | null {
  const name = typeof market === 'string' ? market.trim() : '';
  const krw = typeof currency === 'string' && currency.trim().toUpperCase() === 'KRW';
  if (krw && !FOREIGN_MARKET_RE.test(name)) return 'KR';
  return name || null;
}

export function parseHoldingImportRow(body: unknown): { input: HoldingImportRow } | { error: string } {
  const {
    broker,
    accountId,
    symbol,
    currency,
    quantity,
    averagePurchasePrice,
    market,
    lastPrice,
    purchaseAmount,
    marketValue,
    commission,
    tax,
    memo,
  } = (body ?? {}) as Record<string, unknown>;

  if (
    typeof broker !== 'string' ||
    !BROKER_IDS.includes(broker as BrokerId) ||
    typeof accountId !== 'string' ||
    !accountId ||
    typeof symbol !== 'string' ||
    !symbol ||
    (currency !== 'KRW' && currency !== 'USD') ||
    typeof quantity !== 'number' ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    typeof averagePurchasePrice !== 'number' ||
    !Number.isFinite(averagePurchasePrice) ||
    averagePurchasePrice < 0
  ) {
    return {
      error:
        `broker(${BROKER_IDS.join('|')}), accountId, symbol, currency(KRW|USD), ` +
        `quantity(양수), averagePurchasePrice(0 이상)가 필요합니다.`,
    };
  }

  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const numOrNull = (v: unknown): number | null | undefined =>
    v === null || v === '' || v === undefined ? undefined : num(v);
  const marketValueNorm = typeof market === 'string' && market ? market : null;

  return {
    input: {
      broker: broker as BrokerId,
      accountId,
      symbol: normalizeSymbol(symbol, marketOf(market, currency)),
      currency,
      quantity,
      averagePurchasePrice,
      market: marketValueNorm,
      lastPrice: num(lastPrice),
      purchaseAmount: num(purchaseAmount),
      marketValue: num(marketValue),
      commission: numOrNull(commission) ?? null,
      tax: numOrNull(tax) ?? null,
      memo: typeof memo === 'string' && memo.trim() ? memo.trim() : null,
    },
  };
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseTradeImportRow(body: unknown): { input: ImportTradeInput } | { error: string } {
  const { broker, accountId, id, symbol, name, side, quantity, price, amount, currency, commission, tax, executedAt } =
    (body ?? {}) as Record<string, unknown>;

  if (
    typeof broker !== 'string' ||
    !BROKER_IDS.includes(broker as BrokerId) ||
    typeof accountId !== 'string' ||
    !accountId ||
    typeof symbol !== 'string' ||
    !symbol ||
    (side !== 'BUY' && side !== 'SELL') ||
    typeof quantity !== 'number' ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    typeof price !== 'number' ||
    !Number.isFinite(price) ||
    price < 0 ||
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    typeof currency !== 'string' ||
    !currency ||
    typeof executedAt !== 'string' ||
    !DATE_RE.test(executedAt)
  ) {
    return {
      error:
        `broker(${BROKER_IDS.join('|')}), accountId, symbol, side(BUY|SELL), quantity(양수), ` +
        `price(0 이상), amount(0 이상), currency, executedAt(YYYY-MM-DD)가 필요합니다.`,
    };
  }

  const currencyCode = currency.trim().toUpperCase(); // `krw`로 적힌 CSV도 같은 통화다
  const numOrNull = (v: unknown): number | null | undefined =>
    v === null || v === '' || v === undefined ? undefined : typeof v === 'number' && Number.isFinite(v) ? v : undefined;

  return {
    input: {
      broker: broker as BrokerId,
      accountId,
      id: typeof id === 'string' && id ? id : undefined,
      symbol: normalizeSymbol(symbol, marketOf(null, currencyCode)),
      name: typeof name === 'string' && name.trim() ? name.trim() : null,
      side,
      quantity,
      price,
      amount,
      currency: currencyCode,
      commission: numOrNull(commission) ?? null,
      tax: numOrNull(tax) ?? null,
      executedAt,
    },
  };
}

/** 세금(선택) — 0 이상의 숫자만 받고, 빈 값·잘못된 값은 "모름"(null). CSV에서는 문자열로 온다. */
export function parseTax(tax: unknown): number | null {
  const n = typeof tax === 'number' ? tax : typeof tax === 'string' && tax.trim() ? Number(tax) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export type DividendImportRow = Omit<NewDividendInput, 'name'>;

export function parseDividendImportRow(body: unknown): { input: DividendImportRow } | { error: string } {
  const { broker, accountId, symbol, currency, amount, paidDate, memo, tax } = (body ?? {}) as Record<string, unknown>;

  if (
    typeof broker !== 'string' ||
    !BROKER_IDS.includes(broker as BrokerId) ||
    typeof symbol !== 'string' ||
    !symbol ||
    (currency !== 'KRW' && currency !== 'USD') ||
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    typeof paidDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(paidDate)
  ) {
    return {
      error: `broker(${BROKER_IDS.join('|')}), symbol, currency(KRW|USD), amount(양수), paidDate(YYYY-MM-DD)가 필요합니다.`,
    };
  }

  return {
    input: {
      broker: broker as BrokerId,
      accountId: typeof accountId === 'string' && accountId.trim() ? accountId.trim() : null,
      symbol: normalizeSymbol(symbol, marketOf(null, currency)),
      currency,
      amount,
      paidDate,
      memo: typeof memo === 'string' && memo ? memo : null,
      tax: parseTax(tax),
    },
  };
}
