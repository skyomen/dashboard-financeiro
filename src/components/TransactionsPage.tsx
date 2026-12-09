'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { formatBRL } from '@/lib/month';
import type { Card, PaymentMethod, RecurrenceSuggestion, Transaction } from '@/lib/types';
import { PAYMENT_METHOD_LABELS } from '@/lib/types';

/**
 * Página Movimentações — o coração do app: tudo que entrou e saiu no mês.
 *
 * Tabela de lançamentos ordenada por data de lançamento (mais recentes
 * primeiro, que é a ordem em que os lançamentos chegam da Pluggy). Clicar
 * numa linha abre a edição do lançamento num card modal sobre a página
 * (fundo escurecido, fecha no ✕, ao clicar fora ou com Escape), com
 * descrição, valor, data, categoria, cartão/conta, tipo e marcadores
 * recorrente/fixa, salva via PATCH /api/transactions/[id].
 *
 * Camada 1 — sugestões de recorrência detectadas por padrão (mesma
 * descrição e valor parecido todo mês): o usuário confirma como fixa e
 * recorrente, só como recorrente, ou dispensa. Camada 2 — em qualquer
 * movimentação dá para sinalizar "recorrente" e/ou "fixa"; a marcação é
 * salva e as próximas com a mesma descrição já chegam classificadas.
 */
type TxResponse = { transactions?: Transaction[]; suggestions?: RecurrenceSuggestion[]; error?: string };

type Filter = 'all' | 'recurring' | 'fixed';
type SortOrder = 'desc' | 'asc';

function channelLabel(
  channel: PaymentMethod | undefined,
  cardId: string | undefined,
  cards: Card[],
  accountLabel?: string,
): string {
  if (channel === 'cartao' || !channel) {
    const card = cards.find((c) => c.id === cardId);
    return card ? `Cartão · ${card.name}` : 'Cartão';
  }
  const base = PAYMENT_METHOD_LABELS[channel];
  return accountLabel ? `${base} · ${accountLabel}` : base;
}

/** "2026-12-15" -> "15/12/2026" (sem passar por Date, para não trocar o dia por fuso). */
function formatDateShort(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

function Chip({ label, tone }: { label: string; tone: 'recurring' | 'fixed' | 'learned' }) {
  const cls =
    tone === 'recurring'
      ? 'border-[rgba(86,182,232,0.35)] bg-[var(--cyan-dim)] text-[var(--cyan)]'
      : tone === 'fixed'
        ? 'border-[rgba(242,184,75,0.45)] bg-[rgba(242,184,75,0.12)] text-[var(--amber)]'
        : 'border-[var(--line)] bg-[var(--panel2)] text-[var(--muted)]';
  return (
    <span className={`rounded-md border px-2 py-[3px] font-mono text-[11px] ${cls}`}>{label}</span>
  );
}

function ToggleButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`flex-none rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition disabled:opacity-50 ${
        active
          ? 'border-[var(--cyan)] bg-[var(--cyan-dim)] text-[var(--cyan)]'
          : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--txt)]'
      }`}
    >
      {children}
    </button>
  );
}

const inputCls =
  'w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel2)] px-3 py-2.5 text-[14px] text-[var(--txt)] outline-none focus:border-[var(--cyan)]';
const labelCls = 'mb-1.5 block text-[12.5px] font-semibold text-[var(--muted)]';

export default function TransactionsPage({ month, cards }: { month: string; cards: Card[] }) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [suggestions, setSuggestions] = useState<RecurrenceSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  // ── Filtros da tabela (combinam entre si) ──
  const [query, setQuery] = useState('');
  const [origin, setOrigin] = useState('all');
  const [category, setCategory] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'DEBIT' | 'CREDIT'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = useState<SortOrder>('desc');
  // ── Edição de lançamento ──
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [form, setForm] = useState({
    description: '',
    amount: '',
    date: '',
    category: '',
    type: 'DEBIT' as 'DEBIT' | 'CREDIT',
    origin: 'cartao',
    accountLabel: '',
    isRecurring: false,
    isFixed: false,
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/transactions?month=${month}`);
      const data = (await res.json()) as TxResponse;
      if (!res.ok) throw new Error(data.error || 'Falha ao carregar movimentações.');
      setTransactions(data.transactions ?? []);
      setSuggestions(data.suggestions ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar movimentações.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  // Modal de edição: fecha com Escape e trava a rolagem da página
  // enquanto o card está aberto.
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setEditing(null);
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [editing, saving]);

  async function handleSuggestion(
    s: RecurrenceSuggestion,
    action: 'confirm' | 'dismiss',
    kind?: 'fixed' | 'recurring',
  ) {
    setBusyId(s.id);
    try {
      const res = await fetch('/api/recurrence/suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: s.id, action, kind }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Falha ao resolver sugestão.');
      void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao resolver sugestão.');
    } finally {
      setBusyId(null);
    }
  }

  const categories = useMemo(
    () => [...new Set(transactions.map((t) => t.category))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [transactions],
  );

  const shown = useMemo(() => {
    const q = normalizeSearch(query.trim());
    const list = transactions.filter((t) => {
      if (filter === 'recurring' && !t.isRecurring) return false;
      if (filter === 'fixed' && !t.isFixed) return false;
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (category !== 'all' && t.category !== category) return false;
      if (origin !== 'all') {
        if (origin === 'pix' || origin === 'boleto' || origin === 'debito') {
          if (t.channel !== origin) return false;
        } else if (t.cardId !== origin) {
          return false;
        }
      }
      if (dateFrom && t.date < dateFrom) return false;
      if (dateTo && t.date > dateTo) return false;
      if (q && !normalizeSearch(t.description).includes(q)) return false;
      return true;
    });
    list.sort((a, b) =>
      sort === 'desc'
        ? b.date.localeCompare(a.date) || a.description.localeCompare(b.description, 'pt-BR')
        : a.date.localeCompare(b.date) || a.description.localeCompare(b.description, 'pt-BR'),
    );
    return list;
  }, [transactions, filter, typeFilter, category, origin, dateFrom, dateTo, query, sort]);

  const totalOut = shown.filter((t) => t.type === 'DEBIT').reduce((a, t) => a + t.amount, 0);
  const totalIn = shown.filter((t) => t.type === 'CREDIT').reduce((a, t) => a + t.amount, 0);
  const hasActiveFilters =
    query !== '' || origin !== 'all' || category !== 'all' || typeFilter !== 'all' || dateFrom !== '' || dateTo !== '';

  function clearFilters() {
    setQuery('');
    setOrigin('all');
    setCategory('all');
    setTypeFilter('all');
    setDateFrom('');
    setDateTo('');
    setFilter('all');
  }

  function openEdit(tx: Transaction) {
    setForm({
      description: tx.description,
      amount: String(tx.amount).replace('.', ','),
      date: tx.date,
      category: tx.category,
      type: tx.type,
      origin:
        tx.channel === 'cartao' || !tx.channel
          ? (tx.cardId ?? cards[0]?.id ?? 'pix')
          : (tx.channel ?? 'pix'),
      accountLabel: tx.accountLabel ?? '',
      isRecurring: !!tx.isRecurring,
      isFixed: !!tx.isFixed,
    });
    setFormError(null);
    setEditing(tx);
  }

  async function saveEdit() {
    if (!editing) return;
    const amount = Number(form.amount.replace(',', '.'));
    if (!form.description.trim()) {
      setFormError('A descrição não pode ficar vazia.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('O valor precisa ser maior que zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
      setFormError('A data precisa estar no formato AAAA-MM-DD.');
      return;
    }
    if (!form.category.trim()) {
      setFormError('A categoria não pode ficar vazia.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const isCard = cards.some((c) => c.id === form.origin);
      const res = await fetch(`/api/transactions/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: form.description.trim(),
          amount,
          date: form.date,
          category: form.category.trim(),
          type: form.type,
          channel: isCard ? 'cartao' : form.origin,
          cardId: isCard ? form.origin : null,
          accountLabel: isCard ? '' : form.accountLabel.trim(),
          isRecurring: form.isRecurring,
          isFixed: form.isFixed,
        }),
      });
      const data = (await res.json()) as { transaction?: Transaction; error?: string };
      if (!res.ok) throw new Error(data.error || 'Falha ao salvar lançamento.');
      setEditing(null);
      void load();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Falha ao salvar lançamento.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {error && (
        <div className="mb-5 rounded-2xl border border-[rgba(242,139,154,0.4)] bg-[rgba(242,139,154,0.08)] px-5 py-4 text-[14.5px] text-[var(--rose)]" role="alert">
          {error}
        </div>
      )}

      {/* ── Sugestões de recorrência ── */}
      <section className="panel mb-4" aria-label="Sugestões de recorrência">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Pode ser recorrente?</h2>
          <span className="font-mono text-[12.5px] text-[var(--faint)]">detectado por padrão</span>
        </div>
        {loading ? (
          <p className="text-[14px] text-[var(--muted)]">Procurando padrões nas suas movimentações…</p>
        ) : suggestions.length === 0 ? (
          <p className="text-[14px] leading-relaxed text-[var(--muted)]">
            Nenhuma sugestão pendente. Quando uma cobrança com a mesma descrição e valor parecido
            aparecer todo mês, ela surge aqui para você confirmar.
          </p>
        ) : (
          <>
            <p className="mb-4 text-[14px] leading-relaxed text-[var(--muted)]">
              Encontramos cobranças que se repetem todo mês. Confirme como elas devem ser tratadas —
              o app aprende e as próximas já entram classificadas.
            </p>
            <ul className="m-0 list-none p-0">
              {suggestions.map((s) => (
                <li key={s.id} className="border-b border-[var(--line-soft)] py-3.5 last:border-b-0 last:pb-0.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-[15px] font-semibold">{s.description}</div>
                      <div className="mt-[3px] text-[13px] text-[var(--muted)]">
                        {formatBRL(s.amount)}/mês · todo mês há {s.occurrences} meses
                        {s.amountStable ? ' · valor igual todo mês' : ''} ·{' '}
                        {Math.round(s.confidence * 100)}% de certeza
                      </div>
                    </div>
                    <span className="font-mono text-[12.5px] text-[var(--faint)]">
                      {channelLabel(s.channel, s.cardId, cards)}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void handleSuggestion(s, 'confirm', 'fixed')}
                      className="min-h-[40px] rounded-[10px] bg-[var(--cyan)] px-4 text-[13.5px] font-semibold text-[#04222b] transition hover:brightness-110 disabled:opacity-60"
                    >
                      Confirmar como fixa
                    </button>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void handleSuggestion(s, 'confirm', 'recurring')}
                      className="min-h-[40px] rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-4 text-[13.5px] font-semibold text-[var(--txt)] transition hover:text-[var(--cyan)] disabled:opacity-60"
                    >
                      Só recorrente
                    </button>
                    <button
                      type="button"
                      disabled={busyId === s.id}
                      onClick={() => void handleSuggestion(s, 'dismiss')}
                      className="min-h-[40px] rounded-[10px] border border-transparent bg-transparent px-3 text-[13.5px] font-semibold text-[var(--muted)] transition hover:text-[var(--txt)] disabled:opacity-60"
                    >
                      Dispensar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* ── Tabela de movimentações ── */}
      <section className="panel" aria-label="Movimentações do mês">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="flex items-center gap-2.5 text-[17px] font-bold">Movimentações</h2>
          <span className="font-mono text-[12.5px] text-[var(--faint)]">
            {shown.length} {shown.length === 1 ? 'item' : 'itens'}
            {totalOut > 0 ? ` · saídas ${formatBRL(totalOut)}` : ''}
            {totalIn > 0 ? ` · entradas ${formatBRL(totalIn)}` : ''}
          </span>
        </div>

        <div className="mb-2 flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Filtrar movimentações">
          {(
            [
              ['all', 'Todas'],
              ['recurring', 'Recorrentes'],
              ['fixed', 'Fixas'],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              aria-pressed={filter === id}
              className={`flex-none rounded-full border px-3.5 py-2 text-[13.5px] font-semibold transition ${
                filter === id
                  ? 'border-[var(--cyan)] bg-[var(--cyan-dim)] text-[var(--cyan)]'
                  : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--txt)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Filtros da tabela */}
        <div className="mb-4 grid grid-cols-2 gap-2.5 md:grid-cols-3">
          <div className="col-span-2 md:col-span-1">
            <label htmlFor="tx-search" className={labelCls}>
              Buscar na descrição
            </label>
            <input
              id="tx-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ex.: Netflix, mercado…"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="tx-origin" className={labelCls}>
              Cartão ou conta
            </label>
            <select
              id="tx-origin"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              className={inputCls}
            >
              <option value="all">Todos</option>
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  Cartão · {c.name}
                </option>
              ))}
              <option value="pix">Pix</option>
              <option value="boleto">Boleto</option>
              <option value="debito">Débito</option>
            </select>
          </div>
          <div>
            <label htmlFor="tx-category" className={labelCls}>
              Categoria
            </label>
            <select
              id="tx-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={inputCls}
            >
              <option value="all">Todas</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tx-type" className={labelCls}>
              Tipo
            </label>
            <select
              id="tx-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | 'DEBIT' | 'CREDIT')}
              className={inputCls}
            >
              <option value="all">Receitas e despesas</option>
              <option value="DEBIT">Só despesas</option>
              <option value="CREDIT">Só receitas</option>
            </select>
          </div>
          <div>
            <label htmlFor="tx-from" className={labelCls}>
              De
            </label>
            <input
              id="tx-from"
              type="date"
              value={dateFrom}
              min={`${month}-01`}
              max={`${month}-31`}
              onChange={(e) => setDateFrom(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="tx-to" className={labelCls}>
              Até
            </label>
            <input
              id="tx-to"
              type="date"
              value={dateTo}
              min={`${month}-01`}
              max={`${month}-31`}
              onChange={(e) => setDateTo(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="tx-sort" className={labelCls}>
              Ordem
            </label>
            <select
              id="tx-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortOrder)}
              className={inputCls}
            >
              <option value="desc">Mais recentes primeiro</option>
              <option value="asc">Mais antigas primeiro</option>
            </select>
          </div>
          {hasActiveFilters && (
            <div className="flex items-end">
              <button
                type="button"
                onClick={clearFilters}
                className="min-h-[42px] rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-4 text-[13.5px] font-semibold text-[var(--muted)] transition hover:text-[var(--txt)]"
              >
                Limpar filtros
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <p className="py-4 text-[14px] text-[var(--muted)]">Carregando movimentações…</p>
        ) : shown.length === 0 ? (
          <p className="py-4 text-[14px] text-[var(--muted)]">
            Nenhuma movimentação neste filtro. Ajuste os filtros ou limpe a busca.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--line)] text-[12px] uppercase tracking-[0.08em] text-[var(--faint)]">
                  <th scope="col" className="py-2.5 pr-3 font-semibold">
                    Data
                  </th>
                  <th scope="col" className="py-2.5 pr-3 font-semibold">
                    Descrição
                  </th>
                  <th scope="col" className="py-2.5 pr-3 font-semibold">
                    Categoria
                  </th>
                  <th scope="col" className="py-2.5 pr-3 font-semibold">
                    Cartão / Conta
                  </th>
                  <th scope="col" className="py-2.5 pr-3 text-right font-semibold">
                    Valor
                  </th>
                  <th scope="col" className="py-2.5 font-semibold">
                    Marcadores
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((tx) => (
                  <tr
                    key={tx.id}
                    onClick={() => openEdit(tx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openEdit(tx);
                      }
                    }}
                    tabIndex={0}
                    title="Clique para editar este lançamento"
                    className="cursor-pointer border-b border-[var(--line-soft)] transition last:border-b-0 hover:bg-[var(--panel2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--cyan)]"
                  >
                    <td className="whitespace-nowrap py-3 pr-3 font-mono text-[13.5px] text-[var(--muted)]">
                      {formatDateShort(tx.date)}
                    </td>
                    <td className="py-3 pr-3 text-[14.5px] font-semibold">
                      {tx.description}
                      {tx.installmentNumber && tx.totalInstallments ? (
                        <span className="ml-2 font-mono text-[12px] font-normal text-[var(--faint)]">
                          {tx.installmentNumber}/{tx.totalInstallments}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-3 text-[13.5px] text-[var(--muted)]">
                      {tx.category}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-3 text-[13.5px] text-[var(--muted)]">
                      {channelLabel(tx.channel, tx.cardId, cards, tx.accountLabel)}
                    </td>
                    <td
                      className={`whitespace-nowrap py-3 pr-3 text-right font-mono text-[14.5px] font-semibold ${
                        tx.type === 'CREDIT' ? 'text-[var(--cyan)]' : ''
                      }`}
                    >
                      {tx.type === 'CREDIT' ? `+${formatBRL(tx.amount)}` : formatBRL(tx.amount)}
                    </td>
                    <td className="py-3">
                      <span className="flex flex-wrap gap-1.5">
                        {tx.isRecurring && <Chip label="Recorrente" tone="recurring" />}
                        {tx.isFixed && <Chip label="Fixa" tone="fixed" />}
                        {tx.recurrenceSource === 'learned' && <Chip label="Aprendido" tone="learned" />}
                        {!tx.isRecurring && !tx.isFixed && (
                          <span className="text-[12px] text-[var(--faint)]">—</span>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[12.5px] text-[var(--faint)]">
          Clique numa linha para editar o lançamento.
        </p>
      </section>

      {/* ── Modal de edição do lançamento ── */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Editar lançamento"
          onClick={() => !saving && setEditing(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-[560px] overflow-y-auto rounded-t-3xl border border-[var(--line)] bg-[var(--panel)] p-5 sm:rounded-3xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[17px] font-bold">Editar lançamento</h3>
                <p className="mt-1 text-[13px] text-[var(--muted)]">
                  As mudanças valem para este lançamento e passam a valer nas faturas do ciclo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !saving && setEditing(null)}
                aria-label="Fechar"
                className="flex-none rounded-full border border-[var(--line)] px-3 py-1.5 text-[13px] text-[var(--muted)] hover:text-[var(--txt)]"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div className="mb-4 rounded-xl border border-[rgba(242,139,154,0.4)] bg-[rgba(242,139,154,0.08)] px-4 py-3 text-[13.5px] text-[var(--rose)]" role="alert">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="edit-description" className={labelCls}>
                  Descrição
                </label>
                <input
                  id="edit-description"
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="edit-amount" className={labelCls}>
                  Valor (R$)
                </label>
                <input
                  id="edit-amount"
                  type="text"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="edit-date" className={labelCls}>
                  Data de lançamento
                </label>
                <input
                  id="edit-date"
                  type="date"
                  value={form.date}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                  className={inputCls}
                />
                <p className="mt-1 text-[12px] text-[var(--faint)]">
                  Se a data sair deste mês, o lançamento passa a aparecer no outro mês.
                </p>
              </div>
              <div>
                <label htmlFor="edit-category" className={labelCls}>
                  Categoria
                </label>
                <input
                  id="edit-category"
                  type="text"
                  list="tx-categories"
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  className={inputCls}
                />
                <datalist id="tx-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              <div>
                <label htmlFor="edit-type" className={labelCls}>
                  Tipo
                </label>
                <select
                  id="edit-type"
                  value={form.type}
                  onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as 'DEBIT' | 'CREDIT' }))}
                  className={inputCls}
                >
                  <option value="DEBIT">Despesa</option>
                  <option value="CREDIT">Receita</option>
                </select>
              </div>
              <div>
                <label htmlFor="edit-origin" className={labelCls}>
                  Cartão / Conta
                </label>
                <select
                  id="edit-origin"
                  value={form.origin}
                  onChange={(e) => setForm((f) => ({ ...f, origin: e.target.value }))}
                  className={inputCls}
                >
                  {cards.map((c) => (
                    <option key={c.id} value={c.id}>
                      Cartão · {c.name}
                    </option>
                  ))}
                  <option value="pix">Pix</option>
                  <option value="boleto">Boleto</option>
                  <option value="debito">Débito</option>
                </select>
              </div>
              {!cards.some((c) => c.id === form.origin) && (
                <div>
                  <label htmlFor="edit-account" className={labelCls}>
                    Conta de origem
                  </label>
                  <input
                    id="edit-account"
                    type="text"
                    value={form.accountLabel}
                    onChange={(e) => setForm((f) => ({ ...f, accountLabel: e.target.value }))}
                    placeholder="Ex.: Conta corrente"
                    className={inputCls}
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <span className={labelCls}>Marcadores</span>
                <div className="flex flex-wrap gap-2">
                  <ToggleButton
                    active={form.isRecurring}
                    onClick={() => setForm((f) => ({ ...f, isRecurring: !f.isRecurring }))}
                  >
                    {form.isRecurring ? '✓ Recorrente' : 'Marcar recorrente'}
                  </ToggleButton>
                  <ToggleButton
                    active={form.isFixed}
                    onClick={() => setForm((f) => ({ ...f, isFixed: !f.isFixed }))}
                  >
                    {form.isFixed ? '✓ Fixa' : 'Marcar fixa'}
                  </ToggleButton>
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-[var(--faint)]">
                  Ao marcar, o app aprende e as próximas movimentações com a mesma descrição já
                  chegam classificadas.
                </p>
              </div>
            </div>

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveEdit()}
                className="min-h-[46px] flex-1 rounded-[12px] bg-[var(--cyan)] text-[15px] font-semibold text-[#04222b] transition hover:brightness-110 disabled:opacity-60"
              >
                {saving ? 'Salvando…' : 'Salvar lançamento'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditing(null)}
                className="min-h-[46px] rounded-[12px] border border-[var(--line)] bg-[var(--panel)] px-5 text-[15px] font-semibold text-[var(--txt)] transition disabled:opacity-60"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
