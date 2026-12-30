import { useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import type { SecureStorageStatus } from '../../types';
import CardNotice from '../../components/CardNotice';
import { errorText, useCardNotice, type CardNoticeValue } from './notify';
import Hint from '../../components/Hint';
import { usePageActive } from '../../pageActivity';
import { formatLocalDateTime } from '../../format';

// 자동 내보내기는 화면과 상관없이 뒤에서 돈다 — 설정 화면을 보는 동안 결과 줄을 따라 갱신한다.
const STATUS_POLL_MS = 10_000;

// Google Sheets 연동 — 사용자가 자기 Google Cloud 프로젝트에서 만든 OAuth 클라이언트(Client ID/Secret)를 먼저 넣고
// (백엔드 google/clientCredentials.ts, 2026-11-16부터 — 개발자 클라이언트를 빌드에 넣지 않는다), 그다음 계정을
// 연결한다(보유종목/매매내역/배당금 화면은 연결된 상태를 전제로 내보내기/가져오기 버튼만 낸다). connectGoogle()은 시스템
// 브라우저에서 로그인 플로우를 시작만 시키고 즉시 응답하므로, 완료 여부는
// 재귀 setTimeout으로 status를 폴링해 확인한다.
export function GoogleSheetsCard({ secureStorage }: { secureStorage: SecureStorageStatus | null }) {
  const { notice, notify } = useCardNotice();
  const [googleStatus, setGoogleStatus] = useState<Awaited<ReturnType<typeof api.getGoogleStatus>> | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [editing, setEditing] = useState(false);
  const [clientNote, setClientNote] = useState<CardNoticeValue | null>(null);
  const [copyNote, setCopyNote] = useState<{ which: 'main' | 'mobile'; text: string } | null>(null);
  const idInput = useRef<HTMLInputElement>(null);
  const mobileIdInput = useRef<HTMLInputElement>(null);
  const active = usePageActive();
  const blocked = secureStorage?.available === false;
  const blockedTitle = blocked ? (secureStorage?.message ?? undefined) : undefined;

  async function refreshGoogleStatus() {
    const s = await api.getGoogleStatus();
    setGoogleStatus(s);
    return s;
  }

  useEffect(() => {
    if (!active) return;
    refreshGoogleStatus().catch((e) => notify.fail(errorText(e)));
    const timer = setInterval(() => void refreshGoogleStatus().catch(() => {}), STATUS_POLL_MS);
    return () => clearInterval(timer);
    // 화면이 보일 때마다 한 번 + 주기적으로.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  async function onToggleAutoExport(enabled: boolean) {
    notify.clear();
    try {
      await api.setGoogleAutoExport(enabled);
      await refreshGoogleStatus();
    } catch (e) {
      notify.fail(errorText(e));
    }
  }

  // navigator.clipboard는 앱이 브라우저 권한을 전부 거절해서(electron main의 denyAllPermissions) 쓸 수 없다.
  function onCopyId(which: 'main' | 'mobile') {
    (which === 'main' ? idInput : mobileIdInput).current?.select();
    setCopyNote({
      which,
      text: document.execCommand('copy') ? '복사했습니다.' : '복사하지 못했습니다. 선택된 글자를 직접 복사해 주세요.',
    });
  }

  async function onSaveClient() {
    setClientNote(null);
    try {
      const r = await api.saveGoogleClient(clientId.trim(), clientSecret.trim());
      setClientId('');
      setClientSecret('');
      setEditing(false);
      await refreshGoogleStatus();
      setClientNote({
        kind: 'good',
        text: r.disconnected
          ? '클라이언트를 바꿔서 기존 Google 연결을 끊었습니다. 아래에서 다시 연결해 주세요.'
          : '저장했습니다. 이제 아래에서 Google 계정을 연결하세요.',
      });
    } catch (e) {
      setClientNote({ kind: 'error', text: errorText(e) });
    }
  }

  async function onDeleteClient() {
    if (!window.confirm('OAuth 클라이언트를 지울까요? Google 연결도 끊어집니다. 시트에 있는 내용은 그대로 남습니다.')) return;
    setClientNote(null);
    try {
      await api.deleteGoogleClient();
      await refreshGoogleStatus();
      setClientNote({ kind: 'good', text: 'OAuth 클라이언트를 지우고 Google 연결도 끊었습니다.' });
    } catch (e) {
      setClientNote({ kind: 'error', text: errorText(e) });
    }
  }

  async function onConnect() {
    notify.clear();
    try {
      await api.connectGoogle();
    } catch (e) {
      notify.fail(errorText(e));
      return;
    }
    setConnecting(true);
    const poll = async () => {
      const s = await refreshGoogleStatus();
      if (s.connectStatus === 'waiting') {
        setTimeout(() => void poll(), 1500);
        return;
      }
      setConnecting(false);
      if (s.connectStatus === 'connected') notify.ok('Google 계정이 연결되었습니다.');
      else if (s.connectStatus === 'error' && s.connectError) notify.fail(s.connectError);
    };
    setTimeout(() => void poll(), 1500);
  }

  async function onDisconnect() {
    if (!window.confirm('Google 연결을 해제할까요? 자동 내보내기도 멈춥니다. 시트에 있는 내용은 그대로 남습니다.')) return;
    notify.clear();
    try {
      await api.disconnectGoogle();
      await refreshGoogleStatus();
    } catch (e) {
      notify.fail(errorText(e));
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Google Sheets 연동</h3>
      <Hint>
        Google 계정을 연결하면 Drive 루트에 "MyStock" 스프레드시트를 만들고(이미 있으면 그대로
        사용) Holdings/Trades/Dividends 세 탭에 보유종목/매매내역/배당금을 내보내거나
        가져올 수 있습니다 — 각 화면(보유 종목/매매내역/배당 기록)의 "Google Sheets" 버튼으로
        실행합니다. 이 시트는 직접 고친 뒤(예: API가 없는 증권사 행) 각 화면에서 다시 불러와도 됩니다. 자동 내보내기는 이
        시트가 아니라 따로 만드는 "MyStock (휴대폰용)" 시트에 씁니다.
      </Hint>

      <Hint>
        연결하려면 먼저 <strong>본인 Google Cloud 프로젝트에서 만든 OAuth 클라이언트</strong>(애플리케이션 유형 "데스크톱 앱")의
        Client ID와 Client Secret을 넣어야 합니다. 만드는 순서는 사용자 매뉴얼의 부록 "Google API 키(OAuth 클라이언트) 설정하기"에 있습니다.
        값은 OS 키체인으로 암호화해 이 PC에만 저장하며, Secret은 다시 보여 주지 않습니다.
      </Hint>

      {googleStatus && (!googleStatus.hasClientCredentials || editing) ? (
        <div>
          <div className="form-row">
            <label htmlFor="google-client-id">Client ID</label>
            <input
              id="google-client-id"
              autoComplete="off"
              spellCheck={false}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="123456789012-xxxx.apps.googleusercontent.com"
            />
          </div>
          <div className="form-row">
            <label htmlFor="google-client-secret">Client Secret</label>
            <input
              id="google-client-secret"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder="GOCSPX-…"
            />
          </div>
          <button className="primary" onClick={onSaveClient} disabled={!clientId.trim() || !clientSecret.trim() || blocked} title={blockedTitle}>
            클라이언트 저장
          </button>{' '}
          {editing && (
            <button className="ghost" onClick={() => setEditing(false)}>
              취소
            </button>
          )}
        </div>
      ) : (
        googleStatus?.hasClientCredentials && (
          <p style={{ fontSize: 13 }}>
            OAuth 클라이언트: <code>{googleStatus.clientId}</code>{' '}
            <button className="ghost" onClick={() => setEditing(true)}>
              바꾸기
            </button>{' '}
            <button className="ghost" onClick={onDeleteClient}>
              지우기
            </button>
          </p>
        )
      )}
      <CardNotice notice={clientNote} />

      {googleStatus?.hasClientCredentials &&
        !editing &&
        (googleStatus.connected ? (
          <div>
            <p className="text-good" style={{ fontSize: 13 }}>
              연결됨{googleStatus.email ? ` — ${googleStatus.email}` : ''}
            </p>
            {googleStatus.spreadsheetUrl && (
              <p style={{ fontSize: 13 }}>
                <a href={googleStatus.spreadsheetUrl} target="_blank" rel="noreferrer">
                  MyStock 스프레드시트 열기
                </a>
              </p>
            )}
            {googleStatus.spreadsheetId && (
              <p style={{ fontSize: 13 }}>
                스프레드시트 ID:{' '}
                <input
                  ref={idInput}
                  readOnly
                  aria-label="스프레드시트 ID"
                  size={46}
                  value={googleStatus.spreadsheetId}
                  onFocus={(e) => e.target.select()}
                />{' '}
                <button className="ghost" onClick={() => onCopyId('main')}>
                  복사
                </button>{' '}
                {copyNote?.which === 'main' && copyNote.text}
              </p>
            )}
            <p style={{ fontSize: 13 }}>
              <label>
                <input
                  type="checkbox"
                  checked={googleStatus.autoExport.enabled}
                  onChange={(e) => void onToggleAutoExport(e.target.checked)}
                />{' '}
                자동 내보내기 — 데이터가 바뀌면 30초 뒤 휴대폰용 시트 전체를 이 PC의 데이터로 덮어씁니다.
              </label>
            </p>
            {googleStatus.mobileSpreadsheet && (
              <p style={{ fontSize: 13 }}>
                휴대폰용 시트:{' '}
                <input
                  ref={mobileIdInput}
                  readOnly
                  aria-label="휴대폰용 시트 ID"
                  size={46}
                  value={googleStatus.mobileSpreadsheet.id}
                  onFocus={(e) => e.target.select()}
                />{' '}
                <button className="ghost" onClick={() => onCopyId('mobile')}>
                  복사
                </button>{' '}
                <a href={googleStatus.mobileSpreadsheet.url} target="_blank" rel="noreferrer">
                  열기
                </a>{' '}
                {copyNote?.which === 'mobile' && copyNote.text}
              </p>
            )}
            {(googleStatus.autoExport.enabled || googleStatus.autoExport.lastAt) && (
              <p style={{ fontSize: 13 }}>
                마지막 자동 내보내기:{' '}
                {googleStatus.autoExport.lastAt ? formatLocalDateTime(googleStatus.autoExport.lastAt) : '아직 없음'}
              </p>
            )}
            {googleStatus.autoExport.enabled && googleStatus.autoExport.lastError && (
              <p className="text-critical" style={{ fontSize: 13 }}>
                자동 내보내기 오류: {googleStatus.autoExport.lastError}
              </p>
            )}
            <Hint>
              휴대폰 앱은 이 시트를 읽습니다. PC가 자동으로 덮어쓰므로 이 시트는 직접 고치지 마세요. 직접 고치는 시트는 기존
              'MyStock' 시트입니다. 휴대폰 앱에서 보려면 자동 내보내기를 켜고(처음 내보낼 때 휴대폰용 시트를 만듭니다) 휴대폰용
              시트 ID를 휴대폰 앱에 붙여 넣으세요. 여러 PC를 쓴다면 데이터가 모두 있는 PC 한 대에서만 켜세요.
            </Hint>
            <button className="ghost" onClick={onDisconnect}>
              연결 해제
            </button>
          </div>
        ) : (
          <div>
            <button className="primary" onClick={onConnect} disabled={connecting || blocked} title={blockedTitle}>
              {connecting ? '브라우저에서 로그인을 완료해주세요...' : 'Google 계정 연결'}
            </button>
            {!connecting && notice?.kind !== 'error' && googleStatus.connectStatus === 'error' && googleStatus.connectError && (
              <p className="text-critical" style={{ fontSize: 13 }}>
                {googleStatus.connectError}
              </p>
            )}
          </div>
        ))}
      <CardNotice notice={notice} />
    </div>
  );
}
