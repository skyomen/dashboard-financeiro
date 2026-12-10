import V2Shell from '@/components/v2/V2Shell';

/**
 * Home — versão 2 (Fase 1 do porto). O visual v1 continua acessível
 * pelas pontes do shell (Parcelas, Fluxo de Caixa, Cartões, Contas
 * fixas) até as fases que os reconstroem em v2.
 */
export default function HomePage() {
  return <V2Shell />;
}
