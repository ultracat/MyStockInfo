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
- [공개 API 목록](#공개-api-목록)

## 설치와 최소 예제

```bash
npm install @ultracat/korea-broker-api
```

Node.js 22 이상, 런타임 의존성 없음. CommonJS + 타입 정의(`.d.ts`)이고 ESM에서 `import`로도 쓸 수 있습니다.
**브라우저에서는 쓰지 마세요** — 앱키·시크릿이 노출되고, 증권사 API는 CORS를 허용하지 않습니다. 서버 쪽에서 부르세요.
예제는 ESM(`.mjs`·`.mts` 또는 `"type": "module"`)의 최상위 `await` 기준입니다 — CommonJS로 컴파일한다면 `async function main() { … }`으로 감싸세요.
TypeScript의 `moduleResolution`은 `node16`·`nodenext`·`bundler`를 권장합니다(예전 `node10`도 세 입구(`.`·`/util`·`/stores`)의 타입을 찾습니다).
TypeScript로 쓴다면 `@types/node`도 설치하세요(`npm install -D @types/node`) — 타입 정의가 Node의 `Buffer`·`RequestInit`·`URL`·`Response`를 씁니다(`skipLibCheck` 없이도 검사되게).

```ts
import { configureBrokers, getAdapter } from '@ultracat/korea-broker-api';
import { createEncryptedFileStore, createPlainFileStore } from '@ultracat/korea-broker-api/stores';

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
| `secretStore(fileName)` | `{ read(): Promise<T\|null>, write(v): Promise<void>, remove(): void \| Promise<void> }` | **토큰** 저장 — 반드시 영속·비밀 |
| `cacheStore(fileName, initial)` | `{ read(): T, write(v): void }` | 다시 받으면 되는 캐시(휴장일 등) — 평문이어도 됨 |
| `tokenRevocation`(선택) | `Partial<Record<ApiBrokerId, 'reissue' \| 'throw'>>` | 만료 전 토큰이 거절될 때의 증권사별 정책 — 없으면 모두 `'reissue'`([아래](#토큰-무효화-정책--tokenrevocation)) |
| `fetch`(선택) | `typeof fetch` | 라이브러리의 모든 HTTP 요청에 쓸 구현(WebView 네이티브 HTTP 등) — 없으면 `globalThis.fetch`. 제한 시간용 `signal`을 무시하는 구현이면 제한 시간이 듣지 않는다 |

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

자격증명이 바뀌면 그 증권사의 토큰·캐시를 버려야 합니다: `await invalidateBrokerTokens(broker)`(비동기 — 저장소 `remove()`를 기다리고, 실패하면 오류를 올립니다. 캐시는 그 전에 이미 버립니다).

### 토큰 무효화 정책 — tokenRevocation

같은 키를 여러 곳(다른 기기·다른 프로세스)에서 쓰면, 한쪽이 토큰을 새로 받는 순간 다른 쪽 토큰이 죽는 증권사가 있습니다(토스증권).
기본(`'reissue'`)은 지금처럼 거절(401 등)을 받으면 새로 발급해 다시 시도합니다 — 그러면 두 곳이 서로의 토큰을 계속 죽입니다.
`'throw'`로 두면 **아직 만료 전인 토큰이 거절될 때** 발급하지 않고 `BrokerTokenRevokedError`(`broker`)를 던집니다.

- 그 뒤 그 증권사 호출은 자격증명을 읽거나 네트워크를 쓰지 않고 같은 오류를 바로 던집니다(동시에 거절된 요청들도 모두 같은 오류).
- 다시 연결하려면 `await invalidateBrokerTokens(broker)` — 밀려남이 풀리고 다음 호출이 새로 발급합니다. 사용자가 원할 때 부르세요(곧바로 부르면 다른 곳을 밀어냅니다).
- 우리 만료 시각이 이미 지난 토큰의 거절은 진짜 만료라 정책과 관계없이 다시 발급합니다.
- 정책은 호출마다 읽습니다 — `configureBrokers`를 다시 부르면 바로 반영됩니다. 적지 않은 증권사는 `'reissue'`입니다.

```ts
import { configureBrokers, getAdapter, invalidateBrokerTokens, BrokerTokenRevokedError, type BrokerDeps } from '@ultracat/korea-broker-api';

declare const deps: Omit<BrokerDeps, 'tokenRevocation'>; // 위의 credentials·secretStore·cacheStore
declare function askReconnect(): Promise<boolean>; // 내 앱의 안내 — "다른 곳에서 사용 중이라 연결이 끊어졌습니다. 다시 연결할까요?"

configureBrokers({ ...deps, tokenRevocation: { toss: 'throw' } });
try {
  await getAdapter('toss').listAccounts();
} catch (err) {
  if (err instanceof BrokerTokenRevokedError && (await askReconnect())) await invalidateBrokerTokens(err.broker);
  else throw err;
}
```

## BrokerAdapter — 증권사 공통 조회

`getAdapter(broker)`는 토스·한국투자·NH·키움·LS·DB증권에 같은 모양을 줍니다(`broker`: `'toss' | 'kis' | 'nh' | 'kiwoom' | 'ls' | 'db'`).
`ApiBrokerId` 타입에는 `'kb'`도 있지만 KB증권은 어댑터가 없어 `getAdapter('kb')`는 오류를 던집니다 — 아래 [KB증권](#kb증권) 함수를 쓰세요.

| 메서드 | 돌려주는 것 |
|---|---|
| `isConfigured()` | 자격증명이 있는지(동기) |
| `listAccounts({ includePaper? })` | `BrokerAccount[]` — `id`(다른 메서드에 넘김)·`accountNumber`·`accountType`(증권사가 주는 표시용 문구)·`paper` |
| `getPortfolio(accountId)` | `PortfolioOverview` — 합계(원화·달러), 예수금, `positions: HoldingPosition[]`, 일부 시장 실패 시 `failedMarkets` |
| `getTradeHistory?(accountId, { from, to })` | `TradeRecord[]` — 날짜는 `YYYY-MM-DD`(포함 범위). `settlementDate`(결제일)와 `filledAt`(체결 시각)은 응답에 있을 때만 채움(지금은 토스). 없는 증권사는 메서드가 없음 |
| `getExchangeRate?(base, quote)` | `ExchangeRate` — 제공하는 증권사만 |
| `isPaperAccount?(accountId)` | 모의투자 계좌인지(NH) |

알아 둘 값:
- 금액은 숫자(원래 문자열인 증권사도 숫자로 바꿔 줍니다). `HoldingPosition`의 금액은 그 종목의 통화(`currency`) 기준입니다.
- `profitLossRate`는 비율입니다 — `0.1077` = 10.77%.
- `previousClose`(전일 종가)·`dailyProfitLossAmount`(증권사가 알려 주는 일간 손익)는 선택 항목입니다 — 잔고 응답에 그 값이 있는 증권사만 채웁니다
  (토스: 일간 손익, KIS 국내: 전일 종가). 없으면 `undefined`/`null`이니 추정해서 채우지 마세요.
- **`failedMarkets`가 있으면 부분 결과**입니다(예: 국내는 성공, 해외 잔고는 실패 → `['US']`). 결과를 저장한다면 그 시장의 기존 기록은 지우지 마세요 —
  "미국 종목을 다 팔았다"로 읽으면 안 됩니다.
- 모의투자 계좌(NH)는 `listAccounts({ includePaper: true })`일 때만 오고 `paper: true`입니다. 실제 자산 합계에서는 빼세요. 모의투자 판정은 `accountType` 문구가 아니라 `paper`로 하세요.
- 한국투자·DB증권의 `listAccounts`는 **증권사를 부르지 않고** 자격증명의 계좌를 그대로 돌려줍니다(한국투자는 자격증명이 없으면 `[]`, DB는 자격증명이 없어도 계좌 하나).
  키가 맞는지는 `getPortfolio`로 확인하세요.
- 해외 조회만 실패하면 `getPortfolio`는 `failedMarkets: ['US']`를 붙입니다(한국투자·NH·키움·LS·DB). 한국투자·NH·DB증권의 `getTradeHistory`는 해외 매매내역이 실패하면
  국내만 돌려줍니다. 부분 결과인지 알려면 `getTradeHistory(accountId, range, { onFailedMarkets: (markets) => … })`를 쓰세요 — 그때 `['US']`로 한 번 부릅니다(다 받았으면 부르지 않습니다).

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
| `BrokerTokenRevokedError` | `tokenRevocation`이 `'throw'`인 증권사에서 만료 전 토큰이 거절됨(다른 곳의 새 발급으로 밀려남) — `broker`. `status`·`body`가 없어 `isBrokerApiError`는 `false` | 사용자에게 알리고, 다시 연결할 때 `invalidateBrokerTokens(broker)`([토큰 무효화 정책](#토큰-무효화-정책--tokenrevocation)) |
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

## 공개 API 목록

`@ultracat/korea-broker-api`와 `/util`·`/stores`가 내보내는 모든 이름입니다. 자세한 설명은 편집기에서 이름 위에 마우스를 올리면 나오는 JSDoc(영어 먼저, 그 아래 한국어)을 보세요.
증권사 함수는 네임스페이스로도 쓸 수 있습니다(`toss.fetchTossPrices`, `kis.…`). 테스트 전용이라고 적힌 이름은 semver 보장 밖입니다.

### 공통(설정·어댑터·저장소·오류·타입)

| 이름 | 종류 | 설명 |
|---|---|---|
| `configureBrokers` | 함수 | 자격증명·토큰 저장소·캐시 저장소를 넣습니다. 시작할 때 증권사 함수보다 먼저 한 번 부르세요(다시 부르면 바뀝니다). |
| `isBrokersConfigured` | 함수 | `configureBrokers`를 이미 불렀으면 `true`. |
| `BrokersNotConfiguredError` | 클래스 | `configureBrokers`를 부르기 전에 증권사 함수를 쓰면 던집니다. |
| `resetBrokersConfigForTest` | 함수 | 테스트 전용 — 넣은 의존성을 지워 설정 전 상태로 되돌립니다. semver 보장 밖. |
| `BrokerDeps` | 타입 | `configureBrokers`가 받는 것: `credentials`, `secretStore`(토큰), `cacheStore`(다시 받을 수 있는 데이터), 선택 `tokenRevocation`(토큰 무효화 정책). |
| `CredentialProvider` | 타입 | 증권사별 자격증명을 넘겨주는 쪽(`get`은 비동기, `has`는 동기). 증권사마다 필드 이름은 `CREDENTIAL_FIELDS`에 있습니다. |
| `AsyncKeyValueStore` | 타입 | 비밀 값 하나(접근 토큰)를 담는 비동기 저장소. 어떻게 저장·암호화할지는 쓰는 쪽이 정합니다. |
| `KeyValueStore` | 타입 | 다시 받으면 되는 캐시 값 하나(휴장일 등)를 담는 동기 저장소. 잃어도 괜찮습니다. |
| `getAdapter` | 함수 | `toss`·`kis`·`nh`·`kiwoom`·`ls`·`db`의 `BrokerAdapter`를 돌려줍니다. KB는 어댑터가 없어 함수를 직접 부릅니다. |
| `CREDENTIAL_FIELDS` | 상수 | 증권사마다 받아야 하는 자격증명 필드 — 이것만으로 입력 폼을 그리고 입력을 검사할 수 있습니다. |
| `CredentialFieldSpec` | 타입 | 자격증명 입력 필드 하나: `key`, `label`, 비밀 여부 `secret`, 선택 항목 placeholder와 `kind: 'account'` 표시. |
| `withCache` | 함수 | 고급 — fetcher 결과를 키별로 TTL 동안 캐시하고 진행 중 요청을 공유합니다. 실패는 캐시하지 않고, 키는 `'<증권사>:'`로 시작합니다. |
| `invalidateCacheByPrefix` | 함수 | 고급 — 접두로 시작하는 키의 캐시를 버립니다. 자격증명이 바뀌었을 때는 대신 `invalidateBrokerTokens`를 쓰세요. |
| `invalidateBrokerTokens` | 함수 | 자격증명을 저장·삭제한 뒤 `await`로 부릅니다 — 그 증권사의 토큰(메모리·비밀 저장소)과 캐시된 응답을 버립니다. 밀려남(`BrokerTokenRevokedError`)도 풉니다(= 다시 연결). |
| `ApiBrokerId` | 타입 | 증권사 id: `toss`·`kis`·`nh`·`kiwoom`·`ls`·`db`·`kb`(KB는 동기화 함수만 있고 `BrokerAdapter`는 없음). |
| `API_BROKER_IDS` | 상수 | `ApiBrokerId` 값 전체를 런타임 목록으로(`'kb'` 포함) — 입력 검사 등에. |
| `DividendSyncKind` | 타입 | 배당 후보의 종류: `dividend`(배당), `etfDistribution`(ETF 분배금), `taxRefund`(외화 세금환급). |
| `BrokerAccount` | 타입 | `BrokerAdapter.listAccounts`가 돌려주는 계좌 하나. |
| `HoldingPosition` | 타입 | 보유 종목 하나. 금액은 그 종목의 `currency`(국내 KRW, 미국 USD) 기준. |
| `PortfolioOverview` | 타입 | `getPortfolio`가 돌려주는 계좌 요약과 보유 종목. `*Krw`는 원화 합계, `*Usd`는 달러 합계 또는 `null`. |
| `ExchangeRate` | 타입 | 증권사가 알려주는 환율(`BrokerAdapter.getExchangeRate`). |
| `TradeRecord` | 타입 | `BrokerAdapter.getTradeHistory`가 돌려주는 체결 한 건. |
| `FetchOpts` | 타입 | 어댑터 메서드 공통 옵션: `forceRefresh`면 응답 캐시를 건너뜁니다. |
| `TradeHistoryOpts` | 타입 | `getTradeHistory` 옵션: `FetchOpts` + `onFailedMarkets`(일부 시장을 못 받았을 때 부름). |
| `BrokerAdapter` | 타입 | 증권사마다 구현하는 공통 인터페이스(계좌·잔고·매매내역 등). 증권사 API에 없는 데이터의 선택 메서드는 없습니다. |
| `isBrokerApiError` | 함수 | 증권사 API 오류(숫자 `status`, 문자열 `body`)인지 가리는 타입 가드. `FetchTimeoutError`도 걸립니다. |
| `BrokerApiError` | 타입 | 증권사 API 오류의 공통 모양: HTTP `status`와 응답 본문 원문 `body`. |
| `BrokerCredentialsMissingError` | 클래스 | 증권사 자격증명이 없을 때 던집니다. 안내 문구는 `broker`·`label`·`fields`로 직접 만드세요. |
| `BrokerTokenRevokedError` | 클래스 | 토큰 무효화 정책이 `'throw'`일 때 만료 전 토큰이 거절되면 던집니다(다른 곳의 새 발급으로 밀려남). `invalidateBrokerTokens(broker)`로 풀립니다. |

### 토스증권

| 이름 | 종류 | 설명 |
|---|---|---|
| `isTossConfigured` | 함수 | 토스증권 자격증명이 저장돼 있는지(동기, 있는지만 보고 복호화하지 않음). |
| `hasUsableTossToken` | 함수 | 지금 키의 토스 토큰이 메모리에 있고 만료 전인지(`minRemainingMs`로 남은 시간 지정). 발급도 네트워크도 하지 않습니다 — 새 발급으로 다른 곳의 토큰을 무효로 만들지 않으려는 백그라운드 작업용. |
| `fetchTossPrices` | 함수 | 국내·미국 종목 현재가를 한 번에(최대 200개, 계좌 무관) 받습니다. 5초 캐시. |
| `fetchTossStockInfo` | 함수 | 국내·미국 종목 기본 정보(종목명 등)를 한 번에(최대 200개, 계좌 무관) 받습니다. |
| `fetchTossExchangeRate` | 함수 | 통화쌍(예: USD→KRW)의 토스 환율을 숫자로 받습니다. 30초 캐시. |
| `tossDisplayName` | 함수 | 토스 종목의 표시 이름 — `name`이 티커 그대로면 `englishName`, 아니면 `name`. |
| `fetchTossDailyCandles` | 함수 | 최근 `days`일 일봉(실제 거래 가격)을 날짜 오름차순으로. 최대 3페이지, 페이지마다 4시간 캐시, 실패하면 던집니다. |
| `fetchTossPreviousClose` | 함수 | 등락률 계산용 직전 거래일 종가. 실패하면 던지지 않고 null. |
| `fetchTossLatestMonthlyCloses` | 함수 | 최신 일봉 한 페이지(약 9개월)에서 달마다 월말 종가(실제 가격)를 뽑습니다. 실패하면 던집니다. |
| `fetchTossMonthlyClosesBack` | 함수 | 일봉을 과거로 넘기며 최근 `months`개월치 월말 종가를 모읍니다. `reachedStart`면 더 과거 데이터가 없습니다. |
| `tossMonthlyCloseList` | 함수 | 월 → 종가 맵을 월 오름차순 목록으로 바꿉니다(순수 함수). |
| `fetchTossMarketCalendar` | 함수 | 국내·미국 장 운영 정보: 전일·당일·익일 영업일과 세션 시각(KST). 10분 캐시. |
| `fetchTossIndicatorDailyCandles` | 함수 | KOSPI·KOSDAQ·KR_BOND_* 지표 일봉(미국 지수 없음)을 최신순으로 최대 `pages`페이지. 4시간 캐시. |
| `fetchTossStockWarnings` | 함수 | 종목 하나의 매수 유의사항(없으면 빈 배열). 30분 캐시. |
| `fetchTossSectors` | 함수 | 토스 자체 산업 분류의 3단계 섹터 목록. 캐시 없음. |
| `fetchTossSectorStocks` | 함수 | 섹터에 속한 보통주(하위 섹터 포함, ETF 없음). 캐시 없음. |
| `fetchTossSectorEtfs` | 함수 | 섹터로 분류된 ETF(하위 섹터 미포함). 캐시 없음. |
| `fetchTossCashFlows` | 함수 | 모든 토스 계좌의 투자원금(은행 입출금·타사 이관)을 전체 거래내역으로 요약합니다. 1시간 캐시, 끝까지 못 받으면 던집니다. |
| `fetchTossDividendCandidates` | 함수 | 모든 토스 계좌의 배당 후보(세후)를 받아 분류합니다. 캐시 없음, 목록 하나라도 끝까지 못 받으면 던집니다. |
| `tossHeldShareClass` | 함수 | 토스 배당을 저장할 종목 코드를 고릅니다 — 토스는 우선주 배당을 보통주 코드로 주기 때문(순수 함수). |
| `TossDailyCandle` | 타입 | 일봉 하나 — 실제 거래 가격(수정주가 아님)을 숫자로, `date`는 거래일. |
| `MonthlyCloseMap` | 타입 | 월(`YYYY-MM`) → 그 달 마지막 거래일 봉의 종가. |
| `MonthlyClosePrice` | 타입 | 한 달의 종가 — 그 달 마지막 거래일 종가. |
| `TossExchangeRateResponse` | 타입 | 토스 환율 — 문자열 값을 숫자로 바꾼 것. |
| `TossIndicatorCandle` | 타입 | 시장 지표 일봉 하나 — 값은 토스 응답 그대로(문자열). |
| `TossSector` | 타입 | 토스 자체 산업 분류의 섹터 하나. |
| `TossStockWarning` | 타입 | 종목의 매수 유의사항 한 건(정리매매·단기과열·투자경고·VI 등). |
| `TossPriceItem` | 타입 | 종목 하나의 현재가 — 토스의 문자열 가격을 숫자로 바꾼 것. |
| `CashFlowSummary` | 타입 | 계좌 하나의 투자원금 요약 — 계좌 밖과 오간 현금만 셉니다. 이관 입고·출고는 금액 없이 건수만. |
| `CashFlowYear` | 타입 | 한 해(결제일 기준)의 계좌 밖 현금 흐름 — 통화별 금액. |
| `TossAccountCashFlowsBase` | 타입 | 토스 계좌 하나의 `CashFlowSummary`(`accountSeq`로 구분). 계좌 별칭은 쓰는 쪽이 붙입니다. |

### 한국투자증권(KIS)

| 이름 | 종류 | 설명 |
|---|---|---|
| `isKisConfigured` | 함수 | 한국투자증권 자격증명이 저장돼 있는지(동기, 키 검증·토큰 발급 없음). |
| `getKisAccountId` | 함수 | 저장된 자격증명으로 만든 KIS 계좌 id `CANO-상품코드`(예: `12345678-01`). 설정이 없으면 던집니다. |
| `fetchKisDomesticPrice` | 함수 | 6자리 코드로 국내 주식·ETF 현재가(원)를 받습니다(계좌 불필요). 없으면 null, 국내만. |
| `fetchKisDomesticBasePrice` | 함수 | 그날 등락률의 기준가(보통 전일 KRX 종가). 없으면 null, 10분 캐시. |
| `fetchKisStockName` | 함수 | 6자리 코드로 국내 주식·ETF 종목명을 마스터데이터에서 찾습니다. 없으면 null, 캐시 없음. |
| `fetchKisStockValuation` | 함수 | 국내 종목 투자지표(PER·PBR·EPS·BPS·시가총액·52주 고저·외국인 소진율). 없으면 null, 1분 캐시. |
| `fetchKisFinancialRatio` | 함수 | 국내 종목 연간 재무비율(최신순). KIS 재무 API가 2026-11-17 기준 실패 중이라 증권사 API 오류로 실패할 수 있습니다(`isBrokerApiError(err)`로 구분). |
| `fetchKisInvestOpinion` | 함수 | 기간 내 국내 종목 증권사 투자의견·목표가. 6시간 캐시. |
| `fetchKisNewsTitles` | 함수 | 국내 종목의 최신 뉴스·공시 제목(첫 페이지만). 10분 캐시. |
| `fetchKisEtfPrice` | 함수 | 국내 ETF/ETN 시세(NAV·추적오차·순자산·분배 주기). 없으면 null, 1분 캐시. |
| `fetchKisEtfComponents` | 함수 | 국내 ETF 요약과 구성 종목(비중 포함). 6시간 캐시. |
| `fetchKisBusinessDays` | 함수 | 국내 시장의 날짜 → 영업일 여부 맵. 그날 받은 결과를 다시 쓰고, 페이지 상한에 닿으면 던집니다. |
| `fetchKisDividendSchedule` | 함수 | 기준일 범위의 국내 시장 배당 일정(종목 지정 가능). 10페이지를 넘으면 던집니다. |
| `fetchKisPeriodRights` | 함수 | 기간 내 계좌 권리 내역(배당·ETF 분배금) 전체. 잘린 목록 대신 던집니다. |
| `fetchKisPeriodTradeProfit` | 함수 | 기간 내 KIS가 계산한 국내 매도별 실현손익(원화 문자열, 행을 더해 쓸 것). 페이지 상한에서 던집니다. |
| `fetchKisOverseasPeriodProfit` | 함수 | 기간 내 KIS가 계산한 미국 매도별 실현손익(원화 기준). 페이지 상한에서 던집니다. |
| `fetchKisOverseasPriceDetail` | 함수 | 미국 종목 상세(현재가·PER·PBR·시가총액·52주 고저) — NAS·NYS·AMS 순서로 시도, 없으면 null, 10분 캐시. |
| `fetchKisOverseasDividendRights` | 함수 | 미국 종목 하나의 배당 권리(현지 기준일 범위). 맞는 상품유형코드를 찾아 기억합니다. |
| `fetchKisOverseasIceRights` | 함수 | 미국 종목 하나의 ICE 권리 일정(발표된 미래 배당 포함). 한 번 요청, 최대 50건. |
| `fetchKisDividendCandidates` | 함수 | KIS 계좌의 국내 배당 후보(2000년부터, 원화)를 받아 분류합니다. `{ accountId, candidates, upcoming }`을 돌려줍니다. |
| `KisOverseasIceRight` | 타입 | ICE 권리 일정 한 행 — 날짜는 YYYYMMDD, 권리유형은 한글 `ca_title`, 주당 금액 없음. |
| `KisOverseasPeriodRight` | 타입 | 해외 기간별 권리 한 행 — 주당 달러 배당·현지 기준일, `dfnt_yn` N이면 미확정. |
| `KisRow` | 타입 | KIS TR 응답 블록의 행 타입(예: `KisRow<'TTTC8434R', 'output1'>`). 금액·수량은 문자열. |

### NH투자증권

| 이름 | 종류 | 설명 |
|---|---|---|
| `isNhConfigured` | 함수 | NH투자증권 자격증명이 저장돼 있는지(동기, 토큰 발급 없음 — 발급할 때마다 계좌 주인에게 보안 알림이 갑니다). |
| `fetchNhAccounts` | 함수 | 앱키에 연결된 NH 계좌 목록(`includePaper`가 아니면 실전만). 10분 캐시. |
| `fetchNhDomesticTradingPnl` | 함수 | 기간 내 NH 공식 국내 종목별 실현손익(원화, 국내·해외 통합 API의 국내분 — 목록은 `Output_0` 모양). 페이지 상한에서 던집니다. |
| `fetchNhOverseasTradingPnl` | 함수 | 기간 내 NH 공식 해외(미국) 종목별 실현손익(원화 환산, 통합 API의 해외분 — `iem_cd`는 티커). 페이지 상한에서 던집니다. |
| `fetchNhCashFlows` | 함수 | 모든 실전 NH 계좌의 투자원금을 2000년부터의 내역으로 요약합니다. 1시간 캐시. |
| `fetchNhDividendCandidates` | 함수 | 모든 실전 NH 계좌의 원화·달러 배당 후보(캐시 우회). 조회 하나라도 실패하면 던집니다. |
| `nhDomesticSymbol` | 함수 | NH 국내 종목코드를 정리합니다(`A` 접두 제거, 예: `A005930` → `005930`). |
| `nhNum` | 함수 | 숫자 또는 문자열(앞자리 0·쉼표·부호)로 오는 NH 숫자 필드를 읽습니다. 못 읽으면 0. |
| `setNhMaxPagesForTest` | 함수 | 테스트 전용 — NH 연속조회 페이지 상한(기본 200)을 바꿉니다. semver 보장 밖. |
| `NhAccount` | 타입 | NH 계좌: `accountNo`와 `type`(`01` 일반, `02` 주문대리인, `03` 모의투자). |
| `NhAccountCashFlowsBase` | 타입 | NH 계좌 하나의 원금 요약(원화)과 `accountSeq`/`accountNo`. 표시 이름은 쓰는 쪽이 붙입니다. |

### 키움증권

아직 실키로 확인하지 못했습니다.

| 이름 | 종류 | 설명 |
|---|---|---|
| `isKiwoomConfigured` | 함수 | 키움증권 자격증명이 저장돼 있는지(동기, 키 검증·토큰 발급 없음). |
| `fetchKiwoomAccountNo` | 함수 | 키움 앱키에 묶인 계좌 하나의 10자리 계좌번호. 1시간 캐시. |
| `fetchKiwoomTransactions` | 함수 | 종류(`tp`)·상품(`gdsTp`)별 위탁종합거래내역을 1년 단위로 나눠 받습니다. 30초 캐시. |
| `fetchKiwoomDomesticRealized` | 함수 | 기간 내 키움 공식 국내 매도별 실현손익(원화). 캐시 없음. |
| `fetchKiwoomUsRealized` | 함수 | 기간 내 키움 공식 미국 매도별 실현손익(원화로 요청). 캐시 없음. |
| `fetchKiwoomDividendCandidates` | 함수 | 계좌번호와, 2015년부터의 입금 내역에서 찾은 원화·달러 배당 후보(캐시 우회). |
| `KiwoomDividendCandidate` | 타입 | `fetchKiwoomDividendCandidates`가 돌려주는 배당 후보 한 건(종목, 원화/달러, 세후 금액, 세금, 지급일, 종류). |
| `mapKiwoomDomesticRealized` | 함수 | 국내 실현손익 행을 `{ date, symbol, name, quantity, sellAmount, buyAmount, realized, fee, tax }`로 바꿉니다(비용 차감 후). |
| `mapKiwoomUsRealized` | 함수 | 미국 실현손익 행을 같은 모양으로 바꿉니다. `realized`는 비용 차감 후로 가정, `tax`는 0. |
| `summarizeKiwoomCashFlows` | 함수 | 입출금 행으로 원화 원금 요약을, 입출고 행으로 이관 건수를 만듭니다. |

### LS증권

아직 실키로 확인하지 못했습니다.

| 이름 | 종류 | 설명 |
|---|---|---|
| `isLsConfigured` | 함수 | LS증권 자격증명이 저장돼 있는지(동기, 키 검증·토큰 발급 없음). |
| `fetchLsDividendCandidates` | 함수 | 계좌번호(`accountId`)와, 2015년부터의 계좌 원장에서 찾은 원화 배당 후보(달러 배당 없음, 캐시 우회). |
| `LsDividendCandidate` | 타입 | `fetchLsDividendCandidates`가 돌려주는 배당 후보 한 건(지금은 원화만). |

### DB증권

아직 실키로 확인하지 못했습니다.

| 이름 | 종류 | 설명 |
|---|---|---|
| `isDbConfigured` | 함수 | DB증권 자격증명이 저장돼 있는지(동기, 키 검증·토큰 발급 없음). |
| `fetchDbDomesticBalance` | 함수 | 국내 잔고만 조회(합계와 종목, 증권사 응답 필드 그대로). 요청이 한 갈래라 키가 통하는지 확인할 때 토큰을 한 번만 받는다. |
| `fetchDbDividendCandidates` | 함수 | 계좌 id와, 2015년부터의 국내·해외 거래내역에서 찾은 원화·달러 배당 후보(캐시 우회). |
| `DbDividendCandidate` | 타입 | `fetchDbDividendCandidates`가 돌려주는 배당 후보 한 건(원화/달러). |

### KB증권

| 이름 | 종류 | 설명 |
|---|---|---|
| `isKbConfigured` | 함수 | KB증권 자격증명이 저장돼 있는지(동기, 있는지만 봄). |
| `getKbLinkedAccountId` | 함수 | KB 자격증명에 저장된 `accountId` 라벨(없으면 null) — KB로 보내지 않는 표시용 값입니다. |
| `fetchKbPortfolio` | 함수 | KB 앱키에 묶인 계좌 하나의 보유 종목. 캐시 없음, 실제 보유 데이터로는 필드 대응을 아직 확인하지 못했습니다. |
| `fetchKbTradeHistory` | 함수 | 기간 내 매수·매도를 원장 한 페이지에서 받습니다. 다음 페이지가 있으면 `KbHasMorePagesError`를 던집니다. |
| `fetchKbStockName` | 함수 | 종목코드로 한글 종목명을 찾습니다. 실패하면 던지지 않고 null. |
| `KbHasMorePagesError` | 클래스 | 다음 페이지가 있을 때 `fetchKbTradeHistory`가 던집니다. `from`/`to`로 기간을 나눠 다시 부르세요. |

### `/stores`

Node 전용(파일 사용) — 폰·번들러 쪽에서는 이 하위 경로를 가져오지 마세요.

| 이름 | 종류 | 설명 |
|---|---|---|
| `createEncryptedFileStore` | 함수 | `BrokerDeps.secretStore`로 쓸 AES-256-GCM 암호화 파일 저장소를 만듭니다. 복호화할 수 없는 파일은 `null`로 읽혀 토큰을 다시 받습니다. |
| `createPlainFileStore` | 함수 | 암호화하지 않는 JSON 파일 저장소(`secretStore`·`cacheStore`)를 만듭니다 — 테스트·개발용 또는 캐시 저장소로만. |
| `EncryptedFileStoreOptions` | 타입 | `createEncryptedFileStore` 옵션: 토큰 폴더 `dir`과 32바이트 `key`. |
| `PlainFileStore` | 타입 | `createPlainFileStore`가 돌려주는 것: `secretStore`·`cacheStore` 함수. |

### `/util`

| 이름 | 종류 | 설명 |
|---|---|---|
| `kstToday` | 함수 | `now`의 한국(KST) 날짜 `YYYY-MM-DD` — 컴퓨터 시간대와 무관. |
| `kstTodayCompact` | 함수 | `now`의 한국 날짜 `YYYYMMDD` — 증권사 API 요청 형식. |
| `kstHour` | 함수 | `now`의 한국 시각 '시'(0~23). |
| `kstWeekday` | 함수 | `now`의 한국 요일(0=일 … 6=토). |
| `kstMinuteOfDay` | 함수 | `now`의 한국 자정부터 지난 분(0~1439) — 장 시간 확인 등에. |
| `kstMonthsAgo` | 함수 | 한국 날짜 기준 `n`달 전의 `YYYY-MM`(`0`이면 이번 달). |
| `addDays` | 함수 | `YYYY-MM-DD`·`YYYYMMDD` 날짜에 날짜 수(음수 가능)를 더해 `YYYY-MM-DD`로. |
| `weekdayOf` | 함수 | `YYYY-MM-DD`·`YYYYMMDD` 날짜의 요일(0=일 … 6=토). |
| `daysInMonth` | 함수 | 그 달의 일수(`month`는 1~12). |
| `compactYmd` | 함수 | `YYYY-MM-DD`를 `YYYYMMDD`로. |
| `describeShape` | 함수 | 값은 모두 버리고 모양(키·타입·길이)만 남깁니다 — 로그용. |
| `shapeForLog` | 함수 | `describeShape(value)`를 로그 한 줄용 JSON 문자열로. |
| `maskDigitRuns` | 함수 | `minDigits`(기본 6)자리 이상 숫자열(계좌번호·금액·날짜·코드)을 `#`로 가립니다. |
| `redactText` | 함수 | 오류 본문 같은 자유 텍스트를 로그용으로 가립니다 — 숫자열을 가리고 잘라 냄(기본 500자). |
| `fetchWithTimeout` | 함수 | 본문까지 제한 시간(기본 15초)을 건 `fetch`. 시간 초과면 `FetchTimeoutError`를 던집니다. |
| `isFetchTimeoutError` | 함수 | `FetchTimeoutError`인지 가리는 타입 가드. |
| `FetchTimeoutError` | 클래스 | `fetchWithTimeout`이 시간 초과 때 던집니다. `status` 0·`body` `''`이고 메시지에 URL은 없습니다. |
| `FetchWithTimeoutInit` | 타입 | `RequestInit`에 `timeoutMs`와 오류 메시지용 `label`을 더한 것. |
| `DEFAULT_FETCH_TIMEOUT_MS` | 상수 | `fetchWithTimeout`의 기본 제한 시간(ms, 15초). |
| `setDefaultFetchTimeoutForTest` | 함수 | 테스트 전용 — 기본 제한 시간을 바꿉니다(`null`이면 15초로). semver 보장 밖. |
