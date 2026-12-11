'use client';

/**
 * Análise — aba da versão 2, Fase 5 do porto.
 *
 * A página-apresentação em 6 capítulos da prévia
 * (dashboard-financeiro-segunda-view, #tab-analysis): Resumo, Para onde
 * foi o dinheiro, Ritmo de gastos, Maiores gastos, O que ainda vem e
 * Fechamento do mês — com os dados reais de GET /api/dashboard (summary
 * + projection) e GET /api/transactions, mais as metas reais
 * (GET /api/category-goals) e o patrimônio (contas + bens físicos).
 *
 * Mostra só o nome do mês, discreto, sem seletor e sem botão "Pessoal"
 * (o mês é o compartilhado da Home/Movimentações). Zero dados fictícios:
 * meses sem dados mostram estados vazios honestos; o alerta de mês
 * negativo só existe quando `projection[].startsNegative` é true.
 *
 * "Ver categorias e metas" e "Ver patrimônio e investimentos" abrem as
 * telas v2 da Fase 7. "Abrir a projeção" abre o Fluxo de Caixa v2.
 */
import { useMemo, useState } from 'react';
import { formatBRL, monthLabel, monthShort } from '@/lib/month';
import type {
  AccountSummary,
  CategoryGoal,
  InvestmentPosition,
  PhysicalAsset,
  Transaction,
} from '@/lib/types';
import type { DashboardResponse } from '@/lib/v2/api';
import {
  computeRitmo,
  computeWealth,
  firstNegativeMonth,
  futureProjection,
  goalForCategory,
  monthAbbr,
  monthLabelLong,
  monthRelation,
  topSpending,
  txOriginLabel,
  upcomingFromTimeline,
} from '@/lib/v2/analysis';
import ProjScrubChart from './ProjScrubChart';
import {
  IconCatAssinaturas,
  IconCatGeneric,
  IconCatLazer,
  IconCatMercado,
  IconCatMoradia,
  IconCatReceita,
  IconCatSaude,
  IconCatTransporte,
} from './icons';

export interface AnalysisV2Props {
  month: string;
  data: DashboardResponse | null;
  transactions: Transaction[];
  accounts: AccountSummary[];
  physicalAssets: PhysicalAsset[];
  investmentPositions: InvestmentPosition[];
  goals: CategoryGoal[];
  loading: boolean;
  loadError: string | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onOpenCashFlow: () => void;
  onOpenCategories: () => void;
  onOpenWealth: () => void;
}

/** Ícone da v2 para a categoria (fallback genérico — nunca "Receita"). */
function CategoryIcon({ name }: { name: string }) {
  const n = name.toLowerCase();
  if (n.includes('moradia') || n.includes('casa') || n.includes('aluguel')) return <IconCatMoradia />;
  if (n.includes('mercado') || n.includes('supermercado') || n.includes('aliment')) return <IconCatMercado />;
  if (n.includes('lazer') || n.includes('entretenimento') || n.includes('streaming')) return <IconCatLazer />;
  if (n.includes('transporte') || n.includes('combust') || n.includes('carro') || n.includes('viagem'))
    return <IconCatTransporte />;
  if (n.includes('saúde') || n.includes('saude') || n.includes('farmácia') || n.includes('farmacia'))
    return <IconCatSaude />;
  if (n.includes('assinatura') || n.includes('plano') || n.includes('serviço') || n.includes('servico'))
    return <IconCatAssinaturas />;
  if (n.includes('receita') || n.includes('salário') || n.includes('salario')) return <IconCatReceita />;
  return <IconCatGeneric />;
}

function fmtSigned(value: number): string {
  return `${value >= 0 ? '+' : '−'}${formatBRL(Math.abs(value))}`;
}

export default function AnalysisV2(props: AnalysisV2Props) {
  const { month, data, transactions, accounts, physicalAssets, investmentPositions, goals, loading, loadError, onRefresh, onToast, onOpenCashFlow, onOpenCategories, onOpenWealth } =
    props;
  const summary = data?.summary;
  const relation = monthRelation(month);
  const monthName = monthLabel(month).toLowerCase();

  // Fonte única (§8.15): número principal = hero da Home (faturas
  // do ciclo); total geral (com conta/manual e fixas) é secundário
  // rotulado e base do fluxo entrou × saiu.
  const cardNames = useMemo(
    () => (data?.cards ?? []).flatMap((c) => [c.name, c.bankName ?? '']),
    [data],
  );
  const ritmo = useMemo(
    () =>
      computeRitmo(
        transactions,
        month,
        goals,
        (data?.cards.length ?? 0) > 0,
        summary?.heroTotal ?? summary?.totalCards,
        cardNames,
      ),
    [transactions, month, goals, data, summary, cardNames],
  );
  const categories = useMemo(
    () => [...(summary?.categories ?? [])].sort((a, b) => b.amount - a.amount),
    [summary],
  );
  const totalCategories = summary?.spendTotal ?? categories.reduce((s, c) => s + c.amount, 0);
  const biggest = categories[0];

  const cardNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data?.cards ?? []) map.set(c.id, c.name);
    return map;
  }, [data]);
  const top = useMemo(
    () => topSpending(transactions, 5, (data?.cards.length ?? 0) > 0, cardNames),
    [transactions, data, cardNames],
  );
  // Denominador dos maiores gastos: total geral do mês (§8.15).
  const generalTotal = summary?.generalTotal ?? summary?.totalExpenses ?? ritmo.spentSoFar;
  const totalDebit = generalTotal;
  const topSum = top.reduce((s, t) => s + t.amount, 0);

  const upcoming = useMemo(() => upcomingFromTimeline(summary, month), [summary, month]);
  const wealth = useMemo(() => computeWealth(accounts, physicalAssets, investmentPositions), [accounts, physicalAssets, investmentPositions]);
  const future60 = useMemo(() => futureProjection(data?.projection ?? [], month), [data, month]);
  const firstNeg = useMemo(() => firstNegativeMonth(future60), [future60]);
  const minProj = useMemo(
    () => (future60.length > 0 ? future60.reduce((m, p) => (p.projectedBalance < m.projectedBalance ? p : m)) : null),
    [future60],
  );
  const lastProj = future60.length > 0 ? future60[future60.length - 1] : null;
  const [miniIdx, setMiniIdx] = useState(0);

  /* Barras decorativas do trilho de métricas: os últimos 5 meses do
     histórico real (summary.history) — nunca alturas inventadas. */
  const hist = summary?.history ?? [];
  const barsFor = (pick: (h: { revenue: number; expense: number }) => number): number[] => {
    const vals = hist.slice(-5).map(pick);
    const max = Math.max(1, ...vals);
    return vals.map((v) => Math.max(6, Math.round((v / max) * 44)));
  };
  const barsExpense = barsFor((h) => h.expense);
  const barsRevenue = barsFor((h) => h.revenue);
  const barsFlow = barsFor((h) => Math.max(0, h.revenue - h.expense));

  const revenue = summary?.revenue ?? 0;
  // Fluxo na base do total geral: conta/manual/fixas também saíram.
  const kept = revenue - generalTotal;
  const keptPct = revenue > 0 ? Math.round((kept / revenue) * 100) : 0;
  const spentPctOfRevenue = revenue > 0 ? Math.min(100, Math.round((generalTotal / revenue) * 100)) : 0;

  const introVerb = relation === 'current' ? 'até aqui' : relation === 'past' ? '— o mês, fechado' : '— o mês, projetado';
  const flowNote =
    relation === 'current'
      ? `Até aqui, ${spentPctOfRevenue}% da receita já saiu nas despesas do mês (mesmo total da Home).`
      : relation === 'past'
        ? 'Foi essa a divisão final do mês: o que saiu de um lado, o que ficou do outro.'
        : 'Projeção com os valores previstos para o mês: o que deve sair e o que deve ficar.';

  return (
    <div className="scroll" id="analysis-scroll">
      <h2 className="screen-title">Análise</h2>
      <p className="an-month-note">{monthName}</p>

      {loadError && (
        <div className="card" role="alert" style={{ borderColor: 'rgba(255,107,94,.4)', marginBottom: 14 }}>
          <p style={{ fontSize: '15px', fontWeight: 700, lineHeight: 1.35 }}>Não consegui carregar seus dados</p>
          <p style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 4, lineHeight: 1.5 }}>
            O banco de dados não respondeu agora. Os números abaixo estão em zero até a
            conexão voltar — nada foi inventado.
          </p>
          <button type="button" className="cta" style={{ marginTop: 12 }} onClick={() => void onRefresh()}>
            Tentar de novo
          </button>
        </div>
      )}
      {loading && !data && <p style={{ color: 'var(--ink-55)', fontSize: '14.5px' }}>Carregando seus dados…</p>}

      <p className="story-intro">
        A história de <strong>{monthName}</strong> {introVerb}.{' '}
        <span className="dim">O que entrou, para onde foi e o que ainda vem — em poucos minutos de leitura.</span>
      </p>

      {/* ── Capítulo 1 · Resumo ── */}
      <div className="metric-rail" style={{ marginTop: 16 }} aria-label="Cartões de gastos, renda e fluxo do mês">
        <div className="metric">
          <p className="lbl">Gastos do mês</p>
          <p className="val">{formatBRL(ritmo.spentSoFar)}</p>
          <div className="barsbg" aria-hidden="true">
            {barsExpense.map((h, i) => (
              <i key={i} style={{ height: h }} />
            ))}
          </div>
          <p className="foot">
            {`Fatura do ciclo até o momento · igual à Home · total geral ${formatBRL(generalTotal)}`}
          </p>
        </div>
        <div className="metric">
          <p className="lbl">Renda do mês</p>
          <p className="val">{formatBRL(revenue)}</p>
          <div className="barsbg" aria-hidden="true">
            {barsRevenue.map((h, i) => (
              <i key={i} style={{ height: h }} />
            ))}
          </div>
          <p className="foot">Cai no dia {summary?.incomeDay ?? 5}</p>
        </div>
        <div className="metric">
          <p className="lbl">Fluxo líquido</p>
          <p className="val pos" style={kept < 0 ? { color: '#ff9a8a' } : undefined}>
            {fmtSigned(kept)}
          </p>
          <div className="barsbg" aria-hidden="true">
            {barsFlow.map((h, i) => (
              <i key={i} style={{ height: h }} />
            ))}
          </div>
          <p className="foot">
            {kept >= 0 ? `${keptPct}% de tudo que entrou ficou` : 'as despesas passaram a receita'}
          </p>
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <p style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 600 }}>Entrou × saiu</p>
        <div className="story-flowbar" aria-hidden="true">
          <i style={{ width: `${spentPctOfRevenue}%` }} />
        </div>
        <div className="story-flow-lbls">
          <span>
            Saiu (total geral) · <span>{formatBRL(generalTotal)}</span>
          </span>
          <span>
            Ficou · <span>{formatBRL(kept)}</span>
          </span>
        </div>
        <p style={{ fontSize: 14, color: 'var(--ink-72)', lineHeight: 1.55, marginTop: 10 }}>{flowNote}</p>
      </div>

      {/* ── Capítulo 2 · Para onde foi o dinheiro ── */}
      <div className="sec-head">
        <h3>Para onde foi o dinheiro</h3>
      </div>
      <p className="story-txt" style={{ margin: '0 2px 10px', fontSize: '14.5px' }}>
        {biggest
          ? `A maior parte saiu para ${biggest.name.toLowerCase()}. Estas são as categorias que mais pesaram, na ordem:`
          : 'Ainda não há gastos por categoria neste mês.'}
      </p>
      <div className="card" style={{ padding: '6px 18px' }}>
        {categories.length === 0 ? (
          <p style={{ padding: '16px 2px', color: 'var(--ink-55)', fontSize: '14.5px', lineHeight: 1.5 }}>
            Nenhuma despesa por categoria em {monthName}.
          </p>
        ) : (
          categories.map((c) => {
            const pct = totalCategories > 0 ? Math.round((c.amount / totalCategories) * 100) : 0;
            const goal = goalForCategory(goals, c.name);
            const over = goal !== null && c.amount > goal;
            return (
              <div key={c.categoryId} className="minirow story-cat">
                <span className="cat-ic" style={{ backgroundColor: `${c.color}2e`, color: c.color }}>
                  <CategoryIcon name={c.name} />
                </span>
                <div className="grow">
                  <p className="t1">{c.name}</p>
                  <p className="t2">
                    {pct}% de tudo que saiu ·{' '}
                    {goal === null ? (
                      'sem meta definida'
                    ) : over ? (
                      <span style={{ color: '#ff9a8a', fontWeight: 600 }}>
                        {formatBRL(c.amount - goal)} acima da meta
                      </span>
                    ) : (
                      `dentro da meta de ${formatBRL(goal)}`
                    )}
                  </p>
                  <div className="bar">
                    <i style={{ width: `${Math.min(100, pct * 2)}%` }} />
                  </div>
                </div>
                <p style={{ fontWeight: 700 }}>{formatBRL(c.amount)}</p>
              </div>
            );
          })
        )}
      </div>
      <button type="button" className="cta ghosty story-cta" onClick={onOpenCategories}>
        Ver categorias e metas
      </button>

      {/* ── Capítulo 3 · Ritmo de gastos ── */}
      <div className="sec-head">
        <h3>Ritmo de gastos</h3>
        {ritmo.hasGoals && (
          <span
            className="badge"
            style={
              ritmo.over
                ? { background: 'rgba(242,184,75,.25)', color: '#ffd98a' }
                : { background: 'rgba(46,230,168,.20)', color: '#5eead4' }
            }
          >
            {ritmo.over ? 'ACIMA DO PREVISTO' : 'ABAIXO DO PREVISTO'}
          </span>
        )}
      </div>
      <div className="card">
        <p style={{ fontSize: 14, color: 'var(--ink-55)' }}>
          {relation === 'current'
            ? `Dia ${ritmo.elapsed} de ${ritmo.daysInMonth} · ${monthName}`
            : relation === 'past'
              ? `Mês encerrado · ${monthName}`
              : `${monthName} · mês futuro`}
        </p>
        <p className="story-txt">
          Até aqui a fatura do ciclo está em <strong>{formatBRL(ritmo.spentSoFar)}</strong> (o
          número grande da Home), uma média de <strong>{formatBRL(Math.round(ritmo.dailyAvg * 100) / 100)}</strong> por
          dia. Projeção por ritmo, separada do total: mantendo esse ritmo até o fim, o mês fecharia
          em <strong>{formatBRL(ritmo.projectedEnd)}</strong>.
        </p>
        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: '12.5px', color: 'var(--ink-55)' }}>
            <span>Dias decorridos</span>
            <span>
              {ritmo.elapsed} de {ritmo.daysInMonth} dias
            </span>
          </div>
          <div className="bar">
            <i style={{ width: `${Math.round((ritmo.elapsed / ritmo.daysInMonth) * 100)}%` }} />
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: '12.5px', color: 'var(--ink-55)' }}>
            <span>Gasto × total previsto</span>
            <span>
              {formatBRL(ritmo.spentSoFar)} de {formatBRL(ritmo.previstoTotal)}
            </span>
          </div>
          <div className="bar">
            <i
              style={{
                width: `${ritmo.hasGoals ? Math.min(100, Math.round((ritmo.spentSoFar / ritmo.previstoTotal) * 100)) : 0}%`,
                background: ritmo.over ? 'linear-gradient(90deg,#ff6b5e,#ff9a8a)' : undefined,
              }}
            />
          </div>
        </div>
        <p className="story-txt" style={ritmo.over ? { color: '#ff9a8a' } : undefined}>
          {ritmo.hasGoals ? (
            <>
              {relation === 'past' ? 'O mês ' : 'Mantendo esse ritmo, o mês '}
              {relation === 'past' ? 'fechou' : 'fecha'} em {formatBRL(ritmo.projectedEnd)} —{' '}
              {formatBRL(ritmo.diff)} {ritmo.over ? 'acima' : 'abaixo'} do total previsto de{' '}
              {formatBRL(ritmo.previstoTotal)} (soma das metas por categoria).
            </>
          ) : (
            'Sem metas por categoria definidas — defina uma meta por categoria na tela Gastos por categoria; o total previsto é a soma das metas.'
          )}
        </p>
      </div>

      {/* ── Capítulo 4 · Maiores gastos do mês ── */}
      <div className="sec-head">
        <h3>Maiores gastos do mês</h3>
      </div>
      <div className="card" style={{ padding: '6px 18px' }}>
        <p className="story-txt" style={{ fontSize: '14.5px', marginTop: 8 }}>
          {top.length > 0
            ? 'Poucos lançamentos explicam a maior parte do que saiu. Estes foram os maiores:'
            : 'Ainda não há lançamentos de despesa neste mês para contar essa parte da história.'}
        </p>
        {top.length === 0 ? null : (
          <>
            {top.map((t, i) => {
              const d = t.date.slice(0, 10).split('-');
              return (
                <div key={t.id} className="minirow mg-row">
                  <span className="mg-rank" aria-hidden="true">
                    {i + 1}
                  </span>
                  <div className="grow">
                    <p className="t1">{t.description}</p>
                    <p className="t2">
                      {d[2]} {monthShort(t.date.slice(0, 7)).toLowerCase()} · {txOriginLabel(t, cardNameById)}
                    </p>
                  </div>
                  <p className="mg-val">{formatBRL(t.amount)}</p>
                </div>
              );
            })}
            <p className="mg-foot">
              Os {top.length} maiores somam <strong>{formatBRL(topSum)}</strong> ·{' '}
              {totalDebit > 0 ? Math.round((topSum / totalDebit) * 100) : 0}% das despesas do mês (cartão pelo ciclo).
            </p>
          </>
        )}
      </div>

      {/* ── Capítulo 5 · O que ainda vem ── */}
      <div className="sec-head">
        <h3>O que ainda vem</h3>
      </div>
      <div className="card">
        <p className="story-txt" style={{ marginTop: 0 }}>
          {relation === 'past'
            ? 'Este mês já fechou: todos os vencimentos dele já passaram. O que a história mostra é o retrato final.'
            : upcoming.items.length > 0
              ? `O mês ainda não acabou: ${upcoming.items.length} ${
                  upcoming.items.length === 1 ? 'compromisso' : 'compromissos'
                } ainda ${upcoming.items.length === 1 ? 'vence' : 'vencem'} em ${monthName.split(' de ')[0]}.`
              : 'Não restam vencimentos neste mês.'}
        </p>
        {upcoming.items.length > 0 && (
          <div style={{ marginTop: 6 }}>
            {upcoming.items.map((it) => (
              <div key={it.id} className="story-ahead-row">
                <span className="story-day">{String(it.day).padStart(2, '0')}</span>
                <div className="grow" style={{ flex: 1, minWidth: 0 }}>
                  <p className="t1" style={{ fontSize: 16, fontWeight: 600 }}>
                    {it.label}
                  </p>
                  <p className="t2" style={{ fontSize: '13.5px', color: 'var(--ink-55)', marginTop: 1 }}>
                    {it.detail || `Vence dia ${it.day} de ${monthName.split(' de ')[0]}`}
                  </p>
                </div>
                <p style={{ fontWeight: 700 }}>{formatBRL(it.amount)}</p>
              </div>
            ))}
          </div>
        )}
        {upcoming.total > 0 && (
          <p className="story-txt">
            No total, o que ainda vem soma <strong>{formatBRL(upcoming.total)}</strong> — é o tamanho do que
            ainda vem pela frente.
          </p>
        )}
      </div>

      {/* ── Capítulo 6 · Fechamento do mês ── */}
      <div className="sec-head">
        <h3>Fechamento do mês</h3>
      </div>
      <div className="card">
        <p className="story-txt" style={{ marginTop: 0 }}>
          Somando o saldo em contas (<strong>{formatBRL(wealth.balanceBRL)}</strong>) e os investimentos (
          <strong>{formatBRL(wealth.investments)}</strong>), são{' '}
          <strong>{formatBRL(wealth.balanceBRL + wealth.investments)}</strong> em dinheiro e aplicações — sem
          contar o patrimônio físico cadastrado (
          {formatBRL(wealth.physicalTotal)}).
          {firstNeg ? (
            <>
              {' '}
              E olhando mais longe, a projeção de 60 meses acende um alerta:{' '}
              <strong>
                {monthLabelLong(firstNeg.month)} começa negativo
              </strong>
              , porque naquele mês o comprometido supera a receita prevista.
            </>
          ) : (
            ' E olhando mais longe, nenhum mês dos próximos 60 começa negativo.'
          )}
        </p>
        <button type="button" className="cta ghosty story-cta" onClick={onOpenCashFlow}>
          Abrir a projeção de 60 meses
        </button>
        <button
          type="button"
          className="cta ghosty story-cta"
          style={{ marginTop: 10 }}
          onClick={onOpenWealth}
        >
          Ver patrimônio e investimentos
        </button>
      </div>
      <div className="card" style={{ marginTop: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <p style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 600 }}>Projeção · 60 meses</p>
          {future60.length > 0 &&
            (firstNeg ? (
              <span className="badge" style={{ background: 'rgba(242,184,75,.25)', color: '#ffd98a' }}>
                ALERTA EM {monthAbbr(firstNeg.month).toUpperCase()}
              </span>
            ) : (
              <span className="badge" style={{ background: 'rgba(46,230,168,.20)', color: '#5eead4' }}>
                SEM MESES NEGATIVOS
              </span>
            ))}
        </div>
        {future60.length === 0 ? (
          <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', padding: '14px 0 4px' }}>
            Sem projeção para os próximos meses — os dados chegam com a sincronização do banco ou com os lançamentos
            cadastrados no app.
          </p>
        ) : (
          <>
            <div style={{ marginTop: 10 }}>
              <ProjScrubChart points={future60} selected={miniIdx} onSelect={setMiniIdx} />
              <p style={{ textAlign: 'center', fontSize: '13px', color: 'var(--ink-55)', marginTop: 2 }}>
                {monthLabelLong(future60[Math.min(miniIdx, future60.length - 1)].month)} ·{' '}
                {formatBRL(future60[Math.min(miniIdx, future60.length - 1)].projectedBalance)}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: '12.5px', color: 'var(--ink-55)' }}>Saldo atual</p>
                <p style={{ fontWeight: 800, fontSize: '16.5px', marginTop: 2 }}>{formatBRL(wealth.balanceBRL)}</p>
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: '12.5px', color: 'var(--ink-55)' }}>Menor saldo</p>
                <p
                  style={{
                    fontWeight: 800,
                    fontSize: '16.5px',
                    marginTop: 2,
                    color: minProj && minProj.projectedBalance < 0 ? 'var(--red)' : undefined,
                  }}
                >
                  {minProj
                    ? `${formatBRL(minProj.projectedBalance)} · ${monthAbbr(minProj.month)}`
                    : '—'}
                </p>
              </div>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: '12.5px', color: 'var(--ink-55)' }}>Em 60 meses</p>
                <p style={{ fontWeight: 800, fontSize: '16.5px', marginTop: 2 }}>
                  {lastProj ? formatBRL(lastProj.projectedBalance) : '—'}
                </p>
              </div>
            </div>
          </>
        )}
        <button type="button" className="cta ghosty" style={{ marginTop: 14 }} onClick={onOpenCashFlow}>
          Abrir projeção completa
        </button>
      </div>

      {/* Espaço final acima da navegação inferior */}
      <div style={{ height: 8 }} />
      <p style={{ fontSize: '12.5px', color: 'var(--ink-55)', lineHeight: 1.55, padding: '0 2px 8px' }}>
        Análise do mês selecionado na Home — troque o mês no strip da Home para ver outro mês.
      </p>
    </div>
  );
}
