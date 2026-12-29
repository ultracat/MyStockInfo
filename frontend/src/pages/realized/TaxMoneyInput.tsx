import { useEffect, useState } from 'react';
import { AMOUNT_MASK } from '../../format';
import { useHideAmounts } from '../../hideAmounts';

/**
 * 납입액·과세표준 칸 — 입력을 마치면(포커스가 빠지면) 저장한다. 적지 않은 값(null)은 빈칸, 적은 0은 "0"으로 보인다(둘은 뜻이 다르다).
 * 금액 가리기가 켜져 있으면 고치는 동안에만 값이 보인다(저장은 늘 실제 값).
 */
export default function TaxMoneyInput({ value, onSave, label }: { value: number | null; onSave: (raw: string) => void; label: string }) {
  const hiding = useHideAmounts();
  const saved = value === null ? '' : String(value);
  const [draft, setDraft] = useState(saved);
  const [focused, setFocused] = useState(false);
  useEffect(() => setDraft(saved), [saved]);
  return (
    <input
      inputMode="numeric"
      value={hiding && !focused && draft ? AMOUNT_MASK : draft}
      placeholder="미입력"
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        if (draft !== saved) onSave(draft);
      }}
      style={{ width: 120, textAlign: 'right' }}
      aria-label={label}
    />
  );
}

/** 칸에 적은 금액 — 빈칸은 null(적지 않음), 0 이상의 숫자가 아니면 undefined. */
export function parseTaxMoney(raw: string): number | null | undefined {
  const t = raw.replace(/,/g, '').trim();
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined;
}

/** 연도별 금액에서 한 해를 바꾼 새 객체 — null이면 그 해를 지운다. */
export function withYearAmount(amounts: Record<string, number>, year: string, v: number | null): Record<string, number> {
  const next = { ...amounts };
  if (v === null) delete next[year];
  else next[year] = v;
  return next;
}
