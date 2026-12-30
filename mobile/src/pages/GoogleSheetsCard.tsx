import { useState } from 'react';
import { sheetsSync, useSheetsSync } from '../sheets/useSheetsSync';
import { droppedHoldings } from '../sheets/sheetImport';
import { droppedHoldingsText, isFromPreviousSheet, PREVIOUS_SHEET_TEXT, sheetsFxRow, sheetsSkippedText, sheetsTimeRows, shortSheetId } from '../view/sheets';

// 설정의 Google Sheets 카드 — PC가 내보낸 휴대폰용 시트의 ID를 붙여 넣고 읽기만 한다(쓰지 않음). 상태·시점은 sheets/sheetsSync.ts.
// 연결 해제는 ID를 지우고 토큰을 버린다 — 이미 가져온 데이터는 남긴다(화면에서 그렇게 말한다).

export function GoogleSheetsCard() {
  const state = useSheetsSync();
  const [input, setInput] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  function onConnect(e: React.FormEvent) {
    e.preventDefault();
    setNote(null);
    const r = sheetsSync().setSpreadsheet(input);
    if (!r.ok) {
      setNote(r.error);
      return;
    }
    setInput('');
    void sheetsSync().syncNow({ interactive: true });
  }

  async function onDisconnect() {
    setConfirming(false);
    try {
      await sheetsSync().disconnect();
    } catch {
      setNote('시트 연결은 해제했지만 이 기기의 Google 권한을 지우지 못했습니다. 다시 연결한 뒤 해제해 보세요.');
      return;
    }
    setNote('연결을 해제했습니다. 이미 가져온 데이터는 그대로 남고, 더 이상 시트에서 가져오지 않습니다. 지우려면 아래 [이 기기 데이터 초기화(키 유지)]를 누르세요.');
  }

  const previous = isFromPreviousSheet(state);
  const fx = sheetsFxRow(state.usdKrwRate, previous);
  const times = sheetsTimeRows(state, previous);
  const droppedText = droppedHoldingsText(droppedHoldings({ source: state.spreadsheetId }));
  const skippedText = sheetsSkippedText(state.skipped);

  return (
    <>
      <h2 className="m-section-title">Google Sheets</h2>
      {note && (
        <p role="status" className="text-muted">
          {note}
        </p>
      )}
      {state.spreadsheetId === null ? (
        <form className="m-card m-form m-sheet" onSubmit={onConnect}>
          <p className="text-muted m-note">
            PC 앱이 내보낸 시트를 읽어 CSV 계좌·배당·계좌 별칭·월별 흐름을 PC와 같게 보여 줍니다. PC 설정 &gt; Google의 &apos;휴대폰용 시트&apos; ID를 붙여
            넣으세요(주소 전체도 됩니다).
          </p>
          <label className="m-field">
            <span>시트 주소 또는 ID</span>
            <input
              type="text"
              value={input}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => setInput(e.target.value)}
            />
          </label>
          <div className="m-actions">
            <button type="submit" className="primary" disabled={input.trim() === ''}>
              연결
            </button>
          </div>
        </form>
      ) : (
        <>
          <ul className="m-list m-sheet">
            <li className="m-row">
              <span>연결된 시트</span>
              <span className="text-muted">{shortSheetId(state.spreadsheetId)}</span>
            </li>
            {state.busy || times.length === 0 ? (
              <li className="m-row text-muted">{state.busy ? '가져오는 중…' : '아직 가져오지 않았습니다.'}</li>
            ) : (
              times.map((row) => (
                <li className="m-row" key={row.label}>
                  <span>{row.label}</span>
                  <span className="text-muted">{row.value}</span>
                </li>
              ))
            )}
            {fx && (
              <li className="m-row">
                <span>{fx.label}</span>
                <span className="text-muted">{fx.value}</span>
              </li>
            )}
            <li className="m-sheet-body">
              {previous && !state.busy && <p className="text-muted m-note">{PREVIOUS_SHEET_TEXT}</p>}
              {droppedText && <p className="text-muted m-note">{droppedText}</p>}
              {skippedText && <p className="text-muted m-note">{skippedText}</p>}
              {state.error && (
                <p role="alert" className="text-critical">
                  {state.error}
                </p>
              )}
              <div className="m-actions">
                {state.needsReconnect ? (
                  <button type="button" className="primary" disabled={state.busy} onClick={() => void sheetsSync().syncNow({ interactive: true })}>
                    Google 다시 연결
                  </button>
                ) : (
                  <button type="button" disabled={state.busy} onClick={() => void sheetsSync().syncNow({ interactive: true })}>
                    지금 가져오기
                  </button>
                )}
              </div>
              {confirming ? (
                <div className="m-confirm" role="group">
                  <span>연결을 해제할까요? 가져온 데이터는 남습니다.</span>
                  <button type="button" className="danger" onClick={() => void onDisconnect()}>
                    해제
                  </button>
                  <button type="button" onClick={() => setConfirming(false)}>
                    취소
                  </button>
                </div>
              ) : (
                <button type="button" className="ghost" onClick={() => setConfirming(true)} disabled={state.busy}>
                  연결 해제
                </button>
              )}
            </li>
          </ul>
          <p className="text-muted m-note m-sheet-help">휴대폰은 시트를 읽기만 합니다. 앱을 열 때와 다시 볼 때 자동으로 가져옵니다(5분에 한 번까지).</p>
        </>
      )}
    </>
  );
}
