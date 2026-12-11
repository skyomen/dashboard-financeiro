/**
 * Configuração do widget de conexão (tarefa 10) — funções puras,
 * compartilhadas pelo servidor (descobrir o conector) e pelo cliente
 * (montar as props), testáveis sem rede nem navegador.
 *
 * O que dá para encurtar no fluxo gratuito (Meu Pluggy), conforme os
 * tipos do pacote instalado (react-pluggy-connect 2.12 /
 * pluggy-connect-sdk, pluggy-connect.d.ts):
 * - `selectedConnectorId`: "after accepting terms, it'll navigate to
 *   Connector login form directly, skipping selection step" — pula a
 *   lista de instituições e cai direto no conector MeuPluggy, que é o
 *   único que funciona no plano gratuito (banco direto é aplicação de
 *   produção paga). A tela de termos/consentimento NÃO tem prop para
 *   pular — ela continua, é exigência do widget.
 * - `connectorIds: [id]`: se ele voltar da tela do conector, a lista
 *   só tem o MeuPluggy (nada de escolher banco direto e travar).
 * - `forceOauthInBrowser: false` explícito: o README do pacote diz que
 *   a prop tem precedência sobre a configuração da API/dashboard —
 *   sem ela, uma configuração "abrir OAuth no navegador do sistema"
 *   forçaria outra guia. Com false, o OAuth fica no popup do widget.
 * - `allowFullscreen: false`: no celular o widget fica modal
 *   centralizado sobre Cartões, não tela cheia.
 * - `countries: ['BR']` no caminho sem pré-seleção: lista só Brasil.
 *
 * O que NÃO dá para encurtar sem custo (documentado, sem fingir): o
 * login/autorização na conta Meu Pluggy é parte do fluxo gratuito —
 * as conexões vivem lá e são espelhadas para a aplicação. E o popup
 * de OAuth é aberto de dentro do iframe do widget (connect.pluggy.ai):
 * não existe prop forceOAuthInSameWindow no SDK instalado, e o pai
 * não intercepta window.open de iframe cross-origin. No Safari do
 * iPhone esse popup pode virar outra guia — imposto pelo
 * widget/conector, fora do nosso controle; ao concluir, o retorno é
 * para o modal e o app salva + sincroniza como antes.
 */

export interface ConnectorSummary {
  id: number;
  name: string;
  isSandbox?: boolean;
}

/** Normaliza nome de conector para comparação ("Meu Pluggy" = "MeuPluggy"). */
function normalizeConnectorName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Id do conector MeuPluggy a partir da lista que a API devolve para a
 * aplicação — nunca um número chutado no código. Só casa nome exato
 * normalizado e fora de sandbox; sem correspondência, null (o widget
 * abre na seleção normal, como antes — honesto, sem pré-seleção falsa).
 */
export function pickMeuPluggyConnectorId(connectors: ConnectorSummary[]): number | null {
  const found = connectors.find(
    (c) => !c.isSandbox && normalizeConnectorName(c.name) === 'meupluggy',
  );
  return found && Number.isInteger(found.id) && found.id > 0 ? found.id : null;
}

/** Id válido vindo do servidor/env: inteiro positivo, senão undefined. */
export function validConnectorId(value: unknown): number | undefined {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;
}

export interface PluggyConnectWidgetProps {
  connectToken: string;
  includeSandbox: boolean;
  language: 'pt-BR';
  allowFullscreen: false;
  forceOauthInBrowser: false;
  countries: ['BR'];
  selectedConnectorId?: number;
  connectorIds?: number[];
}

/**
 * Props do widget: com o conector descoberto, pré-seleciona e restringe
 * a lista a ele (em dev, sandbox continua visível para teste local —
 * pré-selecionar esconderia os conectores sandbox); sem ele, só o
 * filtro de país encurta a lista.
 */
export function buildPluggyConnectProps(input: {
  connectToken: string;
  selectedConnectorId?: number;
  includeSandbox: boolean;
}): PluggyConnectWidgetProps {
  const selected = validConnectorId(input.selectedConnectorId);
  const base: PluggyConnectWidgetProps = {
    connectToken: input.connectToken,
    includeSandbox: input.includeSandbox,
    language: 'pt-BR',
    allowFullscreen: false,
    forceOauthInBrowser: false,
    countries: ['BR'],
  };
  if (selected !== undefined && !input.includeSandbox) {
    base.selectedConnectorId = selected;
    base.connectorIds = [selected];
  }
  return base;
}
