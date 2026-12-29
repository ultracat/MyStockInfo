import { appStore } from '../core/platform';

/** 하루에 한 번(앱 진입 시) 프론트가 이미 계산해둔 전체 브로커/계좌 합산
 *  KRW 환산 총액을 그대로 받아 기록해두는 시계열 — 서버가 이 합산을 다시
 *  계산하지 않는다(Overview.tsx가 이미 하고 있는 걸 중복 구현하지 않으려는
 *  의도, `frontend/notes/페이지-대시보드-보유종목.md`의 Overview.tsx 절 참고). "매월 보유종목 투자금
 *  대비 수익률" 카드(매매내역에서 수량만 재구성하는 근사치)와 달리, 이건 그
 *  날 실제로 계산된 값을 그대로 남겨두는 거라 완전히 정확하지만 이 기능을 쓰기
 *  시작한 날부터만 쌓인다(과거 소급 불가). */
export interface SnapshotRecord {
  date: string; // YYYY-MM-DD
  totalMarketValueKrw: number;
  totalPurchaseAmountKrw: number;
  totalProfitLossKrw: number;
  /** 총자산(주식 + 예수금 + 직접 입력 자산 − 대출) — **온전히 아는 날만** 있다(2026-12-30부터, 소급하지 않는다). 규칙은 frontend `calc/totalAssets.ts`. */
  totalAssetsKrw?: number;
}

function store() {
  return appStore<SnapshotRecord[]>('portfolio-snapshots.json', []);
}

export function listSnapshots(): SnapshotRecord[] {
  // read()는 JsonStore 캐시와 공유되는 배열이라 제자리 정렬하면 캐시가 바뀐다 — 복사해서 정렬한다.
  return [...store().read()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** 같은 날짜가 이미 있으면 덮어쓴다 — 하루에 앱을 여러 번 열어도 그 날짜 한
 *  행으로 수렴하고, 지난 날짜는 다시 안 바뀐다(이미 지나간 날의 "그날 실제
 *  값"이 나중에 달라질 이유가 없음). 총자산은 이번에 모르면(없음) 주식 평가금액이 그대로일 때만 같은 날 앞서 남긴 값을 두고
 *  (달라졌으면 아침 총자산과 저녁 주식이 한 행에 섞인다 — 뺀다), `null`이면 지운다. */
export function upsertSnapshot({ totalAssetsKrw, ...base }: Omit<SnapshotRecord, 'totalAssetsKrw'> & { totalAssetsKrw?: number | null }): SnapshotRecord {
  let record: SnapshotRecord = base;
  store().update((current) => {
    const prev = current.find((s) => s.date === base.date);
    const kept = prev?.totalMarketValueKrw === base.totalMarketValueKrw ? prev.totalAssetsKrw : undefined;
    const total = totalAssetsKrw === undefined ? kept : totalAssetsKrw;
    record = typeof total === 'number' ? { ...base, totalAssetsKrw: total } : base;
    const idx = current.findIndex((s) => s.date === record.date);
    if (idx === -1) return [...current, record];
    const next = [...current];
    next[idx] = record;
    return next;
  });
  return record;
}

/** 폰의 Sheets 반영 전용(mobile/src/sheets/sheetImport.ts) — 스냅숏 전체를 시트 내용으로 바꾼다(설계 5-1: 폰은 스냅숏을 쓰지 않고 시트가 유일한 출처).
 *  같은 날짜가 여러 번이면 마지막 것. 데스크톱은 부르지 않는다. */
export function replaceAllSnapshots(records: SnapshotRecord[]): void {
  const byDate = new Map<string, SnapshotRecord>();
  for (const r of records) byDate.set(r.date, { ...r });
  store().write([...byDate.values()]);
}
