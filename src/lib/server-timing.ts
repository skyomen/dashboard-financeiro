/**
 * Server-Timing + log de duração das rotas principais (rodada 3).
 * Só duração e nome da rota — nenhum dado do usuário no log/header.
 * Serve para provar no painel da Vercel que o bootstrap responde rápido
 * sem precisar da senha do usuário na VM.
 */
export function timingStart(): number {
  return performance.now();
}

export function timingHeaders(route: string, start: number): Record<string, string> {
  const dur = Math.max(0, Math.round(performance.now() - start));
  console.info(`[timing] ${route} ${dur}ms`);
  return { 'Server-Timing': `app;dur=${dur}` };
}
