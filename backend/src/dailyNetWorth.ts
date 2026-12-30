// 순자산 하루 한 번 자동 기록(2026-12-31, 사용자 승인) — 대시보드를 열지 않은 평일에도 순자산 추이·주간 요약·보고서가 비지 않게.
//
// - **평일(KST) 장 마감 뒤(15:40~), 오늘 기록이 없을 때만** 적는다. 화면이 적은 기록은 덮어쓰지 않고, 나중에 화면이 다시 받으면 화면이 덮어쓴다.
// - 계산과 "빠진 것이 있으면 적지 않는다" 규칙은 화면과 같은 코드(`shared/netWorth.ts`). 증권사·계좌·시장·환율 하나라도 못 받으면 그날은 비워 둔다.
// - 조회는 화면이 부르는 코어 라우트 핸들러를 그대로 쓴다(저장소 write-through·밀려남 알림 포함). `refresh`를 붙이지 않는다.
// - **토스 토큰을 새로 받지 않는다** — 새로 받으면 휴대폰 연결이 끊긴다. 토스 키가 있는데 쓸 만한 토큰이 메모리에 없으면 건너뛰고 다음 확인(10분 뒤)에
//   다시 본다. 밀려난 증권사가 있으면 증권사를 부르지도 않는다. 다시 연결(`invalidateBrokerTokens`)은 사용자만 한다.
// - 실제 앱에서만 돈다(index.ts startServer). 테스트는 `maybeCaptureDailyNetWorth`를 직접 부르고, 휴대폰은 이 파일을 싣지 않는다.
import { kstMinuteOfDay, kstToday, kstWeekday } from '@ultracat/korea-broker-api/util';
import { hasUsableTossToken, isTossConfigured, type PortfolioOverview } from '@ultracat/korea-broker-api';
import { getBrokerAdapter, type BrokerId } from './brokerIds';
import { brokerResetCount, hasRevokedBroker } from './brokerRevokedNotice';
import { matchRoute } from './core/http';
import { brokerRoutes } from './core/routes/brokers';
import { listCashBalances } from './db/cashBalances';
import { listHoldings } from './db/holdingsStore';
import { getPlanner } from './db/planner';
import { listSnapshots, upsertSnapshot } from './db/portfolioSnapshots';
import { getSettings } from './db/settings';
import { resolveUsdKrwRate } from './exchangeRateResolver';
import { KNOWN_BROKERS } from './knownBrokers';
import { effectiveRate, liveCashOf, pickLiveRate, resolveCash, snapshotOf, stockTotals, summarizeCash, type LiveCash } from './shared/netWorth';

/** 정규장 마감(15:30) 뒤 종가가 자리 잡을 여유 10분. */
const START_MINUTE = 15 * 60 + 40;
const CHECK_MS = 10 * 60_000;
/** 못 적었으면(증권사 오류 등) 이만큼 뒤에 다시 — 계속 실패하는 증권사를 자주 부르지 않게. */
const RETRY_MS = 60 * 60_000;

/** 조회가 끝나기 전에 토큰이 만료돼 새로 발급되지 않게 — 이만큼은 남아 있어야 한다. */
const TOSS_TOKEN_MARGIN_MS = 10 * 60_000;

export type DailyNetWorthResult = 'recorded' | 'not-due' | 'exists' | 'revoked' | 'waiting' | 'no-token' | 'incomplete';

let lastAttemptAt: number | null = null;
let running: Promise<DailyNetWorthResult> | null = null;

/** 테스트용 — 다시 시도 간격을 잊는다. */
export function resetDailyNetWorth(): void {
  lastAttemptAt = null;
}

const hasRecord = (date: string) => listSnapshots().some((s) => s.date === date);

/** 조건이 맞으면 오늘 순자산을 적는다. 겹쳐 부르면 진행 중인 것을 같이 기다린다. */
export function maybeCaptureDailyNetWorth(now: number = Date.now()): Promise<DailyNetWorthResult> {
  running ??= capture(now).finally(() => {
    running = null;
  });
  return running;
}

async function capture(now: number): Promise<DailyNetWorthResult> {
  const day = kstWeekday(now);
  if (day === 0 || day === 6 || kstMinuteOfDay(now) < START_MINUTE) return 'not-due';
  const date = kstToday(now);
  if (hasRecord(date)) return 'exists';
  if (hasRevokedBroker()) return 'revoked';
  if (lastAttemptAt !== null && now >= lastAttemptAt && now - lastAttemptAt < RETRY_MS) return 'waiting';
  if (isTossConfigured() && !(await hasUsableTossToken({ minRemainingMs: TOSS_TOKEN_MARGIN_MS }))) return 'no-token';
  lastAttemptAt = now;

  const resets = brokerResetCount();
  let got: Awaited<ReturnType<typeof loadAll>>;
  try {
    got = await loadAll();
  } catch (e) {
    // 원인은 라우트가 이미 가려서 적었다 — 여기선 건너뛴 사실만
    console.warn(`[net-worth] 오늘 기록을 건너뜁니다: ${e instanceof Incomplete ? e.message : (e as Error)?.name}`);
    return 'incomplete';
  }
  // 받는 도중 키가 바뀌었거나 다시 연결했다 — 옛 계좌의 보유가 섞였을 수 있다
  if (brokerResetCount() !== resets) return 'incomplete';
  // 받는 동안 화면이 먼저 적었을 수 있다(여기부터 쓰기까지는 끊기지 않는다)
  if (hasRecord(date)) return 'exists';
  upsertSnapshot(snapshotOf({ date, ...got, manualAssets: getPlanner().manualAssets }));
  return 'recorded';
}

class Incomplete extends Error {}

async function get<T>(path: string, what: string): Promise<T> {
  const m = matchRoute(brokerRoutes, 'GET', path);
  if (!m) throw new Incomplete(`${what} 경로 없음`);
  const reply = await m.route.handler({ params: m.params, query: {}, body: undefined });
  if (reply.status !== 200) throw new Incomplete(`${what} 조회 실패(${reply.status})`);
  return reply.json as T;
}

/** 모든 증권사의 보유·예수금·환율 — 하나라도 빠지면 던진다(화면은 빠진 채 보이지만 기록은 하지 않는다, overviewStore.ts fetchAll과 같은 조건). */
async function loadAll() {
  const lines: Parameters<typeof stockTotals>[0] = [];
  const liveCash: LiveCash<BrokerId>[] = [];
  const unsupported: BrokerId[] = [];
  let accounts = 0;
  await Promise.all(
    KNOWN_BROKERS.map(async ({ id, displayName, hasApiIntegration }) => {
      if (!hasApiIntegration) {
        const rows = listHoldings({ broker: id });
        if (rows.length) unsupported.push(id);
        lines.push(...rows);
        return;
      }
      if (!getBrokerAdapter(id).isConfigured()) return;
      const list = await get<{ id: string }[]>(`/accounts/${id}`, `${displayName} 계좌 목록`);
      await Promise.all(
        list.map(async (a) => {
          const p = await get<PortfolioOverview>(`/holdings/${id}/${encodeURIComponent(a.id)}`, `${displayName} 보유`);
          if (p.failedMarkets?.length) throw new Incomplete(`${displayName} 일부 시장 조회 실패`);
          accounts++;
          lines.push(...p.positions);
          liveCash.push(liveCashOf(id, a.id, p));
        })
      );
    })
  );
  if (accounts === 0 && lines.length === 0) throw new Incomplete('연결된 증권사도 보유도 없음');
  const manual = getSettings().usdKrwRate;
  const fxRate = effectiveRate(manual, effectiveRate(manual, null) === null ? pickLiveRate(await resolveUsdKrwRate()) : null);
  const totals = stockTotals(lines, fxRate);
  if (totals.unconvertedUsdHoldings) throw new Incomplete('환율 없음');
  // 예수금만 못 받았으면 주식은 적고 총자산만 비운다(snapshotTotal)
  return { totals, fxRate, cash: summarizeCash(resolveCash(liveCash, listCashBalances(), []), unsupported) };
}

let started = false;
/** startServer가 부른다 — 첫 확인은 5분 뒤(시작 직후의 대시보드 받기가 먼저 적게), 그 뒤 10분마다. */
export function startDailyNetWorthSchedule(): void {
  if (started) return;
  started = true;
  const check = () => void maybeCaptureDailyNetWorth().catch((e) => console.warn(`[net-worth] 확인 실패: ${(e as Error)?.name}`));
  setTimeout(() => {
    check();
    setInterval(check, CHECK_MS).unref();
  }, 5 * 60_000).unref();
}
