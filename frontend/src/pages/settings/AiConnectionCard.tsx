import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { downloadBlob } from '../../csv';
import CardNotice from '../../components/CardNotice';
import Hint from '../../components/Hint';
import { usePageActive } from '../../pageActivity';
import type { AiConnectionStatus } from '../../types';
import { copyText } from './copyText';
import { errorText, useCardNotice } from './notify';

const POLL_MS = 5_000;
const WARNING =
  'AI 연결을 켤까요?\n\nAI 앱이 읽은 내용(종목 이름, 비중, 수익률 등)은 그 AI를 만든 회사의 서버로 전송됩니다. 보낸 뒤에는 MyStock이 지울 수 없습니다.\n\n금액을 빼고 보내도, 비중 구간과 공개된 주가로 총액을 대강 짐작할 가능성은 남습니다. 자산이 적거나 비싼 주식을 몇 주만 가지고 있으면 더 그렇습니다.';
const AMOUNTS_WARNING = '금액도 보낼까요?\n\n평가금액·매입금액·수량·배당금·실현손익이 AI를 만든 회사의 서버로 전송됩니다.';

const MASKED = '••••••••';
const claudeCodeCommand = (url: string, token: string) => `claude mcp add --transport http --scope user mystock ${url} --header "Authorization: Bearer ${token}"`;
/** `~/.claude.json`의 mcpServers에 넣는 내용 — 터미널 기록과 실행 중인 명령 목록에 토큰이 보이지 않는다. */
const claudeCodeConfig = (url: string, token: string) => `"mystock": ${JSON.stringify({ type: 'http', url, headers: { Authorization: `Bearer ${token}` } }, null, 2)}`;

/**
 * "AI 연결" 카드 — 이 PC에서만 열리는 읽기 전용 MCP 서버를 켜고 끈다(백엔드 aiConnection/). 토큰은 누를 때만 받아 온다(상태 조회에는 없다).
 * 데스크톱 전용 — 휴대폰 설정 화면(mobile/)은 이 카드를 쓰지 않는다.
 */
export function AiConnectionCard() {
  const { notice, notify } = useCardNotice();
  const active = usePageActive();
  const [status, setStatus] = useState<AiConnectionStatus | null>(null);
  const [shownToken, setShownToken] = useState<string | null>(null);
  const [port, setPort] = useState('');
  const [busy, setBusy] = useState(false);
  // 저장하는 사이에 떠난 상태 조회의 답(옛 값)이 저장한 값을 덮지 않게
  const version = useRef(0);

  const apply = useCallback((s: AiConnectionStatus) => {
    version.current++;
    setStatus(s);
  }, []);

  useEffect(() => {
    if (!active) return;
    const load = () => {
      const mine = version.current;
      return api.getAiConnection().then((s) => {
        if (mine === version.current) setStatus(s);
      });
    };
    load().catch((e) => notify.fail(errorText(e)));
    const timer = setInterval(() => void load().catch(() => {}), POLL_MS);
    return () => clearInterval(timer);
  }, [active, notify]);

  async function run(work: () => Promise<void>) {
    notify.clear();
    setBusy(true);
    try {
      await work();
    } catch (e) {
      notify.fail(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const save = (patch: { enabled?: boolean; weightsOnly?: boolean; port?: number }) =>
    run(async () => {
      version.current++;
      apply(await api.updateAiConnection(patch));
      if (patch.enabled === false) setShownToken(null);
      if (patch.port !== undefined) {
        setPort('');
        notify.ok('포트를 바꿨습니다. AI 앱에도 새 주소로 다시 연결하세요.');
      }
    });

  function onToggle(on: boolean) {
    if (on && !window.confirm(WARNING)) return;
    void save({ enabled: on });
  }

  function onWeightsOnly(on: boolean) {
    if (!on && !window.confirm(AMOUNTS_WARNING)) return;
    void save({ weightsOnly: on });
  }

  const copy = (make: (token: string) => string, what: string) =>
    run(async () => {
      const { token } = await api.revealAiToken();
      if (copyText(make(token))) notify.ok(`${what} 복사했습니다. 붙여 넣은 뒤에는 클립보드를 비우세요.`);
      else notify.fail('복사하지 못했습니다. "토큰 보기"를 눌러 직접 복사하세요.');
    });

  function onRegenerate() {
    if (!window.confirm('토큰을 새로 만들까요? 연결해 둔 AI 앱은 바로 끊기고, 새 토큰으로 다시 연결해야 합니다.')) return;
    void run(async () => {
      version.current++;
      apply(await api.regenerateAiToken());
      setShownToken(null);
      notify.ok('새 토큰을 만들었습니다. 예전 토큰은 더 이상 쓸 수 없습니다.');
    });
  }

  if (!status) {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>AI 연결</h3>
        <CardNotice notice={notice} />
      </div>
    );
  }

  const { enabled, state, url } = status;
  const small = { display: 'block', fontSize: 12, color: 'var(--text-muted)' } as const;
  const row = { display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 8 } as const;
  const buttons = { display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' } as const;
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>
        AI 연결{' '}
        <span style={{ fontSize: 13, fontWeight: 400 }} className={state === 'on' ? 'text-good' : state === 'error' ? 'text-critical' : undefined}>
          {state === 'on' ? '켜짐' : state === 'error' ? '시작하지 못함' : state === 'starting' ? '시작하는 중...' : '꺼짐'}
        </span>
      </h3>
      <p style={{ marginTop: 0 }}>Claude 같은 AI 앱이 이 PC의 MyStock에 저장된 포트폴리오를 읽고 답하게 합니다. 읽기만 하며, 매매나 수정은 할 수 없습니다.</p>
      <p>
        <strong>⚠ AI가 읽은 내용은 그 AI를 만든 회사의 서버로 전송됩니다.</strong> 보낸 뒤에는 MyStock이 지울 수 없습니다.
      </p>
      <label style={row}>
        <input type="checkbox" checked={enabled} disabled={busy} onChange={(e) => onToggle(e.target.checked)} />
        <span>
          AI 연결 켜기
          <span style={small}>이 PC 안에서만 열립니다. 끄거나 MyStock을 끝내면 바로 끊깁니다.</span>
        </span>
      </label>
      <label style={row}>
        <input type="checkbox" checked={status.weightsOnly} disabled={busy} onChange={(e) => onWeightsOnly(e.target.checked)} />
        <span>
          금액 빼고 비중만 보내기
          <span style={small}>금액·수량·단가를 빼고, 비중은 5% 너비의 구간(예: 10~15%)으로, 수익률은 정수로 보냅니다. 총액을 대강 짐작할 가능성까지 없애지는 못합니다. 화면의 금액 가리기를 켜 두면 이 설정과 상관없이 비중만 보냅니다.</span>
        </span>
      </label>
      {status.hideAmounts && !status.weightsOnly && <p className="card-notice card-notice-info">지금은 금액 가리기가 켜져 있어 비중만 보냅니다.</p>}
      {enabled && status.error && (
        <div role="alert">
          <p className="text-critical">{status.error}</p>
          <button className="ghost" disabled={busy} onClick={() => void save({ enabled: true })}>
            다시 시도
          </button>
        </div>
      )}
      {enabled && (
        <>
          <p style={{ fontSize: 13 }}>
            {status.lastAccessAt ? `마지막 접속 ${new Date(status.lastAccessAt).toLocaleString('ko-KR')} · 데이터를 읽은 횟수 ${status.readCount.toLocaleString('ko-KR')}번` : '아직 접속한 AI 앱이 없습니다.'}
          </p>

          <h4 style={{ marginBottom: 4 }}>Claude Desktop (macOS·Windows)</h4>
          <ol style={{ marginTop: 0, paddingLeft: 20 }}>
            <li>확장 파일을 내려받습니다.</li>
            <li>파일을 두 번 누르거나 Claude Desktop 창으로 끌어다 놓고 설치합니다.</li>
            <li>설치 화면의 "연결 토큰"에 토큰을 붙여 넣습니다.</li>
          </ol>
          <div style={buttons}>
            <button className="ghost" disabled={busy} onClick={() => void run(async () => downloadBlob('mystock.mcpb', await api.downloadClaudeDesktopBundle()))}>
              확장 파일 내려받기
            </button>
            <button className="ghost" disabled={busy} onClick={() => void copy((t) => t, '토큰을')}>
              토큰 복사
            </button>
          </div>

          <h4 style={{ marginBottom: 4 }}>Claude Code</h4>
          <p style={{ margin: 0 }}>명령을 복사해 터미널에 붙여 넣습니다. 토큰이 터미널 기록과 Claude Code 설정 파일에 그대로 남고, 명령이 도는 잠깐 동안 이 PC의 다른 프로그램에도 보일 수 있습니다.</p>
          <code style={{ display: 'block', margin: '8px 0', fontSize: 12, overflowWrap: 'anywhere' }}>{claudeCodeCommand(url, MASKED)}</code>
          <div style={buttons}>
            <button className="ghost" disabled={busy} onClick={() => void copy((t) => claudeCodeCommand(url, t), '명령을')}>
              명령 복사
            </button>
            <button className="ghost" disabled={busy} onClick={() => void copy((t) => claudeCodeConfig(url, t), '설정 내용을')}>
              설정 내용 복사
            </button>
          </div>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
            명령을 쓰지 않으려면 "설정 내용 복사"를 누르고 ~/.claude.json 파일의 "mcpServers" 안에 붙여 넣으세요. 토큰은 그 파일에만 남습니다.
          </p>

          <h4 style={{ marginBottom: 4 }}>토큰과 포트</h4>
          <code style={{ display: 'block', margin: '8px 0', fontSize: 12, overflowWrap: 'anywhere' }}>{shownToken ?? MASKED}</code>
          <div style={buttons}>
            <button
              className="ghost"
              disabled={busy}
              onClick={() => (shownToken ? setShownToken(null) : void run(async () => setShownToken((await api.revealAiToken()).token)))}
            >
              {shownToken ? '토큰 숨기기' : '토큰 보기'}
            </button>
            <button className="ghost" disabled={busy} onClick={onRegenerate}>
              토큰 다시 만들기
            </button>
          </div>
          <div style={{ ...buttons, alignItems: 'center' }}>
            <label htmlFor="ai-connection-port">포트</label>
            <input id="ai-connection-port" inputMode="numeric" style={{ width: 90 }} value={port} placeholder={String(status.port)} onChange={(e) => setPort(e.target.value)} />
            <button className="ghost" disabled={busy || !/^\d+$/.test(port.trim())} onClick={() => void save({ port: Number(port.trim()) })}>
              포트 바꾸기
            </button>
          </div>
        </>
      )}
      <CardNotice notice={notice} />
      <Hint>
        보내는 것: 종목 수와 전체 수익률, 주식·현금·기타 자산·대출의 비율, 보유 종목의 이름·코드·통화·비중·수익률과 들고 있는 계좌, 증권사 이름과 계좌
        별칭, 월별·종목별 배당 몫과 앞으로 3개월 배당 일정, 연도별 실현 수익률(일반 계좌 해외·국내, 절세 계좌), 통화·증권사·계좌·세금 유형별 비중, 값의
        시점. 금액 보내기로 바꾸면 여기에 금액·수량·단가·환율을 더합니다. 계좌번호·API 키·메모·직접 입력한 자산의 이름은 보내지 않습니다. 별칭에 계좌번호처럼 보이는 숫자가 있으면 "증권사 계좌 1"로 바꿔 보냅니다. 별칭에
        적은 사람 이름은 가려낼 수 없으니 빼 두세요. AI에게 금액 하나를 직접 말하면 비중으로 나머지 금액을 대강 짐작할 수 있습니다. 값은 앱에 저장된 마지막
        값이라, 최신 값이 필요하면 대시보드를 먼저 여세요. 이 카드의 설정과 토큰은 데이터 백업에 들어가지 않습니다.
      </Hint>
    </div>
  );
}
