'use client';

/**
 * Campo de valor BRL compartilhado (rodada 3, entrega 2 — tarefa 8).
 * TODOS os campos de valor do app usam este componente: Adicionar,
 * editar lançamento, conta fixa, limite do cartão manual, meta de
 * categoria, bem físico e saldo inicial da conta.
 *
 * Digitar formata na hora: 10 → R$ 10,00 · 1000 → R$ 1.000,00; a
 * vírgula abre os centavos (10,5 → R$ 10,50). Colar "1.234,56",
 * "1234.56" ou "R$ 50" também funciona. A lógica pura vive em
 * src/lib/money.ts (testável sem DOM); aqui fica só o estado digitado,
 * a sincronização com o valor do pai e o cursor (antes do ",00"
 * enquanto os centavos não foram abertos, para continuar digitando
 * reais inteiros).
 *
 * O pai guarda a string formatada e parseia com parseBRLInput ao
 * salvar — a API recebe sempre número.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  applyMoneyEdit,
  formatMoneyTyped,
  moneyTypedFromString,
  type MoneyTyped,
} from '@/lib/money';

export interface MoneyInputProps {
  id?: string;
  value: string;
  onChange: (formatted: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}

export default function MoneyInput({
  id,
  value,
  onChange,
  placeholder = 'R$ 0,00',
  ariaLabel,
}: MoneyInputProps) {
  const [typed, setTyped] = useState<MoneyTyped>(() => moneyTypedFromString(value));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastEmittedRef = useRef<string>(formatMoneyTyped(typed));
  const editedRef = useRef(false);

  // Valor externo novo (ex.: abrir edição com valor do banco, limpar o
  // formulário): ressincroniza. O eco da nossa própria emissão, não.
  if (value !== lastEmittedRef.current && value !== formatMoneyTyped(typed)) {
    const next = moneyTypedFromString(value);
    lastEmittedRef.current = value;
    // Só ressincroniza se o valor é outro de verdade ("1234,56" do pai
    // e "R$ 1.234,56" nosso são o mesmo valor — não é edição externa).
    if (next.int !== typed.int || (next.cents ?? '') !== (typed.cents ?? '')) {
      setTyped(next);
    }
  }

  const display = formatMoneyTyped(typed);

  // Cursor: antes do ",00" (centavos não abertos) ou logo após os
  // centavos digitados — só depois de edição nossa, nunca brigando
  // com um toque do usuário no meio do campo.
  useLayoutEffect(() => {
    if (!editedRef.current) return;
    editedRef.current = false;
    const el = inputRef.current;
    if (!el || document.activeElement !== el || !display) return;
    const comma = display.indexOf(',');
    const pos =
      typed.cents === null
        ? comma
        : comma + 1 + typed.cents.length;
    try {
      el.setSelectionRange(pos, pos);
    } catch {
      /* alguns navegadores móveis recusam seleção — o valor está certo */
    }
  }, [display, typed.cents]);

  return (
    <input
      ref={inputRef}
      id={id}
      inputMode="decimal"
      autoComplete="off"
      aria-label={ariaLabel}
      value={display}
      placeholder={placeholder}
      onChange={(e) => {
        const next = applyMoneyEdit(typed, display, e.target.value);
        const formatted = formatMoneyTyped(next);
        editedRef.current = true;
        lastEmittedRef.current = formatted;
        setTyped(next);
        if (formatted !== value) onChange(formatted);
      }}
    />
  );
}
