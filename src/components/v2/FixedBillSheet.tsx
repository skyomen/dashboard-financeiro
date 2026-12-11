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
import { useEffect, useRef, useState } from 'react';
import type { Card, FixedBill, PaymentMethod } from '@/lib/types';
import { PAYMENT_METHOD_LABELS } from '@/lib/types';
import { createFixedBill, deleteFixedBill, updateFixedBill, friendlyError } from '@/lib/v2/api';
import { parseBRLInput } from '@/lib/money';
import { monthLabel } from '@/lib/month';
import MoneyInput from './MoneyInput';
import { Scrim, Sheet } from './Sheet';

export interface FixedBillSheetProps {
  /** null = fechado; { bill: null } = nova conta; { bill } = editar. */
  state: { bill: FixedBill | null } | null;
  cards: Card[];
  /** Mês selecionado no app: início padrão do cadastro e mês a partir
   * do qual a exclusão com escopo vale (§8.13). */
  month: string;
  onClose: () => void;
  /** Recarrega os dados (dashboard + fixas) depois de salvar/excluir. */
  onSaved: () => Promise<void>;
  onToast: (msg: string) => void;
}

export default function FixedBillSheet({ state, cards, month, onClose, onSaved, onToast }: FixedBillSheetProps) {
  // Último estado aberto: durante a animação de saída o conteúdo não
  // pode trocar/vanish (state já voltou a null).
  const lastStateRef = useRef(state);
  if (state) lastStateRef.current = state;
  const bill = (state ?? lastStateRef.current)?.bill ?? null;
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState('');
  const [kind, setKind] = useState<'fixa' | 'recor'>('fixa');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [cardId, setCardId] = useState('');
  const [startMonth, setStartMonth] = useState(month);
  const [endMonth, setEndMonth] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteScopeOpen, setDeleteScopeOpen] = useState(false);

  useEffect(() => {
    if (!state) return;
    setError(null);
    setSaving(false);
    setDeleteScopeOpen(false);
    if (bill) {
      setName(bill.name);
      setAmount(String(bill.amount).replace('.', ','));
      setDay(String(bill.day));
      setKind(bill.isFixed ? 'fixa' : 'recor');
      setPaymentMethod(bill.paymentMethod);
      setCardId(bill.cardId ?? '');
      setStartMonth(bill.startMonth ?? month);
      setEndMonth(bill.endMonth ?? '');
    } else {
      setName('');
      setAmount('');
      setDay('');
      setKind('fixa');
      setPaymentMethod('pix');
      setCardId(cards[0]?.id ?? '');
      setStartMonth(month);
      setEndMonth('');
    }
  }, [state, bill, cards, month]);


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
    if (paymentMethod === 'cartao' && !cardId) {
      setError('Escolha o cartão dessa conta.');
      return;
    }
    if (endMonth && endMonth < startMonth) {
      setError('O último mês não pode ser antes do mês de início.');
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
        startMonth,
        endMonth: endMonth || null,
      };
      if (bill) await updateFixedBill(bill.id, payload);
      else await createFixedBill(payload);
      // Fecha/confirma na hora (§8.17); totais revalidam atrás.
      onClose();
      onToast(bill ? 'Conta atualizada' : 'Conta adicionada');
      void onSaved();
    } catch (err) {
      setError(friendlyError(err, 'Falha ao salvar conta.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(scope: 'month' | 'fromMonth') {
    if (!bill) return;
    setSaving(true);
    setError(null);
    try {
      await deleteFixedBill(bill.id, scope, month);
      onClose();
      void onSaved();
      onToast(
        scope === 'month'
          ? `Excluída só em ${monthLabel(month).split(' de ')[0].toLowerCase()}`
          : `Cancelada de ${monthLabel(month).split(' de ')[0].toLowerCase()} em diante`,
      );
    } catch (err) {
      setError(friendlyError(err, 'Falha ao excluir conta.'));
      setDeleteScopeOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Scrim open={!!state} onClick={onClose} />
      <Sheet open={!!state} ariaLabel={bill ? 'Editar conta' : 'Nova conta'}>
        <div className="grab" />
        {deleteScopeOpen && bill ? (
          <>
            <h3>Excluir {bill.name}</h3>
            <p className="sub">Apagar só a de {monthLabel(month).split(' de ')[0].toLowerCase()} ou a deste mês e todas as seguintes?</p>
            {error && (
              <p role="alert" style={{ fontSize: '13.5px', color: '#ff8a80', margin: '0 0 12px' }}>
                {error}
              </p>
            )}
            <div>
              <button
                type="button"
                className="sheet-row"
                disabled={saving}
                onClick={() => void handleDelete('month')}
              >
                <span className="grow">
                  <span className="t1">Só a de {monthLabel(month).split(' de ')[0].toLowerCase()}</span>
                  <br />
                  <span className="t2">Os outros meses continuam como estão.</span>
                </span>
              </button>
              <button
                type="button"
                className="sheet-row"
                disabled={saving}
                onClick={() => void handleDelete('fromMonth')}
              >
                <span className="grow">
                  <span className="t1">A de {monthLabel(month).split(' de ')[0].toLowerCase()} e todas as seguintes</span>
                  <br />
                  <span className="t2">Cancela daqui em diante; meses passados ficam.</span>
                </span>
              </button>
            </div>
            <button
              type="button"
              className="cta ghosty"
              style={{ width: '100%', marginTop: 10 }}
              disabled={saving}
              onClick={() => setDeleteScopeOpen(false)}
            >
              Voltar
            </button>
          </>
        ) : (
          <>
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
            <label htmlFor="fx-amount">Valor</label>
            <MoneyInput id="fx-amount" value={amount} onChange={setAmount} />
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
        <div className="frow">
          <div className="field">
            <label htmlFor="fx-start">Começa em</label>
            <input
              id="fx-start"
              type="month"
              value={startMonth}
              onChange={(e) => setStartMonth(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="fx-end">Último mês · opcional</label>
            <input
              id="fx-end"
              type="month"
              value={endMonth}
              min={startMonth || undefined}
              onChange={(e) => setEndMonth(e.target.value)}
            />
          </div>
        </div>
        <p style={{ fontSize: '13px', color: 'var(--ink-55)', margin: '-4px 0 14px' }}>
          {endMonth
            ? `Repete todo mês até ${monthLabel(endMonth).toLowerCase()}.`
            : 'Sem prazo: repete todo mês até você cancelar.'}
        </p>

        <div style={{ display: 'flex', gap: 10 }}>
          {bill && (
            <button
              type="button"
              className="cta ghosty"
              style={{ flex: 1, color: '#ff8a80' }}
              disabled={saving}
              onClick={() => setDeleteScopeOpen(true)}
            >
              Excluir
            </button>
          )}
          <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="cta" style={{ flex: 1.4 }} disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
          </>
        )}
      </Sheet>
    </>
  );
}
