import { CREDENTIAL_FIELDS as API_CREDENTIAL_FIELDS, fetchDbDomesticBalance, fetchKbPortfolio, type ApiBrokerId, type CredentialFieldSpec, type MonthlyClosePrice } from '@ultracat/korea-broker-api';
import { resolveUsdKrwRate } from '../../exchangeRateResolver';
import { fetchTossMonthlyClosePrices } from '../../tossMonthlyClose';
import { fetchEximbankMonthlyAvgUsdKrwRate } from '../../fx/eximbankClient';
import { getMarketStatus } from '../../marketInsights';
import { clearCashBalances } from '../../db/cashBalances';
import { getSettings, setUsdKrwRate } from '../../db/settings';
import { BROKER_IDS } from '../../knownBrokers';
import { getBrokerAdapter, isApiBrokerId, type BrokerId } from '../../brokerIds';
import { platform, SecureStorageUnavailableError } from '../platform';
import { toErrorReply } from '../errors';
import { fail, noContent, ok, type RouteDef } from '../http';

// 1단계 모바일 화면이 부르는 시장 정보·설정 라우트 — 예전 routes/marketInfo.ts(환율 2개·월별 종가·장 상태)와 routes/settings.ts(환율 설정·
// 자격증명 상태/정보/필드·저장·삭제)의 핸들러를 그대로 옮겼다(응답 바이트 단위로 같게). 나머지(매수 유의·지수·섹터, 보안 저장 상태·수출입은행 키·
// Google)는 Express에 남는다. 데스크톱은 server.ts가 brokerRoutes 다음에 꽂는다(같은 경로의 Express 라우터보다 먼저 — 겹치는 경로 없음).
// 오류: 예전 핸들러는 전부 asyncRoute/next(err)였다 → 잡지 않고 던진다(데스크톱 = 전역 처리기 500). 자격증명 저장의 "안전한 암호화 없음"만 409.

// 삼성·미래에셋은 API 연동이 없어(CSV 전용) 자격증명 필드가 없다 — 증권사 모듈은 API 증권사만 알아서 앱이 빈 목록을 채운다(응답 키는 그대로).
const CREDENTIAL_FIELDS: Record<BrokerId, CredentialFieldSpec[]> = { ...API_CREDENTIAL_FIELDS, samsung: [], mirae: [] };

function isBrokerId(value: string): value is BrokerId {
  return (BROKER_IDS as string[]).includes(value);
}

// CSV 전용(삼성·미래에셋)은 저장 라우트가 400으로 막아 키가 있을 수 없다 — 늘 "없음".
function hasCredential(broker: BrokerId): boolean {
  return isApiBrokerId(broker) && platform().credentials.has(broker);
}

/**
 * 저장한 키로 증권사에 **실제 조회를 한 번** 한다 — 되면 계좌 수, 안 되면 증권사 오류를 던진다. 접속 토큰은 평소 조회와 같은 관리자가 받아
 * 저장하므로 뒤따르는 조회가 다시 쓴다(한국투자증권 1분에 한 번, NH는 발급마다 알림, 토스는 키 하나에 토큰 하나 — 여기서 다시 시도하지 않는다).
 * 한국투자증권·DB증권의 계좌 목록은 입력한 번호를 되돌려줄 뿐이라 잔고를, KB는 계좌 목록 API가 없어 잔고를 조회한다. 받은 잔고는 저장하지 않는다.
 */
async function verifyCredential(broker: ApiBrokerId): Promise<number> {
  if (broker === 'kb') {
    await fetchKbPortfolio();
    return 1;
  }
  const adapter = getBrokerAdapter(broker);
  const accounts = await adapter.listAccounts({ forceRefresh: true, includePaper: true });
  if (broker === 'kis') await adapter.getPortfolio(accounts[0].id, { forceRefresh: true });
  // DB는 국내 잔고 하나만 — getPortfolio는 예수금·해외 잔고도 함께 불러, 토큰 발급이 실패하면 속도 제한에 밀린 요청이 뒤늦게 또 발급한다(1분에 한 번).
  if (broker === 'db') await fetchDbDomesticBalance({ forceRefresh: true });
  return accounts.length;
}

/** 월별 종가 조회 개월 수 — `all` → 상장 초기까지(최대 50년, 관심종목 "전체 기간" 보기용), 숫자는 1~600, 없음·숫자 아님·0 → 12. */
const MAX_CLOSE_MONTHS = 600;
export function parseCloseMonths(months: string | undefined): number {
  return months === 'all' ? MAX_CLOSE_MONTHS : Math.max(1, Math.min(MAX_CLOSE_MONTHS, Number(months) || 12));
}

/** 쉼표로 나눈 목록 — 공백 제거·빈 칸 제외·중복 제거(처음 순서). 문자열이 아니면(없음·반복 키) 빈 목록. */
function uniqueList(q: string | undefined): string[] {
  return [...new Set((q ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
}

export const marketSettingsRoutes: RouteDef[] = [
  // ---- 시장 정보
  // 브로커 무관 USD/KRW 환율 — 토스→수출입은행 순(exchangeRateResolver.ts). 둘 다 실패해도 예외가 아니라 `{rate: null}` —
  // 화면은 그걸 보고 설정에 저장된 수동 환율로 마지막 폴백한다. `refresh=true`만 새로 받는다('1' 등은 캐시).
  {
    method: 'GET',
    path: '/market-info/exchange-rate/usd-krw',
    handler: async (req) => {
      const result = await resolveUsdKrwRate({ forceRefresh: req.query.refresh === 'true' });
      return ok(result ?? { rate: null });
    },
  },
  // 여러 종목의 월별 종가(대시보드 "월별 총 투자금 · 총 수입금" 카드가 그 달의 실제 종가로 평가금액을 계산) — 토스만 계좌 무관 일봉을 줘서
  // 종목 심볼 목록을 받는다. 심볼마다 따로 실패할 수 있어(상장폐지·오타·토스 미연동) fetchTossMonthlyClosePrices 자체가 실패 시 빈 배열.
  {
    method: 'GET',
    path: '/market-info/monthly-close-prices',
    handler: async (req) => {
      const months = parseCloseMonths(req.query.months);
      const symbols = uniqueList(req.query.symbols);
      const entries = await Promise.all(
        symbols.map(async (symbol): Promise<[string, MonthlyClosePrice[]]> => [symbol, await fetchTossMonthlyClosePrices(symbol, months)])
      );
      return ok(Object.fromEntries(entries));
    },
  },
  // 여러 달의 USD/KRW 월평균 환율(배당금을 "그 달의 평균 환율"로 환산) — 토스는 과거 환율이 없어 한국수출입은행이 유일한 소스.
  // 달마다 따로 실패할 수 있어(그 달 데이터 없음) 위와 같은 패턴.
  {
    method: 'GET',
    path: '/market-info/exchange-rate/monthly-avg',
    handler: async (req) => {
      const months = uniqueList(req.query.months);
      const entries = await Promise.all(
        months.map(async (month): Promise<[string, { rate: number; sampleCount: number } | null]> => [
          month,
          await fetchEximbankMonthlyAvgUsdKrwRate(month),
        ])
      );
      return ok(Object.fromEntries(entries));
    },
  },
  // 국내·미국 장 운영 상태(지금 세션, 오늘 휴장 여부) — 보유 종목 화면이 장이 닫혀 있으면 1분 자동 새로고침을 쉰다.
  {
    method: 'GET',
    path: '/market-info/market-status',
    handler: async () => ok(await getMarketStatus()),
  },

  // ---- 설정: 환율(수동)·증권사 자격증명
  {
    method: 'GET',
    path: '/settings/credentials',
    handler: async () => ok(Object.fromEntries(BROKER_IDS.map((b) => [b, hasCredential(b)]))),
  },
  {
    method: 'GET',
    path: '/settings/credential-fields',
    handler: async () => ok(CREDENTIAL_FIELDS),
  },
  // "증권사 연동 상태" 표에 계좌번호 같은 계좌 정보를 보여주기 위한 엔드포인트 — `secret: true`인 필드(appSecret 등)뿐 아니라
  // `kind !== 'account'`인 필드(appKey, Client ID 등 — 비밀은 아니지만 계좌 정보도 아님)도 뺀다. 그래서 KIS의 계좌번호/상품코드,
  // KB의 계좌번호처럼 "API 연동에 계좌 정보를 같이 입력해야 하는" 브로커에서만, 그 계좌 정보만 채워지고 나머지는 빈 객체.
  {
    method: 'GET',
    path: '/settings/credential-info',
    handler: async () => {
      const info: Partial<Record<BrokerId, Record<string, string>>> = {};
      for (const broker of BROKER_IDS) {
        if (!isApiBrokerId(broker) || !platform().credentials.has(broker)) continue;
        const spec = CREDENTIAL_FIELDS[broker].filter((f) => f.kind === 'account');
        if (spec.length === 0) continue;
        // 한 브로커를 못 풀어도(손상·다른 PC) 나머지는 보여 준다.
        const stored = await platform().credentials.get(broker).catch(() => null);
        if (!stored) continue;
        const nonSecret: Record<string, string> = {};
        for (const f of spec) {
          if (typeof stored[f.key] === 'string' && stored[f.key]) nonSecret[f.key] = stored[f.key];
        }
        if (Object.keys(nonSecret).length > 0) info[broker] = nonSecret;
      }
      return ok(info);
    },
  },
  // 저장·삭제의 부작용(접속 토큰 무효화·"밀려남" 기록 지우기)은 platform().credentials 구현 몫이다(데스크톱: credentials.ts).
  {
    method: 'POST',
    path: '/settings/credentials/:broker',
    handler: async (req) => {
      const { broker } = req.params;
      if (!isBrokerId(broker)) return fail(400, `지원하지 않는 증권사입니다: ${broker}`);
      const spec = CREDENTIAL_FIELDS[broker];
      if (spec.length === 0 || !isApiBrokerId(broker)) return fail(400, `${broker}는 아직 지원되지 않습니다.`);

      const fields = ((req.body as { fields?: unknown } | null | undefined)?.fields ?? {}) as Record<string, unknown>;
      const missing = spec.filter((f) => typeof fields[f.key] !== 'string' || !fields[f.key]);
      if (missing.length > 0) return fail(400, `다음 항목이 필요합니다: ${missing.map((f) => f.label).join(', ')}`);

      const trimmed = Object.fromEntries(spec.map((f) => [f.key, String(fields[f.key]).trim()]));
      try {
        await platform().credentials.set(broker, trimmed);
        clearCashBalances(broker);
      } catch (err) {
        if (err instanceof SecureStorageUnavailableError) return fail(409, err.message);
        throw err;
      }
      return noContent();
    },
  },
  // 저장한 키가 정말 통하는지 — 저장과 나눠 둔다: 실패해도(IP 미등록·네트워크) 키는 그대로 남고, 화면이 이유를 보여 준다.
  {
    method: 'POST',
    path: '/settings/credentials/:broker/verify',
    handler: async (req) => {
      const { broker } = req.params;
      if (!isBrokerId(broker)) return fail(400, `지원하지 않는 증권사입니다: ${broker}`);
      if (!isApiBrokerId(broker)) return fail(400, `${broker}는 아직 지원되지 않습니다.`);
      if (!platform().credentials.has(broker)) return fail(409, '저장된 API 키가 없습니다.');
      try {
        return ok({ accounts: await verifyCredential(broker) });
      } catch (err) {
        return toErrorReply(err);
      }
    },
  },
  {
    method: 'DELETE',
    path: '/settings/credentials/:broker',
    handler: async (req) => {
      const { broker } = req.params;
      if (!isBrokerId(broker)) return fail(400, `지원하지 않는 증권사입니다: ${broker}`);
      // CSV 전용은 저장된 키가 없다(저장 라우트가 막는다) — 지울 것 없이 204.
      if (isApiBrokerId(broker)) {
        await platform().credentials.clear(broker);
        clearCashBalances(broker);
      }
      return noContent();
    },
  },
  // 필요한 값만 골라 준다 — settings.json 전체를 그대로 돌려주면, 예전 버전이 평문으로 남긴 필드(eximbankAuthKey 등,
  // fx/eximbankKey.ts가 옮기기 전)까지 화면으로 나간다(2026-11-16 보안 점검).
  {
    method: 'GET',
    path: '/settings/fx-rate',
    handler: async () => ok({ usdKrwRate: getSettings().usdKrwRate ?? null }),
  },
  {
    method: 'POST',
    path: '/settings/fx-rate',
    handler: async (req) => {
      const { usdKrwRate } = (req.body ?? {}) as { usdKrwRate?: unknown };
      if (usdKrwRate !== null && (typeof usdKrwRate !== 'number' || usdKrwRate <= 0)) {
        return fail(400, 'usdKrwRate는 양수 또는 null이어야 합니다.');
      }
      return ok({ usdKrwRate: setUsdKrwRate(usdKrwRate).usdKrwRate ?? null });
    },
  },
];
