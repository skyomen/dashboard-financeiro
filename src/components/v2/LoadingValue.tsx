'use client';

/**
 * §8.10 tarefa 1 — valor em dinheiro enquanto o dado não chegou.
 *
 * Três estados honestos, visualmente distintos:
 *  - carregando (`loading`): skeleton/shimmer no lugar do número,
 *    com largura reservada — nunca "R$ 0,00" fingindo dado (zero só
 *    quando o dado real é zero);
 *  - erro sem dado (`error`): "—" discreto, sem animação;
 *  - pronto: o número real, entrando com transição suave (opacity +
 *    translateY, sem scale — zoom do Safari) só quando ele substitui
 *    um skeleton; troca de valor já assentado não reanima.
 *
 * `syncing` é o meio-termo da sincronização com valor já conhecido:
 * o número continua na tela e um brilho indica a atualização. Quando
 * a sincronização ainda não trouxe o número (limite ausente,
 * investimentos buscando), quem chama usa `loading`, não `syncing`.
 *
 * É só apresentação do estado que já existe — nenhuma chamada nova,
 * sem polling (free tier / connection_limit=1).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface LoadingValueProps {
  /** Dado ainda não chegou: skeleton no lugar do número. */
  loading?: boolean;
  /** Falha sem dado para mostrar: "—" (nunca zero fingido). */
  error?: boolean;
  /** Sincronizando com valor conhecido: brilho sobre o número. */
  syncing?: boolean;
  /** Largura reservada do skeleton (ex.: '3.6em', '110px'). */
  width?: string;
  /** Classe extra no valor assentado (ex.: 'lv-val' p/ ocultar valores). */
  className?: string;
  children: ReactNode;
}

export function LoadingValue({
  loading = false,
  error = false,
  syncing = false,
  width = '4.6em',
  className,
  children,
}: LoadingValueProps) {
  const wasLoadingRef = useRef(loading);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (loading) {
      wasLoadingRef.current = true;
      setEntered(false);
    } else if (wasLoadingRef.current) {
      wasLoadingRef.current = false;
      setEntered(true);
    }
  }, [loading]);

  if (loading) {
    return (
      <>
        <span className="lv-skel" style={{ width }} aria-hidden data-lv-skeleton />
        <span className="lv-sr">Carregando valor…</span>
      </>
    );
  }
  if (error) {
    return (
      <span className={`lv-unknown${className ? ` ${className}` : ''}`} aria-label="Valor indisponível">
        —
      </span>
    );
  }
  const cls = [entered ? 'lv-in' : '', syncing ? 'lv-syncing' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return cls ? <span className={cls}>{children}</span> : <>{children}</>;
}

/** Linha de skeleton para listas/textos ainda sem dado. */
export function SkeletonLine({
  width = '70%',
  height,
  margin,
}: {
  width?: string;
  height?: number;
  margin?: string;
}) {
  return (
    <span
      className="lv-skel lv-line"
      style={{ width, height, margin }}
      aria-hidden
      data-lv-skeleton
    />
  );
}
