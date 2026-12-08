# 개발자 사용법

한국어 | [English](usage.en.md)

`@ultracat/korea-broker-api`를 내 앱(Node.js 서버·데스크톱 앱의 메인 프로세스·CLI 등)에 붙이는 방법입니다.
붙이기 전에 내 키로 먼저 확인해 보려면 [try.md](try.md)를 보세요.

- [설치와 최소 예제](#설치와-최소-예제)
- [configureBrokers — 자격증명과 저장소 넣기](#configurebrokers--자격증명과-저장소-넣기)
- [BrokerAdapter — 증권사 공통 조회](#brokeradapter--증권사-공통-조회)
- [KB증권](#kb증권)
- [증권사별 함수](#증권사별-함수)
- [오류 처리](#오류-처리)
- [캐시와 다시 받기](#캐시와-다시-받기)
- [꼭 알아 둘 제약](#꼭-알아-둘-제약)
- [내 앱의 테스트에서](#내-앱의-테스트에서)
- [/util — 날짜·로그 가림·시간 제한 요청](#util--날짜로그-가림시간-제한-요청)

## 설치와 최소 예제

```bash
npm install @ultracat/korea-broker-api
```

Node.js 22 이상, 런타임 의존성 없음. CommonJS + 타입 정의(`.d.ts`)이고 ESM에서 `import`로도 쓸 수 있습니다.
**브라우저에서는 쓰지 마세요** — 앱키·시크릿이 노출되고, 증권사 API는 CORS를 허용하지 않습니다. 서버 쪽에서 부르세요.
예제는 ESM(`.mjs`·`.mts` 또는 `"type": "module"`)의 최상위 `await` 기준입니다 — CommonJS로 컴파일한다면 `async function main() { … }`으로 감싸세요.
TypeScript의 `moduleResolution`은 `node16`·`nodenext`·`bundler`를 권장합니다(예전 `node10`도 두 입구의 타입을 찾습니다).

```ts
import { configureBrokers, createEncryptedFileStore, createPlainFileStore, getAdapter } from '@ultracat/korea-broker-api';

configureBrokers({
  credentials: {
    get: async (broker) => (broker === 'kis'
      ? { appKey: process.env.KIS_APP_KEY!, appSecret: process.env.KIS_APP_SECRET!, accountNumber: '12345678', accountProductCode: '01' }
      : null),
    has: (broker) => broker === 'kis',
  },
  secretStore: createEncryptedFileStore({ dir: './data/tokens', key: process.env.TOKEN_KEY! }),
  cacheStore: createPlainFileStore({ dir: './data/cache' }).cacheStore,
});

const kis = getAdapter('kis');
for (const account of await kis.listAccounts()) {
  const p = await kis.getPortfolio(account.id);
  console.log(account.id, p.positions.length, p.totalMarketValueKrw);
}
```

## configureBrokers — 자격증명과 저장소 넣기

증권사 함수를 부르기 전에 **한 번** 부릅니다. 설정 전에 부르면 `BrokersNotConfiguredError`가 납니다.
라이브러리는 키·토큰을 어디에 두는지 모릅니다 — 세 가지를 넣어 주면 됩니다.

| 항목 | 모양 | 용도 |
|---|---|---|
| `credentials.get(broker)` | `Promise<Record<string,string> \| null>` | 그 증권사의 자격증명. 없으면 `null` |
| `credentials.has(broker)` | `boolean`(동기) | `adapter.isConfigured()`가 쓴다 |
| `secretStore(fileName)` | `{ read(): Promise<T\|null>, write(v): Promise<void>, remove(): void }` | **토큰** 저장 — 반드시 영속·비밀 |
| `cacheStore(fileName, initial)` | `{ read(): T, write(v): void }` | 다시 받으면 되는 캐시(휴장일 등) — 평문이어도 됨 |

### 자격증명 필드

증권사마다 필요한 값이 다릅니다. 정의는 `CREDENTIAL_FIELDS[broker]`에 있습니다 — `key`·`label`·`secret`(비밀 여부)·`placeholder`·`kind: 'account'`(계좌번호류).
입력 폼을 이 배열로 그리면 증권사가 늘어도 폼 코드를 고칠 필요가 없습니다.

```ts
import { CREDENTIAL_FIELDS } from '@ultracat/korea-broker-api';
for (const f of CREDENTIAL_FIELDS.toss) console.log(f.key, f.label, f.secret ? '(비밀)' : '');
// clientId Client ID / clientSecret Client Secret (비밀)
```

증권사별 값 목록은 [try.md의 표](try.md#3-실행)에도 있습니다.

### 토큰 저장소

- `createEncryptedFileStore({ dir, key })` — AES-256-GCM, 파일 0600, 원자적 쓰기. 폴더는 없을 때만 0700으로 만듭니다(이미 있는 폴더의 권한은 바꾸지 않음).
  키는 32바이트(Buffer 또는 **표준 base64** 문자열) — 파일에서 읽는다면 끝 줄바꿈을 지우세요(`.trim()`).
  키가 바뀌었거나 파일이 손상·변조되면 "토큰 없음"으로 보고 새로 발급합니다(경고 로그, 값은 찍지 않음).
  키 만들기: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` — **키는 토큰 파일 옆에 두지 마세요**(환경변수·OS 키체인·비밀 관리 서비스).
- `createPlainFileStore({ dir })` — 평문. 테스트·개발용 `secretStore`와 캐시용 `cacheStore`.
- 직접 만들어도 됩니다(DB·키체인 등). 저장(`write`)이 실패하면 경고 로그만 남기고 그 실행 동안은 메모리의 토큰을 씁니다(다시 발급하지 않음 — 다음 실행 때 한 번 더 발급될 뿐).
  토큰 파일 이름은 `<증권사>-token.json`입니다 — 저장 위치를 바꾸면 토큰을 새로 받게 되니(아래 제약) 한번 정하면 유지하세요.
  토스증권 토큰은 저장하지 않습니다(프로세스를 시작할 때마다 새로 받음 — 아래 제약).

자격증명이 바뀌면 그 증권사의 토큰·캐시를 버려야 합니다: `invalidateBrokerTokens(broker)`.

## BrokerAdapter — 증권사 공통 조회

`getAdapter(broker)`는 토스·한국투자·NH·키움·LS·DB증권에 같은 모양을 줍니다(`broker`: `'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db'`).
`ApiBrokerId` 타입에는 `'kb'`도 있지만 KB증권은 어댑터가 없어 `getAdapter('kb')`는 오류를 던집니다 — 아래 [KB증권](#kb증권) 함수를 쓰세요.

| 메서드 | 돌려주는 것 |
|---|---|
| `isConfigured()` | 자격증명이 있는지(동기) |
| `listAccounts({ includePaper? })` | `BrokerAccount[]` — `id`(다른 메서드에 넘김)·`accountNumber`·`accountType`(증권사가 주는 표시용 문구)·`paper` |
| `getPortfolio(accountId)` | `PortfolioOverview` — 합계(원화·달러), 예수금, `positions: HoldingPosition[]`, 일부 시장 실패 시 `failedMarkets` |
| `getTradeHistory?(accountId, { from, to })` | `TradeRecord[]` — 날짜는 `YYYY-MM-DD`(포함 범위). 없는 증권사는 메서드가 없음 |
| `getExchangeRate?(base, quote)` | `ExchangeRate` — 제공하는 증권사만 |
| `isPaperAccount?(accountId)` | 모의투자 계좌인지(NH) |

알아 둘 값:
- 금액은 숫자(원래 문자열인 증권사도 숫자로 바꿔 줍니다). `HoldingPosition`의 금액은 그 종목의 통화(`currency`) 기준입니다.
- `profitLossRate`는 비율입니다 — `0.1077` = 10.77%.
- **`failedMarkets`가 있으면 부분 결과**입니다(예: 국내는 성공, 해외 잔고는 실패 → `['US']`). 결과를 저장한다면 그 시장의 기존 기록은 지우지 마세요 —
  "미국 종목을 다 팔았다"로 읽으면 안 됩니다.
- 모의투자 계좌(NH)는 `listAccounts({ includePaper: true })`일 때만 오고 `paper: true`입니다. 실제 자산 합계에서는 빼세요. 모의투자 판정은 `accountType` 문구가 아니라 `paper`로 하세요.
- 한국투자·DB증권의 `listAccounts`는 **증권사를 부르지 않고** 자격증명의 계좌를 그대로 돌려줍니다(한국투자는 자격증명이 없으면 `[]`, DB는 자격증명이 없어도 계좌 하나).
  키가 맞는지는 `getPortfolio`로 확인하세요.
- 해외 조회만 실패하면 `getPortfolio`는 `failedMarkets: ['US']`를 붙입니다(한국투자·NH·키움·LS·DB). 한국투자·NH·DB증권의 `getTradeHistory`는 해외 매매내역이 실패하면
  국내만 돌려주고 경고 로그만 남깁니다(`TradeRecord[]`로는 부분 결과를 표시할 수 없습니다).

## KB증권

KB증권은 앱키가 계좌 하나에 묶여 있고 계좌 목록 API가 없어 `BrokerAdapter`가 아닙니다. 함수로 씁니다.

```ts
import { kb } from '@ultracat/korea-broker-api';
if (kb.isKbConfigured()) {
  const positions = await kb.fetchKbPortfolio();                       // HoldingPosition[]
  const trades = await kb.fetchKbTradeHistory('2026-01-01', '2026-01-31'); // TradeRecord[]
  const accountId = await kb.getKbLinkedAccountId();                   // 자격증명의 accountId(표시용)
}
```

매매내역은 한 번에 한 페이지만 받습니다(연속조회 미구현). 다음 페이지가 있으면 잘린 목록 대신 `KbHasMorePagesError`(`from`·`to`)를 던지니, 기간을 나눠 다시 부르세요.

```ts
import { fetchKbTradeHistory, KbHasMorePagesError, type TradeRecord } from '@ultracat/korea-broker-api';
import { addDays } from '@ultracat/korea-broker-api/util';

async function kbTrades(from: string, to: string): Promise<TradeRecord[]> {
  try {
    return await fetchKbTradeHistory(from, to);
  } catch (err) {
    if (!(err instanceof KbHasMorePagesError) || from === to) throw err;
    const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
    const mid = new Date((ms(from) + ms(to)) / 2).toISOString().slice(0, 10); // 기간을 반으로
    return [...(await kbTrades(from, mid)), ...(await kbTrades(addDays(mid, 1), to))];
  }
}
```

KB 함수는 캐시하지 않고 `forceRefresh`도 받지 않습니다. 응답에 결과(`dataBody`)가 없으면(오류 응답) 빈 목록 대신 오류를 던집니다.

## 증권사별 함수

공통 어댑터 밖의 조회(시세·일봉·배당 원천·종목 정보 등)는 증권사별 함수로 씁니다. 두 방식 모두 됩니다.

```ts
import { kis, fetchKisDomesticPrice } from '@ultracat/korea-broker-api';
const a = await kis.fetchKisDomesticPrice('005930');  // 네임스페이스
const b = await fetchKisDomesticPrice('005930');      // 이름 그대로(증권사 접두가 붙어 겹치지 않음)
```

어떤 함수가 있는지는 편집기 자동 완성(`toss.`·`kis.`…)이나 `.d.ts`를 보세요. 각 함수의 인자·반환 타입이 들어 있습니다.

## 오류 처리

| 오류 | 언제 | 할 일 |
|---|---|---|
| `BrokersNotConfiguredError` | `configureBrokers` 전에 호출 | 시작할 때 먼저 설정 |
| `BrokerCredentialsMissingError` | 그 증권사 자격증명이 없음 — `broker`·`label`·`fields` | 사용자에게 키 입력 안내(문구는 이 값으로 직접 만드세요) |
| `FetchTimeoutError`(`/util`) | 응답이 제한 시간 안에 안 옴 — `status`가 0 | 잠시 뒤 다시. `isBrokerApiError`에도 걸리니 **먼저** `isFetchTimeoutError(err)`로 가르세요 |
| 증권사 API 오류 | 증권사가 오류 응답 — `status`·`body`(클래스는 내보내지 않습니다) | `isBrokerApiError(err)`로 구분 |
| 증권사 API 오류, `status` 0 | NH·LS·DB증권 조회 요청의 연결 실패(시간 초과는 다른 증권사처럼 `FetchTimeoutError`로 옵니다) | 네트워크·증권사 점검 시간 확인 후 다시 |
| 증권사 API 오류, `body`가 빈 문자열 | 라이브러리가 판단한 실패 — NH·키움·LS·DB 연속조회 상한, KB 다음 페이지·`dataBody` 없음 | `err.message`를 보세요 |
| `KbHasMorePagesError` | KB증권 매매내역에 다음 페이지가 있음 — `from`·`to`(증권사 API 오류이기도 함) | 기간을 나눠 다시([KB증권](#kb증권)) |
| `TypeError`(`fetch failed`) | 토스·한국투자·키움·KB증권의 연결 실패, LS·DB증권 토큰 발급의 연결 실패 — Node `fetch` 오류가 그대로 옵니다 | 네트워크 확인 후 다시 |
| 일반 `Error` | 토스·한국투자증권 연속조회 상한·커서 반복, 응답 형식이 예상과 다름 | `err.message`를 보세요(기간을 줄이면 풀리는 경우가 많음) |

```ts
import { getAdapter, isBrokerApiError, BrokerCredentialsMissingError } from '@ultracat/korea-broker-api';
import { isFetchTimeoutError, redactText } from '@ultracat/korea-broker-api/util';

declare function showMessage(text: string): void; // 내 앱의 안내 함수

try {
  await getAdapter('toss').listAccounts();
} catch (err) {
  if (err instanceof BrokerCredentialsMissingError) showMessage(`${err.label} 키를 입력하세요(${err.fields})`);
  else if (isFetchTimeoutError(err)) showMessage('증권사 응답이 늦습니다. 잠시 뒤 다시 시도하세요.');
  else if (isBrokerApiError(err)) console.error(err.status, redactText(err.body)); // 본문에 계좌번호가 섞일 수 있어 가린다
  else throw err;
}
```

증권사 응답 본문을 로그에 남길 때는 **`redactText`·`shapeForLog`로 가리세요**. 계좌번호·금액이 섞여 올 수 있습니다.

## 캐시와 다시 받기

조회 결과는 짧게 캐시됩니다 — 기본 5초, 보유·예수금·환율과 대부분의 매매내역 30초(토스·한국투자 국내 매매내역은 5초), 입출금 요약(토스·NH) 1시간,
계좌 목록은 증권사에 따라 30초~1시간(NH 10분, 키움 1시간). 일부 시세·부가 조회는 따로 정한 시간을 씁니다. KB증권 함수는 캐시하지 않습니다.
화면 여러 곳에서 같은 조회를 해도 증권사에 한 번만 갑니다.
새로 받으려면 `{ forceRefresh: true }`를 넘기세요(`getPortfolio(id, { forceRefresh: true })`).

## 꼭 알아 둘 제약

- **`configureBrokers`는 프로세스 전역**입니다. 한 프로세스에서 같은 증권사 계정 둘을 동시에 쓸 수 없고, 패키지 사본이 둘 생기면(의존성 중복) 설정이 갈립니다.
- **토큰 규칙**(증권사 정책) — 토큰 저장소를 꼭 영속으로 두세요.
  - 토스증권: 계정당 유효 토큰 하나 — 같은 계정을 다른 프로그램과 동시에 쓰면 서로 끊습니다. 토스 토큰은 저장하지 않아 프로세스를 시작할 때마다 새로 받습니다.
  - 한국투자증권: 발급은 1분에 1회(`EGW00133`), 토큰은 약 24시간 유효 — 자주 다시 받지 말라고 안내하니 저장소를 비우거나 위치를 바꾸지 마세요.
  - NH투자증권: 새로 받을 때마다 계좌주에게 보안 알림.
  - 키움증권: 포털에 등록한 IP에서만 토큰이 발급되고 요청이 받아들여집니다. 토큰을 받은 IP와 요청 IP가 다르면(오류 8010) 토큰을 한 번 자동으로 다시 받고,
    그래도 실패하면 포털의 IP 등록을 확인하세요.
  - DB증권: 발급은 1분에 1회(공식 안내 — 실키로는 아직 미확인), 유효기간 안에 다시 받으면 같은 토큰.
- **속도 제한**은 라이브러리가 안에서 줄 세우고, 제한 응답이면 물러났다 다시 시도합니다. 여러 프로세스에서 같은 키를 쓰면 이 조절이 나뉘니 피하세요.
- 연속조회가 페이지 상한(200)에 닿으면 **오류를 던집니다**(토스·한국투자·NH·키움·LS·DB증권, 한국투자 국내 잔고 포함) — 잘린 목록을 정상 결과처럼 돌려주지 않습니다.
  같은 커서가 되돌아오면 토스·한국투자증권은 오류를 던지고, NH·키움·LS·DB증권은 거기서 멈춥니다(NH 공식 SDK와 같은 처리 — 정상적인 끝 신호일 수 있어서. 실키로는 아직 확인하지 못함).
  한국투자 배당일정(`fetchKisDividendSchedule`)은 응답에 연속조회 키가 없어 10페이지에서 던집니다 — 기간을 줄이거나 종목을 지정하세요.
  **KB증권 매매내역은 한 페이지만 받고, 다음 페이지가 있으면 `KbHasMorePagesError`를 던집니다**([KB증권](#kb증권)). 입출금 같은 매매 아닌 원장 줄은 뺍니다.
- **로그**: 라이브러리가 직접 `console.warn`·`console.error`·`console.debug`를 씁니다(앞에 `[kis]`·`[toss]` 같은 표시, 응답은 값 없이 모양만, 오류 문구의 긴 숫자열은 가림).
  로거를 넣는 기능은 아직 없습니다. 증권사 오류의 `body`는 원문이니 직접 로그에 남길 때는 `redactText`로 가리세요.
- 배당 원천 금액은 **세후**, `tax`는 원천징수액입니다.
- 0.x 동안은 minor 버전이 호환 깨짐을 뜻할 수 있습니다 — 올릴 때 [CHANGELOG.md](../CHANGELOG.md)를 보세요.

## 내 앱의 테스트에서

실키 없이 테스트하려면 메모리 저장소를 넣고, 증권사 호출은 `fetch`를 가로채거나 내 코드 쪽에서 어댑터를 바꿔 끼우세요.

```ts
import { configureBrokers, resetBrokersConfigForTest } from '@ultracat/korea-broker-api';

const tokens = new Map<string, unknown>();
configureBrokers({
  credentials: { get: async () => ({ appKey: 'test', appSecret: 'test' }), has: () => true },
  secretStore: (name) => ({
    read: async () => (tokens.get(name) as any) ?? null,
    write: async (v) => void tokens.set(name, v),
    remove: () => void tokens.delete(name),
  }),
  cacheStore: (_name, initial) => ({ read: () => initial, write: () => {} }),
});
// 테스트 사이에 설정을 지우려면: resetBrokersConfigForTest()
```

`resetBrokersConfigForTest`·`setNhMaxPagesForTest`·`setDefaultFetchTimeoutForTest`(`/util`, 요청 제한 시간 기본값 바꾸기)는 테스트 전용이며 **semver 보장 밖**입니다.

### 그 밖의 export(고급 — 0.x 동안 바뀔 수 있음)

- `isBrokersConfigured()` — `configureBrokers`를 이미 불렀는지.
- `API_BROKER_IDS` — `ApiBrokerId` 값 목록(`'kb'` 포함 — 어댑터가 없는 KB도 들어 있습니다).
- `withCache(key, ttlMs, fetcher, opts)` — 라이브러리가 쓰는 짧은 캐시 + 진행 중 요청 공유. 키는 `'<증권사>:'`로 시작합니다. 내부용에 가깝습니다.
- `invalidateCacheByPrefix(prefix)` — 그 접두로 시작하는 캐시를 버립니다. 자격증명이 바뀌었을 때는 이것 대신 `invalidateBrokerTokens(broker)`(토큰·캐시 둘 다)를 쓰세요.

## /util — 날짜·로그 가림·시간 제한 요청

```ts
import { kstToday, kstMonthsAgo, redactText, shapeForLog, fetchWithTimeout } from '@ultracat/korea-broker-api/util';
kstToday();                 // 'YYYY-MM-DD' — 서버 시간대와 상관없이 한국 날짜
kstMonthsAgo(3);            // 'YYYY-MM' — 한국 날짜 기준 3달 전(0이면 이번 달)
redactText('계좌 12345678901'); // 긴 숫자열을 가린 문자열
shapeForLog(response);      // 값 없이 모양(키·타입)만 — 응답 구조를 로그로 볼 때
await fetchWithTimeout(url, { timeoutMs: 10_000, label: '시세 조회' }); // 시간 초과면 FetchTimeoutError
```
