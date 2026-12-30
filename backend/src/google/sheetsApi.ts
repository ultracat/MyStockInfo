import { getValidAccessToken, invalidateAccessToken, reconnectAndGetAccessToken } from './oauth';
// 요청마다 15초 제한(본문까지) — brokers/src/util/fetchWithTimeout.ts.
import { fetchWithTimeout } from '@ultracat/korea-broker-api/util';

const BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

/** Google 오류 본문의 `error` — `status`는 'PERMISSION_DENIED' 같은 코드, 사유는 `details[]`(새 형식)나 `errors[]`(옛 형식)에 온다. */
interface GoogleErrorBody {
  message?: string;
  status?: string;
  details?: { reason?: string }[];
  errors?: { reason?: string }[];
}

class SheetsApiError extends Error {
  status: number;
  code: string | undefined;
  reasons: string[];
  constructor(status: number, message: string, body?: GoogleErrorBody) {
    super(message);
    this.status = status;
    this.code = body?.status;
    this.reasons = [...(body?.details ?? []), ...(body?.errors ?? [])].flatMap((d) => (d.reason ? [d.reason] : []));
  }
}

/** 403 PERMISSION_DENIED라도 이 사유면 "이 파일을 못 연다"가 아니라 설정·스코프·한도 문제다. */
const NOT_ABOUT_THE_FILE = new Set([
  'SERVICE_DISABLED',
  'accessNotConfigured',
  'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
  'insufficientPermissions',
  'rateLimitExceeded',
  'userRateLimitExceeded',
]);

/** 지금 계정으로 이 파일을 열 수 없다(없거나 권한 없음) — 저장해 둔 ID를 버려도 되는 경우만. */
function isNoAccessError(err: unknown): boolean {
  if (!(err instanceof SheetsApiError)) return false;
  if (err.status === 404) return true;
  return err.status === 403 && err.code === 'PERMISSION_DENIED' && !err.reasons.some((r) => NOT_ABOUT_THE_FILE.has(r));
}

async function rawFetch(path: string, init: RequestInit | undefined, token: string): Promise<any> {
  const res = await fetchWithTimeout(`${BASE_URL}${path}`, {
    ...init,
    label: 'Google Sheets',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: GoogleErrorBody };
    throw new SheetsApiError(
      res.status,
      body?.error?.message ? `Google Sheets API 오류: ${body.error.message}` : `Google Sheets API 요청 실패: ${res.status}`,
      body?.error
    );
  }
  if (res.status === 204) return null;
  return res.json();
}

/** Google이 403과 함께 이 정확한 문구를 줄 때가 "액세스 토큰은 살아있지만
 *  요청한 API에 필요한 스코프가 없다"는 뜻이다 — 코드의 `SCOPES`가 나중에
 *  추가/변경됐는데 그보다 먼저 연결해둔 오래된 refresh_token을 그대로 쓰고
 *  있을 때 전형적으로 발생한다(oauth.ts의 `reconnectAndGetAccessToken` 주석
 *  참고). 다른 403(예: 특정 스프레드시트에 대한 실제 권한 없음)까지 여기 걸리면
 *  안 되므로 이 정확한 메시지로만 판별한다. */
function isInsufficientScopeError(err: unknown): boolean {
  return err instanceof SheetsApiError && err.status === 403 && /insufficient authentication scopes/i.test(err.message);
}

/** 401(권한 없음)이 나면 캐시된 accessToken을 버리고 한 번만 더 시도한다 —
 *  `getValidAccessToken()`은 로컬에 기록된 만료 시각만 보고 캐시된 토큰을
 *  돌려주는데, 사용자가 Google 계정 설정에서 이 앱 접근 권한을 방금 취소한
 *  경우처럼 만료 시각은 안 지났지만 실제로는 이미 무효화된 토큰일 수 있다.
 *  이럴 땐 `invalidateAccessToken()`으로 캐시를 지운 뒤 다시 `getValidAccessToken()`을
 *  부르면 refresh_token으로 조용히 갱신되거나(정상 만료), refresh_token
 *  자체도 죽었으면(`invalid_grant`) oauth.ts가 자동으로 재로그인 플로우를
 *  띄우고 기다렸다가 새 토큰을 돌려준다 — 그래서 이 재시도가 실제로는
 *  "브라우저에서 다시 로그인한 뒤 이어서 진행" 결과를 받아오는 경우도 있다.
 *  **403 스코프 부족은 위 401과 원인이 달라 재시도 방법도 다르다** — access
 *  token을 갱신해봐야(401 경로) refresh_token에 없는 스코프가 생기지 않으므로,
 *  바로 `reconnectAndGetAccessToken()`으로 전체 재로그인(재동의 화면)을 띄운다. */
async function sheetsFetch(path: string, init?: RequestInit): Promise<any> {
  const token = await getValidAccessToken();
  try {
    return await rawFetch(path, init, token);
  } catch (err) {
    if (err instanceof SheetsApiError && err.status === 401) {
      await invalidateAccessToken();
      const freshToken = await getValidAccessToken();
      return rawFetch(path, init, freshToken);
    }
    if (isInsufficientScopeError(err)) {
      const freshToken = await reconnectAndGetAccessToken();
      return rawFetch(path, init, freshToken);
    }
    throw err;
  }
}

export interface SpreadsheetInfo {
  spreadsheetId: string;
  spreadsheetUrl: string;
}

export async function createSpreadsheet(title: string, tabTitles: string[]): Promise<SpreadsheetInfo> {
  const body = await sheetsFetch('', {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: tabTitles.map((t) => ({ properties: { title: t } })),
    }),
  });
  return { spreadsheetId: body.spreadsheetId, spreadsheetUrl: body.spreadsheetUrl };
}

/** 저장된 spreadsheetId가 여전히 유효한지(사용자가 Drive에서 지우지 않았는지)
 *  확인한다 — 404가 아닌 다른 오류(인증 만료 등)는 "없다"로 잘못 판단해 새
 *  스프레드시트를 만들어버리면 안 되므로 그대로 던진다. */
export async function spreadsheetExists(spreadsheetId: string, opts: { maybeOtherAccount?: boolean } = {}): Promise<boolean> {
  try {
    await sheetsFetch(`/${spreadsheetId}?fields=spreadsheetId`);
    return true;
  } catch (err) {
    if (err instanceof SheetsApiError && err.status === 404) return false;
    // 다른 계정의 파일은 404가 아니라 403이다 — 계정이 바뀌었을 수 있을 때만 "없다"로 본다.
    if (opts.maybeOtherAccount && isNoAccessError(err)) return false;
    throw err;
  }
}

/** 다시 연결한 뒤의 확인용 — 지금 계정으로 열 수 없으면(isNoAccessError) false, 그 밖의 오류는 던진다. */
export async function canAccessSpreadsheet(spreadsheetId: string): Promise<boolean> {
  try {
    await sheetsFetch(`/${spreadsheetId}?fields=spreadsheetId`);
    return true;
  } catch (err) {
    if (isNoAccessError(err)) return false;
    throw err;
  }
}

export async function ensureTab(spreadsheetId: string, title: string): Promise<void> {
  const meta = await sheetsFetch(`/${spreadsheetId}?fields=sheets.properties.title`);
  const existing = new Set<string>((meta.sheets ?? []).map((s: any) => s.properties?.title));
  if (existing.has(title)) return;
  await sheetsFetch(`/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title } } }] }),
  });
}

async function clearValues(spreadsheetId: string, range: string): Promise<void> {
  await sheetsFetch(`/${spreadsheetId}/values/${encodeURIComponent(range)}:clear`, { method: 'POST' });
}

/**
 * 탭의 행 수가 쓸 행보다 적으면 끝에 행을 더한다 — 새 탭은 행 수가 정해져 있고(보통 1,000행), 그보다 긴 값을 `values.update`로 쓸 때
 * 저절로 늘어나는지 공식 문서에 없다(2026-12-30 확인). 늘려 두면 어느 쪽이든 안전하다. 줄이지는 않는다.
 */
async function ensureRowCapacity(spreadsheetId: string, title: string, rows: number): Promise<void> {
  const meta = await sheetsFetch(`/${spreadsheetId}?fields=sheets.properties(sheetId,title,gridProperties.rowCount)`);
  const props = (meta.sheets ?? []).map((s: any) => s.properties).find((p: any) => p?.title === title);
  const rowCount = props?.gridProperties?.rowCount;
  if (typeof props?.sheetId !== 'number' || typeof rowCount !== 'number' || rowCount >= rows) return;
  await sheetsFetch(`/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests: [{ appendDimension: { sheetId: props.sheetId, dimension: 'ROWS', length: rows - rowCount } }] }),
  });
}

/** 시트 전체(범위를 탭 이름만으로 지정 — Sheets API가 이걸 "그 탭 전체"로
 *  해석한다)를 지운 뒤 A1부터 다시 쓴다. 매번 전체를 비우고 다시 쓰는 이유는
 *  이전 내보내기보다 행이 줄었을 때 마지막 행들이 stale하게 남지 않게 하기
 *  위해서다(CSV 내보내기가 매번 전체 파일을 새로 쓰는 것과 같은 이유). */
export async function writeValues(spreadsheetId: string, range: string, values: string[][]): Promise<void> {
  // 비우기 전에 — 행을 못 늘리면 이전 내용이 그대로 남는다.
  await ensureRowCapacity(spreadsheetId, range, values.length);
  await clearValues(spreadsheetId, range);
  if (values.length === 0) return;
  await sheetsFetch(`/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ range, values }),
  });
}

export async function readValues(spreadsheetId: string, range: string): Promise<string[][]> {
  const body = await sheetsFetch(`/${spreadsheetId}/values/${encodeURIComponent(range)}`);
  return (body.values ?? []) as string[][];
}

const DRIVE_BASE_URL = 'https://www.googleapis.com/drive/v3';

/** 로컬에 저장된 spreadsheetId가 없거나 더는 유효하지 않을 때(최초 연결,
 *  또는 예전 "연결 해제" 버그로 이미 중복 생성된 경우), 새로 또 만들기 전에
 *  이름이 정확히 일치하는 기존 스프레드시트가 있는지 찾는다 — drive.file
 *  범위라 이 앱이 만든(또는 이 앱으로 연) 파일만 검색된다(oauth.ts의 SCOPES 주석 참고). 여러 개
 *  찾으면(사용자가 수동으로 사본을 만든 경우 등) 가장 최근에 수정된 것을
 *  쓴다 — 사용자가 최근에 실제로 편집하고 있던 파일일 가능성이 가장 높다. */
export async function findSpreadsheetByName(title: string): Promise<SpreadsheetInfo | null> {
  const params = new URLSearchParams({
    q: `name = '${title.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`,
    fields: 'files(id,webViewLink,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '10',
  });
  const search = (token: string) =>
    fetchWithTimeout(`${DRIVE_BASE_URL}/files?${params.toString()}`, { headers: { Authorization: `Bearer ${token}` }, label: 'Google Drive' });

  const token = await getValidAccessToken();
  let res = await search(token);
  // 위 sheetsFetch와 같은 이유(캐시된 토큰이 만료 시각과 무관하게 이미 무효화된
  // 경우) — 캐시를 버리고 한 번만 더 시도한다.
  if (res.status === 401) {
    await invalidateAccessToken();
    const freshToken = await getValidAccessToken();
    res = await search(freshToken);
  }
  if (!res.ok) {
    // 구 refresh_token에 Drive 범위 동의가 없는 경우(범위 추가 전에 연결한
    // 사용자) 403이 날 수 있다 — 검색 실패로 새 파일을 만들어버리지 않고, 그냥
    // "못 찾음"으로 처리해 기존 동작(스프레드시트 새로 생성)으로 자연스럽게
    // 넘어가게 한다. 사용자가 재연결하면 다음부터는 정상적으로 검색된다.
    return null;
  }
  const body = (await res.json().catch(() => ({}))) as {
    files?: { id: string; webViewLink?: string; modifiedTime?: string }[];
  };
  const first = body.files?.[0];
  if (!first) return null;
  return { spreadsheetId: first.id, spreadsheetUrl: first.webViewLink ?? `https://docs.google.com/spreadsheets/d/${first.id}/edit` };
}
