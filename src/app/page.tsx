import V2Shell from '@/components/v2/V2Shell';

// Usuário e banco em São Paulo (sa-east-1): HTML e API saem de gru1,
// sem pagar o RTT até outra região a cada abertura (§8.17).
export const preferredRegion = 'gru1';

/**
 * Home — versão 2 (Fase 1 do porto). O visual v1 continua acessível
 * pelas pontes do shell (Parcelas, Fluxo de Caixa, Cartões, Contas
 * fixas) até as fases que os reconstroem em v2.
 */
export default function HomePage() {
  return <V2Shell />;
}
