import { fetchKisDomesticPrice, fetchKisOverseasPriceDetail, fetchTossPrices, hasUsableTossToken, isBrokerApiError, isKisConfigured, isTossConfigured, type TossPriceItem } from '@ultracat/korea-broker-api';
import { redactText } from '@ultracat/korea-broker-api/util';
import { tokenRevokedReply } from './core/errors';
import { isBatchRejection, positive, TOSS_CHUNK, US_SYMBOL_RE } from './dayQuotes';
import { isKisSymbolError, KR_SYMBOL_RE } from './stockNameResolver';

// 실현손익 "판 뒤 주가"의 현재가(GET /api/quotes/last) — 이미 판 종목이라 보유에도 관심종목에도 없을 수 있다.
// 오늘 손익용(dayQuotes.ts)과 다른 점: 전일 종가가 필요 없어 종목별 일봉을 부르지 않고(토스는 200종목에 한 번), 거래가 멈춘 종목도
// 빼지 않고 마지막 체결 시각을 함께 준다 — 오래됐는지는 화면 계산(frontend/src/calc/afterSale.ts)이 정한다.

export interface LastPrice {
  symbol: string;
  price: number;
  currency: 'KRW' | 'USD';
  /** 마지막 체결 시각 — 토스만 준다. */
  tradedAt: string | null;
  source: 'toss' | 'kis';
}

export interface LastPricesResult {
  quotes: LastPrice[];
  hasToss: boolean;
  hasKis: boolean;
  /** 이번에 끝까지 묻지 못한 종목 — "시세가 없는 종목"과 다르다. 화면은 상장폐지를 말하지 않고, 다음에 다시 묻는다. */
  incomplete: string[];
  /** 토스 현재가가 실패했으면 그 안내(밀려남이면 다른 라우트처럼 code `BROKER_TOKEN_REVOKED`). */
  tossError: unknown;
  /** KIS가 종목과 상관없이 안 됐으면(토큰·네트워크·호출 한도) 그 안내. */
  kisError: { error: string } | null;
}

/** 토스가 묶음을 거절해 나눠 물을 때 한 요청이 쓰는 현재가 호출 수의 상한 — 모르는 종목 하나를 200개에서 찾는 데 15번쯤 든다. */
export const MAX_TOSS_CALLS = 60;
/** 이만큼 물어도 하나도 받아들여지지 않으면 종목 탓이 아니라고 보고 멈춘다. */
const MAX_TOSS_CALLS_WITHOUT_ANSWER = 20;

/**
 * 토스 현재가 — 이미 판 종목에는 상장폐지된 코드가 흔한데, 모르는 종목 하나가 묶음 전체를 거절시킬 수 있다. 거절된 묶음을 반으로 나눠 가며
 * 그 종목만 골라낸다(호출 수 상한). 상한에 걸려 묻지 못한 종목은 `unasked`. 인증·한도 오류, 토큰이 없는 상태, 상한까지 모두 거절된 것은 오류로 돌려준다.
 */
async function tossLastPrices(symbols: string[]): Promise<{ items: TossPriceItem[]; unasked: string[]; error?: unknown }> {
  const items: TossPriceItem[] = [];
  const queue: string[][] = [];
  for (let i = 0; i < symbols.length; i += TOSS_CHUNK) queue.push(symbols.slice(i, i + TOSS_CHUNK));
  let calls = 0;
  let accepted = false;
  let rejection: unknown;
  while (queue.length > 0) {
    if (calls >= (accepted ? MAX_TOSS_CALLS : MAX_TOSS_CALLS_WITHOUT_ANSWER)) break;
    const batch = queue.shift()!;
    calls++;
    try {
      items.push(...(await fetchTossPrices(batch)));
      accepted = true;
    } catch (err) {
      // 토큰 발급 실패도 4xx로 올 수 있다 — 쓸 토큰이 있을 때만 나눈다(묶음마다 발급을 되풀이하지 않게)
      if (!isBatchRejection(err) || !(await hasUsableTossToken())) return { items, unasked: [batch, ...queue].flat(), error: err };
      rejection ??= err;
      const half = Math.ceil(batch.length / 2);
      if (batch.length > 1) queue.push(batch.slice(0, half), batch.slice(half));
    }
  }
  // 한 종목씩까지 나눠 모두 400·404로 거절됐으면 토스 탓이 아니라 시세가 없는 종목들이다(판 종목이 전부 상장폐지된 해)
  const status = isBrokerApiError(rejection) ? rejection.status : 0;
  const allUnknown = queue.length === 0 && (status === 400 || status === 404);
  return accepted || symbols.length === 0 || allUnknown ? { items, unasked: queue.flat() } : { items, unasked: symbols, error: rejection };
}

/** 화면에 보일 문장 — 증권사 오류 원문에는 요청 경로와 종목코드가 들어 있어 쓰지 않는다. 밀려남은 다른 라우트와 같은 본문. */
function tossErrorBody(err: unknown): unknown {
  const revoked = tokenRevokedReply(err);
  if (revoked) return revoked.json;
  console.error('[lastPrices] 토스 현재가 조회 실패:', redactText(err instanceof Error ? err.message : String(err)));
  const status = isBrokerApiError(err) ? err.status : 0;
  if (status === 401 || status === 403) return { error: '설정에서 API 키와 허용 IP를 확인해 주세요.' };
  if (status === 429) return { error: '호출이 많아 잠시 막혔습니다. 조금 뒤 다시 받아 주세요.' };
  return { error: '조금 뒤 다시 받아 주세요. 계속되면 설정에서 API 키를 확인해 주세요.' };
}

/**
 * 토스 먼저(묶음 조회), 못 받은 종목만 KIS로 한 종목씩. 토스는 밀려났으면 다시 발급하지 않고 그 회차에는 더 부르지 않는다.
 * KIS는 종목과 상관없는 오류(토큰·네트워크·호출 한도)면 거기서 멈춘다(종목마다 토큰 발급을 되풀이하지 않게).
 */
export async function fetchLastPrices(symbols: string[]): Promise<LastPricesResult> {
  const unique = [...new Set(symbols.map((s) => s.trim().toUpperCase()))].filter((s) => KR_SYMBOL_RE.test(s) || US_SYMBOL_RE.test(s));
  const found = new Map<string, LastPrice>();
  const hasToss = isTossConfigured();
  const hasKis = isKisConfigured();
  const pending = new Set<string>();

  const toss = hasToss ? await tossLastPrices(unique) : { items: [], unasked: [] };
  for (const p of toss.items) {
    const symbol = p.symbol.toUpperCase();
    const price = positive(p.lastPrice);
    if (price && (p.currency === 'KRW' || p.currency === 'USD')) found.set(symbol, { symbol, price, currency: p.currency, tradedAt: p.timestamp, source: 'toss' });
  }
  for (const s of toss.unasked) pending.add(s);

  let kisDown = false;
  for (const symbol of hasKis ? unique.filter((s) => !found.has(s)) : []) {
    if (kisDown) {
      pending.add(symbol);
      continue;
    }
    try {
      const quote = KR_SYMBOL_RE.test(symbol) ? { price: await fetchKisDomesticPrice(symbol), currency: 'KRW' as const } : await kisOverseas(symbol);
      const price = positive(quote?.price);
      if (quote && price) found.set(symbol, { symbol, price, currency: quote.currency, tradedAt: null, source: 'kis' });
    } catch (err) {
      if (isKisSymbolError(err)) continue;
      console.error('[lastPrices] KIS 현재가 조회 실패 — 남은 종목은 묻지 않음:', redactText(err instanceof Error ? err.message : String(err)));
      kisDown = true;
      pending.add(symbol);
    }
  }

  return {
    quotes: [...found.values()],
    hasToss,
    hasKis,
    incomplete: [...pending].filter((s) => !found.has(s)),
    tossError: toss.error === undefined ? null : tossErrorBody(toss.error),
    kisError: kisDown ? { error: '조금 뒤 다시 받아 주세요. 계속되면 설정에서 API 키를 확인해 주세요.' } : null,
  };
}

async function kisOverseas(symbol: string): Promise<{ price: string | undefined; currency: 'USD' } | null> {
  const row = await fetchKisOverseasPriceDetail(symbol);
  return row?.curr === 'USD' ? { price: row.last, currency: 'USD' } : null;
}
