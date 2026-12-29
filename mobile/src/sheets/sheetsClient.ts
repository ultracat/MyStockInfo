import { SHEET_TAB_TITLES, type SheetTab } from '@mystock/backend/core';

// PC가 내보낸 Google 시트 읽기 — `spreadsheets.values:batchGet` 한 번(네이티브 HTTP, Authorization Bearer). 폰은 쓰지 않는다(readonly 범위).
// 401이면 토큰을 버리고 비대화형으로 한 번 다시 받아 재시도 — 그래도 401이거나 권한 창이 필요하면 호출부가 "Google 다시 연결"을 보인다.
// 날짜 칸은 FORMATTED_STRING(사람이 시트에서 날짜를 고치면 Sheets가 날짜 값으로 바꾼다 — 기본값이면 일련번호가 와서 행 검증에 걸린다).
// 탭이 하나라도 없으면 batchGet 전체가 400이라, 그때만 탭 목록(메타데이터)을 받아 있는 탭만 다시 읽는다.
// 토큰·응답 내용은 로그·오류 문구에 넣지 않는다. 노트: mobile/notes/모바일-골격.md "Sheets 가져오기"

export const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

/** 읽는 탭 — 순서대로 batchGet `ranges`. */
export const READ_TABS: SheetTab[] = ['holdings', 'trades', 'dividends', 'accountLabels', 'snapshots', 'fxMonthly', 'watchlist', 'meta'];

/** 탭별 셀(문자열). 키가 없으면 시트에 그 탭이 없다. */
export interface SheetSnapshot {
  tabs: Partial<Record<SheetTab, string[][]>>;
}

export type SheetsReadErrorKind = 'auth' | 'notFound' | 'forbidden' | 'network' | 'server';

const MESSAGES: Record<SheetsReadErrorKind, string> = {
  auth: 'Google 권한이 만료되었거나 취소되었습니다. [Google 다시 연결]을 눌러 주세요.',
  notFound: '시트를 찾을 수 없습니다. 붙여 넣은 시트 주소(ID)를 확인해 주세요.',
  forbidden: '이 Google 계정으로는 시트를 볼 수 없습니다. PC에서 시트를 만든 계정으로 연결했는지 확인해 주세요.',
  network: '네트워크 오류로 시트를 읽지 못했습니다.',
  server: 'Google Sheets가 오류를 돌려주었습니다. 잠시 뒤 다시 시도해 주세요.',
};

export class SheetsReadError extends Error {
  constructor(
    readonly kind: SheetsReadErrorKind,
    readonly status?: number,
  ) {
    super(status ? `${MESSAGES[kind]} (HTTP ${status})` : MESSAGES[kind]);
    this.name = 'SheetsReadError';
  }
}

const ID_RE = /^[A-Za-z0-9_-]{20,100}$/;

/** 시트 주소 전체(`https://docs.google.com/spreadsheets/d/<ID>/edit…`) 또는 ID만 → ID. 알아볼 수 없으면 null. */
export function parseSpreadsheetId(input: string): string | null {
  const t = input.trim();
  if (t === '') return null;
  const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(t);
  if (m) return ID_RE.test(m[1]) ? m[1] : null;
  return ID_RE.test(t) ? t : null;
}

export interface ReadSheetDeps {
  fetch: typeof fetch;
  getToken(opts: { interactive: boolean }): Promise<string>;
  invalidateToken(): Promise<void>;
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? v : String(v as number | boolean);
}

export function batchGetUrl(id: string, tabs: SheetTab[]): string {
  const ranges = tabs.map((t) => `ranges=${encodeURIComponent(SHEET_TAB_TITLES[t])}`).join('&');
  return `${SHEETS_API_BASE}/${encodeURIComponent(id)}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
}

export async function readSheet(id: string, deps: ReadSheetDeps, opts: { interactive: boolean }): Promise<SheetSnapshot> {
  async function send(url: string, token: string): Promise<Response> {
    try {
      return await deps.fetch(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` } });
    } catch {
      throw new SheetsReadError('network');
    }
  }

  /** 401 → 토큰 버리고 비대화형으로 한 번 재시도. */
  async function get(url: string): Promise<unknown> {
    let res = await send(url, await deps.getToken({ interactive: opts.interactive }));
    if (res.status === 401) {
      await deps.invalidateToken();
      res = await send(url, await deps.getToken({ interactive: false }));
      if (res.status === 401) throw new SheetsReadError('auth', 401);
    }
    if (res.status === 404) throw new SheetsReadError('notFound', 404);
    if (res.status === 403) throw new SheetsReadError('forbidden', 403);
    if (res.status === 400) return BAD_REQUEST;
    if (!res.ok) throw new SheetsReadError('server', res.status);
    try {
      return (await res.json()) as unknown;
    } catch {
      throw new SheetsReadError('server', res.status);
    }
  }

  let tabs = READ_TABS;
  let body = await get(batchGetUrl(id, tabs));
  if (body === BAD_REQUEST) {
    // 탭이 빠진 시트(옛 PC 버전·지운 탭) — 있는 탭만 다시 읽는다.
    const meta = await get(`${SHEETS_API_BASE}/${encodeURIComponent(id)}?fields=sheets.properties.title`);
    if (meta === BAD_REQUEST) throw new SheetsReadError('server', 400);
    const titles = new Set(
      ((meta as { sheets?: Array<{ properties?: { title?: string } }> }).sheets ?? []).map((s) => s.properties?.title),
    );
    tabs = READ_TABS.filter((t) => titles.has(SHEET_TAB_TITLES[t]));
    if (tabs.length === 0) return { tabs: {} };
    body = await get(batchGetUrl(id, tabs));
    if (body === BAD_REQUEST) throw new SheetsReadError('server', 400);
  }

  const ranges = (body as { valueRanges?: Array<{ values?: unknown[][] }> }).valueRanges ?? [];
  const out: SheetSnapshot = { tabs: {} };
  tabs.forEach((tab, i) => {
    const values = ranges[i]?.values ?? [];
    out.tabs[tab] = values.map((row) => (Array.isArray(row) ? row.map(cellText) : []));
  });
  return out;
}

const BAD_REQUEST = Symbol('400');
