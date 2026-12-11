'use client';

/**
 * Presença animada das sheets (rodada 3, entrega 2 — tarefa 5).
 *
 * Causa do "abrir seco": Adicionar/Nova conta/Conta fixa retornavam
 * null fechadas e montavam já com `.on` — sem estado inicial, a
 * transition spring do CSS não tinha de onde partir. A sheet do Mais
 * fica montada e alterna `.on`, por isso é fluida.
 *
 * Padrão compartilhado (mount → enter → exit):
 * - useSheetPresence(open): ao abrir, monta sem `.on` e liga `.on` no
 *   próximo frame (a transition roda); ao fechar, desliga `.on` e só
 *   desmonta depois da duração da animação (exit visível).
 * - <Sheet open .../> e <Scrim open .../> encapsulam classe, aria-hidden
 *   e inert: fechada/fechando, o conteúdo não é focável nem clicável.
 *
 * Sheets que já ficavam montadas (Filtros, Editar, cartões, Mais, foto,
 * meta, filtro de Parcelas) usam os mesmos componentes com
 * keepMounted — o comportamento visual é idêntico ao do Mais, e o CSS
 * (.sheet/.scrim em moves.css) garante visibility/pointer-events
 * coerentes quando fechadas.
 *
 * Posicionamento NÃO muda: quem renderiza continua responsável por
 * montar a sheet como filha direta do `.v2.device` (ou via portal para
 * ele) — nunca dentro de `.screen` (ver AddTransactionSheet).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Duração da transition spring da sheet (moves.css: 0.58s). */
export const SHEET_ANIM_MS = 600;

export interface SheetPresence {
  /** Deve estar no DOM (aberta, entrando ou saindo). */
  mounted: boolean;
  /** Classe `.on` ligada (posição final / scrim visível). */
  entered: boolean;
}

export function useSheetPresence(open: boolean): SheetPresence {
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      // Dois frames: o primeiro pinta o estado inicial (translateY
      // 105%), o segundo liga `.on` e a transition spring roda.
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = requestAnimationFrame(() => setEntered(true));
      });
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }
    setEntered(false);
    const t = window.setTimeout(() => setMounted(false), SHEET_ANIM_MS);
    return () => window.clearTimeout(t);
  }, [open ]);

  return { mounted, entered };
}

export interface ScrimProps {
  open: boolean;
  onClick?: () => void;
}

/** Fundo escuro das sheets: fade de opacity (antes display:none→block
 * matava a transition). Fica montado durante o exit. */
export function Scrim({ open, onClick }: ScrimProps) {
  const { mounted, entered } = useSheetPresence(open);
  if (!mounted) return null;
  return (
    <div
      className={`scrim${entered ? ' on' : ''}`}
      onClick={onClick}
      aria-hidden
    />
  );
}

export interface SheetProps {
  open: boolean;
  /** true = fica no DOM fechada (padrão histórico do Mais/Filtros). */
  keepMounted?: boolean;
  className?: string;
  ariaLabel: string;
  children: ReactNode;
  onPointerDown?: React.PointerEventHandler<HTMLDivElement>;
  onPointerMove?: React.PointerEventHandler<HTMLDivElement>;
  onPointerUp?: React.PointerEventHandler<HTMLDivElement>;
  onPointerCancel?: React.PointerEventHandler<HTMLDivElement>;
  style?: React.CSSProperties;
  sheetRef?: React.Ref<HTMLDivElement>;
}

export function Sheet({
  open,
  keepMounted = false,
  className = '',
  ariaLabel,
  children,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  style,
  sheetRef,
}: SheetProps) {
  const { mounted, entered } = useSheetPresence(open);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // §8.9 tarefa 3 (zoom): ao fechar, desfocar o campo focado dentro da
  // sheet ANTES de ela desmontar/sair. Sem isto o iOS Safari mantém o
  // zoom e o deslocamento de scroll que aplicou para mostrar o campo
  // acima do teclado — a página ficava "desregulada" mesmo após
  // atualizar. Blur explícito fecha o teclado e o Safari restaura.
  useEffect(() => {
    if (open) return;
    const root = rootRef.current;
    const active = document.activeElement;
    if (root && active instanceof HTMLElement && root.contains(active)) {
      active.blur();
    }
  }, [open ]);
  if (!mounted && !keepMounted) return null;
  const on = keepMounted ? open : entered;
  return (
    <div
      ref={(el) => {
        rootRef.current = el;
        // inert via propriedade: fechada/fechando, nada dentro é focável
        // ou clicável (tipos do React 18 ainda não conhecem o atributo).
        if (el) (el as HTMLElement & { inert: boolean }).inert = !open;
        if (typeof sheetRef === 'function') sheetRef(el);
        else if (sheetRef && 'current' in sheetRef) {
          (sheetRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        }
      }}
      className={`sheet${className ? ` ${className}` : ''}${on ? ' on' : ''}`}
      role="dialog"
      aria-label={ariaLabel}
      aria-hidden={!open}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      style={style}
    >
      {children}
    </div>
  );
}
