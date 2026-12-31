# backend — AI 연결 (읽기 전용 MCP 서버)

> 2026-12-31 추가. AI 앱(Claude Desktop·Claude Code 등)이 저장된 포트폴리오를 읽게 한다. 기본은 꺼짐. 요약·지도는 [../CLAUDE.md](../CLAUDE.md).

## 파일

- `src/aiConnection/settings.ts` — 설정(`ai-connection.json`)과 토큰(`ai-connection-secret.json`, `SealedValueStore`). 이상한 값은 안전한 쪽(꺼짐·비중만)으로 읽는다.
- `src/aiConnection/listener.ts` — HTTP 문. `src/aiConnection/protocol.ts` — MCP 메시지. `src/aiConnection/tools.ts` — 도구 다섯. `src/aiConnection/privacy.ts` — 이름·숫자 거르기.
- `src/aiConnection/index.ts` — 켜기·끄기·사용 횟수. `src/aiConnection/claudeDesktop.ts` — Claude Desktop 확장 파일. `src/routes/aiConnection.ts` — 설정 화면용 앱 API.
- 테스트 `test/aiConnection.test.ts`. 화면은 `frontend/notes/페이지-설정.md` "AI 연결 카드".

## 도구를 고칠 때 지킬 것

- **저장된 값만 읽는다.** `getUpcomingDividends`·`resolveUsdKrwRate`·월평균 환율 조회처럼 받기를 시작하는 함수는 금지 — 토스 토큰이 새로 나가면 휴대폰이 끊기고 NH는 보안 알림이 간다.
  대신 `storedUpcomingDividends`, `lastKnownUsdKrwRate`(메모리), `getCachedRate`(디스크)를 쓴다. 환율이 없으면 달러를 빼고 그 사실을 `notes`에 적는다.
- **쓰지 않는다.** 예외 하나: 백업 복원 뒤 매매·배당 파일을 처음 여는 것이 AI라면 앱이 원래 하는 옛 행 이관(`desktopPlatform.ts`)이 그때 한 번 돈다.
- **비중만 보내기의 기준은 "모든 수량·금액을 같은 배수로 늘려도 결과가 같다"** — 그러면 금액의 크기를 알아낼 수 없다. 테스트가 7.3배로 견준다. 새 칸이 이 성질을 깨면 넣지 않는다(예: 250만 원 공제를 뺀 세금 비율, 매도 건당 금액).
  - 비율은 소수 첫째 자리까지. 자세하면 공개 주가와 맞춰 종목끼리의 수량 비를 정수로 되짚기 쉽다(그래도 전체 크기는 알 수 없다).
  - `privacy.ts` `sealOutput`이 마지막에 한 번 더 막는다: `…Percent`·`year`·`stockCount`가 아닌 숫자가 있으면 결과를 통째로 버린다.
  - 수익률과 공개 주가로 **평균단가는 짐작할 수 있다**(화면의 금액 가리기도 수익률은 보인다). 금액·수량은 아니다.
- 화면의 금액 가리기(`getHideAmounts`)가 켜져 있으면 늘 비중만.
- 메모·직접 입력 자산 이름은 보내지 않는다. 종목 이름·별칭은 `privacy.text`/`accountName`으로만 낸다(제어 문자·이메일·경로·긴 숫자 제거). 별칭 속 사람 이름은 가려낼 수 없어 화면과 매뉴얼에 적었다.

## 문(listener.ts)

- 순서: Host → Origin(있으면 무엇이든 403) → 경로·메서드 → 토큰(해시끼리 상수 시간 비교) → 1분 120번 → JSON·64KB. 틀린 토큰은 1분 20번 뒤 429지만 **맞는 토큰은 막히지 않는다**.
- 포트는 24317 고정. AI 앱 설정에 적히는 값이라 바쁘면 옮기지 않고 이유를 보인다. 앱을 켤 때만 1초 간격으로 다섯 번 더 해 본다(재시작 때 옛 프로세스가 잠깐 쥐고 있을 수 있다).
- 토큰 파일 이름을 `<이름>-token.json`으로 지으면 안 된다 — 백업이 증권사 토큰으로 보고 비밀번호 복원 뒤 지운다.
- 남는 위험: MyStock이 꺼진 사이 다른 프로그램이 이 포트를 먼저 열면 AI 앱이 토큰을 그쪽에 보낸다(같은 PC에서만 가능). 같은 사용자 권한의 악성 프로그램은 AI 앱의 설정 파일에서 토큰을 읽을 수도 있다.

## 프로토콜과 클라이언트

- 지금 명세 2026-07-28(초기화 없음, `server/discover`, 헤더·본문 일치 검사)과 예전 2025-11-25·2025-06-18(`initialize`)을 같은 주소에서 받는다. 2025-03-26은 배치를 받아야 해서 뺐다.
- **Claude Code**는 이 주소에 바로 붙는다. **Claude Desktop**의 주소 커넥터는 Anthropic 클라우드에서 접속해 localhost에 닿지 못한다 → stdio 다리가 든 확장 파일(`.mcpb`)을 앱이 만들어 준다. Node는 Claude Desktop에 들어 있다.
  - 토큰은 파일에 없다. 설치할 때 붙여 넣고 `sensitive` 값으로 보관된다. npm의 `mcp-remote`를 안내하지 않는 이유: 토큰을 쥔 바깥 코드를 받아 실행하게 된다.
  - MyStock이 꺼져 있어도 다리는 `initialize`·`tools/list`에 답한다 — Claude Desktop은 시작할 때 한 번만 연결을 맺어서, 실패하면 MyStock을 나중에 켜도 다시 켤 때까지 못 쓴다.
- 확인한 것(2026-12-31, 가짜 데이터): Claude Code 2.1.358이 바로도 다리로도 `connected`에 도구 다섯을 봤다(로그인하지 않은 임시 설정이라 실제 대화는 안 했다). 공식 SDK 1.32.3과 2.6.0(자동·예전·새 명세 고정)이 도구를 불렀다. `mcpb validate` 통과.
- **확인하지 못한 것**: Claude Desktop에 실제로 설치하기, Windows, 설치본(패키징)에서 키체인으로 토큰 저장.
