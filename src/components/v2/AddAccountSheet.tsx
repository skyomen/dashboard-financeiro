'use client';

/**
 * Sheet "Nova conta" (rodada 3, entrega 1) — conta manual sem Pluggy.
 *
 * Campos mínimos: nome, tipo (corrente/poupança/carteira), saldo inicial
 * opcional (máscara BRL já aqui) e como os débitos vencem: "na hora
 * (Pix)" ou "dia fixo no mês seguinte" (modelo do Meykson: gasto do mês
 * pago no mês seguinte). Salva via POST /api/accounts e devolve a conta
 * criada para o shell inserir na hora (refresh em background).
 *
 * POSICIONAMENTO: filha DIRETA do `.v2.device` no V2Shell, como a sheet
 * de Adicionar — nunca dentro de `.screen` (a pílula cobriria os botões).
 */
import { useEffect, useState } from 'react';
import type { AccountSummary } from '@/lib/types';
import { createAccount, friendlyError } from '@/lib/v2/api';
import { parseBRLInput } from '@/lib/money';
import MoneyInput from './MoneyInput';
import { Scrim, Sheet } from './Sheet';

export interface AddAccountSheetProps {
  open: boolean;
  onClose: () => void;
  /** Conta criada: o shell insere na lista na hora e atualiza em background. */
  onCreated: (account: AccountSummary) => void;
  onToast: (msg: string) => void;
}

export default function AddAccountSheet({ open, onClose, onCreated, onToast }: AddAccountSheetProps) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'corrente' | 'poupanca' | 'carteira'>('corrente');
  const [initialBalance, setInitialBalance] = useState('');
  const [payMode, setPayMode] = useState<'now' | 'fixed'>('now');
  const [dueDay, setDueDay] = useState('10');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setKind('corrente');
    setInitialBalance('');
    setPayMode('now');
    setDueDay('10');
    setError(null);
    setSaving(false);
  }, [open]);

  async function handleSave() {
    if (saving) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Dê um nome para a conta (ex.: Conta corrente).');
      return;
    }
    const balance = initialBalance.trim() === '' ? 0 : parseBRLInput(initialBalance);
    if (!Number.isFinite(balance)) {
      setError('Informe um saldo inicial válido.');
      return;
    }
    const day = payMode === 'now' ? 0 : Number(dueDay);
    if (payMode === 'fixed' && (!Number.isInteger(day) || day < 1 || day > 31)) {
      setError('O dia do pagamento precisa ser de 1 a 31.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const account = await createAccount({
        name: trimmed,
        kind,
        initialBalance: Math.round(balance * 100) / 100,
        dueDay: day,
      });
      // onCreated antes do onClose: o shell pode reabrir o Adicionar
      // (fluxo do bloqueio) e o onClose não deve desfazer isso.
      onCreated(account);
      onClose();
      onToast('Conta adicionada');
    } catch (err) {
      setError(friendlyError(err, 'Não consegui criar a conta. Tente de novo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Scrim open={open} onClick={onClose} />
      <Sheet open={open} ariaLabel="Nova conta">
        <div className="grab" />
        <h3>Nova conta</h3>
        <p className="sub">
          Conta manual, sem conexão — você lança Pix e débitos nela e o saldo acompanha.
        </p>

        {error && (
          <p role="alert" style={{ fontSize: '13.5px', color: '#ff8a80', margin: '0 0 12px' }}>
            {error}
          </p>
        )}

        <div className="field">
          <label htmlFor="acc-name">Nome da conta</label>
          <input
            id="acc-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Conta corrente, Carteira…"
          />
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="acc-kind">Tipo</label>
            <select
              id="acc-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
            >
              <option value="corrente">Corrente</option>
              <option value="poupanca">Poupança</option>
              <option value="carteira">Carteira</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="acc-balance">Saldo inicial</label>
            <MoneyInput id="acc-balance" value={initialBalance} onChange={setInitialBalance} />
          </div>
        </div>

        <div className="field">
          <label>Como os débitos vencem</label>
          <div className="seg" role="group" aria-label="Vencimento dos débitos">
            <button type="button" className={payMode === 'now' ? 'on' : ''} onClick={() => setPayMode('now')}>
              Na hora (Pix)
            </button>
            <button type="button" className={payMode === 'fixed' ? 'on' : ''} onClick={() => setPayMode('fixed')}>
              Dia fixo no mês seguinte
            </button>
          </div>
          {payMode === 'fixed' ? (
            <div className="field">
              <label htmlFor="acc-due-day">Dia do pagamento (mês seguinte)</label>
              <input
                id="acc-due-day"
                inputMode="numeric"
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
                placeholder="10"
              />
              <p style={{ fontSize: '13px', color: 'var(--ink-55)', marginTop: 8, lineHeight: 1.5 }}>
                O que você gastar neste mês entra nas despesas deste mês, vencendo nesse
                dia do mês seguinte.
              </p>
            </div>
          ) : (
            <p style={{ fontSize: '13px', color: 'var(--ink-55)', lineHeight: 1.5 }}>
              Pix e débito saem na hora: entram nas despesas do próprio mês do lançamento.
            </p>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="cta"
            style={{ flex: 1.4 }}
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Salvando…' : 'Adicionar conta'}
          </button>
        </div>
      </Sheet>
    </>
  );
}
