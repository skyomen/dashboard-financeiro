'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatBRL } from '@/lib/month';
import type { Card, FixedBill, PaymentMethod } from '@/lib/types';
import { PAYMENT_METHOD_LABELS } from '@/lib/types';

/**
 * Página Contas Fixas — camada 3 do modelo: cadastro manual completo.
 *
 * Mostra SÓ as contas fixas (com o selo Recorrente quando a conta também se
 * repete — ex.: o plano da TIM é fixo e recorrente; o aluguel via Pix
 * também). Recorrentes sem valor fixo (ex.: Netflix) ficam numa seção
 * compacta abaixo, para não misturar. Dá para adicionar, editar e excluir;
 * toda mudança alimenta o total de fixas do resumo e a projeção, porque
 * ambos derivam das contas.
 */
type BillsResponse = { fixed?: FixedBill[]; recurringOnly?: FixedBill[]; error?: string };

interface BillForm {
  name: string;
  amount: string;
  day: string;
  paymentMethod: PaymentMethod;
  cardId: string;
  isRecurring: boolean;
}

const EMPTY_FORM: BillForm = {
  name: '',
  amount: '',
  day: '10',
  paymentMethod: 'pix',
  cardId: '',
  isRecurring: true,
};

function parseAmount(raw: string): number {
  const n = Number(raw.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

function billDetail(b: FixedBill, cards: Card[]): string {
  const method = PAYMENT_METHOD_LABELS[b.paymentMethod];
  if (b.paymentMethod === 'cartao') {
    const card = cards.find((c) => c.id === b.cardId);
    return card ? `${method} · ${card.name}` : method;
  }
  return b.detail || method;
}

export default function FixedBillsPage({
  month,
  cards,
  onChanged,
}: {
  month: string;
  cards: Card[];
  onChanged: () => void;
}) {
  const [fixed, setFixed] = useState<FixedBill[]>([]);
  const [recurringOnly, setRecurringOnly] = useState<FixedBill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<BillForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/fixed-bills?month=${month}`);
      const data = (await res.json()) as BillsResponse;
      if (!res.ok) throw new Error(data.error || 'Falha ao carregar contas fixas.');
      setFixed(data.fixed ?? []);
      setRecurringOnly(data.recurringOnly ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar contas fixas.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  function startNew() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, cardId: cards[0]?.id ?? '' });
    setShowForm(true);
  }

  function startEdit(b: FixedBill) {
    setEditingId(b.id);
    setForm({
      name: b.name,
      amount: String(b.amount).replace('.', ','),
      day: String(b.day),
      paymentMethod: b.paymentMethod,
      cardId: b.cardId ?? cards[0]?.id ?? '',
      isRecurring: b.isRecurring,
    });
    setShowForm(true);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        amount: parseAmount(form.amount),
        day: Number(form.day),
        paymentMethod: form.paymentMethod,
        cardId: form.paymentMethod === 'cartao' ? form.cardId || undefined : undefined,
        isRecurring: form.isRecurring,
        detail: billDetail(
          {
            id: editingId ?? '',
            name: form.name.trim(),
            detail: '',
            day: Number(form.day),
            amount: parseAmount(form.amount),
            paymentMethod: form.paymentMethod,
            cardId: form.cardId,
            isFixed: true,
            isRecurring: form.isRecurring,
          },
          cards,
        ),
      };
      const url = editingId ? `/api/fixed-bills/${editingId}` : '/api/fixed-bills';
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { bill?: FixedBill; error?: string };
      if (!res.ok) throw new Error(data.error || 'Falha ao salvar conta.');
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await load();
      onChanged(); // resumo e projeção derivam das fixas — recarrega o dashboard
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao salvar conta.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    try {
      const res = await fetch(`/api/fixed-bills/${id}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Falha ao excluir conta.');
      setConfirmDeleteId(null);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao excluir conta.');
    }
  }

  // Contas pagas no cartão já estão dentro da fatura do cartão e não somam
  // aqui, para não contar duas vezes. Elas aparecem na lista com o selo.
  const cardPaid = fixed.filter((b) => b.paymentMethod === 'cartao');
  const totalFixed = fixed
    .filter((b) => b.paymentMethod !== 'cartao')
    .reduce((a, b) => a + b.amount, 0);

  return (
    <div>
      {error && (
        <div className="mb-5 rounded-2xl border border-[rgba(242,139,154,0.4)] bg-[rgba(242,139,154,0.08)] px-5 py-4 text-[14.5px] text-[var(--rose)]" role="alert">
          {error}
        </div>
      )}

      <section className="panel" aria-label="Contas fixas do mês">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Contas fixas do mês</h2>
          <span className="font-mono text-[12.5px] text-[var(--faint)]">só as fixas</span>
        </div>

        {loading ? (
          <p className="py-4 text-[14px] text-[var(--muted)]">Carregando contas fixas…</p>
        ) : (
          <>
            {fixed.map((f) => (
              <div key={f.id} className="flex items-center gap-3 border-b border-[var(--line-soft)] py-[11px] last:border-b-0">
                <div className="flex h-[46px] w-[46px] flex-none flex-col items-center justify-center rounded-[13px] border border-[var(--line-soft)] bg-[var(--panel2)]">
                  <b className="font-mono text-[16px] leading-none">{f.day}</b>
                  <small className="mt-0.5 text-[9.5px] uppercase tracking-[0.1em] text-[var(--faint)]">dia</small>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold">
                    {f.name}
                    {f.isRecurring && (
                      <span className="rounded-md border border-[rgba(86,182,232,0.35)] bg-[var(--cyan-dim)] px-2 py-[3px] font-mono text-[11px] text-[var(--cyan)]">
                        Recorrente
                      </span>
                    )}
                    {f.paymentMethod === 'cartao' && (
                      <span className="rounded-md border border-[var(--line)] bg-[var(--panel2)] px-2 py-[3px] font-mono text-[11px] text-[var(--muted)]">
                        Na fatura
                      </span>
                    )}
                  </div>
                  <div className="mt-px text-[12.5px] text-[var(--faint)]">{billDetail(f, cards)}</div>
                </div>
                <div className="whitespace-nowrap font-mono text-[14.5px] font-semibold">{formatBRL(f.amount)}</div>
                <div className="flex flex-none gap-1.5">
                  <button
                    type="button"
                    onClick={() => startEdit(f)}
                    aria-label={`Editar ${f.name}`}
                    className="rounded-[9px] border border-[var(--line)] px-2.5 py-1.5 text-[12.5px] font-semibold text-[var(--muted)] transition hover:text-[var(--txt)]"
                  >
                    Editar
                  </button>
                  {confirmDeleteId === f.id ? (
                    <button
                      type="button"
                      onClick={() => void handleDelete(f.id)}
                      className="rounded-[9px] border border-[rgba(242,139,154,0.5)] bg-[rgba(242,139,154,0.12)] px-2.5 py-1.5 text-[12.5px] font-semibold text-[var(--rose)]"
                    >
                      Confirmar?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(f.id)}
                      aria-label={`Excluir ${f.name}`}
                      className="rounded-[9px] border border-[var(--line)] px-2.5 py-1.5 text-[12.5px] font-semibold text-[var(--muted)] transition hover:text-[var(--rose)]"
                    >
                      Excluir
                    </button>
                  )}
                </div>
              </div>
            ))}
            <div className="mt-3.5 flex items-center justify-between border-t border-dashed border-[var(--line)] pt-3.5 text-[14px] text-[var(--muted)]">
              <span>Total de contas fixas</span>
              <b className="font-mono text-[17px] text-[var(--txt)]">{formatBRL(totalFixed)}</b>
            </div>
            {cardPaid.length > 0 && (
              <p className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--faint)]">
                Contas marcadas como “Na fatura” são pagas dentro da fatura do cartão e não
                somam neste total, para não contar duas vezes.
              </p>
            )}
          </>
        )}

        {/* ── Formulário: adicionar / editar ── */}
        {!showForm ? (
          <button
            type="button"
            onClick={startNew}
            className="mt-4 min-h-[48px] w-full rounded-[12px] border border-dashed border-[var(--line)] bg-transparent px-5 text-[14.5px] font-semibold text-[var(--cyan)] transition hover:border-[var(--cyan)]"
          >
            + Adicionar conta fixa
          </button>
        ) : (
          <div className="mt-4 rounded-[16px] border border-[var(--line)] bg-[var(--panel2)] p-4">
            <h3 className="mb-3 text-[15px] font-bold">
              {editingId ? 'Editar conta fixa' : 'Nova conta fixa'}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-[13px] font-semibold text-[var(--muted)]">
                Nome
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex.: Aluguel"
                  className="mt-1.5 block w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg2)] px-3 py-2.5 text-[14.5px] font-normal text-[var(--txt)] outline-none focus:border-[var(--cyan)]"
                />
              </label>
              <label className="block text-[13px] font-semibold text-[var(--muted)]">
                Valor (R$)
                <input
                  type="text"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  placeholder="Ex.: 2200,00"
                  className="mt-1.5 block w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg2)] px-3 py-2.5 font-mono text-[14.5px] font-normal text-[var(--txt)] outline-none focus:border-[var(--cyan)]"
                />
              </label>
              <label className="block text-[13px] font-semibold text-[var(--muted)]">
                Dia do vencimento
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={form.day}
                  onChange={(e) => setForm({ ...form, day: e.target.value })}
                  className="mt-1.5 block w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg2)] px-3 py-2.5 font-mono text-[14.5px] font-normal text-[var(--txt)] outline-none focus:border-[var(--cyan)]"
                />
              </label>
              <label className="block text-[13px] font-semibold text-[var(--muted)]">
                Forma de pagamento
                <select
                  value={form.paymentMethod}
                  onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })}
                  className="mt-1.5 block w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg2)] px-3 py-2.5 text-[14.5px] font-normal text-[var(--txt)] outline-none focus:border-[var(--cyan)]"
                >
                  {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                    <option key={m} value={m}>
                      {PAYMENT_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              {form.paymentMethod === 'cartao' && (
                <label className="block text-[13px] font-semibold text-[var(--muted)]">
                  Cartão
                  <select
                    value={form.cardId}
                    onChange={(e) => setForm({ ...form, cardId: e.target.value })}
                    className="mt-1.5 block w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg2)] px-3 py-2.5 text-[14.5px] font-normal text-[var(--txt)] outline-none focus:border-[var(--cyan)]"
                  >
                    {cards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} •••• {c.last4}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-2.5 pt-6 text-[14px] font-medium text-[var(--txt)]">
                <input
                  type="checkbox"
                  checked={form.isRecurring}
                  onChange={(e) => setForm({ ...form, isRecurring: e.target.checked })}
                  className="h-[18px] w-[18px] accent-[#56b6e8]"
                />
                Também é recorrente (repete todo mês)
              </label>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
                className="min-h-[44px] rounded-[10px] bg-[var(--cyan)] px-5 text-[14.5px] font-semibold text-[#04222b] transition hover:brightness-110 disabled:opacity-60"
              >
                {saving ? 'Salvando…' : editingId ? 'Salvar alterações' : 'Adicionar conta'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setForm(EMPTY_FORM);
                }}
                className="min-h-[44px] rounded-[10px] border border-[var(--line)] bg-transparent px-5 text-[14.5px] font-semibold text-[var(--muted)] transition hover:text-[var(--txt)]"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ── Recorrentes sem valor fixo ── */}
      {recurringOnly.length > 0 && (
        <section className="panel mt-4" aria-label="Recorrentes sem valor fixo">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Recorrentes sem valor fixo</h2>
            <span className="font-mono text-[12.5px] text-[var(--faint)]">assinaturas</span>
          </div>
          <p className="mb-3 text-[13.5px] leading-relaxed text-[var(--muted)]">
            Cobranças que se repetem todo mês, mas não são uma obrigação fixa — por isso não entram
            no total de contas fixas. Dá para marcar qualquer uma como fixa na página de
            Movimentações.
          </p>
          {recurringOnly.map((b) => (
            <div key={b.id} className="flex items-center gap-3 border-b border-[var(--line-soft)] py-[11px] last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-semibold">{b.name}</div>
                <div className="mt-px text-[12.5px] text-[var(--faint)]">{billDetail(b, cards)}</div>
              </div>
              <div className="whitespace-nowrap font-mono text-[14.5px] font-semibold">{formatBRL(b.amount)}</div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
