'use client';

import { useState } from 'react';
import { formatBRL, monthShort } from '@/lib/month';
import { formatCycleRange } from '@/lib/billing';
import type { Card, CardInvoice, Installment } from '@/lib/types';

/**
 * Página Cartões — card limpo, só o essencial de cada cartão: nome, saldo
 * consumido (limite bloqueado), disponível e a barra de uso do limite.
 *
 * Saldo consumido = fatura do ciclo em aberto + parcelas futuras já
 * comprometidas neste cartão (parcelas que ainda vão cair nas próximas
 * faturas). Conforme as faturas são pagas, o consumido é liberado e o
 * disponível aumenta — a barra e os valores acompanham isso mês a mês.
 *
 * Cada card mostra o ciclo da fatura exibida (ex.: "ciclo 29/nov – 28/dez")
 * e o vencimento dela, e dá para editar o dia de fechamento e o dia de
 * vencimento do cartão — o ciclo é recalculado a partir dos novos dias.
 */
function shortDate(iso: string): string {
  const day = Number(iso.split('-')[2]);
  return `${String(day).padStart(2, '0')}/${monthShort(iso.slice(0, 7)).toLowerCase()}`;
}

export default function CardsPage({
  cards,
  invoices,
  installments,
  onChanged,
}: {
  cards: Card[];
  invoices: CardInvoice[];
  installments: Installment[];
  onChanged: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [closeDay, setCloseDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = cards.map((card) => {
    const invoice = invoices.find((i) => i.cardId === card.id);
    const invoiceTotal = invoice?.invoiceTotal ?? 0;
    const futureInstallments = installments
      .filter((p) => p.cardId === card.id)
      .reduce((a, p) => a + p.remainingAmount, 0);
    const consumed = Math.round((invoiceTotal + futureInstallments) * 100) / 100;
    const available = Math.round((card.limit - consumed) * 100) / 100;
    const consumedPct = Math.min(100, Math.round((consumed / card.limit) * 100));
    return { card, invoice, consumed, available, consumedPct };
  });

  const totalLimit = cards.reduce((a, c) => a + c.limit, 0);
  const totalConsumed = rows.reduce((a, r) => a + r.consumed, 0);
  const totalAvailable = Math.round((totalLimit - totalConsumed) * 100) / 100;

  function startEdit(card: Card) {
    setEditingId(card.id);
    setCloseDay(String(card.closeDay));
    setDueDay(String(card.dueDay));
    setError(null);
  }

  async function handleSave(card: Card) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/cards/${card.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ closeDay: Number(closeDay), dueDay: Number(dueDay) }),
      });
      const data = (await res.json()) as { card?: Card; error?: string };
      if (!res.ok) throw new Error(data.error || 'Falha ao salvar o cartão.');
      setEditingId(null);
      onChanged(); // faturas e linha do tempo derivam do ciclo — recarrega
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao salvar o cartão.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {/* ── Resumo geral dos limites ── */}
      <section className="panel mb-4" aria-label="Resumo dos limites">
        <div className="grid grid-cols-3 gap-3 text-center sm:gap-6">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">Limite total</div>
            <div className="mt-1.5 font-mono text-[clamp(17px,2.4vw,24px)] font-bold">{formatBRL(totalLimit)}</div>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">Consumido</div>
            <div className="mt-1.5 font-mono text-[clamp(17px,2.4vw,24px)] font-bold text-[var(--orange)]">{formatBRL(totalConsumed)}</div>
          </div>
          <div>
            <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--muted)]">Disponível</div>
            <div className="mt-1.5 font-mono text-[clamp(17px,2.4vw,24px)] font-bold text-[var(--lime)]">{formatBRL(totalAvailable)}</div>
          </div>
        </div>
        <p className="mt-4 border-t border-[var(--line-soft)] pt-3.5 text-center text-[13.5px] leading-relaxed text-[var(--muted)]">
          O saldo consumido é o limite bloqueado pela fatura em aberto + parcelas futuras.
          Conforme você paga as faturas, ele é liberado e o disponível aumenta.
        </p>
      </section>

      {error && (
        <div className="mb-4 rounded-2xl border border-[rgba(242,139,154,0.4)] bg-[rgba(242,139,154,0.08)] px-5 py-3.5 text-[14px] text-[var(--rose)]" role="alert">
          {error}
        </div>
      )}

      {/* ── Cartões ── */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map(({ card, invoice, consumed, available, consumedPct }) => (
          <article key={card.id} className={`ccard cc-${card.gradient}`}>
            <div className="relative z-[1] flex items-start justify-between">
              <div className="text-[17px] font-extrabold leading-[1.15]">
                {card.name}
                <small className="mt-[3px] block text-[11.5px] font-medium uppercase tracking-[0.06em] opacity-75">{card.variant}</small>
              </div>
              <div className="h-7 w-[38px] flex-none rounded-md bg-[linear-gradient(135deg,#f6d67c,#c9a227)] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)]" aria-hidden="true" />
            </div>
            <div className="relative z-[1] mt-4 font-mono text-[14px] tracking-[0.14em] opacity-90">•••• •••• •••• {card.last4}</div>

            <div className="relative z-[1] mt-5">
              <div className="font-mono text-[11px] uppercase tracking-[0.1em] opacity-70">Consumido · bloqueado</div>
              <div className="mt-[3px] font-mono text-[23px] font-bold">{formatBRL(consumed)}</div>
            </div>

            <div className="relative z-[1] mt-4">
              <div className="h-1.5 overflow-hidden rounded-full bg-black/35">
                <div className="h-full bg-white/90" style={{ width: `${consumedPct}%` }} />
              </div>
              <p className="mt-1.5 font-mono text-[11.5px] opacity-80">
                Disponível {formatBRL(available)} de {formatBRL(card.limit)} · {consumedPct}% usado
              </p>
            </div>

            {/* Ciclo da fatura exibida + vencimento */}
            <div className="relative z-[1] mt-4 border-t border-white/20 pt-3 text-[12.5px] leading-relaxed opacity-90">
              {invoice ? (
                <>
                  <div>
                    Fatura de {monthShort(invoice.cycleEnd.slice(0, 7)).toLowerCase()} · ciclo{' '}
                    {formatCycleRange(invoice.cycleStart, invoice.cycleEnd)}
                  </div>
                  <div>
                    Fecha dia {card.closeDay} · vence {shortDate(invoice.dueDate)}
                    {!invoice.dueInSelectedMonth && ' · paga no mês seguinte'}
                  </div>
                </>
              ) : (
                <div>
                  Fecha dia {card.closeDay} · vence dia {card.dueDay}
                </div>
              )}
            </div>

            {/* Edição do ciclo */}
            {editingId === card.id ? (
              <div className="relative z-[1] mt-3 rounded-xl bg-black/25 p-3">
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[11.5px] font-semibold uppercase tracking-[0.06em] opacity-80">
                    Fecha dia
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={closeDay}
                      onChange={(e) => setCloseDay(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-white/30 bg-black/30 px-2.5 py-2 font-mono text-[14px] text-white outline-none"
                    />
                  </label>
                  <label className="block text-[11.5px] font-semibold uppercase tracking-[0.06em] opacity-80">
                    Vence dia
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={dueDay}
                      onChange={(e) => setDueDay(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-white/30 bg-black/30 px-2.5 py-2 font-mono text-[14px] text-white outline-none"
                    />
                  </label>
                </div>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSave(card)}
                    disabled={saving}
                    className="min-h-[36px] flex-1 rounded-lg bg-white px-3 text-[13px] font-bold text-black transition hover:brightness-95 disabled:opacity-60"
                  >
                    {saving ? 'Salvando…' : 'Salvar ciclo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="min-h-[36px] rounded-lg border border-white/40 px-3 text-[13px] font-semibold text-white"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => startEdit(card)}
                className="relative z-[1] mt-3 rounded-lg border border-white/30 px-3 py-1.5 text-[12.5px] font-semibold text-white/90 transition hover:bg-white/10"
              >
                Editar fechamento e vencimento
              </button>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
