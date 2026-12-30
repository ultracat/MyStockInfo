import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { api } from '@frontend/api';
import { BROKER_LABELS } from '@frontend/brokers';
import { usePageActive } from '@frontend/pageActivity';
import { missingFieldLabels, missingFieldsMessage, trimmedFields } from '@frontend/pages/settings/credentialForm';
import { CHECKING_TEXT, createCheckTracker, runCredentialCheck, type CredentialCheck } from '@frontend/pages/settings/credentialCheck';
import type { BrokerId, CredentialFieldSpec, CredentialStatus } from '@frontend/types';
import { brokerStatusRows, mobileHint, settledMessage, type SettingsMessage } from '../view/settings';
import { DemoEntryCard } from '../demo/DemoEntryCard';
import { AppLockCard } from './AppLockCard';
import { DeviceDataCard } from './DeviceDataCard';
import { GoogleSheetsCard } from './GoogleSheetsCard';
import { PhoneFileCard } from './PhoneFileCard';
import { secureStoreName } from '../view/platform';

// 모바일 설정 화면 — 증권사 목록(상태 줄) → 하나를 누르면 키 입력 폼. 입력 규칙·문구는 데스크톱 ApiKeyCard와 같은 함수(credentialForm.ts).
// 데스크톱과 다른 점:
// - 보안 저장 상태(`/settings/secure-storage`)를 부르지 않는다 — 모바일은 보안 저장소 플러그인(src/platform/secureCredentials.ts)이라 그 라우트가 없다.
//   키 안내 문구는 암호화를 단정하지 않는다(Keystore 초기화가 실패하면 플러그인이 평문으로 대체 — mobile/CLAUDE.md).
// - 연결 끊기 확인은 window.confirm 대신 같은 자리의 확인 단계(WebView에서 confirm을 쓰지 않는다).

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function Settings({
  onFormOpenChange,
  closeFormSignal = 0,
}: {
  onFormOpenChange?: (open: boolean) => void;
  /** 값이 바뀔 때마다 열린 키 입력 폼을 닫는다 — 셸의 Android 뒤로 가기(view/shell.ts backAction 'closeForm'). */
  closeFormSignal?: number;
}) {
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [specs, setSpecs] = useState<Record<BrokerId, CredentialFieldSpec[]> | null>(null);
  const [info, setInfo] = useState<Partial<Record<BrokerId, Record<string, string>>>>({});
  const [message, setMessage] = useState<SettingsMessage>(null);
  const [checks, setChecks] = useState<Partial<Record<BrokerId, CredentialCheck>>>({});
  const [tracker] = useState(createCheckTracker);
  const [selected, setSelected] = useState<BrokerId | null>(null);

  async function refresh() {
    const [s, f, i] = await Promise.all([api.getCredentialStatus(), api.getCredentialFields(), api.getCredentialInfo()]);
    setStatus(s);
    setSpecs(f);
    setInfo(i);
  }

  function load() {
    setMessage(null);
    refresh().catch((e) => setMessage({ kind: 'fail', text: errorText(e) }));
  }

  useEffect(load, []);

  // 폼이 열려 있는지 셸에 알린다 — Android 뒤로 가기가 앱을 닫는 대신 폼을 닫게 하려고(셸이 연결한다).
  const formOpen = selected !== null;
  useEffect(() => {
    onFormOpenChange?.(formOpen);
  }, [formOpen, onFormOpenChange]);

  // 다른 탭으로 옮기거나 앱이 뒤로 가면 "저장되었습니다." 같은 성공 문구는 지운다(돌아왔을 때 지난 일이 남아 있지 않게).
  // 실패 문구는 둔다 — 첫 불러오기 실패면 그 문구가 [다시 시도]를 보이는 조건이다. 다른 증권사를 고를 때는 open()이 지운다.
  const active = usePageActive();
  useEffect(() => {
    if (!active) setMessage((m) => (m?.kind === 'ok' ? null : m));
  }, [active]);

  const seenCloseSignal = useRef(closeFormSignal);
  useEffect(() => {
    if (seenCloseSignal.current === closeFormSignal) return;
    seenCloseSignal.current = closeFormSignal;
    setMessage(null);
    setSelected(null);
  }, [closeFormSignal]);

  function open(broker: BrokerId) {
    setMessage(null);
    setSelected(broker);
  }

  async function afterCleared(broker: BrokerId) {
    tracker.forget(broker);
    setSelected(null);
    setMessage(null);
    setChecks(({ [broker]: _gone, ...rest }) => rest);
    await refresh().catch((e) => setMessage({ kind: 'fail', text: errorText(e) }));
  }

  // 키를 저장한 뒤 — 연결을 한 번만 확인한다(데스크톱과 같은 라우트·문구). 기다리는 사이 다른 증권사를 열거나 저장해 문구가 바뀌었으면
  // 결과 문구로 덮지 않는다(목록 줄에는 상태와 실패 이유가 남는다). 같은 증권사를 다시 저장하거나 끊었으면 결과를 버린다.
  async function afterSaved(broker: BrokerId) {
    const epoch = tracker.begin(broker);
    setSelected(null);
    setMessage({ kind: 'info', text: `${BROKER_LABELS[broker]} — ${CHECKING_TEXT}`, broker });
    setChecks(({ [broker]: _old, ...rest }) => rest);
    const loaded = refresh().catch((e) => setMessage({ kind: 'fail', text: errorText(e) }));
    const check = await runCredentialCheck(() => api.verifyCredential(broker));
    await loaded;
    if (!tracker.finish(broker, epoch)) return;
    setChecks((prev) => ({ ...prev, [broker]: check }));
    setMessage((m) => settledMessage(m, broker, check));
  }

  return (
    <section className="m-page">
      <h1 className="m-page-title">설정</h1>
      {message && (
        <p role={message.kind === 'fail' ? 'alert' : 'status'} className={`m-message ${message.kind === 'fail' ? 'text-critical' : message.kind === 'ok' ? 'text-good' : 'text-muted'}`}>
          {message.text}
        </p>
      )}
      {selected && specs ? (
        <CredentialForm
          key={selected}
          broker={selected}
          fields={specs[selected] ?? []}
          saved={status?.[selected] === true}
          onCancel={() => {
            setMessage(null);
            setSelected(null);
          }}
          onSaved={() => void afterSaved(selected)}
          onCleared={() => afterCleared(selected)}
          onError={(text) => setMessage({ kind: 'fail', text })}
          onClearMessage={() => setMessage(null)}
        />
      ) : (
        <>
          <h2 className="m-section-title">증권사 연동</h2>
          {specs === null ? (
            message?.kind === 'fail' ? (
              // 처음 불러오기가 실패했으면 목록이 없어 할 수 있는 게 없다 — 다시 시도만.
              <button type="button" className="ghost" onClick={load}>
                다시 시도
              </button>
            ) : (
              <p className="text-muted">불러오는 중…</p>
            )
          ) : (
            <ul className="m-list">
              {brokerStatusRows(status, specs, info, checks).map((row) => (
                <li key={row.broker}>
                  {row.state === 'csv' ? (
                    <div className="m-row">
                      <span>{row.label}</span>
                      <span className="text-muted">{row.text}</span>
                    </div>
                  ) : (
                    <button type="button" className="m-row" onClick={() => open(row.broker)}>
                      <span>
                        {row.label}
                        {row.accountText && <span className="m-row-sub text-muted">{row.accountText}</span>}
                        {row.failure && <span className="m-row-sub text-critical">확인 실패: {row.failure}</span>}
                      </span>
                      <span className={row.state === 'verified' ? 'text-good' : 'text-muted'}>{row.text}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <GoogleSheetsCard />
          <PhoneFileCard />
          <AppLockCard />
          <DeviceDataCard />
          <DemoEntryCard />
          <h2 className="m-section-title">앱 정보</h2>
          <p className="text-muted">MyStock 모바일 {__MOBILE_VERSION__}</p>
        </>
      )}
    </section>
  );
}

function CredentialForm({
  broker,
  fields,
  saved,
  onCancel,
  onSaved,
  onCleared,
  onError,
  onClearMessage,
}: {
  broker: BrokerId;
  fields: CredentialFieldSpec[];
  saved: boolean;
  onCancel: () => void;
  onSaved: () => void;
  onCleared: () => Promise<void>;
  onError: (text: string) => void;
  onClearMessage: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const hint = mobileHint(broker);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    onClearMessage();
    const missing = missingFieldLabels(fields, values);
    if (missing.length > 0) {
      onError(missingFieldsMessage(missing));
      return;
    }
    setBusy(true);
    try {
      await api.setCredential(broker, trimmedFields(fields, values));
      setValues({});
      onSaved();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function onClear() {
    onClearMessage();
    setBusy(true);
    try {
      await api.clearCredential(broker);
      await onCleared();
    } catch (err) {
      onError(errorText(err));
      setBusy(false);
      setConfirmingClear(false);
    }
  }

  return (
    <form className="m-form" onSubmit={onSubmit}>
      <h2 className="m-section-title">
        {BROKER_LABELS[broker]}
        {saved && <span className="text-muted"> 키 저장됨</span>}
      </h2>
      {saved && <p className="text-muted">다시 입력하면 저장된 키가 바뀝니다.</p>}
      {fields.map((f) => (
        <label className="m-field" key={f.key}>
          <span>{f.label}</span>
          <input
            type={f.secret ? 'password' : 'text'}
            value={values[f.key] ?? ''}
            placeholder={f.placeholder}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
          />
        </label>
      ))}
      <div className="m-actions">
        <button type="submit" className="primary" disabled={busy}>
          저장
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          취소
        </button>
      </div>
      {saved &&
        (confirmingClear ? (
          <div className="m-confirm" role="group">
            <span>정말 지울까요?</span>
            <button type="button" className="danger" onClick={onClear} disabled={busy}>
              지우기
            </button>
            <button type="button" onClick={() => setConfirmingClear(false)} disabled={busy}>
              취소
            </button>
          </div>
        ) : (
          <button type="button" className="ghost" onClick={() => setConfirmingClear(true)} disabled={busy}>
            연결 끊기
          </button>
        ))}
      <p className="text-muted m-note">입력한 키는 이 휴대폰 안에만 저장되며({secureStoreName(Capacitor.getPlatform())}), 증권사 API 호출에만 쓰고 다른 곳으로 보내지 않습니다.</p>
      {hint && <p className="text-muted m-note">{hint}</p>}
    </form>
  );
}
