'use client';

/**
 * Editor de conta fixa/recorrente (sheet) — Fase 4 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #sheet-fixed):
 * nome, valor, dia do mês e tipo (Fixa / Recorrente), mais a forma de
 * pagamento e o cartão do modelo real (sem isso o POST não sabe onde a
 * conta é paga — e é o que decide o selo "Na fatura"). Usado tanto pela
 * tela de Parcelas (seção "Contas fixas e recorrentes") quanto pela tela
 * de Contas fixas.
 *
 * Tipo: Fixa → isFixed=true (entra no total do mês e na projeção);
 * Recorrente → isFixed=false, isRecurring=true (repete todo mês, mas não
 * é obrigação fixa — fica na seção "Recorrentes", como Netflix/Spotify).
 * Contas pagas no cartão ganham o selo "Na fatura" e não somam no total,
 * para não contar duas vezes (já estão dentro da fatura do cartão).
 */
import { useEffect, useState } from 'react';
import type { Card, FixedBill, PaymentMethod } from '@/lib/types';
import { PAYMENT_METHOD_LABELS } from '@/lib/types';
import { createFixedBill, deleteFixedBill, updateFixedBill } from '@/lib/v2/api';

/** "1.234,56" / "150.50" / "150,50" → número (ou NaN). Regra da prévia. */
export function parseBRLInput(raw: string): number {
  const s = raw.trim().replace(/\s/g, '');
  if (!s) return NaN;
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
  const parts = s.split('.');
  if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
    return Number(s.replace(/\./g, ''));
  }
  return Number(s);
}

export interface FixedBillSheetProps {
  /** null = fechado; { bill: null } = nova conta; { bill } = editar. */
  state: { bill: FixedBill | null } | null;
  cards: Card[];
  onClose: () => void;
  /** Recarrega os dados (dashboard + fixas) depois de salvar/excluir. */
  onSaved: () => Promise<void>;
  onToast: (msg: string) => void;
}

export default function FixedBillSheet({ state, cards, onClose, onSaved, onToast }: FixedBillSheetProps) {
  const bill = state?.bill ?? null;
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState('');
  const [kind, setKind] = useState<'fixa' | 'recor'>('fixa');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [cardId, setCardId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!state) return;
    setError(null);
    setSaving(false);
    setConfirmDelete(false);
    if (bill) {
      setName(bill.name);
      setAmount(String(bill.amount).replace('.', ','));
      setDay(String(bill.day));
      setKind(bill.isFixed ? 'fixa' : 'recor');
      setPaymentMethod(bill.paymentMethod);
      setCardId(bill.cardId ?? '');
    } else {
      setName('');
      setAmount('');
      setDay('');
      setKind('fixa');
      setPaymentMethod('pix');
      setCardId(cards[0]?.id ?? '');
    }
  }, [state, bill, cards]);

  if (!state) return null;

  async function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Dê um nome à conta.');
      return;
    }
    const value = parseBRLInput(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    const d = Number(day);
    if (!Number.isInteger(d) || d < 1 || d > 31) {
      setError('O dia do vencimento precisa ser de 1 a 31.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: trimmed,
        amount: value,
        day: d,
        paymentMethod,
        cardId: paymentMethod === 'cartao' ? cardId || undefined : undefined,
        isFixed: kind === 'fixa',
        isRecurring: true,
      };
      if (bill) await updateFixedBill(bill.id, payload);
      else await createFixedBill(payload);
      await onSaved();
      onClose();
      onToast(bill ? 'Conta atualizada' : 'Conta adicionada');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar conta.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!bill) return;
    setSaving(true);
    setError(null);
    try {
      await deleteFixedBill(bill.id);
      await onSaved();
      onClose();
      onToast('Conta excluída');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir conta.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="scrim on" onClick={onClose} aria-hidden />
      <div className="sheet on" role="dialog" aria-label={bill ? 'Editar conta' : 'Nova conta'}>
        <div className="grab" />
        <h3>{bill ? 'Editar conta' : 'Nova conta'}</h3>
        <p className="sub">Entra no total recorrente do mês e na projeção.</p>

        {error && (
          <p role="alert" style={{ fontSize: '13.5px', color: '#ff8a80', margin: '0 0 12px' }}>
            {error}
          </p>
        )}

        <div className="field">
          <label htmlFor="fx-name">Nome</label>
          <input
            id="fx-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Internet fibra"
          />
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="fx-amount">Valor (R$)</label>
            <input
              id="fx-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0,00"
            />
          </div>
          <div className="field">
            <label htmlFor="fx-day">Dia do mês</label>
            <input
              id="fx-day"
              type="number"
              min={1}
              max={31}
              value={day}
              onChange={(e) => setDay(e.target.value)}
              placeholder="10"
            />
          </div>
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="fx-tag">Tipo</label>
            <select id="fx-tag" value={kind} onChange={(e) => setKind(e.target.value as 'fixa' | 'recor')}>
              <option value="fixa">Fixa</option>
              <option value="recor">Recorrente</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="fx-method">Forma de pagamento</label>
            <select
              id="fx-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
            >
              {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {paymentMethod === 'cartao' && (
          <div className="field">
            <label htmlFor="fx-card">Cartão</label>
            <select id="fx-card" value={cardId} onChange={(e) => setCardId(e.target.value)}>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} •••• {c.last4}
                </option>
              ))}
            </select>
          </div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          {bill && (
            <button
              type="button"
              className="cta ghosty"
              style={{ flex: 1, color: '#ff8a80' }}
              disabled={saving}
              onClick={() => (confirmDelete ? void handleDelete() : setConfirmDelete(true))}
            >
              {confirmDelete ? 'Confirmar?' : 'Excluir'}
            </button>
          )}
          <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="cta" style={{ flex: 1.4 }} disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>
    </>
  );
}
