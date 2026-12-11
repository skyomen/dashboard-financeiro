'use client';

/**
 * Gastos por categoria com metas da versão 2 — Fase 7 do porto.
 *
 * Visual copiado da prévia (dashboard-financeiro-segunda-view, #ov-categories
 * + #sheet-goal): gasto do mês por categoria, barra de % da meta, status
 * abaixo/acima da meta e edição da meta em sheet.
 *
 * Zero dados fictícios: o gasto vem de `GET /api/dashboard`
 * (`summary.categories`, só débitos do ciclo — ver `categoriesFor`); as
 * metas vêm de `GET /api/category-goals` e são salvas por `POST`
 * (cria/atualiza) ou `PUT` (atualiza a existente) em
 * `/api/category-goals` (G3). As 6 categorias fixas de despesa da v2
 * (Moradia, Mercado, Transporte, Assinaturas, Saúde, Lazer) aparecem
 * sempre — com R$ 0 quando não há gasto — para que a meta possa ser
 * definida antes mesmo do primeiro gasto. Tarefa 7: só categorias
 * padrão têm meta; "A categorizar" (estado pendente) e os agregados do
 * motor aparecem com o gasto honesto — para o total fechar — sem
 * botão de meta. Sem gasto e sem meta, o estado vazio é honesto.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatBRL } from '@/lib/month';
import type { CategoryGoal } from '@/lib/types';
import type { DashboardResponse } from '@/lib/v2/api';
import { setCategoryGoal, updateCategoryGoal, friendlyError } from '@/lib/v2/api';
import { goalForCategory, monthLabelLong } from '@/lib/v2/analysis';
import { parseBRLInput } from '@/lib/money';
import {
  categoryIcon,
  IconCatAssinaturas,
  IconCatGeneric,
  IconCatLazer,
  IconCatMercado,
  IconCatMoradia,
  IconCatSaude,
  IconCatTransporte,
  IconClose,
} from './icons';
import MoneyInput from './MoneyInput';
import { canonicalCategory, PENDING_CATEGORY } from '@/lib/categories';
import { Scrim, Sheet } from './Sheet';

export interface CategoriesV2Props {
  open: boolean;
  onClose: () => void;
  month: string;
  data: DashboardResponse | null;
  goals: CategoryGoal[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

/** As 6 categorias fixas de despesa da v2 (a 7ª, Receita, não tem meta). */
const FIXED_EXPENSE_CATEGORIES = [
  'Moradia',
  'Mercado',
  'Transporte',
  'Assinaturas',
  'Saúde',
  'Lazer',
] as const;

interface CategoryRow {
  name: string;
  spent: number;
  color: string;
}

/** Ícone da v2 para a categoria: exato, depois palavra-chave, depois genérico. */
function resolveCategory(name: string): { Icon: (p: { className?: string }) => JSX.Element; cls: string } {
  const exact = categoryIcon(name);
  if (exact.cls) return exact;
  const n = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  if (n.includes('moradia') || n.includes('casa') || n.includes('aluguel') || n.includes('condominio'))
    return { Icon: IconCatMoradia, cls: 'cat-moradia' };
  if (n.includes('mercado') || n.includes('supermercado') || n.includes('aliment') || n.includes('restaurante') || n.includes('padaria'))
    return { Icon: IconCatMercado, cls: 'cat-mercado' };
  if (n.includes('transporte') || n.includes('combust') || n.includes('carro') || n.includes('viagem') || n.includes('uber') || n.includes('metro') || n.includes('onibus'))
    return { Icon: IconCatTransporte, cls: 'cat-transporte' };
  if (n.includes('assinatura') || n.includes('streaming') || n.includes('plano') || n.includes('internet') || n.includes('telefone'))
    return { Icon: IconCatAssinaturas, cls: 'cat-assinaturas' };
  if (n.includes('saude') || n.includes('farmacia') || n.includes('medico') || n.includes('academia'))
    return { Icon: IconCatSaude, cls: 'cat-saude' };
  if (n.includes('lazer') || n.includes('entretenimento') || n.includes('cinema') || n.includes('show') || n.includes('jogo'))
    return { Icon: IconCatLazer, cls: 'cat-lazer' };
  return { Icon: IconCatGeneric, cls: '' };
}

export default function CategoriesV2(props: CategoriesV2Props) {
  const { open, onClose, month, data, goals, onRefresh, onToast } = props;

  /* ── Overlay: montagem + zoom de entrada / reverso ao fechar ── */
  const [visible, setVisible] = useState(false);
  const [animIn, setAnimIn] = useState(false);
  useEffect(() => {
    if (open) {
      setVisible(true);
      const t = window.setTimeout(() => setAnimIn(true), 40);
      return () => window.clearTimeout(t);
    }
    if (!visible) return;
    setAnimIn(false);
    const t = window.setTimeout(() => setVisible(false), 340);
    return () => window.clearTimeout(t);
  }, [open, visible]);

  /* ── Sheet da meta: { nome, meta existente } ── */
  const [goalSheet, setGoalSheet] = useState<{
    name: string;
    existingId: string | null;
    spent: number;
  } | null>(null);
  const [goalValue, setGoalValue] = useState('');
  // Última meta aberta: a sheet não esvazia durante a saída.
  const lastGoalRef = useRef<typeof goalSheet>(null);
  if (goalSheet) lastGoalRef.current = goalSheet;
  const goalShown = goalSheet ?? lastGoalRef.current;
  const [savingGoal, setSavingGoal] = useState(false);

  useEffect(() => {
    if (!open) setGoalSheet(null);
  }, [open ]);

  const rows = useMemo<CategoryRow[]>(() => {
    const byName = new Map<string, CategoryRow>();
    for (const c of data?.summary.categories ?? []) {
      byName.set(c.name.trim().toLowerCase(), { name: c.name, spent: c.amount, color: c.color });
    }
    for (const name of FIXED_EXPENSE_CATEGORIES) {
      const key = name.toLowerCase();
      if (!byName.has(key)) byName.set(key, { name, spent: 0, color: '#56b6e8' });
    }
    for (const g of goals) {
      const key = g.category.trim().toLowerCase();
      if (!byName.has(key)) byName.set(key, { name: g.category, spent: 0, color: '#56b6e8' });
    }
    return [...byName.values()].sort((a, b) => b.spent - a.spent);
  }, [data, goals]);

  // Fonte única (§8.15): categorias somam o total GERAL do mês
  // (spendTotal do motor), linha secundária — o número grande da
  // Home é só a fatura do ciclo.
  const totalSpent = data?.summary.spendTotal ?? rows.reduce((s, r) => s + r.spent, 0);
  const maxSpent = rows.reduce((m, r) => Math.max(m, r.spent), 0);
  const withGoal = rows.filter((r) => goalForCategory(goals, r.name) !== null);
  const insideGoal = withGoal.filter((r) => r.spent <= (goalForCategory(goals, r.name) ?? 0)).length;
  const monthName = monthLabelLong(month);
  const monthTitle = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  if (!visible) return null;

  function openGoalSheet(row: CategoryRow) {
    const existing = goals.find(
      (g) => g.category.trim().toLowerCase() === row.name.trim().toLowerCase(),
    );
    setGoalValue(existing ? formatBRL(existing.targetAmount).replace('R$ ', '') : '');
    setGoalSheet({ name: row.name, existingId: existing?.id ?? null, spent: row.spent });
  }

  async function saveGoal() {
    if (!goalSheet) return;
    const value = parseBRLInput(goalValue);
    if (!Number.isFinite(value) || value <= 0) {
      onToast('Informe um valor de meta válido');
      return;
    }
    setSavingGoal(true);
    try {
      if (goalSheet.existingId) {
        await updateCategoryGoal(goalSheet.existingId, value);
      } else {
        await setCategoryGoal(goalSheet.name, value);
      }
      await onRefresh();
      setGoalSheet(null);
      onToast(`Meta de ${goalSheet.name} atualizada`);
    } catch (err) {
      onToast(friendlyError(err, 'Não foi possível salvar a meta.'));
    } finally {
      setSavingGoal(false);
    }
  }

  return (
    <div className={`overlay ov-home open${animIn ? ' in' : ''}${!open ? ' closing' : ''}`} id="ov-categories" aria-hidden={!open}>
      <div className="ov-bg" aria-hidden onClick={onClose} />
      <div className="ov-panel">
      <div className="topbar">
        <span className="tb-blur tb-l3" />
        <span className="tb-blur tb-l4" />
        <span className="tb-blur tb-l5" />
        <button type="button" className="close-btn" onClick={onClose} aria-label="Fechar">
          <IconClose />
        </button>
        <p style={{ fontWeight: 700, fontSize: 16 }}>Categorias</p>
      </div>
      <div className="scroll no-nav">
        <h2 className="screen-title" style={{ fontSize: 30 }}>
          Gastos por categoria
        </h2>
        <p style={{ color: 'var(--ink-72)', fontSize: '14.5px', lineHeight: 1.5 }}>
          {monthTitle} · defina uma meta por categoria e acompanhe se o gasto do mês está abaixo
          dela (bom sinal) ou se estourou.
        </p>
        <div className="card" style={{ marginTop: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span style={{ fontSize: 14, color: 'var(--ink-55)', fontWeight: 600 }}>
              Total geral do mês
            </span>
            <strong style={{ fontSize: 19 }}>{formatBRL(totalSpent)}</strong>
          </div>
          <p style={{ fontSize: '13.5px', marginTop: 8 }}>
            {withGoal.length === 0 ? (
              'Nenhuma meta definida ainda — toque em "Definir meta" numa categoria para criar a primeira.'
            ) : insideGoal === withGoal.length ? (
              <span className="pos" style={{ fontWeight: 700 }}>
                Todas as {withGoal.length} categorias com meta estão dentro da meta.
              </span>
            ) : (
              <>
                <strong>
                  {insideGoal} de {withGoal.length}
                </strong>{' '}
                categorias dentro da meta ·{' '}
                <span style={{ color: '#ff9a8a', fontWeight: 700 }}>
                  {withGoal.length - insideGoal} acima da meta
                </span>
              </>
            )}
          </p>
        </div>

        <div className="card" style={{ padding: '4px 18px', marginTop: 14 }}>
          {rows.length === 0 ? (
            <p style={{ fontSize: '14.5px', color: 'var(--ink-55)', lineHeight: 1.5, padding: '12px 0' }}>
              Nenhum gasto por categoria neste mês.
            </p>
          ) : (
            rows.map((row) => {
              const isStandard = canonicalCategory(row.name) !== null;
              const goal = isStandard ? goalForCategory(goals, row.name) : null;
              const { Icon, cls } = resolveCategory(row.name);
              const over = goal !== null && row.spent > goal;
              const pct = goal !== null && goal > 0
                ? Math.min(100, Math.round((row.spent / goal) * 100))
                : maxSpent > 0
                  ? Math.round((row.spent / maxSpent) * 100)
                  : 0;
              return (
                <div className="cat-block" key={row.name}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
                    <span className={`cat-ic ${cls}`} style={cls ? undefined : { color: row.color }}>
                      <Icon />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ fontSize: 16, fontWeight: 600 }}>{row.name}</p>
                      <p style={{ fontSize: 13, color: 'var(--ink-55)' }}>
                        {row.name === PENDING_CATEGORY
                          ? 'Aguardando você categorizar em Movimentações'
                          : goal !== null
                            ? `${pct}% da meta usada`
                            : isStandard
                              ? 'Sem meta definida'
                              : 'Total do mês'}
                      </p>
                    </div>
                    <p className="amt" style={{ fontWeight: 700, fontSize: 16 }}>
                      {formatBRL(row.spent)}
                    </p>
                  </div>
                  <div className="bar">
                    <i className={goal === null ? '' : over ? 'over' : 'ok'} style={{ width: `${pct}%` }} />
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    {!isStandard ? (
                      <p className="goal-status">
                        {row.name === PENDING_CATEGORY
                          ? 'Some daqui conforme você categoriza.'
                          : 'Agrupamento automático do mês.'}
                      </p>
                    ) : goal === null ? (
                      <p className="goal-status">Sem meta — defina um teto mensal para acompanhar.</p>
                    ) : over ? (
                      <p className="goal-status over">
                        Acima da meta · {formatBRL(row.spent - goal)} além da meta de {formatBRL(goal)}
                      </p>
                    ) : (
                      <p className="goal-status ok">
                        Abaixo da meta · faltam {formatBRL(goal - row.spent)} para a meta de{' '}
                        {formatBRL(goal)}
                      </p>
                    )}
                    {isStandard && (
                      <button
                        type="button"
                        className="open-pill"
                        style={{ flex: 'none' }}
                        onClick={() => openGoalSheet(row)}
                      >
                        {goal === null ? 'Definir meta' : 'Editar meta'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      </div>

      {/* ── Sheet da meta (como a #sheet-goal da prévia) ── */}
      <Scrim open={!!goalSheet} onClick={() => setGoalSheet(null)} />
      <Sheet open={!!goalSheet} keepMounted ariaLabel="Meta da categoria">
        <div className="grab" />
        <h3>Meta · {goalShown?.name}</h3>
        <p className="sub">
          Gasto atual: {formatBRL(goalShown?.spent ?? 0)} em {monthName}. Defina o máximo que quer
          gastar no mês nesta categoria.
        </p>
        <div className="field">
          <label htmlFor="goal-value">Meta mensal</label>
          <MoneyInput id="goal-value" value={goalValue} onChange={setGoalValue} />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="cta ghosty" style={{ flex: 1 }} onClick={() => setGoalSheet(null)}>
            Cancelar
          </button>
          <button
            type="button"
            className="cta"
            style={{ flex: 1.4 }}
            onClick={saveGoal}
            disabled={savingGoal}
          >
            {savingGoal ? 'Salvando…' : 'Salvar meta'}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
