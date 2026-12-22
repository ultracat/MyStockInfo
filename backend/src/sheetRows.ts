// 시트 행 ↔ 가져오기 입력 — 폰(mobile/src/sheets/sheetImport.ts)이 쓴다. google/sheetsSync.ts의 같은 이름 함수를 옮겨 온 것(같은 규칙).
// 코어에서 닿는 파일이라 순수 함수만 둔다(node:*·express 금지, test/coreNeutral.test.ts). ⚠ sheetsSync.ts는 아직 자기 사본을 쓴다 — 그 파일을 고치는 작업에서 여기를 import하게 바꿀 것(2026-12-22).

/** 시트 헤더에 없는 컬럼 이름(대소문자·앞뒤 공백 무시) — 폰은 하나라도 없으면 그 탭을 건너뛴다. 빈 탭(헤더도 없음)이면 전부. */
export function missingColumns(header: string[], rawRows: string[][]): string[] {
  const sheetHeader = (rawRows[0] ?? []).map((h) => String(h ?? '').trim().toLowerCase());
  return header.filter((h) => !sheetHeader.includes(h.toLowerCase()));
}

/** 시트의 헤더 행(맨 위)을 기준으로 컬럼을 찾아 객체 배열로 바꾼다 — CSV
 *  가져오기(frontend/src/csv.ts + 각 페이지의 onImportFile)가 헤더 이름으로
 *  컬럼을 찾는 것과 같은 방식이라, 사용자가 시트에서 컬럼 순서를 바꿔도 그대로
 *  동작한다. */
export function cellsToRecords(header: string[], rawRows: string[][]): Record<string, string>[] {
  if (rawRows.length === 0) return [];
  const [sheetHeader, ...dataRows] = rawRows;
  const colIndex = (name: string) => sheetHeader.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
  const indices = header.map((h) => colIndex(h));

  return dataRows
    .filter((r) => r.some((v) => (v ?? '').trim() !== ''))
    .map((r) => {
      const rec: Record<string, string> = {};
      header.forEach((h, i) => {
        const idx = indices[i];
        rec[h] = idx === -1 ? '' : (r[idx] ?? '');
      });
      return rec;
    });
}

const numOrUndefined = (v: string): number | undefined => {
  const t = v.trim();
  return t === '' ? undefined : Number(t);
};
const numOrNull = (v: string): number | null => {
  const t = v.trim();
  return t === '' ? null : Number(t);
};

/** 내보내기 때 토스 accountId를 실제 계좌번호로 바꿔치기(displayAccountId)한
 *  것의 역변환 — 시트에서 다시 가져올 때 실제 계좌번호를 Toss Open API가 요구하는
 *  accountSeq로 되돌려야 다음 라이브 동기화가 그대로 이어진다. 시트에 이미
 *  accountSeq("1")가 그대로 남아 있어도(과거 내보내기 결과, 수동 입력 등) 역맵에
 *  없으면 원래 값을 그대로 쓴다. */
export function internalAccountId(broker: string, accountId: string, tossReverseMap: Map<string, string>): string {
  return broker === 'toss' ? (tossReverseMap.get(accountId) ?? accountId) : accountId;
}

export function holdingsRowToInput(rec: Record<string, string>, tossReverseMap: Map<string, string>): Record<string, unknown> {
  const broker = (rec.broker ?? '').trim().toLowerCase();
  return {
    broker,
    accountId: internalAccountId(broker, (rec.accountId ?? '').trim(), tossReverseMap),
    symbol: (rec.symbol ?? '').trim(),
    quantity: Number((rec.quantity ?? '').trim()),
    averagePurchasePrice: Number((rec.averagePurchasePrice ?? '').trim()),
    lastPrice: numOrUndefined(rec.lastPrice ?? ''),
    purchaseAmount: numOrUndefined(rec.purchaseAmount ?? ''),
    marketValue: numOrUndefined(rec.marketValue ?? ''),
    // profitLossAmount/profitLossRate는 안 보낸다 — routes/holdingsStore.ts가
    // 이 두 필드를 항상 marketValue-purchaseAmount로 재계산하고 override를
    // 안 받으므로(위 참고), 시트에 사용자가 뭘 적어놨든 여기서 굳이 옮길 필요가
    // 없다.
    commission: numOrNull(rec.commission ?? ''),
    tax: numOrNull(rec.tax ?? ''),
    currency: (rec.currency ?? '').trim(),
    market: rec.market?.trim() || null,
    memo: rec.memo?.trim() || null,
  };
}

export function tradesRowToInput(rec: Record<string, string>, tossReverseMap: Map<string, string>): Record<string, unknown> {
  const broker = (rec.broker ?? '').trim().toLowerCase();
  return {
    broker,
    accountId: internalAccountId(broker, (rec.accountId ?? '').trim(), tossReverseMap),
    symbol: (rec.symbol ?? '').trim(),
    name: rec.name?.trim() || undefined,
    side: (rec.side ?? '').trim().toUpperCase(),
    quantity: Number((rec.quantity ?? '').trim()),
    price: Number((rec.price ?? '').trim()),
    amount: Number((rec.amount ?? '').trim()),
    currency: (rec.currency ?? '').trim(),
    executedAt: (rec.executedAt ?? '').trim(),
    commission: numOrNull(rec.commission ?? ''),
    tax: numOrNull(rec.tax ?? ''),
    id: rec.id?.trim() || undefined,
  };
}

export function dividendsRowToInput(rec: Record<string, string>, tossReverseMap: Map<string, string>): Record<string, unknown> {
  const broker = (rec.broker ?? '').trim().toLowerCase();
  const rawAccountId = rec.accountId?.trim() || undefined;
  return {
    broker,
    accountId: rawAccountId ? internalAccountId(broker, rawAccountId, tossReverseMap) : undefined,
    symbol: (rec.symbol ?? '').trim(),
    currency: (rec.currency ?? '').trim(),
    amount: Number((rec.amount ?? '').trim()),
    paidDate: (rec.paidDate ?? '').trim(),
    memo: rec.memo?.trim() || undefined,
    tax: rec.tax?.trim() || undefined,
  };
}

