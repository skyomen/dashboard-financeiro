'use client';

/**
 * Guarda de viewport/teclado (§8.9 tarefa 3 — zoom no Safari).
 *
 * O documento do Settle nunca rola por desenho (só o `.scroll` interno
 * de cada tela; html/body com overscroll-behavior:none e altura em
 * 100dvh). Mesmo assim, ao abrir o teclado o iOS Safari desloca a
 * viewport visual para mostrar o campo focado — e nem sempre desfaz
 * esse deslocamento ao fechar o teclado, principalmente quando o
 * campo sai do DOM ainda focado (sheet/overlay fechando). A página
 * ficava deslocada/ampliada, "desregulada mesmo atualizando".
 *
 * Este guarda só restaura o que o desenho já define:
 * - ao sair o foco do último campo (focusout sem outro campo como
 *   destino), volta o documento para (0,0);
 * - quando a viewport visual volta a crescer (teclado fechou) e
 *   nenhum campo está focado, idem;
 * - tocar no botão de fechar de um overlay (`.close-btn`) com um
 *   campo focado desfoca o campo antes de o overlay desmontar
 *   (sheets já fazem isso no componente Sheet; a Busca, nela mesma).
 *
 * Não mexe em escala de pinch nem em meta viewport: zoom manual de
 * acessibilidade continua do usuário. Sem maximumScale/userScalable.
 */
import { useEffect } from 'react';

function isField(el: EventTarget | null): el is HTMLElement {
  return (
    el instanceof HTMLElement &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'SELECT' ||
      el.tagName === 'TEXTAREA' ||
      el.isContentEditable)
  );
}

export default function ViewportGuard() {
  useEffect(() => {
    let timer: number | null = null;
    const restoreScroll = () => {
      if (timer !== null) window.clearTimeout(timer);
      // Folga para o Safari terminar de fechar o teclado e para um
      // eventual foco seguinte (troca de campo) se estabelecer.
      timer = window.setTimeout(() => {
        timer = null;
        if (isField(document.activeElement)) return;
        if (window.scrollX !== 0 || window.scrollY !== 0) {
          window.scrollTo(0, 0);
        }
      }, 60);
    };

    const onFocusOut = (e: FocusEvent) => {
      if (!isField(e.target)) return;
      if (isField(e.relatedTarget)) return; // trocando de campo
      restoreScroll();
    };

    const onPointerDown = (e: PointerEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      if (!t.closest('.close-btn')) return;
      if (isField(document.activeElement)) document.activeElement.blur();
    };

    const vv = window.visualViewport;
    let lastVvHeight = vv?.height ?? 0;
    const onVvResize = () => {
      if (!vv) return;
      const grew = vv.height > lastVvHeight + 40;
      lastVvHeight = vv.height;
      // Viewport visual cresceu = teclado fechou. Sem campo focado,
      // o documento tem que estar em (0,0).
      if (grew && !isField(document.activeElement)) restoreScroll();
    };

    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('pointerdown', onPointerDown, true);
    vv?.addEventListener('resize', onVvResize);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerdown', onPointerDown, true);
      vv?.removeEventListener('resize', onVvResize);
    };
  }, []);

  return null;
}
