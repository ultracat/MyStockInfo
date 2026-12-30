import { useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { FILE_READ_MESSAGE, FILE_SOURCE_ID, FILE_TOO_LARGE_MESSAGE, importPhoneFile, phoneFileSizeOk, readPhoneFileState } from '../sheets/phoneFileImport';
import { applySheetSnapshot, droppedHoldings } from '../sheets/sheetImport';
import { deviceKbAccountId, notifyPcDataApplied, sheetsSync, useSheetsSync } from '../sheets/useSheetsSync';
import { PHONE_FILE_DONE_TEXT, PHONE_FILE_HELP, PHONE_FILE_SHEET_NOTE, phoneFileBasisText, phoneFileSupersededText } from '../view/phoneFile';
import { phoneFileAccept } from '../view/platform';
import { droppedHoldingsText, sheetsSkippedText } from '../view/sheets';

// 설정의 "파일에서 가져오기" 카드 — PC가 암호로 잠가 내보낸 휴대폰용 파일을 시스템 파일 고르기(<input type="file"> — 권한·플러그인 없음)로 열고,
// 암호를 받아 WebCrypto로 풀어 시트 가져오기와 같은 길로 반영한다(sheets/phoneFileImport.ts). 한 번 가져온 값이고 자동 갱신은 없다.
// 암호는 이 컴포넌트의 상태에만 잠깐 있고(가져오기가 끝나면 지운다) 저장하지 않는다. 오류 문구는 우리 문구만 보인다.

export function PhoneFileCard() {
  const sheet = useSheetsSync();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [state, setState] = useState(readPhoneFileState);

  function reset() {
    setFile(null);
    setPassphrase('');
    if (fileInput.current) fileInput.current.value = ''; // 같은 파일을 다시 골라도 change가 오게
  }

  function onPicked(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null;
    setError(null);
    setDone(false);
    if (picked && !phoneFileSizeOk(picked.size)) {
      reset();
      setError(FILE_TOO_LARGE_MESSAGE);
      return;
    }
    setPassphrase('');
    setFile(picked);
  }

  async function onImport(e: React.FormEvent) {
    e.preventDefault();
    if (!file || passphrase === '') return;
    setError(null);
    setBusy(true);
    try {
      let text: string;
      try {
        text = await file.text();
      } catch {
        setError(FILE_READ_MESSAGE);
        return;
      }
      const result = await importPhoneFile(text, passphrase, {
        apply: applySheetSnapshot,
        kbAccountId: deviceKbAccountId,
        onApplied: () => {
          // 저장소가 파일 값으로 바뀌었다 — 연결된 시트의 다음 자동 가져오기가 "이미 반영함"으로 건너뛰지 않게.
          sheetsSync().forgetApplied();
          notifyPcDataApplied();
        },
      });
      if (!result.ok) {
        // 틀린 암호면 파일은 그대로 두고 암호만 다시 받는다.
        setPassphrase('');
        setError(result.error);
        return;
      }
      setState(readPhoneFileState());
      setDone(true);
      reset();
    } finally {
      setBusy(false);
    }
  }

  const skippedText = state ? sheetsSkippedText(state.skipped) : null;
  const droppedText = state ? droppedHoldingsText(droppedHoldings({ source: FILE_SOURCE_ID })) : null;
  const superseded = phoneFileSupersededText(state, sheet);

  return (
    <>
      <h2 className="m-section-title">파일에서 가져오기</h2>
      <form className="m-card m-form m-sheet" onSubmit={(e) => void onImport(e)}>
        <p className="text-muted m-note">{PHONE_FILE_HELP}</p>
        {state && (
          <p>
            {phoneFileBasisText(state.exportedAt)}
            {superseded && <span className="m-row-sub text-muted">{superseded}</span>}
          </p>
        )}
        {droppedText && <p className="text-muted m-note">{droppedText}</p>}
        {state && skippedText && <p className="text-muted m-note">{skippedText}</p>}
        {done && (
          <p role="status" className="text-good">
            {PHONE_FILE_DONE_TEXT}
          </p>
        )}
        {error && (
          <p role="alert" className="text-critical">
            {error}
          </p>
        )}
        <input ref={fileInput} type="file" hidden accept={phoneFileAccept(Capacitor.getPlatform())} onChange={onPicked} />
        {file ? (
          <>
            <p className="text-muted m-note">고른 파일: {file.name}</p>
            <label className="m-field">
              <span>파일 암호</span>
              <input
                type="password"
                value={passphrase}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={busy}
                onChange={(e) => setPassphrase(e.target.value)}
              />
            </label>
            <div className="m-actions">
              <button type="submit" className="primary" disabled={busy || passphrase === ''}>
                {busy ? '여는 중…' : '가져오기'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  reset();
                }}
              >
                취소
              </button>
            </div>
            {sheet.spreadsheetId !== null && <p className="text-muted m-note">{PHONE_FILE_SHEET_NOTE}</p>}
          </>
        ) : (
          <div className="m-actions">
            <button type="button" onClick={() => fileInput.current?.click()}>
              파일 고르기
            </button>
          </div>
        )}
      </form>
    </>
  );
}
