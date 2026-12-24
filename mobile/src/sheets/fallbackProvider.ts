import type { HoldingsFallbackProvider } from '@frontend/allHoldings';
import type { FallbackUsdKrwRateProvider } from '@frontend/fxLoader';
import type { FallbackSource } from '@frontend/lastLive';
import type { AccountLabel, BrokerId, StoredHolding } from '@frontend/types';
import type { UpcomingHoldingsFallback } from '@mystock/backend/core';
import type { SheetFallback } from './sheetImport';

// "PC 기준" 공급자(4단계 계획 작업 5) — 시트에서 받아 둔 API 증권사 보유(sheetFallback.json)와 PC 환율(googleSheets.json의 Meta usdKrwRate)을
// 화면 공용 코드(@frontend/allHoldings·fxLoader)에 주입한다(boot.ts). 언제 부를지(키 없음·증권사 전체 실패)는 공용 코드가 정한다.
// PC 행은 **그 행 자신의 출처**(지금 연결된 시트 또는 가져온 파일 — phoneFileImport.ts `isPcSourceValid`)가 아직 유효할 때만 쓴다. 연결을 해제했거나 다른
// 시트로 바꿨으면 파일은 남겨 두고 무시만 한다. 마지막에 반영한 출처(`currentPcSource`)와 비교하지 않는 까닭: 그 회차에 보유 탭을 건너뛰면 행은 이전
// 출처의 것인 채로 남고 화면도 "이전 데이터를 그대로 둡니다"라고 알린다(2026-12-25 — 전에는 보유가 통째로 사라졌다). PC 환율은 Meta 값이라 늘 마지막 출처의 것.
// PC 행의 계좌 id는 시트의 표시용 계좌번호(토스 "123-45-678901")인데 배당 기록·계좌 별칭·세금 유형은 내부 id(토스 accountSeq "1")로 붙는다 —
// 그대로 넘기면 "배당 포함 손익"에서 그 증권사 배당이 통째로 빠지고 별칭도 안 붙는다(2026-12-24). 그래서 넘길 때 별칭(`accountNumber` → `accountId`)으로
// 내부 id로 되돌린다(`toInternalAccountIds` — 배당 기록의 `resolveDividendAccountId`와 같은 규칙). 같은 행을 다가오는 배당(코어 `upcoming`)에도 준다.
//
// 마지막 조회 값(lastLive/lastLiveCache.ts — 이 기기가 그 증권사에서 마지막으로 직접 받아 남겨 둔 행)도 여기서 고른다. 우선순위:
//   실시간(공용 코드가 받았으면 여기를 부르지 않는다) > 마지막 조회 값(PC 값보다 새로울 때) > PC 기준.
//  - PC 값의 시각은 **PC가 그 증권사에서 받은 시각**(Meta `holdingsFetchedAt.*`)이다. 내보낸 시각으로 견주면, PC의 토스 연결이 며칠 전 끊겼어도 다른 데이터가
//    바뀌어 다시 내보낼 때마다 며칠 전 행이 "방금 것"이 되어 몇 시간 전에 직접 받은 값을 밀어냈다(2026-12-25). 시각이 없는 옛 시트·파일만 내보낸 시각으로.
//  - 'failed'(키는 있는데 그 증권사 전체 실패)일 때만 마지막 조회 값을 쓴다. 'no-key'는 늘 PC 기준(키를 지우면 보관한 값도 지운다).
//  - 시트가 연결돼 있지 않아도 마지막 조회 값은 쓴다(이 기능의 주된 쓰임 — Sheets 없이 밖에서 토스를 볼 때).
//  - 둘 중 하나만 돌려주므로 한 증권사의 마지막 조회 행과 PC 행이 합계에 같이 들어가지 않는다.
//  - 마지막 조회 값이 더 새롭고 그때 보유가 없었으면(빈 행) PC 행으로 내려가지 않는다 — 더 옛 값을 보이는 것이라서(공용 코드가 "없음"으로 본다).
// 환율도 같은 규칙 — 마지막 조회 환율(lastLive/lastLiveRate.ts)과 PC 환율 중 새로운 쪽. 시트가 없어도 마지막 조회 환율은 쓴다.
// 노트: mobile/notes/모바일-골격.md "PC 기준 대체"·"마지막 조회 값 보관"

export interface FallbackSources {
  /** sheetFallback.json(없으면 null). */
  readFallback(): SheetFallback | null;
  /** 대체 보유에 적힌 출처(시트 ID 또는 `'file'`)를 지금 써도 되는지. */
  isValidSource(sourceId: string | undefined): boolean;
  /** 지금 PC 값의 출처와 마지막 가져오기의 Meta — 환율에 쓴다. */
  readState(): { spreadsheetId: string | null; exportedAt: string | null; usdKrwRate: number | null };
  /** 그 증권사의 마지막 조회 값(없으면 null) — 주지 않으면 PC 기준만 쓴다. */
  readLastLive?(broker: BrokerId): { fetchedAt: string; rows: StoredHolding[] } | null;
  /** 이 기기가 마지막으로 받은 실시간 환율(없으면 null) — 주지 않으면 PC 환율만 쓴다. */
  readLastRate?(): { rate: number; fetchedAt: string } | null;
  /** 계좌 별칭(시트 AccountLabels에서 받은 것 — 토스 표시 번호 → accountSeq의 유일한 출처). */
  readLabels(): AccountLabel[];
}

/** PC 행의 표시용 계좌번호를 별칭의 내부 계좌 id로 되돌린다 — 맞는 별칭이 없으면 그대로(그 계좌는 배당·별칭이 붙지 않을 뿐 합계는 맞다). */
export function toInternalAccountIds<T extends { broker: string; accountId: string }>(rows: T[], labels: AccountLabel[]): T[] {
  const byNumber = new Map<string, string>();
  for (const l of labels) if (l.accountNumber) byNumber.set(`${l.broker}|${l.accountNumber}`, l.accountId);
  if (byNumber.size === 0) return rows;
  return rows.map((r) => {
    const id = byNumber.get(`${r.broker}|${r.accountId}`);
    return id !== undefined && id !== r.accountId ? { ...r, accountId: id } : r;
  });
}

export function createFallbackProviders(src: FallbackSources): {
  holdings: HoldingsFallbackProvider;
  usdKrwRate: FallbackUsdKrwRateProvider;
  /** 다가오는 배당(코어 upcomingDividends.ts `setUpcomingHoldingsFallback`)용 — 화면과 같은 PC 행. */
  upcoming: UpcomingHoldingsFallback;
} {
  /** `at`은 PC가 증권사에서 받은 시각(`source: 'pc-fetched'`), 모르면 내보낸 시각. */
  const pcRows = (broker: string): { at: string; source: FallbackSource; rows: SheetFallback['holdings'] } | null => {
    const fb = src.readFallback();
    // 출처가 유효한 행만 — 다른 시트로 바꿨거나 출처가 없는 옛 파일이면 다음 가져오기가 덮어쓸 때까지 쓰지 않는다.
    if (!fb?.exportedAt || !Array.isArray(fb.holdings) || !src.isValidSource(fb.spreadsheetId)) return null;
    const rows = fb.holdings.filter((h) => h.broker === broker);
    if (rows.length === 0) return null;
    const fetchedAt = fb.fetchedAt?.[broker];
    return { at: fetchedAt ?? fb.exportedAt, source: fetchedAt ? 'pc-fetched' : undefined, rows: toInternalAccountIds(rows, src.readLabels()) };
  };
  return {
    holdings: (broker, reason) => {
      const pcRaw = pcRows(broker);
      const pc = pcRaw ? { exportedAt: pcRaw.at, rows: pcRaw.rows as StoredHolding[], source: pcRaw.source } : null;
      if (reason !== 'failed') return pc;
      const last = src.readLastLive?.(broker) ?? null;
      if (!last) return pc;
      // PC 값의 시각을 읽을 수 없으면(NaN) 비교가 거짓이라 마지막 조회 값을 쓴다 — 시각을 아는 쪽.
      if (pc && new Date(pc.exportedAt).getTime() >= new Date(last.fetchedAt).getTime()) return pc;
      return { exportedAt: last.fetchedAt, rows: last.rows, source: 'last-live' };
    },
    // 다가오는 배당은 마지막 조회 값을 따로 받지 않는다 — 코어가 실시간 조회 때 써 둔 저장소 행과 PC 행 중 새로운 쪽을 이미 고른다(upcomingDividends.ts).
    upcoming: (broker) => {
      const pc = pcRows(broker);
      return pc ? { asOf: pc.at, rows: pc.rows } : null;
    },
    usdKrwRate: () => {
      const s = src.readState();
      const rate = s.usdKrwRate;
      const pc =
        s.spreadsheetId && s.exportedAt && typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? { rate, exportedAt: s.exportedAt } : null;
      const last = src.readLastRate?.() ?? null;
      if (!last || (pc && Date.parse(pc.exportedAt) >= Date.parse(last.fetchedAt))) return pc;
      return { rate: last.rate, exportedAt: last.fetchedAt, source: 'last-live' };
    },
  };
}
