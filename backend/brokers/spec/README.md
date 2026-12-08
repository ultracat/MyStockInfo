# spec — 증권사 공식 명세 사본

한국어 | [English](README.en.md)

## 폴더 구성

- `watch.json` — 감시하는 증권사 API 목록
- `snapshots/` — 증권사 공식 명세 발췌와 `*-live.json` 응답 모양 기록(값 없이 필드 이름·형태만)
- `kis-catalog.json` — 한국투자증권 `koreainvestment/open-trading-api` 저장소 예제 발췌

## 명령

- `npm run spec:check` — 감시 대상 API의 명세 변경 확인
- `npm run spec:update` — 변경된 명세 스냅샷 갱신
- `npm run spec:types` — 스냅샷에서 타입 생성(`src/**/*Spec.gen.ts`, 응답 모양 기록에서 `src/liveFields.gen.ts`)
- `npm run kis:verify` — KIS 예제 카탈로그 검증
- `npm run kis:catalog` — KIS 예제 카탈로그 갱신
- `npm run kis:types` — KIS 카탈로그에서 타입 생성

## 권리

이 폴더의 자료는 각 증권사의 공식 문서·명세에서 발췌한 것으로 **MIT 라이선스
대상이 아니며, 권리는 각 증권사에 있습니다**(NOTICE 참조). 이 자료는 명세
변경 감시와 테스트에만 쓰이며 `spec/` 폴더는 npm 패키지에 들어가지 않습니다.

자세한 감시 절차는 [`../notes/명세감시.md`](../notes/명세감시.md)를 보세요.
