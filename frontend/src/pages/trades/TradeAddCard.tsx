import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../api';
import { API_BROKER_IDS, BROKER_LABELS, brokerNames, CSV_ONLY_BROKER_IDS } from '../../brokers';
import { computeAmount, formatTradeAmount as formatAmount, netTradeAmount } from '../../calc/trades';
import type { KnownAccount } from '../../calc/knownAccounts';
import { getKbLinkStatus } from '../../kbSync';
import { loadLocalAccounts } from '../../knownAccounts';
import { addedTradeNotice, knownAccountIds, resolveAccountId, type AddedTrade, type TradesView } from '../../calc/tradeAdd';
import { findAccountLabel, formatAccountOption } from '../../accountLabels';
import { singleRowImportError } from '../../importResult';
import type { AccountLabel, BrokerId, StoredTrade } from '../../types';
import { localToday } from '../../format';


/**
 * "매매내역 추가" 카드 — CSV 전용 브로커(KB/삼성/미래에셋)만 대상. 토스/KIS는 실시간 API로 실제 체결 내역이 그대로 들어오므로
 * (write-through 동기화) 그 위에 수동 입력을 섞으면 어느 쪽이 진짜 체결 내역인지 알 수 없어진다. 체결금액은 입력받지 않고
 * 수량×단가(+수수료·세금은 표시만)로 계산한다. 저장 뒤 화면 맞추기는 `onAdded`(useTradesData의 refreshAfterAdd).
 */
export function TradeAddCard({
  allTrades,
  accountLabels,
  kbLinkedAccountId,
  view,
  onAdded,
}: {
  /** 로컬 저장소 전체 — 계좌 목록을 아직 못 받았을 때 대신 쓰고, 바뀌면 계좌 목록을 다시 받는다. */
  allTrades: StoredTrade[];
  accountLabels: AccountLabel[];
  kbLinkedAccountId: string | null;
  /** 지금 화면의 선택 — 추가한 행이 목록에 안 보이면 그렇다고 알린다. */
  view: TradesView;
  onAdded: (broker: BrokerId, accountId: string) => Promise<void>;
}) {
  const [addBroker, setAddBroker] = useState<BrokerId>(CSV_ONLY_BROKER_IDS[0]);
  const [addAccountId, setAddAccountId] = useState('');
  const [addSymbol, setAddSymbol] = useState('');
  const [addName, setAddName] = useState('');
  const [addSide, setAddSide] = useState<'BUY' | 'SELL'>('BUY');
  const [addQuantity, setAddQuantity] = useState('');
  const [addPrice, setAddPrice] = useState('');
  const [addCurrency, setAddCurrency] = useState('KRW');
  const [addExecutedAt, setAddExecutedAt] = useState(localToday());
  const [addCommission, setAddCommission] = useState('');
  const [addTax, setAddTax] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  // 문구가 아니라 추가한 행을 들고 있다 — 안내는 지금 화면의 선택에 맞춰 그린다.
  const [added, setAdded] = useState<AddedTrade | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false); // 버튼이 잠기기 전에 들어온 두 번째 제출까지 막는다 — 이제 두 번 저장되면 두 건이 된다
  const accountListId = useId();
  const [localAccounts, setLocalAccounts] = useState<KnownAccount[] | null>(null);
  const accountIds = knownAccountIds(addBroker, localAccounts ?? [...allTrades, ...accountLabels], kbLinkedAccountId);
  // 기본은 접힘 — 대부분의 매매는 증권사 API로 들어와 입력 폼이 화면 한가운데를 차지할 이유가 없다(2026-11-18 UX 점검).
  const [open, setOpen] = useState(false);

  // 계좌 칸에 권할 목록 — 폼을 열 때와 저장소를 다시 읽었을 때 받는다. 저장할 때는 아래 onAddTrade가 새로 받아 판단한다.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    loadLocalAccounts()
      .then((r) => !cancelled && setLocalAccounts(r.accounts))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, allTrades]);

  /** 저장할 계좌를 정한다. 목록을 못 읽으면 이미 아는 계좌와 똑같이 적은 것만 받는다 — 모르는 번호를 그대로 저장하면
   *  같은 계좌가 표기만 다른 둘로 갈라질 수 있다. */
  async function decideAccount(): Promise<{ accountId: string; isNewAccount: boolean }> {
    try {
      const [local, link] = await Promise.all([loadLocalAccounts(), addBroker === 'kb' ? getKbLinkStatus() : null]);
      setLocalAccounts(local.accounts);
      const ids = knownAccountIds(addBroker, local.accounts, link?.linkedAccountId ?? null);
      const accountId = resolveAccountId(addAccountId, ids);
      return { accountId, isNewAccount: !ids.includes(accountId) };
    } catch (e) {
      const accountId = addAccountId.trim();
      if (accountIds.includes(accountId)) return { accountId, isNewAccount: false };
      throw new Error(`기존 계좌 목록을 읽지 못해 추가하지 않았습니다. 잠시 뒤 다시 누르거나, 이미 쓰는 계좌를 목록에서 골라 주세요. (${(e as Error).message})`);
    }
  }

  // CSV 가져오기와 같은 백엔드 엔드포인트(POST /trades-store/import)를 행 1개짜리
  // 배열로 호출한다. id를 여기서 새로 만들어 보내야 항상 새 매매내역으로 추가된다 —
  // id가 없으면 서버가 CSV 중복 방지로 내용이 같은 기존 행을 덮어써서, 같은 날 같은
  // 수량·단가로 두 번 체결된 두 번째 건이 사라진다(db/tradesStore.ts).
  async function onAddTrade(e: React.FormEvent) {
    e.preventDefault();
    if (savingRef.current) return;
    setAddError(null);
    setAdded(null);

    const quantityNum = Number(addQuantity);
    const priceNum = Number(addPrice);
    if (
      !addAccountId.trim() ||
      !addSymbol.trim() ||
      !Number.isFinite(quantityNum) ||
      quantityNum <= 0 ||
      !Number.isFinite(priceNum) ||
      priceNum < 0 ||
      !addExecutedAt
    ) {
      setAddError('계좌, 종목코드, 수량(양수), 단가(0 이상), 체결일을 입력해주세요.');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const { accountId, isNewAccount } = await decideAccount();
      const target = { broker: addBroker, accountId, executedAt: addExecutedAt };
      const result = await api.importTradesStore([
        {
          ...target,
          id: crypto.randomUUID(),
          symbol: addSymbol.trim(),
          name: addName.trim() ? addName.trim() : null,
          side: addSide,
          quantity: quantityNum,
          price: priceNum,
          amount: quantityNum * priceNum,
          currency: addCurrency,
          commission: addCommission.trim() ? Number(addCommission) : null,
          tax: addTax.trim() ? Number(addTax) : null,
        },
      ]);
      const addFailure = singleRowImportError(result);
      if (addFailure) {
        setAddError(addFailure);
        return;
      }

      setAddAccountId(target.accountId);
      setAddSymbol('');
      setAddName('');
      setAddQuantity('');
      setAddPrice('');
      setAddCommission('');
      setAddTax('');
      try {
        await onAdded(target.broker, target.accountId);
      } catch (e) {
        setAddError(`저장했지만 목록을 다시 읽지 못했습니다: ${(e as Error).message}`);
      }
      setAdded({ ...target, isNewAccount });
    } catch (e) {
      setAddError((e as Error).message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <div className="card add-collapsed">
        <button className="ghost" onClick={() => setOpen(true)}>
          + 매매내역 직접 추가
        </button>
        <span>{brokerNames(CSV_ONLY_BROKER_IDS)}만 — 다른 증권사는 API로 자동으로 채워집니다.</span>
      </div>
    );
  }

  return (
      <div className="card">
        <div className="card-head">
          <h3 style={{ margin: 0 }}>매매내역 추가</h3>
          <button className="ghost" onClick={() => setOpen(false)}>
            닫기
          </button>
        </div>
        <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          {brokerNames(CSV_ONLY_BROKER_IDS)}만 직접 입력할 수 있습니다. {brokerNames(API_BROKER_IDS)}은 API로 조회할 때 매매내역이 자동으로
          채워집니다.
        </p>
        {addError && (
          <p className="text-critical" style={{ whiteSpace: 'pre-wrap' }}>
            {addError}
          </p>
        )}
        <form onSubmit={onAddTrade}>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <div className="form-row">
              <label htmlFor="trade-add-broker">증권사</label>
              <select id="trade-add-broker" value={addBroker} onChange={(e) => setAddBroker(e.target.value as BrokerId)}>
                {CSV_ONLY_BROKER_IDS.map((id) => (
                  <option key={id} value={id}>
                    {BROKER_LABELS[id]}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-account">계좌</label>
              <input
                id="trade-add-account"
                value={addAccountId}
                onChange={(e) => setAddAccountId(e.target.value)}
                placeholder="예: 123-45-678901"
                list={accountListId}
              />
              {/* KB 연동 계좌는 동기화가 주인이라 추가가 거절된다 — 고르게 하지 않는다. */}
              <datalist id={accountListId}>
                {accountIds
                  .filter((id) => !(addBroker === 'kb' && id === kbLinkedAccountId))
                  .map((id) => (
                    <option key={id} value={id}>
                      {formatAccountOption({ id }, findAccountLabel(accountLabels, addBroker, id))}
                    </option>
                  ))}
              </datalist>
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-symbol">종목코드</label>
              <input id="trade-add-symbol" value={addSymbol} onChange={(e) => setAddSymbol(e.target.value)} placeholder="예: 005930" />
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-name">종목명 (선택)</label>
              <input
                id="trade-add-name"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                placeholder="비우면 자동조회"
              />
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-side">구분</label>
              <select id="trade-add-side" value={addSide} onChange={(e) => setAddSide(e.target.value as 'BUY' | 'SELL')}>
                <option value="BUY">매수</option>
                <option value="SELL">매도</option>
              </select>
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-qty">수량</label>
              <input id="trade-add-qty" type="number" min="0" step="any" value={addQuantity} onChange={(e) => setAddQuantity(e.target.value)} />
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-price">단가</label>
              <input id="trade-add-price" type="number" min="0" step="any" value={addPrice} onChange={(e) => setAddPrice(e.target.value)} />
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-currency">통화</label>
              <select id="trade-add-currency" value={addCurrency} onChange={(e) => setAddCurrency(e.target.value)}>
                <option value="KRW">원화 (KRW)</option>
                <option value="USD">달러 (USD)</option>
              </select>
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-amount">체결금액 (자동계산)</label>
              <input
                id="trade-add-amount"
                type="text"
                value={formatAmount(
                  netTradeAmount(
                    computeAmount(addQuantity, addPrice),
                    addCommission.trim() ? Number(addCommission) : null,
                    addTax.trim() ? Number(addTax) : null
                  ),
                  addCurrency
                )}
                readOnly
                style={{ color: 'var(--text-muted)' }}
              />
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-date">체결일</label>
              <input id="trade-add-date" type="date" value={addExecutedAt} onChange={(e) => setAddExecutedAt(e.target.value)} />
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-fee">수수료 (선택)</label>
              <input id="trade-add-fee" type="number" min="0" step="any" value={addCommission} onChange={(e) => setAddCommission(e.target.value)} />
            </div>
            <div className="form-row">
              <label htmlFor="trade-add-tax">세금 (선택)</label>
              <input id="trade-add-tax" type="number" min="0" step="any" value={addTax} onChange={(e) => setAddTax(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="primary" disabled={saving}>
            {saving ? '추가하는 중...' : '추가'}
          </button>
        </form>
        {added && (
          <p className="text-good" style={{ fontSize: 13 }}>
            {addedTradeNotice(added, view, accountLabels)}
          </p>
        )}
      </div>
  );
}
