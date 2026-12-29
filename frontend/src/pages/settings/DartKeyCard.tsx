import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { SecureStorageStatus } from '../../types';
import Hint from '../../components/Hint';
import { errorText } from './notify';

/** "OpenDART 인증키" 카드 — "내 종목 공시" 알림용. 키 값은 받아 오지 않고 저장 여부만 안다(EximbankKeyCard와 같은 방식). */
export function DartKeyCard({ secureStorage }: { secureStorage: SecureStorageStatus | null }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ kind: 'good' | 'warn' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api
      .getDartKeyStatus()
      .then((s) => setConfigured(s.configured))
      .catch(() => {});
  }, []);

  async function onSave() {
    setNote(null);
    const key = keyInput.trim();
    if (!key) {
      setNote({ kind: 'error', text: '인증키를 입력해 주세요.' });
      return;
    }
    setSaving(true);
    try {
      const r = await api.saveDartKey(key);
      setConfigured(true);
      setKeyInput('');
      setNote(r.warning ? { kind: 'warn', text: r.warning } : { kind: 'good', text: '인증키를 확인하고 저장했습니다.' });
    } catch (e) {
      setNote({ kind: 'error', text: errorText(e) });
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    setNote(null);
    try {
      await api.deleteDartKey();
      setConfigured(false);
      setNote({ kind: 'good', text: '인증키를 지웠습니다.' });
    } catch (e) {
      setNote({ kind: 'error', text: errorText(e) });
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>
        OpenDART 인증키{' '}
        {configured === false && <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>· 선택</span>}
        {configured && <span className="text-good" style={{ fontSize: 13 }}>· 저장됨</span>}
      </h3>
      <Hint>
        <strong>내 종목 공시</strong> 알림에 씁니다. 금융감독원 OpenDART(opendart.fss.or.kr)에서 <strong>각자 무료로</strong> 발급받아 넣습니다. 이용약관에
        따라 다른 사람과 같이 쓸 수 없습니다. 앱은 그날의 공시 목록만 받아 이 PC에서 내 종목을 고르므로, 보유 종목은 OpenDART로 보내지 않습니다.
      </Hint>
      <p style={{ color: 'var(--text-muted)', fontSize: 12 }}>
        저장할 때 한 번 조회해 키가 맞는지 확인합니다. 키는 OS 키체인으로 암호화해 이 PC에만 저장하고, 다시 보여 주지 않습니다.
      </p>
      <div className="form-row">
        <label>{configured ? '새 인증키로 바꾸기' : '인증키'}</label>
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={keyInput}
          onChange={(e) => setKeyInput(e.target.value)}
          placeholder={configured ? '저장된 키가 있습니다 — 바꿀 때만 입력' : '40자리 인증키를 붙여 넣으세요'}
        />
      </div>
      <button
        className="primary"
        onClick={() => void onSave()}
        disabled={saving || secureStorage?.available === false}
        title={secureStorage?.available === false ? (secureStorage.message ?? undefined) : undefined}
      >
        {saving ? '확인 중…' : '확인 후 저장'}
      </button>{' '}
      {configured && (
        <button className="ghost" onClick={() => void onDelete()}>
          지우기
        </button>
      )}
      {note && (
        <p
          className={note.kind === 'good' ? 'text-good' : note.kind === 'error' ? 'text-critical' : undefined}
          style={{ fontSize: 13, color: note.kind === 'warn' ? 'var(--text-muted)' : undefined }}
        >
          {note.text}
        </p>
      )}
    </div>
  );
}
