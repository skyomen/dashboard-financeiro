'use client';

/**
 * Sheet "Nova movimentação" (item 8 da finalização, 2026-12-10) — o botão
 * "Adicionar" da Home.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #sheet-add):
 * sheet inferior translúcida com handle, segmento Despesa/Receita,
 * descrição, valor, data, categoria e cartão/conta, Cancelar + Adicionar.
 * Salva de verdade via POST /api/transactions (createTransaction).
 *
 * Rodada 3, entrega 1:
 * - Sem nenhum cartão OU conta cadastrado, o Adicionar é bloqueado com
 *   orientação e botões para cadastrar cartão/conta (lançamento sem
 *   instrumento não tem vencimento — era o "Total a pagar R$ 0,00").
 * - Conta tem canal Pix/Débito escolhido aqui (antes marcava 'debito'
 *   sempre, errado para Pix).
 * - Conta manual com dia fixo mostra em que mês/dia o débito entra no
 *   Total a pagar, para não parecer que sumiu.
 * - Ao salvar, a sheet fecha e o toast aparece NA HORA; o shell insere o
 *   lançamento otimisticamente e atualiza em background (antes esperava
 *   o refresh completo do shell — minutos em produção).
 *
 * POSICIONAMENTO OBRIGATÓRIO (Tarefa 3, 2026-12-10): esta sheet só pode
 * ser renderizada como filha DIRETA do `.v2.device` (no V2Shell, como o
 * sheet Mais) — nunca dentro de um `.screen` ou de outro componente da
 * aba. O `.screen` é `position:absolute` com z-index 5 e vira o teto de
 * empilhamento da sheet: o scrim e a sheet ficavam pintados ABAIXO da
 * tabbar (z-26) e da topbar (z-24), e os botões Cancelar/Adicionar do
 * rodapé — que ficam exatamente na faixa da tabbar — eram cobertos por
 * ela e não recebiam o toque. No DOM e no getBoundingClientRect tudo
 * parecia certo (o jsdom 26/26 do item 8 não enxerga pintura); só o
 * elementFromPoint + o screenshot revelaram a oclusão. Na prévia a
 * `#sheet-add` é filha direta do `.device` (z-41 > tabbar z-26).
 *
 * Zero dados fictícios: cartões e contas são só os que existem de verdade
 * (contas em USD nunca aparecem — item 4 da finalização); categorias
 * sugeridas são as 6 fixas da v2 + as que já existem nos lançamentos.
 * Mensagens amigáveis dentro da sheet: nenhuma mensagem técnica chega à
 * tela (nada de prisma, 500, fetch) — erro de servidor vira texto claro
 * em português, detalhe só no log.
 */
import { useEffect, useMemo, useState } from 'react';
import type { AccountSummary, Card, DescriptionHint, Transaction } from '@/lib/types';
import { isCreditCardAccount } from '@/lib/types';
import { accountDisplayName, cardPresentation } from './cardLogos';
import { addMonths, monthShort } from '@/lib/month';
import { createTransaction } from '@/lib/v2/api';
import { parseBRLInput } from '@/lib/money';
import {
  categoryOptions,
  descriptionSuggestions,
  canonicalCategory,
  suggestCategory,
} from '@/lib/categories';
import MoneyInput from './MoneyInput';
import CategoryPicker from './CategoryPicker';
import { Scrim, Sheet } from './Sheet';
import { categoryIcon } from './icons';

type SourceKey = '' | `card:${string}` | `account:${string}`;

function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Traduz um erro de salvamento para português claro. Só as mensagens de
 * validação conhecidas do provedor passam como estão (são amigáveis);
 * qualquer outro texto (erro de rede, de banco, de infra) vira a mensagem
 * genérica — nunca vaza detalhe técnico para a tela. O casamento é por
 * frase exata conhecida, nunca por substring curta: "data" casaria com
 * "database" e mostraria o erro errado.
 */
export function friendlySaveError(message: string): string {
  const m = message.trim();
  if (m.includes('Dê uma descrição')) return 'Dê uma descrição à movimentação.';
  if (m.includes('O valor precisa ser maior que zero')) return 'Informe um valor maior que zero.';
  if (m.includes('A data precisa')) return 'Informe uma data válida.';
  if (m.includes('Informe a categoria')) return 'Informe uma categoria.';
  if (m.includes('O tipo precisa')) return 'Escolha se é despesa ou receita.';
  if (m.includes('A origem precisa')) return 'Escolha um cartão ou uma conta válida.';
  if (m.includes('Cartão não encontrado')) return 'Esse cartão não existe mais. Escolha outro cartão ou conta.';
  if (m.includes('Cadastre um cartão ou uma conta')) return 'Cadastre um cartão ou uma conta antes de lançar uma movimentação.';
  if (m.includes('Escolha um cartão')) return 'Escolha um cartão ou uma conta para este lançamento.';
  if (m.includes('Conta não encontrada')) return 'Essa conta não existe mais. Escolha outra conta ou cartão.';
  return 'Não consegui salvar a movimentação. Verifique sua conexão e tente de novo.';
}

export interface AddTransactionSheetProps {
  open: boolean;
  /** Mês selecionado na Home (AAAA-MM) — a data padrão cai dentro dele. */
  month: string;
  cards: Card[];
  accounts: AccountSummary[];
  transactions: Transaction[];
  /** Descrições recentes (autocomplete limitado do bootstrap). */
  hints?: DescriptionHint[];
  onClose: () => void;
  /** Lançamento salvo: o shell insere na hora e atualiza em background. */
  onCreated: (tx: Transaction) => void;
  /** Abre o fluxo de cartões existente (bloqueio sem instrumento). */
  onOpenCards: () => void;
  /** Abre a sheet de nova conta (bloqueio sem instrumento). */
  onOpenAddAccount: () => void;
  onToast: (msg: string) => void;
}

export default function AddTransactionSheet({
  open,
  month,
  cards,
  accounts,
  transactions,
  hints = [],
  onClose,
  onCreated,
  onOpenCards,
  onOpenAddAccount,
  onToast,
}: AddTransactionSheetProps) {
  const [type, setType] = useState<'out' | 'in'>('out');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [category, setCategory] = useState<string>('Moradia');
  // Categoria escolhida à mão nunca é sobrescrita pela sugestão.
  const [categoryManual, setCategoryManual] = useState(false);
  const [categorySuggested, setCategorySuggested] = useState(false);
  const [acOpen, setAcOpen] = useState(false);
  const [source, setSource] = useState<SourceKey>('');
  const [accountChannel, setAccountChannel] = useState<'pix' | 'debito'>('pix');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /* ── Opções de cartão/conta — só o que existe de verdade ── */
  const sourceOptions = useMemo<{ key: SourceKey; label: string }[]>(() => {
    const opts: { key: SourceKey; label: string }[] = [];
    cards.forEach((c) => opts.push({ key: `card:${c.id}`, label: `${cardPresentation(c).displayName} •••• ${c.last4}` }));
    // Só contas em BRL viram opção — contas em USD não aparecem em
    // nenhuma lista (decisão do usuário, 2026-12-10, item 4).
    accounts
      .filter((a) => (a.currencyCode || 'BRL') === 'BRL' && !isCreditCardAccount(a))
      .forEach((a) => opts.push({ key: `account:${a.id}`, label: accountDisplayName(a) }));
    return opts;
  }, [cards, accounts]);

  const brlAccounts = useMemo(
    () => accounts.filter((a) => (a.currencyCode || 'BRL') === 'BRL' && !isCreditCardAccount(a)),
    [accounts],
  );
  /** Sem cartão e sem conta não há vencimento possível: bloqueia. */
  const blocked = cards.length === 0 && brlAccounts.length === 0;
  const selectedAccount = source.startsWith('account:')
    ? brlAccounts.find((a) => a.id === source.slice('account:'.length))
    : undefined;

  /* ── Categorias do seletor: SOMENTE as padrão (tarefa 7) ── */
  const categoryList = useMemo(
    () =>
      categoryOptions([
        ...hints.map((h) => h.category),
        ...transactions.map((t) => t.category),
      ]),
    [hints, transactions],
  );

  /* ── Autocomplete de descrição: só histórico real (hints do
     bootstrap, teto 50) — sem request por tecla, sem invenção. ── */
  const acSuggestions = useMemo(
    () => (acOpen ? descriptionSuggestions(desc, hints) : []),
    [acOpen, desc, hints],
  );

  // Abrir a sheet sempre recomeça o formulário (como na prévia).
  useEffect(() => {
    if (!open) return;
    const today = todayISO();
    setType('out');
    setDesc('');
    setAmount('');
    setDate(today.slice(0, 7) === month ? today : `${month}-01`);
    setCategory('Moradia');
    setCategoryManual(false);
    setCategorySuggested(false);
    setAcOpen(false);
    setSource(sourceOptions[0]?.key ?? '');
    setAccountChannel('pix');
    setError(null);
    setSaving(false);
    // sourceOptions é derivado de cards/accounts; recalcular aqui evita
    // stale closure sem entrar no array de deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, month]);

  function setKind(k: 'out' | 'in') {
    setType(k);
    // Trocar o tipo é escolha explícita: receita → "Receita"; voltar
    // para despesa com "Receita" → "Moradia". A sugestão por descrição
    // volta a valer (manual é resetado).
    setCategoryManual(false);
    setCategorySuggested(false);
    if (k === 'in') setCategory('Receita');
    else if (category === 'Receita') setCategory('Moradia');
  }

  /** Descrição digitada: sugere categoria (aprendido → regra), sem
   * nunca sobrescrever escolha manual do usuário. */
  function handleDescChange(value: string) {
    setDesc(value);
    setAcOpen(true);
    if (categoryManual) return;
    const suggestion = suggestCategory(value, hints);
    if (suggestion) {
      setCategory(suggestion.category);
      setCategorySuggested(true);
    } else if (categorySuggested) {
      setCategory(type === 'in' ? 'Receita' : 'Moradia');
      setCategorySuggested(false);
    }
  }

  /** Sugestão do autocomplete escolhida: descrição + categoria dela. */
  function pickHint(hint: { description: string; category: string }) {
    setDesc(hint.description);
    setAcOpen(false);
    const hintCategory = canonicalCategory(hint.category);
    if (!categoryManual && hintCategory) {
      setCategory(hintCategory);
      setCategorySuggested(true);
    }
  }

  async function handleSave() {
    if (saving) return;
    const trimmedDesc = desc.trim();
    if (!trimmedDesc) {
      setError('Dê uma descrição à movimentação.');
      return;
    }
    const value = parseBRLInput(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Informe um valor maior que zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Informe uma data válida.');
      return;
    }
    const trimmedCategory = category.trim();
    if (!trimmedCategory) {
      setError('Informe uma categoria.');
      return;
    }
    const isCard = source.startsWith('card:');
    const isAccount = source.startsWith('account:');
    if (!isCard && !isAccount) {
      setError('Escolha um cartão ou uma conta para este lançamento.');
      return;
    }
    const cardId = isCard ? source.slice('card:'.length) : undefined;
    const account = isAccount
      ? accounts.find((a) => a.id === source.slice('account:'.length))
      : undefined;
    setSaving(true);
    setError(null);
    try {
      const tx = await createTransaction({
        description: trimmedDesc,
        amount: Math.round(value * 100) / 100,
        date,
        category: trimmedCategory,
        type: type === 'in' ? 'CREDIT' : 'DEBIT',
        cardId,
        channel: isCard ? 'cartao' : accountChannel,
        accountLabel: account?.name,
      });
      // Fecha e confirma NA HORA: o shell insere o lançamento e atualiza
      // os totais em background. Esperar o refresh aqui era o travamento
      // de minutos relatado em produção.
      onClose();
      onToast(type === 'in' ? 'Receita adicionada' : 'Despesa adicionada');
      onCreated(tx);
    } catch (err) {
      setError(friendlySaveError(err instanceof Error ? err.message : ''));
    } finally {
      setSaving(false);
    }
  }

  // Conta manual com dia fixo (§8.9): a despesa entra no Total despesas
  // do mês do lançamento; o vencimento é o dia fixo do mês seguinte.
  const dueHint =
    type === 'out' && selectedAccount?.manual && (selectedAccount.dueDay ?? 0) > 0 && date
      ? `Entra nas despesas de ${monthShort(date.slice(0, 7)).toLowerCase()}, vence dia ${selectedAccount.dueDay} de ${monthShort(addMonths(date.slice(0, 7), 1)).toLowerCase()}`
      : null;

  return (
    <>
      <Scrim open={open} onClick={onClose} />
      <Sheet open={open} ariaLabel="Nova movimentação">
        <div className="grab" />
        <h3>Nova movimentação</h3>
        <p className="sub">Escolha o tipo e preencha os dados — ela entra na lista de movimentações.</p>

        {blocked ? (
          <>
            <p style={{ fontSize: '15px', lineHeight: 1.55, margin: '4px 0 16px' }}>
              Antes do primeiro lançamento, cadastre um cartão ou uma conta. É o cartão/conta
              que define o ciclo/vencimento — sem isso, o valor não entra no Total despesas.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                className="cta"
                onClick={() => {
                  onClose();
                  onOpenCards();
                }}
              >
                Adicionar cartão
              </button>
              <button
                type="button"
                className="cta ghosty"
                onClick={() => {
                  onClose();
                  onOpenAddAccount();
                }}
              >
                Adicionar conta
              </button>
              <button type="button" className="cta ghosty" onClick={onClose}>
                Cancelar
              </button>
            </div>
          </>
        ) : (
          <>

        {error && (
          <p role="alert" style={{ fontSize: '13.5px', color: '#ff8a80', margin: '0 0 12px' }}>
            {error}
          </p>
        )}

        <div className="seg" role="group" aria-label="Tipo da movimentação">
          <button type="button" className={type === 'out' ? 'on' : ''} onClick={() => setKind('out')}>
            Despesa
          </button>
          <button type="button" className={type === 'in' ? 'on' : ''} onClick={() => setKind('in')}>
            Receita
          </button>
        </div>

        <div className="field">
          <label htmlFor="add-desc">Descrição</label>
          <input
            id="add-desc"
            value={desc}
            autoComplete="off"
            onChange={(e) => handleDescChange(e.target.value)}
            onFocus={() => setAcOpen(true)}
            onBlur={() => window.setTimeout(() => setAcOpen(false), 150)}
            placeholder="Ex.: Supermercado, Pix recebido…"
          />
          {acSuggestions.length > 0 && (
            <div className="desc-ac" role="listbox" aria-label="Descrições anteriores">
              {acSuggestions.map((h) => {
                const { Icon } = categoryIcon(h.category);
                return (
                  <button
                    key={h.description}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className="desc-ac-row"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickHint(h)}
                  >
                    <span className="cat-picker-ic" aria-hidden>
                      <Icon />
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="t1">{h.description}</span>
                      <span className="t2">{h.category}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="frow">
          <div className="field">
            <label htmlFor="add-amount">Valor</label>
            <MoneyInput id="add-amount" value={amount} onChange={setAmount} />
          </div>
          <div className="field">
            <label htmlFor="add-date">Data</label>
            <input id="add-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="add-cat">Categoria</label>
          <CategoryPicker
            id="add-cat"
            value={category}
            options={categoryList}
            suggested={categorySuggested}
            onChange={(c) => {
              setCategory(c);
              setCategoryManual(true);
              setCategorySuggested(false);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="add-source">Cartão / conta</label>
          <select id="add-source" value={source} onChange={(e) => setSource(e.target.value as SourceKey)}>
            {sourceOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        {selectedAccount && (
          <div className="field">
            <label>Como sai da conta</label>
            <div className="seg" role="group" aria-label="Canal da conta">
              <button
                type="button"
                className={accountChannel === 'pix' ? 'on' : ''}
                onClick={() => setAccountChannel('pix')}
              >
                Pix
              </button>
              <button
                type="button"
                className={accountChannel === 'debito' ? 'on' : ''}
                onClick={() => setAccountChannel('debito')}
              >
                Débito
              </button>
            </div>
            {dueHint && (
              <p style={{ fontSize: '13px', color: 'var(--ink-55)', lineHeight: 1.5 }}>{dueHint}</p>
            )}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="cta" style={{ flex: 1.4 }} disabled={saving} onClick={() => void handleSave()}>
            {saving ? 'Salvando…' : 'Adicionar'}
          </button>
        </div>
          </>
        )}
      </Sheet>
    </>
  );
}
