import type { ApiBrokerId } from './types';

/**
 * Describes one credential input field for a broker — enough to render an input form and validate it.
 *
 * 증권사 자격증명 입력 필드 하나의 설명 — 이것만으로 입력 폼을 그리고 검사할 수 있다.
 */
export interface CredentialFieldSpec {
  /** Key in the credential map returned by `CredentialProvider.get` (e.g. `appKey`). / 자격증명 맵의 키. */
  key: string;
  /** Human-readable label (mostly Korean with the official English term). / 사람이 읽는 라벨. */
  label: string;
  /** `true` for secrets (app secret) that should be masked and never shown back. / 가려야 하는 비밀 값이면 `true`. */
  secret: boolean;
  /** Example input shown as a placeholder (fake values only). / 입력 예시(가짜 값). */
  placeholder?: string;
  /** Marks the field as account information (account number etc.), so the consumer can show which account is linked
   *  without exposing API key strings.
   *
   *  "이 필드가 계좌 정보다" 표시 — appKey/Client ID 같은 비밀 아닌 다른 필드와
   *  구분해서, 쓰는 쪽이 연동 상태를 보여 줄 때 API 키 문자열까지 노출하지 않고
   *  계좌번호류만 골라 보여 줄 수 있게. */
  kind?: 'account';
}

/**
 * The credentials each broker needs — callers can build an input form and
 * validate input from this alone. Add a broker here (and to registry.ts) and
 * callers that render these fields need no change.
 *
 * 증권사별로 받아야 하는 자격증명 필드 — 이것만 보고 입력 폼을 그리고 검사할 수 있다.
 */
export const CREDENTIAL_FIELDS: Record<ApiBrokerId, CredentialFieldSpec[]> = {
  toss: [
    { key: 'clientId', label: 'Client ID', secret: false },
    { key: 'clientSecret', label: 'Client Secret', secret: true },
  ],
  kis: [
    { key: 'appKey', label: '앱키 (App Key)', secret: false },
    { key: 'appSecret', label: '앱시크릿 (App Secret)', secret: true },
    { key: 'accountNumber', label: '계좌번호 (CANO, 8자리)', secret: false, placeholder: '12345678', kind: 'account' },
    { key: 'accountProductCode', label: '상품코드 (ACNT_PRDT_CD, 2자리)', secret: false, placeholder: '01', kind: 'account' },
  ],
  // NH투자증권(나무) — 계좌 목록 API(/n2/acctinfo)가 있어 계좌번호는 받지 않는다(토스와 같음).
  nh: [
    { key: 'appKey', label: '앱키 (App Key)', secret: false },
    { key: 'appSecret', label: '앱시크릿 (App Secret)', secret: true },
  ],
  // 키움증권 — 앱키가 계좌 하나에 묶이고 계좌번호조회(ka00001)가 그 번호를 알려줘서 계좌번호는 받지 않는다.
  // 포털의 시크릿키(secretkey)를 다른 증권사와 같은 appSecret 키로 저장한다.
  kiwoom: [
    { key: 'appKey', label: '앱키 (App Key)', secret: false },
    { key: 'appSecret', label: '시크릿키 (Secret Key)', secret: true },
  ],
  // LS증권 — 앱키가 계좌 하나에 묶이고 C계열 TR 응답이 그 계좌번호를 되돌려 줘서 계좌번호는 받지 않는다(키움과 같음).
  ls: [
    { key: 'appKey', label: '앱키 (App Key)', secret: false },
    { key: 'appSecret', label: '시크릿키 (App Secret Key)', secret: true },
  ],
  // DB증권 — 앱키가 계좌 하나에 묶이는데 API가 계좌번호를 알려주지 않는다 → 그 키를 받은 계좌번호를 적는다(DB로 보내지 않는 로컬 표시용,
  // KB의 accountId와 같은 성격). 비우면 계좌가 'DB' 하나로 보인다.
  db: [
    { key: 'appKey', label: '앱키 (App Key)', secret: false },
    { key: 'appSecret', label: '시크릿키 (App Secret)', secret: true },
    { key: 'accountNumber', label: '계좌번호 (이 키를 받은 계좌)', secret: false, placeholder: '123-45-678901', kind: 'account' },
  ],
  kb: [
    { key: 'appKey', label: 'appKey', secret: false },
    { key: 'appSecret', label: 'appSecret', secret: true },
    // KB Open API는 appKey/appSecret 자체가 계좌 하나에 이미 고정 바인딩되고
    // (계좌 목록 조회 API가 없음), 그 계좌번호를 API가 알려주지도 않는다 — 그래서
    // 이건 KB에 실제로 보내는 값이 아니라, 쓰는 쪽이 "이 자격증명이 어느 계좌인지"
    // 붙이는 라벨이다(kbClient.ts의 getKbLinkedAccountId).
    { key: 'accountId', label: '계좌번호 (API 연동된 계좌)', secret: false, placeholder: '123-45-678901', kind: 'account' },
  ],
};
