# Port da versão 2 para o app real — plano

> Decisão do usuário (2026-12-10): a segunda view (estilo Revolut, "versão 2")
> vira o app principal, portada para o projeto Next.js real, com banco de dados
> (Supabase/Prisma) e Pluggy. A interface da versão 1 é substituída; o backend
> (auth, API routes, Prisma, Pluggy) fica. A prévia e o código da versão 1
> **não** são apagados até o port estar no ar e o usuário confirmar o que
> apagar.
>
> Fontes: `~/workspace/your_files/dashboard-financeiro-segunda-view/dashboard-financeiro-segunda-view.html`
> (4.259 linhas, 1,66 MB, página única autocontida), `~/workspace/revolut-design-briefing.md`,
> `src/app`, `src/components`, `src/lib`, `docs/data-model.md`, `prisma/schema.prisma`.

---

## 1. Inventário da versão 2

A prévia é um SPA em um único arquivo HTML: CSS embutido (~960 linhas),
HTML (~1.100 linhas) e JS embutido (~2.100 linhas). **Não há
`localStorage` nem `sessionStorage` em lugar nenhum** — todo o estado vive
em variáveis JS em memória. Recarregar a página perde tudo: lançamentos
adicionados/editados, cartões manuais, metas editadas, bens físicos, foto,
preferências e até o PIN.

### 1.1 Dados mockados (o que precisa ser substituído)

| Estrutura (JS) | Conteúdo | Onde é usado |
|---|---|---|
| `CARDS` (4 itens) | Nubank, XP Visa Infinite, Inter, Débito Blue — `limit`, `used`, `closeDay`, `dueDay`, `invoice`, `cycle`, `dueLabel`, `parcels[]`, `lastSync`, `pluggy:true/false`, `tint` | Home (seção Cartões), Cards screen, detalhe do cartão |
| `TXS` (9 itens) | `id, date, desc, cat, card, type, amount, ini` — só dezembro/2026 | Home (últimos lançamentos), Movimentações, Busca, Análise |
| `TXKIND` | Mapa `id → 'pontual' \| 'recorrente'` | "Gasto este mês" (só pontuais) |
| `FIXED` (7 itens) | Aluguel, Condomínio, Enel, Vivo, Spotify, Plano de saúde, Academia — `n, v, day, tag` | Home (Próximos vencimentos), Parcelas, Contas fixas |
| `CATS` (6 itens) | Moradia, Mercado, Lazer, Transporte, Saúde, Assinaturas — `spent, goal` | Home (Gastos por categoria), Gastos por categoria + metas |
| `PHYSICAL` (2 itens) | Apartamento Casa Verde R$ 420.000, SUV R$ 92.500 | Patrimônio total, Investimentos |
| `APP_MONTHS` (24 meses) | Arrays hardcoded `G26/R26/G27/R27` (gastos e renda por mês, jan/2026–dez/2027) | Month strip, Home, Análise, projeção |
| `CAT_META` (7 cats) | Ícones SVG + classes CSS por categoria | Todo lugar que mostra categoria |
| `PREFS` | `{notifDue, notifInvoice, notifProj, hideValues, reduceMotion}` em memória | Configurações |
| `appPin` | Hash djb2 (`pinHash`, sal `'mk-fin$'`) em memória + `pinFails`/`pinLockUntil` | Onboarding / lock (falso) |
| `profilePhotoUrl` | Data-URL da foto em memória | Perfil |
| Constantes soltas | Saldo em contas `R$ 10.923,42`; investimentos `R$ 17.716,76`; `totalPagarMes = gastos + 4076,48` (constante mágica); meta total prevista `R$ 4.600,00`; Pluggy "3 de 5"; `projSeries60()` = série **falsa** (seno: `base 5200 + i*145 − queda de carro em i=14/15 + sin(i/5)*420`) | Home, Análise, projeção |

### 1.2 Telas (tabs + overlays + sheets)

**Tabs (bottom nav, 3 itens — sem aba Cartões):**

| Tela | Elemento | O que mostra |
|---|---|---|
| Home | `#tab-home` | Topbar (avatar→Perfil, busca, Análise, Cartões), month strip (jan/2026–dez/2027) + botão circular de voltar ao mês atual, carrossel de 3 valores (Total a pagar · Saldo em contas · Saldo previsto), ações rápidas (Adicionar, Parcelas, Fluxo de Caixa, Mais), aviso de conexão Pluggy, Próximos vencimentos, Cartões, Patrimônio total, Gasto este mês (só pontuais), Gastos por categoria, Receita × despesa. Pull-to-refresh só aqui. |
| Cartões (aba) | `#tab-cards` | Lista de cartões + parcelas por cartão + mini-mapa de ATMs (Leaflet + Overpass + tiles escuros ArcGIS). |
| Movimentações | `#tab-moves` | Total movimentado do mês (centro, grande), Entradas/Saídas/Saldo do período, seletor de mês, botão "Filtros" (com badge), busca, tabela de lançamentos. |
| Análise (aba) | `#tab-analysis` | Página-apresentação em 6 capítulos: Resumo, Categorias, Ritmo de gastos, Maiores lançamentos, O que ainda vem, Patrimônio + projeção 60m. Mostra só o nome do mês, sem seletor e sem botão "Pessoal". |

**Overlays (painéis full-screen translúcidos sobre a Home, com zoom a partir do ícone):**

| Overlay | Conteúdo |
|---|---|
| `#ov-cards` — Cartões | Tela de cartões (mesmo conteúdo da aba): skins, limite/consumido, sync por cartão, add-card (texto, sem logo Pluggy), integração Pluggy "3 de 5" (barras verdes), mini-mapa de ATMs. |
| `#ov-analysis` — Análise (deck) | Apresentação em 6 slides: 1 Resumo (guardou X%), 2 Donut de categorias, 3 Ritmo (projeção do mês), 4 Maiores lançamentos, 5 O que ainda vem, 6 Patrimônio + projeção 60m interativa. |
| `#ov-projection` — Fluxo de Caixa | Saldo final projetado, delta, saldo real hoje, gráfico 12/24/60 meses com scrub, KPIs (menor saldo, maior queda, média/mês), alerta de ponto apertado, tabela mensal. |
| `#ov-profile` — Perfil | Foto, nome, handle, Super Premium, menu: Dados pessoais, Segurança, Perguntas frequentes, Configurações. (Removidos: Convidar amigos, Mensagens, Dados da conta, Documentos e extratos.) |
| `#ov-personal` — Dados pessoais | Formulário de nome/handle/foto. |
| `#ov-security` — Segurança | Acesso e proteção (PIN/Face ID simulados, auto-lock). |
| `#ov-faq` — Perguntas frequentes | Accordion "Como o app funciona". |
| `#ov-settings` — Configurações | Aparência/tema, reduzir animação, ocultar valores, notificações. |
| `#ov-search` — Buscar | Busca por nome, cartão ou valor no período selecionado (sem ATIVOS/ações), atalhos para Cartões/Parcelas/Contas fixas/Projeção.
| `#ov-pix` — Pix | **Órfão: nada na prévia abre este overlay.** Tela estilo Revolut de Pix (enviar/receber/chaves). Não existe no app real — **descartar no port**. |
| `#ov-move` — Movimente seu dinheiro | **Órfão: nada na prévia abre este overlay.** A ação "Movimentar" foi renomeada para Fluxo de Caixa (`#ov-projection`). **Descartar no port**. |
| `#ov-fixed` — Contas fixas | Lista de fixas e recorrentes, editor (nova/editar/excluir), selo "Na fatura". |
| `#ov-parcelas` — Parcelas | Total comprometido (janela), total de parcelas restantes, nº de parcelas ativas, gráfico mensal de parcelas, tabela de parcelamentos, fixas + gráfico, "Comprometido nos próximos 6 meses". Filtro de cartão em bottom sheet. |
| `#ov-invest` — Patrimônio | Investimentos financeiros, patrimônio físico (lista + cadastro de bem). |
| `#ov-categories` — Gastos por categoria | Detalhe por categoria com meta (abaixo = bom, acima = alerta), edição de meta. |

**Bottom sheets (12):** `sheet-addcard` (Add cartão manual / Add via OpenFinance),
`sheet-manualcard` (form de cartão manual), `sheet-pluggy` (explicação do
OpenFinance + botão de conectar), `sheet-card` (detalhe do cartão: fechar/vencer,
sincronizar, parcelas), `sheet-edit` (editar lançamento), `sheet-filters`
(filtros de Movimentações, incluindo os pills de cartão/conta),
`sheet-parc-filters` (filtros de Parcelas), `sheet-add` (nova movimentação:
tipo → descrição → valor → data → categoria → cartão/conta), `sheet-goal`
(meta da categoria), `sheet-data` (Dados — **verificar**: "Dados" foi removido
do Mais por decisão do usuário; confirmar se o sheet fica ou sai),
`sheet-mais` (menu Mais: Tema, Perfil, Configurações), `sheet-photo` (foto:
tirar foto / escolher da galeria / remover), `sheet-fixed` (editor de conta
fixa/recorrente).

**Primeiro uso (`#scr-onboard`) — NÃO PORTAR.** Fluxo falso de PIN de 4
dígitos + Face ID simulado (`simulateFace`, `pinHash` djb2 em memória, lockout
em memória). O app real já tem login por passphrase + sessão HMAC + middleware.
O onboarding falso some no port; a tela de login real (`src/app/login/page.tsx`)
continua sendo a porta de entrada. (Se um dia houver biometria de verdade, é
WebAuthn — fora deste port.)

**Ausente na prévia e descartado por decisão do usuário (2026-12-10, item 3
da finalização):** RevPoints não será construído — não há tela, overlay ou
referência a ele no app nem no plano (ver §8, item 3).

### 1.3 Efeitos e tokens visuais (copiar verbatim — ver `revolut-design-briefing.md`)

- **Top blur (aceito, "boa"):** 5 camadas empilhadas, só blur neutro, sem
  saturação/brilho/tinta e sem linha divisória — `6px, 13px, 24px, 39px, 58px`
  (`::before`/`::after` + `.tb-l3/.tb-l4/.tb-l5` injetados via JS em cada
  `.topbar`; sem JS restam 2 camadas). Conteúdo some/distorce ao subir.
- **Bottom nav:** pílula flutuante de vidro fosco, blur ~18px, conteúdo
  desfoca por trás antes de aparecer.
- **Botões:** efeito "Gota A" — só no toque, sem seguir o arraste, stretch
  máximo 6%, sem fundir com o vizinho; vidro de verdade (translúcido em
  camadas, sem borda branca).
- **Overlays:** painel full-screen translúcido sobre a Home (Home atrás
  escurecida + blur forte, 22–30px), zoom a partir do ícone tocado, reverso
  ao fechar, X no canto superior esquerdo, sem fundo/gradiente próprio.
- **Transições:** telas abrem com animação (nunca abruptas);
  `screenIn .55s var(--spring-soft)`, `--spring: cubic-bezier(.22,1.28,.36,1)`.
- **Pull-to-refresh:** só na Home, responde ao arraste, destaca a cor do topo,
  dispara só ao soltar a partir de ~260px.
- **Month strip:** rolagem contínua jan/2026–dez/2027, sincronizada com Home e
  Movimentações; botão circular de vidro na borda direita (só quando fora do
  mês atual) volta para dezembro/2026.
- **Fundos:** gradiente azul-petróleo `.bg-brl` (Home e Análise); o
  verde-petróleo `.bg-usd` (slide de saldo USD da prévia) foi removido
  com as contas em dólar (item 4 da finalização, 2026-12-10); fonte
  **Inter** (a prévia carrega Inter do Google Fonts; o app real hoje usa
  Outfit + JetBrains Mono).
- **Frame da prévia:** `.device` é um quadro de telefone (largura de telefone,
  altura máx. 932px, raio 44px). No app real a UI é viewport cheia —
  decidir: coluna central de ~430px no desktop, full-bleed no celular
  (mesmo padrão do login atual, `max-w-[420px]`).
- **Último item da página** precisa ficar totalmente visível acima da
  navegação inferior (espaço inferior suficiente — `.scroll` usa
  `padding-bottom: calc(156px + safe-area)`).

---

## 2. Mapeamento dados → API real

Regra de ouro do port: **o modelo de cobrança do app real manda**
(`src/lib/billing.ts`: fatura = gastos do ciclo por `closeDay`; "a pagar" =
faturas que **vencem** no mês + fixas fora do cartão). As arrays
`APP_MONTHS` e a constante `4076,48` da prévia são mock e somem. "Total a
pagar" da Home = `summary.totalToPay` da API, não `gastos + 4076,48`.

### 2.1 O que já existe (reutilizar)

| Tela v2 | Fonte real |
|---|---|
| Home — Total a pagar, receita, despesas, saldo do mês, categorias, faturas por cartão | `GET /api/dashboard?month=YYYY-MM&projectionMonths=60` → `summary` (`totalToPay`, `revenue`, `categories`, `cards[]` com `invoiceTotal/dueDate`, `timeline`, `paymentPeriods`, `history`), `cards`, `installments`, `fixedBills`, `projection`, `checklist` |
| Home — Próximos vencimentos | `summary.timeline` + `summary.paymentPeriods` (receita dia 5, vencimentos em ordem) |
| Home — Cartões (resumo) | `GET /api/dashboard` → `cards[]` + `summary.cards[]` (fatura, ciclo, vencimento, % do limite) |
| Home — Gasto este mês (só pontuais) | `GET /api/transactions?month=` → filtrar no cliente: `type=DEBIT`, sem `isRecurring`, sem `isFixed`, `paymentType != 'INSTALLMENT'` (equivale ao `TXKIND` da prévia) |
| Home — Gastos por categoria | `summary.categories` (`CategorySpend[]`) |
| Movimentações — lista, mês, busca | `GET /api/transactions?month=` → `transactions[]` (+ `suggestions[]`); busca e filtros no cliente (nome, cartão/conta, valor, categoria, tipo, período) |
| Movimentações — editar lançamento | `PATCH /api/transactions/[id]` (override; reflete em faturas/categorias/projeção) |
| Movimentações — marcar recorrente/fixa | `POST /api/transactions/flag` (aprende `recurrence_rules`) |
| Movimentações — sugestões de recorrência | `GET /api/transactions` (`suggestions[]`) + `POST /api/recurrence/suggestions` (confirmar/dispensar) |
| Cartões — detalhe, fechar/vencer | `PATCH /api/cards/[id]` (`closeDay`/`dueDay`) |
| Cartões — sincronizar | `POST /api/pluggy/sync` (re-sync do item; atualiza `lastSyncAt`) |
| Cartões — integração Pluggy "N de 5" | `GET /api/pluggy/items` (contar itens ativos; limite 5 do Meu Pluggy) |
| Cartões — conectar via OpenFinance | `POST /api/pluggy/connect-token` + widget (`PluggyConnectLauncher`, já existe) + `POST /api/pluggy/items` (salvar `itemId` do `onSuccess`) |
| Parcelas | `GET /api/dashboard` → `installments[]` (com `current/total/remainingAmount/startMonth/endMonth/chargeDay`) + `fixedBills` + `projection` (comprometido 6 meses = `projection[].committed`) |
| Contas fixas | `GET /api/fixed-bills` (`listBills`: `fixed` + `recurringOnly`), `POST /api/fixed-bills`, `PUT/DELETE /api/fixed-bills/[id]` |
| Fluxo de Caixa (projeção) | `GET /api/dashboard?projectionMonths=12|24|60` → `projection[]` (`committed`, `actual`, `expectedRevenue`, `projectedBalance`, `startsNegative`) — **substitui o `projSeries60()` falso** |
| Análise — Resumo, Categorias, Maiores | `summary` + `GET /api/transactions?month=` (maiores = top por valor) |
| Análise — Ritmo de gastos | Derivado: gasto até hoje no mês + média diária + projeção fim de mês, de `GET /api/transactions?month=`; previsto total = soma das metas (ver gap: metas) |
| Análise — O que ainda vem | `summary.timeline` (eventos futuros) + `fixedBills` |
| Análise — Patrimônio | Saldos (`accounts.balance`, ver gap) + investimentos + `physical_assets` (ver gap) |
| Gastos por categoria + metas | `summary.categories` (gasto) + metas (ver gap) |
| Investimentos / Patrimônio físico | `physical_assets` (ver gap); investimentos = `accounts` tipo `INVESTMENT` (ver gap) |
| Busca (ov-search) | Cliente, sobre `GET /api/transactions?month=` (nome, cartão, valor). Busca multi-mês precisaria de query por intervalo — ver gap. |

### 2.2 Gaps — sem endpoint (precisa criar)

| # | Gap | O que criar | Dados |
|---|---|---|---|
| G1 | **Criar movimentação** (Adicionar) | `POST /api/transactions` | Criar `Transaction` (ou `tx_overrides`? Não — lançamento novo é `Transaction` real, com `cardId`/`accountLabel`, `type`, `category`, `date`). A prévia cria em memória (`saveAdd`). |
| G2 | **Saldos das contas** (carrossel Home: saldo em contas; Patrimônio total) | `GET /api/accounts` (ler do banco) | Tabela `accounts` (`balance`, `currencyCode`, `type`) — o sync já a alimenta; **não existe rota de leitura**. Não usar `GET /api/pluggy/accounts` para isso: ela chama a API da Pluggy ao vivo, exige `itemId` e não é o saldo persistido. |
| G3 | **Metas por categoria** | `GET/POST/PUT /api/category-goals` (ou dentro de `/api/dashboard`) | Tabela `category_goals` **já existe no schema** — sem rota. Usado em: Gastos por categoria, Ritmo (previsto total = soma das metas). |
| G4 | **Patrimônio físico** | `GET/POST/DELETE /api/physical-assets` | Tabela `physical_assets` **já existe no schema** — sem rota. Usado em: Patrimônio total, Investimentos. |
| G5 | **Criar cartão manual** | `POST /api/cards` | Criar `Card` manual (`name`, `last4`, `limit`, `closeDay`, `dueDay`, `gradient`). Hoje só existe `PATCH /api/cards/[id]`. |
| G6 | **Busca multi-mês** (opcional) | `GET /api/transactions?from=&to=` (intervalo) | Hoje só `?month=` (um mês). A busca da v2 é no período selecionado; começar com o mês, estender se o usuário pedir. |
| G7 | **Foto e dados do perfil** | Decisão (ver §5): não há coluna de foto/nome no `users` (só `email`). Opções: (a) nova coluna `users.photoUrl`/`displayName` + rota `PATCH /api/profile`; (b) manter foto só na sessão (some ao sair); (c) guardar como arquivo. **Não usar localStorage para dado de usuário** — o app real evita estado local para dados. |
| G8 | **Preferências** (tema, ocultar valores, reduzir animação, notificações) | Pequeno store de prefs no cliente (localStorage é aceitável **só para prefs de exibição**, não para dados) + reutilizar a infra de tema existente (`df-theme`, `ThemeToggle`). Notificações de vencimento/projeção não existem no backend — fora do escopo inicial. |
| G9 | **Contas BRL/USD do carrossel** | ~~Vem de G2: `accounts` com `currencyCode` (BRL/USD). O slide USD da prévia é o mesmo carrossel com outra moeda — no real, derivar das contas por moeda.~~ **Removido por decisão do usuário (2026-12-10, item 4 da finalização):** contas em USD não são exibidas nem entram em nenhum total ou lista; só BRL. |

### 2.3 Armadilhas de dados (não portar o mock)

- `projSeries60()`: série senoidal falsa com queda de carro inventada em
  `i=14/15`. A projeção real é `ProjectionMonth[]` (com `startsNegative` e
  `actual` só para meses passados). O alerta "março de 2027 começa negativo"
  da prévia é inventado — o real vem de `startsNegative`.
- `totalPagarMes = gastos + 4076,48`: a constante não existe no real.
  "Total a pagar" = `summary.totalToPay`.
- Saldos hardcoded (`10.923,42`, `17.716,76`, `R$ 512.500,00`): viram
  `accounts.balance` + `physical_assets` (G2/G4).
- `APP_MONTHS` (gastos/renda por mês): some. Mês sem dados no real = estado
  vazio honesto (`isEmpty` da API), nunca número inventado.
- Categorias da Pluggy são texto livre; a v2 tem 7 fixas com ícone
  (`CAT_META`, fallback para 'Receita'). No port: mapear categoria da
  transação → ícone da v2, com fallback genérico (não "Receita").
- O slide "Saldo previsto" do carrossel (3º valor) foi **implementado**
  no item 1 da finalização (2026-12-10, commit 6de60aa3): saldo em
  contas (BRL) − total a pagar, fundo azul/vinho por sinal (ver § "ITEM 1"
  ao fim da Fase 8).

### Regra geral — zero dados fictícios (decisão do usuário, 2026-12-10)

Todo o mapeamento acima — segurança, Supabase, dados — é para a versão 2.
Nenhum dado fictício pode ir para o app real: onde não há dados, o valor é
**0** / estado vazio honesto, aguardando dados reais — seja do sync da
Pluggy, seja de cadastros feitos no próprio app (Adicionar lançamento,
Adicionar cartão). Isso vale para saldos, totais, projeções, metas e
patrimônio. A API já devolve estados vazios honestos (`isEmpty`); o port
não pode inventar números para "encher" a tela. Em especial: `projSeries60()`
(seno), a constante `4076,48` e os saldos hardcoded da prévia nunca entram
no app real.

---

## 3. Arquitetura recomendada

### Opção A — Rebuild em React dentro do Next.js (recomendada)

Portar a prévia para componentes React (`src/app`, `src/components/v2/`),
com uma camada de dados (fetch para as rotas existentes + novas rotas do
§2.2), mantendo o `middleware` e o `/login` atuais. O CSS da prévia é
copiado verbatim como base (tokens, top blur, tabbar, glass, overlays) e
adaptado de `.device` (quadro de telefone) para viewport cheia; o JS vanilla é reescrito como estado React + handlers de ponteiro/toque.

**Prós:** dados reais de verdade; auth e sessão inalteradas; reutiliza
toda a lógica de cobrança (`billing.ts`), o `FinanceProvider` e o sync da
Pluggy; deploy pelo pipeline atual (Vercel, auto-deploy no push);
manutenível; CSP controlado. **Contras:** é o maior trabalho; as animações
e gestos (carrossel, deck, pull-to-refresh, Gota, zoom do overlay) precisam
ser reimplementados em React — risco de perder fidelidade em detalhes, que
é exatamente o que o usuário mais valoriza.

### Opção B — Servir a página v2 como está e plugar as APIs

Colocar o HTML da prévia como rota/asset estático e trocar suas fontes de
dados mock por `fetch` às APIs reais.

**Prós:** fidelidade visual imediata (CSS/JS verbatim). **Contras:** o JS
da prévia teria de ser editado do mesmo jeito (não há nenhum `fetch` hoje);
fica código duplicado fora do padrão do projeto; sem SSR; o onboarding
falso precisa ser arrancado à mão; difícil de manter; o CSP atual bloqueia
Leaflet/Overpass/ArcGIS de qualquer forma; e a página estática não herda
nada da infra React. Não recomendado.

### Opção C — Híbrido (referência visual + rebuild por tela)

É a opção A executada na ordem do §4: a prévia vira o "oráculo visual"
(lado a lado com o rebuild, tela por tela), e cada tela é reescrita em
React quando chega a sua fase.

**Recomendação: A, executada como C.** Motivo: só o rebuild em React dá
ao usuário o que ele pediu — a versão 2 como app principal, com dados
reais, login e Pluggy — sem carregar um segundo app em paralelo.

### Decisões de implementação (fixar antes da Fase 1)

1. **Rota:** a v2 vira a rota `/` (substitui `src/app/page.tsx` +
   `Dashboard.tsx`). O shell v2 (`.device` → layout viewport cheia,
   coluna central ~430px no desktop) vive em `src/app/page.tsx` +
   `src/components/v2/*`. As páginas v1 (`Dashboard`, `TransactionsPage`,
   `CardsPage`, `FixedBillsPage`, `ProjectionChart`, `MoneyTimeline`,
   `MonthSelector`) são removidas só na Fase 8, depois do port no ar.
2. **Dados:** um hook/cliente (`src/lib/v2/api.ts`) com `fetch` para
   `/api/dashboard` e `/api/transactions` (mês selecionado) + SWR simples
   ou `useState/useEffect` com invalidação após cada mutação (POST/PATCH).
   Sem nova lib de estado.
3. **Mês:** o estado global do mês (`appMonth`, `CURRENT_MONTH_KEY`) vira
   estado React no shell; o month strip é alimentado pelos meses com dados
   (e pelo intervalo jan/2026–dez/2027 como na prévia, com estados vazios
   onde não há dados).
4. **Fonte:** adotar **Inter** na UI v2 (é o que a prévia carrega; o
   briefing estima a escala a partir dos prints). Outfit/JetBrains Mono
   ficam só no login (ou saem quando o login for redesenhado — fora deste
   port).
5. **CSP** (`next.config.mjs`): estender para o mapa — `script-src`:
   `https://cdn.jsdelivr.net` + `https://unpkg.com` (Leaflet);
   `style-src`: mesmos CDNs; `connect-src`: Overpass
   (`https://overpass-api.de https://overpass.kumi.systems
   https://overpass.private.coffee`); `img-src`:
   `https://server.arcgisonline.com` (tiles escuros) + `data: blob:`.
   Leaflet carregado sob demanda (só na tela de Cartões), via `next/dynamic`
   com `ssr: false` — Leaflet não roda no servidor.
6. **Ícones de banco/bandeira:** a prévia usa SVGs inline e data-URIs
   (25 `data:image` no arquivo; `assets/banks/` só aparece em comentário).
   Portar os SVGs inline como componentes; nada de baixar logos em
   runtime sem checar a origem.
7. **Moeda:** só BRL. O slide USD da prévia (soma das contas em USD)
   foi removido por decisão do usuário (2026-12-10, item 4 da
   finalização); contas em USD não são exibidas nem entram em nenhum
   total ou lista, sem conversão (não há taxa de câmbio no app).

---

## 4. Plano em fases (uma mudança por vez, cada uma verificável)

Cada fase termina com deploy na Vercel + verificação no celular do usuário
antes da próxima. Nenhuma fase apaga a v1 até a Fase 8.

### Fase 0 — Fundação (sem mudança visível)

- Criar as rotas do §2.2: `POST /api/transactions` (G1), `GET /api/accounts`
  (G2), `GET/POST/PUT /api/category-goals` (G3), `GET/POST/DELETE
  /api/physical-assets` (G4), `POST /api/cards` (G5). Estender
  `FinanceProvider` + `PrismaFinanceRepository` onde faltar.
- Estender o CSP (item 5 do §3) e adicionar a fonte Inter.
- Criar `src/lib/v2/api.ts` (cliente de fetch + tipos) e a folha de tokens
  da v2 (variáveis CSS `:root`, top blur, tabbar, glass, springs) sem
  trocar nenhuma tela ainda.
- **Verificar:** endpoints devolvem dados reais (curl com cookie de sessão);
  mapa de teste carrega tiles; Inter carrega.

### Fase 1 — Shell + Home com dados reais ← **primeiro passo**

**FEITA em 2026-12-10 (commit a incluir no push Fase 0 + Fase 1).** Home nova
em `src/app/page.tsx` → `src/components/v2/V2Shell.tsx` + `HomeV2.tsx`
(CSS em `tokens.css` escopado sob `.v2` + `home.css` extraído da prévia;
ícones inline em `icons.tsx`). Carousel com SÓ os 2 valores confirmados
(Total a pagar / Saldo em contas) — o 3º ("Saldo previsto") continua
pendente de confirmação. **Atualização — item 1 da finalização
(2026-12-10, commit 6de60aa3, deploy dpl_CAgTLQyLW784Nkh8pzjb6nXKwpKL):
o 3º valor foi implementado** — "Saldo previsto" = saldo em contas (BRL)
− total a pagar, com contagem animada e fundo azul (`bg-all`) quando
positivo / vinho (`bg-redwine`) quando negativo, como na prévia; sem
dados, 0 honesto. Ver § "ITEM 1" ao fim da Fase 8. Saldo em contas = soma das contas em BRL; contas
em USD não são exibidas nem entram em nenhum total (item 4 da
finalização, 2026-12-10 — a linha própria no Patrimônio foi removida).
Sem dados fictícios: tudo vem de
`GET /api/dashboard` + `GET /api/transactions` + `GET /api/accounts` +
`GET /api/physical-assets` + `GET /api/pluggy/items`, ou é derivado delas;
sem dados, estados vazios honestos. Abas Movimentações e Análise usam as
páginas v1 embutidas (TransactionsPage, ProjectionChart); Parcelas, Fluxo
de Caixa, Cartões e Contas fixas abrem a página v1 em tela cheia com botão
"Voltar à Home"; Adicionar e Mais são toast com a fase de chegada. Login
restilizado em v2 (logo Settle G1) e splash com a logo G1 (900ms + fade)
incluídos. Verificado localmente: typecheck 0 erros, build OK, servidor
de produção local (modo db vazio: `isEmpty: true`, zeros honestos; modo
mock: números reais do mock), login redireciona e autentica, Home renderiza
o shell v2. Falta verificar no celular do usuário: visual, troca de mês,
pull-to-refresh, splash e login.

Substituir a Home (`src/app/page.tsx`) pelo shell v2: top blur de 5 camadas,
tabbar de 3 itens, month strip + botão de voltar ao mês atual, carrossel
(Total a pagar / Saldo em contas / Saldo previsto — o 3º valor foi
implementado no item 1 da finalização, 2026-12-10), ações rápidas, aviso Pluggy, Próximos vencimentos, Cartões (resumo),
Patrimônio total, Gasto este mês, Gastos por categoria, Receita × despesa.
Dados: `GET /api/dashboard` + `GET /api/transactions` + `GET /api/accounts`.
Pull-to-refresh só na Home.
**Verificar:** login continua igual; Home abre com os números reais do mês;
trocar de mês atualiza tudo; pull-to-refresh recarrega.
Login (decisão do usuário, 2026-12-10): a tela de login segue o mesmo
design system da v2 (fundo em gradiente escuro, card de vidro, Inter,
botões iguais, nome Settle) — só o visual muda; o fluxo de senha, o erro,
o redirecionamento `?next=` e o rate limiting continuam iguais. Sem
PIN/Face ID. Verificar: senha errada mostra o erro; senha certa entra e
cai na Home nova.
Splash (decisão do usuário, 2026-12-10): ao abrir o app, um carregamento
rápido mostra a logo Settle sem fundo sobre o fundo do app e some sozinho,
entrando no dashboard. A logo é a G1 (escolhida em 2026-12-10, provisória —
não é a definitiva, ainda vão mexer nela) em versão sem fundo:
`~/workspace/settle-logo/settle-logo-g1-transparent.png` (1371x484, branca,
sem fundo). **Atualização 2026-12-10 (§7 aplicada): a G1 foi substituída
pela logo do Claude (SVG em `brand/assets/Logotipo/`, `logo.ts`) e o
splash passou a usar o degradê petróleo do brand.** Verificar: o splash aparece rápido e some sozinho; não trava a
entrada no app.

### Fase 2 — Movimentações

**FEITA em 2026-12-10 (commit a incluir no push Fase 2).** Tela nova em
`src/components/v2/MovesV2.tsx` (CSS em `moves.css`: sheets/scrim/fields
extraídos da prévia + estilos próprios) e ligada no shell (a aba
Movimentações deixa de embutir a `TransactionsPage` v1). Total
movimentado do mês no centro (entradas/saídas/saldo do período,
derivados da lista filtrada), seletor de mês (mesmo mês compartilhado
com a Home), "Filtros" em sheet com pills de cartão/conta derivadas dos
cartões e contas reais do usuário (mais os rótulos de origem que de fato
aparecem nos lançamentos — nunca hardcoded), período, tipo e categoria;
filtros combinam, com badge de contagem. Busca por nome, cartão/conta ou
valor no período selecionado (na tela e dentro da folha de Filtros).
Edição em sheet (`PATCH /api/transactions/[id]`) — editor abre como
card sobre a página, nunca inline. Marcação recorrente/fixa
(`POST /api/transactions/flag`, com aprendizado de regra) dentro do
sheet de edição. Sugestões de recorrência (`GET /api/transactions` →
`suggestions[]`; `POST /api/recurrence/suggestions` para confirmar como
fixa/recorrente ou dispensar). Nenhuma rota nova foi necessária — todas
já existiam. Dados: `GET /api/transactions` + `GET /api/dashboard`
(cartões) + `GET /api/accounts`; meses sem dados mostram estados vazios
honestos. Verificado localmente: typecheck 0 erros, build OK, servidor
de produção local em modo db (login 307→/login, /api/dashboard 401 sem
auth, /login 200; com auth o banco devolve o erro conhecido do pooler
`.co` — estados vazios honestos, como esperado) e em modo mock
(11 lançamentos + 6 sugestões em dez/2026; PATCH muda fatura
+100,00, categorias e projeção comprometida de dez/2026; flag persiste
com `recurrenceSource: manual`; confirmar sugestão 6→5; render SSR 17/17
e interação jsdom 18/18: busca por nome/cartão/valor, filtros combinam,
badge, edição abre com os dados). Falta verificar no celular do usuário:
visual, troca de mês, sheets, busca e edição.

Lista do mês, total/entradas/saídas, "Filtros" (sheet com pills de
cartão/conta), busca, edição em sheet (`PATCH /api/transactions/[id]`),
marcar recorrente/fixa (`POST /api/transactions/flag`), sugestões
(`POST /api/recurrence/suggestions`).
**Verificar:** editar um lançamento muda a fatura/categoria/projeção;
filtros combinam; busca acha por nome, cartão e valor.

### Fase 3 — Cartões + Pluggy + mapa de ATMs

**FEITA em 2026-12-10 (commit a incluir no push Fase 3).** Tela nova em
`src/components/v2/CardsV2.tsx` (CSS em `cards.css`: overlay verde-escuro,
mini-mapa, cartão grande, sync) + `src/components/v2/AtmMap.tsx`
(Leaflet 1.9.4 via npm, `next/dynamic` com `ssr: false` — o chunk só baixa
quando a tela abre), ligada no shell (o ícone de Cartões do topo e a seção
Cartões da Home deixam de abrir a `CardsPage` v1; tocar num cartão da Home
abre o overlay já no detalhe dele). Integração Pluggy "N de 5"
(`GET /api/pluggy/items`, só ativas; barras verdes para as usadas, vazias
para o resto, sem listar conexões — o "3 de 5" da prévia era mock e some).
Skins, limite/consumido do mês (`summary.cards`), fechar/vencer editável
no detalhe (`PATCH /api/cards/[id]`), sync por cartão
(`POST /api/pluggy/sync` com o itemId da conta de origem — o cartão do sync
tem id = pluggyId da conta; `pluggyId` passou a vir em `AccountSummary`) com
animação e `lastSyncAt` atualizado, add manual (`POST /api/cards`, com
escolha da cor) e add via OpenFinance (reutiliza o `PluggyConnectLauncher`
+ `POST /api/pluggy/items`). `GET /api/cards` criado (a lista da tela; a
rota já tinha só o POST). Mini-mapa embutido na própria página (tiles
escuros ArcGIS, direto — o CSP já permitia; CARTO ficou fora porque não
está no CSP; Overpass em 3 espelhos em paralelo, primeira válida vale, raio
5 km → 10 km; pinos pretos com ícone branco de ATM, ponto verde da posição,
faixa inferior com gradiente + blur; sem página separada, lista ou filtros).
`Permissions-Policy` mudou `geolocation=()` para `geolocation=(self)` —
sem isto o navegador bloqueia o pedido de localização e o mapa cai sempre
em "negada"; todo o resto continua bloqueado. Sem cartões, estado vazio
honesto. Verificado localmente: typecheck 0 erros, build OK, servidor de
produção local em modo mock (4 cartões + faturas; criar manual 201, PATCH
ciclo 200, validações 400; sync sem itens `{ok:true, results:[]}`;
items vazios → "0 de 5"; chunk do Leaflet servido 200; tile ArcGIS 200;
Overpass: `overpass-api.de` devolve banimento permanente para este VM,
`overpass.private.coffee` devolve página de erro — o espelho
`overpass.kumi.systems` responde JSON válido, então o desenho de
"primeira resposta válida" segura o mapa) e em modo db (o erro conhecido do
pooler `.co`; APIs 500/501 honestas, Home 200 com banner de erro +
estados vazios; `geolocation=(self)` no header). Falta verificar no
celular do usuário: visual do overlay/sheets, sync animando e atualizando
o horário, conexão via Pluggy criando o item, e o mapa carregando com a
localização real do aparelho (geolocalização no navegador do celular não
foi testável daqui).

Tela de Cartões (overlay + aba): skins, limite/consumido, fechar/vencer
(`PATCH /api/cards/[id]`), sync por cartão (`POST /api/pluggy/sync`),
add manual (`POST /api/cards`), add via OpenFinance (reutilizar
`PluggyConnectLauncher` + `POST /api/pluggy/items`), integração "N de 5"
(`GET /api/pluggy/items`). Mini-mapa Leaflet + Overpass (lazy, só aqui).
**Verificar:** sync anima e atualiza `lastSyncAt`; conectar via Pluggy cria
o item; mapa abre com ATMs próximos (ou mensagem honesta se sem
localização/dados).

### Fase 4 — Parcelas + Contas fixas

**FEITA em 2026-12-10 (commit a incluir no push Fase 4).** Telas novas em
`src/components/v2/ParcelsV2.tsx` (CSS em `parcels.css`: fundo do painel,
barra de progresso da parcela, selos FIXA/RECORRENTE/"Na fatura") +
`src/components/v2/FixedV2.tsx` + editor compartilhado
`src/components/v2/FixedBillSheet.tsx`, ligadas no shell (o botão Parcelas
da Home e o "Ver tudo" de Próximos vencimentos deixam de abrir as páginas
v1 em tela cheia; o Fluxo de Caixa continua na ponte v1 até a Fase 5).
Parcelas (`#ov-parcelas`): total comprometido no mês, restante total /
compras ativas / parcelas restantes, filtro de cartão em bottom sheet (com
ordenação; badge de contagem; nunca pills espalhados), gráfico mensal das
parcelas (série do mês de referência até a última terminar), tabela de
parcelamentos (nome, `cur/total`, cartão, dia de vencimento, restante,
progresso), "Comprometido · próximos 6 meses" (total + gráfico empilhado
parcelas + fixas) e a seção de contas fixas e recorrentes com o editor em
sheet. Contas fixas (`#ov-fixed`): total recorrente do mês (só fixas fora
do cartão — as "Na fatura" não somam, para não contar duas vezes), linha
da receita do dia 5/cobertura (de `summary`), lista de fixas, seção de
recorrentes sem valor fixo (toque abre o editor e permite virar fixa) e o
cartão de cobranças recorrentes detectadas (`suggestions[]`, com botão
para revisar em Movimentações). CRUD completo via `GET/POST/PUT/DELETE
/api/fixed-bills` (rotas já existiam; única extensão: o POST passou a
aceitar `isFixed` opcional — sem ele não dava para criar uma conta só
recorrente pelo editor; padrão continua `true`, nada muda para a v1).
Dados: `GET /api/dashboard` (installments + fixedBills) +
`GET /api/fixed-bills` (carregado no shell junto com o resto, mês
compartilhado). Definições do modelo: `left = total − current`,
`remainingAmount = left × monthlyAmount`; série mensal inclui a parcela
enquanto `left >= k`; comprometido 6m = parcelas da série + fixas fora do
cartão (a projeção soma ainda os demais gastos da fatura — por isso é
maior que o gráfico; a relação foi verificada: `projection[k] >=
parcelas+fixas[k]` nos 6 meses). Sem parcelas/contas, estados vazios
honestos. Verificado localmente: typecheck 0 erros, build OK, servidor
de produção local em modo mock (22/22 checagens de API: números da v2
batem com `summary` — mensal 1.376,30, aberto 6.697,50, 4 compras, 15
parcelas restantes, fixas 4.363,27; CRUD fixa + recorrente-only, PUT
"Na fatura" não soma no total, validações 400, DELETE restaura a lista;
interação jsdom 40/40: filtro por cartão, ordenação, badge, editor abre
com os dados, PUT/POST chamam a API + refresh + toast, validação sem
nome, estados vazios; shell 11/11: Parcelas e Contas fixas abrem o
overlay v2, nunca a página v1) e em modo db (o erro conhecido do pooler
`.co`; APIs 500/501 honestas, Home 200 com banner de erro + estados
vazios). Falta verificar no celular do usuário: visual dos overlays e
sheets, filtro de cartão, editor de conta fixa e os números com os dados
reais dele (o banco continua inacessível pelo pooler `.co`, então hoje
veria os estados vazios honestos).

### Fase 5 — Análise + Fluxo de Caixa

**FEITA em 2026-12-10 (commit a incluir no push Fase 5).** Cálculos
compartilhados em `src/lib/v2/analysis.ts` (Ritmo, maiores gastos, "O que
ainda vem" da timeline, patrimônio, projeção futura) + gráfico de linha
com scrub em `src/components/v2/ProjScrubChart.tsx` (CSS em
`analysis.css`: métricas, capítulos da história, deck, Fluxo de Caixa).
Aba Análise nova em `src/components/v2/AnalysisV2.tsx` (6 capítulos:
Resumo, Categorias, Ritmo de gastos, Maiores, O que ainda vem,
Fechamento — só o nome do mês, discreto, sem seletor e sem botão
"Pessoal") e deck de 6 slides em `src/components/v2/AnalysisDeck.tsx`
(aberto pelo ícone de Análise do topo; Próximo/voltar/deslizar;
"Concluir" no último; "Abrir a projeção completa" abre o Fluxo de
Caixa). Fluxo de Caixa novo em `src/components/v2/CashFlowV2.tsx`
(herói com o saldo projetado no fim do período + o saldo real de hoje
em BRL, gráfico com scrub, horizontes 12/24/60, KPIs, alerta e mês a
mês). O shell passa a buscar a projeção com 66 meses (6 de histórico
com `actual` + 60 à frente) e as metas (`GET /api/category-goals`),
liga o ícone do topo ao deck, a aba Análise à página nova e o botão
"Fluxo de Caixa" da Home ao overlay v2 — a ponte v1 (`ProjectionChart`
embutido e a página `projecao` em tela cheia) sai. Tudo vem da projeção
real (`projection[]`: `committed`, `expectedRevenue`,
`projectedBalance`, `startsNegative`, `actual` só em meses passados):
o alerta de mês negativo só existe quando `startsNegative` é true — o
"março de 2027 começa negativo" e a série senoidal `projSeries60()` da
prévia (com a queda de carro inventada) nunca entram. O Ritmo usa o
gasto real até hoje (débitos do mês até a data atual), média diária e
projeção de fim de mês; o previsto total é a soma das metas reais — sem
metas, o cartão diz isso em vez de inventar um previsto. "Ver
categorias e metas" e "Ver patrimônio e investimentos" são Fase 7
(toast). Corrigido de passagem um bug do helper `monthAbbr` em
`analysis.ts` (o ano vinha vazio: "jul/" em vez de "jul/27") — o mesmo
bug existe em `ParcelsV2.tsx` (Fase 4) e ficou registrado para decidir
se corrige lá. Sem dados, estados vazios honestos em todas as telas.
Verificado localmente: typecheck 0 erros, build OK, servidor de
produção local em modo mock (19/19 checagens de API: projeção 66 = 6
passados + 60 futuros, `actual` só no passado, primeiro mês negativo
real é jul/2027; ritmo dez/2026: gasto até 10/dez R$ 2.749,36, média
R$ 274,94/dia, projeção R$ 8.523,02; interação jsdom 51/51: aba, deck,
Fluxo de Caixa com scrub, horizontes 12/24/60, estados vazios, fiação
do shell e modo db sem banco com banner de erro honesto) e em modo db
(o erro conhecido do pooler `.co`; GET / 307→/login, /api/dashboard
401 sem auth, /login 200; com auth, Home 200). Falta verificar no
celular do usuário: visual da aba/deck/Fluxo de Caixa, scrub no
gráfico, troca de horizonte e os números com os dados reais dele (o
banco continua inacessível pelo pooler `.co`, então hoje veria os
estados vazios honestos).

### Fase 6 — Perfil, Configurações, Mais, Busca

**FEITA em 2026-12-10 (commit a incluir no push Fase 6).** Telas novas em
`src/components/v2/ProfileV2.tsx` (CSS em `profile.css`: menu, switch,
FAQ, foto, plano, temas, ocultar valores, reduzir animações) +
`src/components/v2/SearchV2.tsx`, prefs de exibição em
`src/lib/v2/prefs.ts` (localStorage `df-v2-prefs`, só para prefs) e sheet
Mais no shell. Perfil (`#ov-profile`): foto grande com selo de câmera,
nome/usuário/empresa, cartão do plano, menu Dados pessoais / Segurança /
Perguntas frequentes / Configurações e Sair. Dados pessoais edita nome,
usuário e empresa; a foto vem da galeria ou da câmera (inputs nativos) e
pode ser removida. **Foto e nome são SÓ NA SESSÃO** (G7, decisão pendente
com o usuário): vivem no estado do shell e somem ao sair — nenhuma coluna
no banco, nenhum localStorage para dado de usuário. Segurança mostra só o
que existe: a senha de acesso (a mesma do login, sem troca dentro do app),
a sessão e Sair (POST /api/auth/logout → /login); o PIN/Face ID, o
bloqueio automático e a tela de bloqueio da prévia não foram portados, e
o "Recomeçar a prévia" e a data de "Último login" (mock) saíram. FAQ com
as 10 perguntas da prévia, corrigidas: sem "3 de 5 (Nubank, XP e Inter)",
sem "saldo previsto" no Total a pagar e sem "senha de 4 dígitos e acesso
facial" na proteção. Configurações: tema Suave/Escuro/Vibrante (classes
no device, com efeito imediato inclusive nos painéis e nas folhas),
ocultar valores (blur nos valores das telas), reduzir animações e os 3
interruptores de notificação — as notificações ainda não são enviadas
pelo app, e a tela diz isso; a preferência fica salva. Busca
(`#ov-search`): lançamentos do mês selecionado por nome, categoria,
cartão/conta ou valor (mesma regra de Movimentações), com contagem e
total movimentado; atalhos Cartões / Parcelas / Contas fixas / Projeção
abrem as telas v2; sem ATIVOS/ações. Sheet Mais (mais translúcida que as
outras folhas, `rgba(29,31,38,.52)`): Tema, Perfil, Configurações — fecha
ao tocar fora, ao arrastar para baixo (alça/título) ou ao escolher um
item; "Dados" foi removido e o sheet-data sai junto, não foi construído.
Verificado localmente: typecheck 0 erros, build OK, servidor de produção
local em modo mock (12/12: login 307→/login, /api/dashboard 401 sem auth,
/login 200, APIs com dados; Home SSR com Mais/sheet-mais/Pesquisar e sem
os toasts da Fase 6) e em modo db (12/12: o erro conhecido do pooler
`.co`; APIs 500/501 honestas, Home 200 com estados vazios) e interação
jsdom 43/43 (perfil + subpáginas, edição de nome, FAQ abre/fecha, tema e
prefs persistem em localStorage, busca por nome/cartão/valor, chips,
sheet Mais abre/fecha por item e por scrim, folha da foto). Falta
verificar no celular do usuário: visual do Perfil/subpáginas, foto pela
câmera/galeria, tema e ocultar valores com os dados reais dele (o banco
continua inacessível pelo pooler `.co`, então hoje veria os estados
vazios honestos).

### Fase 7 — Categorias com metas + Patrimônio

**FEITA em 2026-12-10 (commit a incluir no push Fase 7).** Telas novas em
`src/components/v2/CategoriesV2.tsx` + `src/components/v2/WealthV2.tsx`
(CSS em `phase7.css`: `.cat-block`, `.goal-status`, botão Excluir do bem
em dois toques), ligadas no shell (os toasts "chegam na Fase 7" da Home e
da Análise viram as telas v2 reais). Categorias (`#ov-categories`): gasto
do mês por categoria de `summary.categories` (só débitos) + as 6 fixas de
despesa da v2 sempre visíveis (com R$ 0 quando não há gasto, para a meta
poder ser definida antes do primeiro gasto) + categorias com meta sem
gasto; barra de % da meta, status abaixo/acima (com o valor que falta ou
que estourou) e edição da meta em sheet via G3 (`POST /api/category-goals`
cria/atualiza, `PUT` atualiza a existente — a API exige meta > 0).
Categorias de texto livre da Pluggy mapeiam para os 7 ícones fixos da v2
(exato, depois palavra-chave — ex.: "Alimentação" → Mercado — depois
genérico; nunca "Receita" como fallback; "Compras parceladas" cai no
genérico). Patrimônio (`#ov-invest`): Patrimônio total com a mesma
definição da Home/Análise (`computeWealth`: saldo BRL + investimentos +
bens físicos; contas em USD não são exibidas nem entram em nenhum total
— item 4 da finalização, 2026-12-10), investimentos
financeiros (contas tipo INVESTMENT; sem nenhuma, o cartão explica que as
posições virão do Pluggy e o botão "Conectar via Pluggy" abre a tela de
Cartões) e patrimônio físico com cadastro (`POST /api/physical-assets`)
e exclusão em dois toques (`DELETE /api/physical-assets`). O limite
consumido dos cartões NÃO é patrimônio e não aparece aqui. Nenhuma rota
nova foi necessária — G3/G4 já existiam desde a Fase 0. Textos
atualizados de passagem: o "chegam na Fase 7" do Ritmo (Análise) e a
resposta do FAQ "Como defino metas por categoria?" (Perfil). Sem dados,
estados vazios honestos. Verificado localmente: typecheck 0 erros, build
OK, servidor de produção local em modo mock (24/24 checagens de API:
metas POST 201 → GET persiste → PUT 950 → GET persiste, validações 400,
PUT inexistente 404; bem POST 201 → GET persiste → DELETE → GET vazio;
contas 200; login 307→/login, /api/dashboard 401 sem auth, /login 200;
Home SSR sem "chegam na Fase 7"; interação jsdom 34/34: abrir as telas
pela Home, definir meta 900 → dentro da meta, editar para 500 → acima
da meta, cadastrar bem R$ 420.000,00 → Patrimônio total, excluir em dois
toques) e em modo db (12/12: o erro conhecido do pooler `.co`; APIs
500/501 honestas, Home 200 com estados vazios). Falta verificar no
celular do usuário: visual das telas e do sheet de meta, edição de meta
e cadastro de bem com os dados reais dele (o banco continua inacessível
pelo pooler `.co`, então hoje veria os estados vazios honestos). A pasta
`brand/` (kit do Claude, §7) entra neste mesmo push por snapshot, sem
nenhuma mudança de design aplicada nesta fase — o brand vem logo depois,
como mudança dedicada.

### Fase 8 — Limpeza e encerramento

**FEITA em 2026-12-10 (commit 2bdeb43986f2d497fbb89a530c7c74ca3bebc235).** Removidos os
12 componentes v1 (`Dashboard`, `TransactionsPage`, `CardsPage`,
`FixedBillsPage`, `ProjectionChart`, `MoneyTimeline`, `MonthSelector`,
`BottomNav`, `ThemeToggle`, `RevenueChart`, `PluggyPanel`,
`PluggyConnections`) — nenhum era mais importado por nada: a ponte v1
no `V2Shell` já estava morta (o `V1PageId` só tinha
'parcelas'/'contas'/'projecao', todos interceptados para os overlays v2
antes do `setV1Page`), então a ponte saiu junto (import do `Dashboard`,
estado `v1Page`, bloco "Voltar à Home" e o fallthrough do
`openV1Page`). `PluggyConnectLauncher` fica (usado pela `CardsV2`) e
teve só o comentário atualizado. O CSS antigo podado foi só o que era
provadamente v1 em `globals.css` (`.panel`, `.kpi-hero`, `.bar-track`/`.bar-fill`,
`.page-tab`, `.fade`); o resto do arquivo fica — `.ccard` e os
gradientes `.cc-*` são usados pela v2 (`cc-<gradient>` no cartão grande
da `CardsV2`), assim como as variáveis de tema e o fundo do `body`.
Corrigido o bug do `monthAbbr` em `ParcelsV2.tsx` (Fase 5): a cópia
local usava o 2º campo da chave ("12") e `slice(2)` devolvia "" —
"dez/" sem o ano. Agora importa o `monthAbbr` compartilhado de
`src/lib/v2/analysis.ts` ("dez/26"); verificado no overlay renderizado
em jsdom (rótulos dez/26, jan/27, fev/27, mar/27, abr/27, mai/27;
nenhum rótulo sem ano). Revisão final verificada localmente (código +
jsdom, modo mock e modo db): top blur em 5 camadas neutras
(6/13/24/39/58px, sem saturação/tinta/linha), tabbar em pílula fosca
(blur 18px), transições `screenIn .55s`, `.scroll` com
`padding-bottom: calc(156px + safe-area)`, pull-to-refresh só na Home
com gatilho em ~260px, Sora em títulos/valores grandes/botões com
Inter no corpo, `tabular-nums` herdado no `.v2`, botões com borda
transparente e blur neutro de 24px, login e splash com a logo do Claude
e a tagline "Suas contas, resolvidas.", e estados vazios honestos em
modo db (o erro conhecido do pooler `.co` vira banner de erro, nunca
número inventado). README atualizado: o guia de amigos descreve a v2
(Settle, telas v2, splash + login) e o diagrama de arquitetura trocou
`Dashboard`/`MonthSelector`/`ThemeToggle`/`PluggyPanel` pelo
`V2Shell` + telas v2; o modelo por instância (fork + Supabase + Vercel
+ Pluggy próprios, sem segredos compartilhados) e a regra "senhas nunca
vão para o git" continuam iguais. **Limitação do push por snapshot:
o mecanismo não apaga arquivos — os 12 arquivos v1 continuam no
GitHub mesmo depois deste push; só o código local saiu (o histórico do
Git guarda tudo).** Verificado localmente: typecheck 0 erros, build
OK, servidor de produção local em modo mock (login 307→/login,
/api/dashboard 401 sem auth, /login 200, Home + Parcelas + Movimentações
+ Análise renderizando em jsdom) e em modo db (o erro conhecido do
pooler `.co`; Home 200 com banner de erro + estados vazios). Falta
verificar no celular do usuário: visual final das telas, gestos
(carrossel, tira de meses, pull-to-refresh) e transições com os dados
reais dele (o banco continua inacessível pelo pooler `.co`, então hoje
veria os estados vazios honestos). **Pendente de confirmação do
usuário:** apagar a prévia da v2 (artefato); a definição de Patrimônio
(possível dupla contagem de contas INVESTMENT em `computeWealth` — não
alterada nesta fase); a foto
e o nome do perfil persistentes (G7 — implementado no item 2 da
finalização, 2026-12-10, commit 412b4af8; falta aplicar a migração no
banco ao vivo, ver § "ITEM 2").

**Adendo — 3 bugs do celular + auditoria tela a tela (2026-12-10, mesmo
push da Fase 8).** O usuário testou no iPhone e reportou: (1) o fundo
de Cartões não refletia a Home; (2) a rolagem de Cartões estava
estranha (não ia até o fim nem voltava ao topo); (3) topbar e tabbar
não ficavam fixos ao rolar. Causas encontradas e corrigidas:
(1) em `cards.css` o `.ov-cards .ov-panel` tinha um gradiente sólido
opaco verde (`#042c24…`) — valor copiado da camada `.solid-cards` da
prévia, que lá está `display:none`: na prévia a seção de Cartões é
`<section class="overlay ov-home" id="ov-cards">` (classe `ov-home`,
não `ov-cards`) e o painel é o vidro translúcido da Home. Corrigido
para o gradiente com alfa da `.ov-home` (`.32–.55`) + `blur(26px)`
neutro, sem `saturate`; o comentário errado do arquivo foi corrigido.
(2 e 3, causa raiz comum) o porto não usava o wrapper `.screen`: o
`V2Shell` renderizava `HomeV2`/`MovesV2`/`AnalysisV2` direto dentro
de `.v2.device` (que não é flex), então o `.scroll` (`flex: 1`,
`overflow-y: auto`) não tinha altura limitada — crescia até a altura
do conteúdo (4.219px na Home) e nunca rolava; o gesto caía no
documento. No iOS Safari o documento era rolável porque o `body`
tinha `min-height: 100vh` (viewport grande, maior que a `100dvh`
dinâmica com a barra de ferramentas visível) — o aparelho inteiro se
movia e levava topbar e tabbar junto. Corrigido: cada aba agora é
`<div className="screen active">` (como na prévia), `body` ganhou
`min-height: 100dvh` e `.v2-page` virou `height: 100dvh` +
`overflow: hidden`. Contribuintes do bug 2, também corrigidos: o
`.ov-panel` assentado mantinha `filter: blur(0)` + `will-change`
permanentes (filtro não-none no ancestral do `.scroll` quebra a
rolagem por toque no iOS Safari) — agora `.overlay.in .ov-panel` usa
`filter: none; will-change: auto` (a animação de abertura
blur(10px)→none e a de fechamento →blur(8px) continuam valendo); e o
mini-mapa do Leaflet aplicava `touch-action: none/pinch-zoom` sobre a
lista — como o mapa é não-interativo (`dragging: false`), o
`.leaflet-container`/panes agora têm `touch-action: pan-y` para o
gesto vertical rolar a lista. Verificado em Chromium headless
390×844 (a navegação direta a localhost é bloqueada pelo build do
navegador da VM; o harness usa documento `file://` + interceptação
CDP servindo `/_next/` e `/api/` pelo servidor mock local): Home,
Movimentações e Análise rolam internamente (`scrollTop` 0→~350→~800
e volta), `documentElement.scrollTop` fica 0 e topbar/tabbar não se
movem em nenhuma medição; Cartões, Parcelas, Contas fixas, Fluxo de
Caixa, Perfil, Busca, Categorias e Patrimônio rolam até o fim e de
volta ao topo; o painel de Cartões mede o gradiente translúcido +
`blur(26px)` sem saturação e assenta com `filter: none`; o
pull-to-refresh da Home responde ao arraste longo (opacidade 0→0,9)
e reseta; o deck avança 1 de 6 → 2 de 6; as sheets de add-card,
cartão manual, editar lançamento e filtros abrem com os campos
certos; desktop 1280×800 com o aparelho centralizado (430×768) sem
rolagem do documento; login renderiza com tagline, senha e logo.
**Auditoria sistemática (prévia × porto, todas as telas + sheets):**
conferidas Home, Movimentações, Análise (aba + deck), Cartões,
Parcelas, Contas fixas, Fluxo de Caixa, Perfil (incl. sub-telas),
Busca, Categorias, Patrimônio e sheets — títulos, topbars, textos,
KPIs, horizontes (12/24/60) e campos batem com a prévia; sem
divergência de conteúdo para corrigir. Ficam registradas, para
decisão do usuário (não alteradas unilateralmente): (a) Parcelas,
Contas fixas, Fluxo de Caixa, Categorias e Patrimônio usam na prévia
fundos SÓLIDOS opacos (`.solid-deep`/`.solid-neutral`/`.solid-analysis`)
e no porto vidro translúcido como a Home — sistema visual vivo desde
as Fases 4–7; (b) `saturate()` permanece nos demais
`backdrop-filter`s (o próprio oracle o usa; só o painel de Cartões
foi neutralizado, conforme a instrução do bug 1); (c) a seção
\"Parcelas abertas\" existe só na tela de Cartões da prévia (aba,
removida por decisão — não há aba Cartões); (d) o botão \"Adicionar\"
da Home mostrava o toast \"chega na Fase 2\" — o sheet \"Nova
movimentação\" da prévia foi construído no item 8 da finalização
(2026-12-10, ver §8), fora desta fase. O teste final no celular do usuário continua sendo a
verificação última, sobretudo a rolagem no Safari real.

**ITEM 1 — Saldo previsto (3º valor do carrossel) — FEITO em 2026-12-10
(commit 6de60aa3d60013344622240ca87c9f41fb7c27a8, deploy
dpl_CAgTLQyLW784Nkh8pzjb6nXKwpKL READY).** `src/components/v2/HomeV2.tsx`:
`projectedBalance = balanceBRL − totalToPay` (derivado dos dois valores
existentes, sem rota nova e sem dado fictício — sem dados, ambos são 0 e
o previsto é 0). 3º slide com o mesmo padrão visual dos outros dois
(rótulo "Saldo previsto · fim do mês", contagem animada via `useCountUp`,
botão "Contas ›", subtítulo "Saldo atual menos o total a pagar do mês");
o carrossel passa a ter 3 slides e 3 dots, com arraste e resistência nas
bordas atualizados para o 3º slide. Fundo segue o sinal como na prévia:
positivo → `bg-all` (azul), negativo → `bg-redwine` (vinho); os dois
primeiros slides não mudam (`bg-brl` / verde ou vermelho escuro).
`src/components/v2/ProfileV2.tsx`: a resposta do FAQ "O que é o 'Total
a pagar' da Home?" voltou a mencionar o saldo previsto, como na prévia
(o texto da Fase 6 dizia que ele não existia). Verificado localmente:
typecheck 0 erros, build OK, servidor de produção local em modo mock
(dashboard totalToPay R$ 6.691,90; contas vazias no mock → previsto
−R$ 6.691,90, honesto) e em jsdom com o componente real (3 casos:
saldo 10.923,42 − pagar 6.691,90 = 4.231,52 com fundo `bg-all`;
saldo 1.000,00 → −5.691,90 com fundo `bg-redwine`; sem dados → 0,00
com fundo `bg-all`; 3 slides e 3 dots em todos). Smoke check ao vivo:
GET / → 307 para /login, /api/dashboard → 401, /login → 200. Falta
verificar no celular do usuário: o 3º slide, a troca de fundo por sinal
e o arraste com os dados reais dele (o banco continua inacessível pelo
pooler `.co`, então hoje veria os estados vazios honestos).

**ITEM 2 — Onboarding + perfil persistente — FEITO em 2026-12-10
(commit 412b4af84382ca54d34a817630b7d8caa41e51ea, deploy
dpl_D26oNWDEsFg3Wi6icvc1PfBEdWr2 READY).** Colunas novas em `users`:
`photoUrl`, `displayName`, `username` e `company` — as duas primeiras
eram as pedidas; `username`/`company` entraram junto porque são os
demais campos que já existiam na tela de Dados pessoais e o item pedia
para incluí-los no onboarding sem inventar dado novo (`prisma/
schema.prisma` + `supabase/schema.sql` + migração
`supabase/migrations/20261210_profile_columns.sql`). Rotas `GET` +
`PATCH /api/profile` (`src/app/api/profile/route.ts`, protegida pela
sessão via middleware, escopo de usuário único 'default'; rejeita nome
vazio e foto inválida/grande demais com 400; erro de banco vira 500
genérico amigável, detalhe só no log). Repositório + provedor ganharam
`getProfile`/`updateProfile` (Prisma, memória, Db, Mock e Pluggy —
validação centralizada em `src/lib/profile.ts`). Foto guardada no banco
como data URI (TEXT): o cliente comprime antes de enviar (máx. 256 px,
JPEG 0.82, `src/lib/v2/photo.ts`, dezenas de KB) — escolhido por ser o
mais simples que funciona, sem precisar criar bucket no Supabase
Storage. Onboarding novo em `src/components/v2/OnboardingV2.tsx`:
depois do login e antes da Home, mini cadastro com foto (mesmos inputs
nativos galeria/câmera do Perfil) + nome de exibição, nome de usuário
e empresa; só aparece quando o perfil está incompleto (sem nome ou sem
foto) e some depois de concluído; se o perfil não carrega (banco fora
do ar), não trava o usuário — a Home abre com o perfil vazio. O Perfil
(`ProfileV2.tsx`) passou a ler/salvar do banco (GET + PATCH via shell)
e perdeu todos os textos de "só nesta sessão"; sem perfil, estado
vazio honesto (sem 'Meykson'/'meykson'/'MK Data Solutions' fixos).
Verificado localmente: typecheck 0 erros, build OK, servidor de
produção local em modo mock (GET vazio → nulls; PATCH persiste; GET
devolve salvo; 400 para nome vazio/nulo, foto GIF, URL externa e foto
de 800 mil caracteres; limpar foto/usuário/empresa com null/''; jsdom
21/21: validações do onboarding, foto comprimida no onSave, gating do
shell nos 5 casos — incompleto, sem foto, sem nome, completo e GET
falhando — e salvar Dados pessoais no Perfil) e em modo db (o erro
conhecido do pooler `.co`; GET /api/profile 500 genérico, Home 200).
Smoke check ao vivo: GET / → 307 para /login, /api/dashboard → 401,
GET e PATCH /api/profile → 401 sem auth, /login → 200. **PENDENTE —
colunas NÃO aplicadas no banco ao vivo:** não há como aplicar a partir
desta VM (conexões diretas de banco bloqueadas; sem token de API do
Supabase). Rodar no editor SQL do painel do Supabase (projeto
DB_SETTLE, ref iqhjesrflaapipbvktuj) o arquivo
`supabase/migrations/20261210_profile_columns.sql`:
`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "displayName" TEXT;`
`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" TEXT;`
`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "company" TEXT;`
`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "photoUrl" TEXT;`
Até as colunas existirem, `GET`/`PATCH /api/profile` em produção
devolvem 500 e o onboarding não aparece (o app abre com o perfil
vazio, sem travar). Falta verificar no celular do usuário: o
onboarding no primeiro acesso (foto pela câmera/galeria + nome),
o Perfil salvando no banco e a foto no avatar do topo — depois de
aplicar a migração e de resolver o pooler `.co` (item 10).

- Remover os componentes da v1 (`Dashboard`, `TransactionsPage`,
  `CardsPage`, `FixedBillsPage`, `ProjectionChart`, `MoneyTimeline`,
  `MonthSelector`, `BottomNav`, `ThemeToggle` se substituído) e o CSS
  antigo que não for mais usado.
- Revisão final no celular: blur do topo, tabbar, gestos, transições,
  último item visível acima da nav, pull-to-refresh, estados vazios.
- Atualizar o README (o guia de amigos passa a descrever a v2).
- **Só então, com confirmação do usuário:** apagar a prévia da v2
  (artefato) e a prévia da v1. O código da v1 continua no histórico do
  Git — nada se perde de verdade.

---

## 5. Riscos e perguntas em aberto

### Detalhes visuais que precisam ser preservados exatamente

- Top blur em 5 camadas (6/13/24/39/58px), neutro, sem tinta e sem linha;
  conteúdo distorcendo ao subir (aceito com "boa" — não mexer).
- Tabbar flutuante fosca (~18px), botões Gota A (toque, stretch ≤ 6%,
  sem borda branca, sem fundir com o vizinho).
- Overlays com zoom a partir do ícone, Home desfocada atrás, X no topo.
- Transições com spring; pull-to-refresh só na Home, ~260px.
- Month strip sincronizado + botão de voltar ao mês atual.
- Último item visível acima da navegação inferior.

### Pontas soltas conhecidas (da prévia)

- Mini-mapa de ATMs: carregamento ao vivo **não confirmado** no celular;
  dados do Overpass são comunitários (podem faltar ATMs); geolocalização
  precisa de permissão; testar na Fase 3 no aparelho.
- 3º valor do carrossel (Saldo previsto) **implementado no item 1 da
  finalização (2026-12-10, commit 6de60aa3, deploy
  dpl_CAgTLQyLW784Nkh8pzjb6nXKwpKL)** — falta só a confirmação visual
  no celular do usuário.
- Itens do Mais (Tema, Perfil, Configurações) **confirmados na Fase 6**
  (2026-12-10); "Dados" foi removido e o `sheet-data` saiu junto.
- Oferta de remover o handle de arraste dos sheets: sem resposta.
- Feedback de tamanho de ícones: sem resposta.
- Oferta de trocar os ícones emoji restantes: sem resposta.
- Top blur do sheet de cartões: **não confirmado** no celular.
- RevPoints: estava no escopo aprovado, mas **não existe** na prévia —
  **descartado por decisão do usuário (2026-12-10, item 3 da finalização);
  nenhuma referência permanece no projeto.**
- `sheet-data` (Dados): "Dados" foi removido do Mais — **o sheet saiu
  junto na Fase 6 (2026-12-10)**.
- O vídeo do Revolut mostrava 4 itens na barra inferior sem aba Crypto,
  enquanto prints antigos mostravam a aba Crypto — irrelevante para o
  port (nossa nav tem 3 itens), registrado só para não reintroduzir nada.

### Perguntas para o usuário (antes ou durante as fases)

1. 3º valor do carrossel: manter "Saldo previsto" (saldo − total a pagar)?
   **Respondido — implementado no item 1 da finalização (2026-12-10,
   commit 6de60aa3).**
2. Foto e nome do perfil: onde guardar (nova coluna no banco vs. só na
   sessão)? E o handle "@meykson · MK Data Solutions" — de onde vem?
   **Respondido — nova coluna no banco (item 2 da finalização,
   2026-12-10, commit 412b4af8): `users.photoUrl`/`displayName`/
   `username`/`company`; o handle vem do próprio perfil salvo
   (usuário + empresa, editáveis em Dados pessoais; sem perfil, vazio
   honesto). Falta aplicar a migração no banco ao vivo.**
3. RevPoints: construir ou descartar? **Respondido — descartado; nenhuma
   referência permanece no projeto (item 3 da finalização, 2026-12-10).**
4. `sheet-data` sai junto com a remoção de "Dados" do Mais?
5. Confirmar a ordem das fases (a proposta é Home → Movimentações →
   Cartões → Parcelas/Fixas → Análise/Fluxo → Perfil → Categorias/
   Patrimônio → limpeza) ou trocar alguma prioridade.

### Riscos de execução

- **Fidelidade vs. reescrita:** as animações/gestos em JS vanilla
  (carrossel com arraste, deck, pull-to-refresh com resistência, Gota)
  são o maior risco de regressão. Mitigação: manter a prévia como
  oráculo visual lado a lado e verificar cada fase no celular.
- **Constantes mock que escapam:** `projSeries60`, `4076,48`, saldos
  hardcoded, "3 de 5", meta total 4.600 — qualquer uma que sobre em
  produção vira número inventado. Mitigação: checklist por fase ("nenhum
  literal da prévia permanece; todo número vem da API ou é derivado").
- **Categorias da Pluggy** são texto livre; o mapa de ícones da v2 tem 7
  fixas. Mitigação: tabela de mapeamento com fallback genérico.
- **Meses sem dados:** a prévia sempre tem números; o real precisa de
  estados vazios honestos em todo mês sem dados (a API já devolve
  `isEmpty`).
- **Tamanho:** 1,66 MB num arquivo só vira CSS/JS por componente; Leaflet
  só carrega na tela de Cartões.
- **CSP:** se o CSP não for estendido antes da Fase 3, o mapa falha
  silenciosamente — por isso vai na Fase 0.

---

## 6. O que fica intocado

- **Auth:** login por usuário (`/login`, `POST /api/auth/login`,
  identificador nome completo ou e-mail + senha bcryptjs), sessão HMAC
  (`src/lib/auth/session.ts`, cookie HttpOnly/Secure/SameSite=Lax, agora
  carrega o `uid`), rate limiting de login (`src/lib/auth/rate-limit.ts`),
  `middleware.ts` (protege tudo exceto `/login`, `/api/auth/*`,
  `/api/pluggy/webhook`). A passphrase compartilhada (APP_PASSWORD_HASH)
  deixou de ser o acesso (Tarefa 2, rodada de correção, 2026-12-10). O
  onboarding falso (PIN/Face ID) da prévia **não** entra.
- **Banco:** `prisma/schema.prisma` e `supabase/schema.sql` (17 tabelas)
  não mudam — exceto as colunas de `users`: a migração
  `20261210_profile_columns.sql` (item 2 da finalização) foi SUPERSEDEDA
  pela migração `20261210_auth_per_user.sql` (Tarefa 2: ADD
  `firstName`/`lastName`/`passwordHash`; DROP `displayName`/`username`/
  `company`; `email` e `photoUrl` mantidos), a aplicar no painel do
  Supabase; `category_goals` e `physical_assets` já existem — só ganham
  rotas. `DATABASE_URL` passou para o Transaction pooler
  (`aws-0-sa-east-1.pooler.supabase.com:6543 + ?pgbouncer=true`, role
  `dashboard_app`) na Tarefa 2 — a prova é pelos logs de runtime após o
  deploy; se houver erros NOVOS de conexão, reverter para `:5432` sem
  pgbouncer.
- **Pluggy (backend):** `src/lib/pluggy/*` (cliente, mapper, sync),
  rotas `/api/pluggy/*` (connect-token, items, sync, accounts,
  transactions, webhook com verificação HMAC + fail-closed). Só a
  **superfície** muda: o widget passa a ser chamado da tela de Cartões
  v2 (via `PluggyConnectLauncher`, já existente) em vez do `PluggyPanel` v1.
- **Lógica de negócio:** `src/lib/billing.ts` (ciclos de fatura),
  `FinanceProvider` / `DbFinanceProvider`, `src/lib/data/recurrence.ts`
  (detecção de recorrência). A v2 herda o modelo de cobrança do usuário
  (gasto do mês pago no mês seguinte, fechamento por cartão, receita dia 5
  pagando vencimentos dos dias 7–10).
- **Infra:** projeto Vercel `dashboard-settle`, variáveis de ambiente,
  build com `prisma generate` (postinstall), deploy automático no push.
- **Versão 1:** prévia e código ficam até o port estar no ar e o usuário
  confirmar o que apagar (decisão registrada em `MEMORY.md`, 2026-12-10).

---

## 7. Brand — Sora + logos do Claude (decisão do usuário, 2026-12-10)

**APLICADA em 2026-12-10 (commit a incluir no push da mudança de brand).**
Mudança dedicada entre a Fase 7 e a Fase 8: Sora no link de fontes
(`layout.tsx`) e no token `--font-v2` (Sora em títulos, valores grandes,
botões e logotipo; Inter no corpo e nos números pequenos; `tabular-nums`
em todo valor em dinheiro); `logo.ts` passa a embutir o SVG do Claude
(creme/petróleo, cópia verbatim de `brand/assets/Logotipo/`) e a G1 sai
do app (o PNG fica só como referência em `~/workspace/settle-logo/`);
splash e login usam o degradê petróleo do brand + tagline "Suas contas,
resolvidas."; botões seguem a receita validada em
`brand-correcao.html` sem borda branca e com blur neutro (primário
`.pill-btn`/`.cta` em vidro menta, secundário `.ghost-pill`/`.cta.ghosty`
em glass-fill, texto `.btn-text`, desabilitado a 55%); o fundo do app
continua o gradiente fiel ao Revolut. Verificado localmente: typecheck 0
erros, build OK, servidor de produção local (login 307→/login,
/api/dashboard 401 sem auth, /login 200 com logo do Claude + tagline +
Sora). Falta verificar no celular do usuário: visual do splash/login e
das telas com Sora e os botões novos.

Aplicar na próxima fase que mexer em UI (ou como mudança dedicada logo
após a fase em curso), com typecheck + build + deploy + verificação ao
vivo. Não quebrar o login nem o middleware.

- **Fonte: Sora, no modelo híbrido.** Sora (Google Fonts, pesos
  400/500/600) em títulos, valores grandes (28 px+), botões e logotipo;
  Inter continua no texto corrido e nos números pequenos/listas
  (13–17 px). Motivo medido em 2026-12-10: Sora é legível em valores
  grandes; Inter é mais nítida em texto pequeno. As duas têm dígitos
  tabulares (`tnum`) — ligar `font-variant-numeric: tabular-nums` em
  todo valor em dinheiro (o brand já prevê isso; sem ele os dígitos
  desalinham porque por padrão são proporcionais). Adicionar Sora ao
  link de fontes em `src/app/layout.tsx` (linha 37) e ajustar o token
  de fonte em `src/components/v2/tokens.css` (linha 34, `--font-v2`).
- **Logotipo: a logo do Claude substitui a G1** (G1 era provisória).
  Usar os arquivos em `brand/assets/Logotipo/`:
  `settle-logotipo-creme.svg` (fundo escuro/degradê, ponto menta-400) e
  `settle-logotipo-petroleo.svg` (fundo claro, ponto menta-600);
  símbolo `settle-simbolo-*.svg`; ícone do app
  `settle-icone-app.svg`. A logo atual vive em
  `src/components/v2/logo.ts` como data URI do PNG G1 — trocar pelo
  SVG do Claude (SVG é texto, passa no push por snapshot; não precisa
  de data URI). Atualizar splash e login (e qualquer outro lugar que
  use a logo). Regras do brand: nunca sombra/contorno/rotação no
  logotipo; ponto sempre menta; área de proteção = altura do "s".
- **Tagline aprovada: "Suas contas, resolvidas."** — usar na tela de
  login (e onde fizer sentido); não inventar outra frase.
- **Botões (correções validadas em
  `~/workspace/settle-brand/brand-correcao.html`):** manter a receita
  de vidro do brand, mas **sem borda branca** (border transparente — o
  brand trazia 1 px branca), **blur neutro sem saturação**
  (`backdrop-filter: blur(24px)`, sem `saturate(180%)`), e **toque
  Gota A** (resposta só no toque, scale ~0,97, sem seguir o dedo,
  esticar no máximo 6%). Botão principal em vidro tingido de menta
  (`glass-primary`, texto tinta); secundário em vidro `glass-fill`
  com texto creme; texto sem borda/sombra e sublinhado; desabilitado
  apagado a 55%.
- **Degradê: não trocar o fundo do app pelo degradê petróleo do
  brand** — o app mantém o degradê fiel ao Revolut, já aprovado. O
  degradê petróleo (`#24869E → #105369 → #0B3C4D → #072632 → #091C24`)
  fica para momentos de marca (abertura, login, ícone do app).
- **Pasta `brand/`** (kit completo do Claude, copiado em 2026-12-10
  de `~/workspace/settle-brand/Settle/`): **incluir no próximo push
  por snapshot** para ficar registrada no GitHub. São arquivos de
  texto (md/json/css/html/svg) — passam na validação do snapshot.

---

## 8. Rodada de finalização (2026-12-10) — itens 1–14

Decisões do usuário (2026-12-10, todas respondidas) executadas em ordem, um item por vez, cada um com typecheck + build + push + deploy Vercel READY + verificação ao vivo. O teste dele no celular só acontece depois que o onboarding estiver totalmente corrigido.

1. **Saldo previsto (3º valor do carrossel)** — implementar: Saldo previsto = Saldo em contas − Total a pagar.
2. **Onboarding + perfil persistente** — FEITO em 2026-12-10 (commit
   412b4af8, deploy dpl_D26oNWDEsFg3Wi6icvc1PfBEdWr2 READY). Colunas
   `users.photoUrl`/`displayName`/`username`/`company` + `GET`/`PATCH
   /api/profile + tela de onboarding no primeiro acesso (foto + nome,
   mini cadastro); Perfil passa a ler/salvar do banco. **Migração aplicada no banco ao vivo em 2026-12-10** (colunas `photoUrl`, `displayName`, `username` e `company` confirmadas na tabela `users` do DB_SETTLE via painel do Supabase); a rota passa a funcionar quando o banco estiver alcançável (item 10).
3. **RevPoints** — FEITO em 2026-12-10 (commit
   ed55bbb2e406336ce6c9b286605d9036281c0aa1, deploy
   dpl_GxuLCB78Pesu3KhfqmzQmWrm3nEq READY). Não havia nenhuma referência em
   código (src/), README ou plano de dados — só 3 menções no plano
   (§1.2, "Pontas soltas" e "Perguntas"), todas reescritas para registrar o
   descarte por decisão do usuário; nada foi construído.
4. **Contas em dólar** — FEITO em 2026-12-10 (commit
   7904b22fc6422196c4fe06316a28a3be42229afc, deploy
   dpl_J8naD5wsA55wvtWapLuqnYQd8sdN READY). Removida a exibição e o tratamento de USD: a linha
   "Contas em USD" saiu do Patrimônio da Home e do Patrimônio total
   (`WealthV2`), o subtítulo do carrossel não menciona mais USD, o texto
   "Contas BRL e USD" do Perfil virou "Contas em BRL", as contas USD
   saíram das opções de filtro de Movimentações, a classe `.bg-usd`
   (slide USD da prévia) foi removida e `GET /api/accounts` passou a
   devolver só contas BRL. Investimentos (`computeWealth` e Home) somam
   só contas INVESTMENT em BRL — um saldo em dólar somado como real
   seria número inventado. A coluna `currencyCode` continua existindo no
   banco (campo da Pluggy); contas USD seguem sincronizadas, mas nunca
   aparecem em nenhum total, lista ou tela. "Saldo em contas" continua
   somando só contas BRL.
5. **NÃO apagar** o artefato de prévia `dashboard-financeiro-segunda-view` (referência da entrega).
6. **Patrimônio sem dobrar** — FEITO em 2026-12-10 (commit
   2e5e79a993e6879bf43edab8f39926662183d787, deploy
   dpl_6CPTSPxY8H9CHqpijpfBjcoYzxrr READY). Contas INVESTMENT do Pluggy
   entram SOMENTE em investimentos, nunca no "Saldo em contas": o
   `computeWealth` (`src/lib/v2/analysis.ts`) somava uma conta INVESTMENT
   em BRL duas vezes — em `balanceBRL` (todas as contas BRL) e em
   `investments`. Corrigido em 3 pontos + 1 de passagem: `computeWealth`
   (`balanceBRL` agora exclui `type === 'INVESTMENT'`), a Home
   (`HomeV2.tsx`: `accountsBRL`/`balanceBRL`, o que corrige também o
   Patrimônio total da Home e o "Saldo previsto" = saldo em contas −
   total a pagar) e o Patrimônio (`WealthV2.tsx`, via `computeWealth`);
   de passagem, o "Saldo real de hoje" do Fluxo de Caixa (`CashFlowV2.tsx`)
   passou a usar a mesma regra. Total continua: saldo em contas (BRL,
   sem investimento) + investimentos (BRL) + bens físicos; USD fora de
   tudo (item 4, intacto). Verificado com o `computeWealth` real:
   corrente BRL 10.000 + investimento BRL 20.000 + investimento USD
   7.000 + bem físico 420.000 → `balanceBRL` 10.000, `investments`
   20.000, `physicalTotal` 420.000, total 450.000 (antes: 470.000,
   dobrado). Typecheck 0 erros, build OK, ao vivo: GET / 307→/login,
   /api/dashboard 401, /login 200.
7. **Fundos sólidos vs vidro** — EM ESPERA, não mexer.
8. **Adicionar (Home)** — FEITO em 2026-12-10 (commit
   1b632ae76725947faf55535883f66d4f784254bb, deploy
   dpl_AkXdMowoRXNvL5MxGbwQW3MeASCm READY). Sheet "Nova movimentação" totalmente
   funcional (`src/components/v2/AddTransactionSheet.tsx`, ligada no botão
   Adicionar da Home em `src/components/v2/HomeV2.tsx`, que perdeu o toast
   "Adicionar chega na Fase 2"): segmento Despesa/Receita, descrição,
   valor, data, categoria e cartão/conta — visual copiado da prévia
   (`#sheet-add`: sheet inferior translúcida com handle, `.seg`, `.field`,
   `.frow`, Cancelar + Adicionar). Salva via `POST /api/transactions`
   (rota já existia desde a Fase 0; nenhuma rota nova): cartão vira
   `cardId` + `channel: 'cartao'`; conta BRL vira `channel: 'debito'` +
   `accountLabel`; contas em USD nunca aparecem nas opções (item 4). Ao
   salvar, recarrega os dados da tela (`onRefresh`) e fecha a sheet; se a
   data cai em outro mês, troca o mês para o lançamento aparecer na hora.
   Validação na própria sheet com mensagem amigável em português dentro
   dela (nada de toast técnico): descrição vazia, valor zero/negativo,
   data inválida, categoria vazia; erro de servidor passa por
   `friendlySaveError` — só as mensagens de validação conhecidas do
   provedor passam, qualquer outro texto (rede, banco, infra) vira
   "Não consegui salvar a movimentação. Verifique sua conexão e tente de
   novo." (um bug de casamento por substring — "data" dentro de
   "database" — foi achado e corrigido no teste). Verificado localmente:
   typecheck 0 erros, build OK, servidor de produção local em modo mock
   (POST despesa 201 + POST receita 201, lista 11 → 13 com as duas
   visíveis; POSTs inválidos 400 com mensagens amigáveis; jsdom 26/26:
   campos, POST com o body certo, refresh + fechar + toast, erros
   inline, troca de mês, falha de rede genérica amigável). Falta verificar
   no celular do usuário: visual da sheet e o fluxo completo com os dados
   reais dele (o banco continua inacessível pelo pooler `.co`, então hoje
   veria os estados vazios honestos).
9. **"Comprometido 6 meses"** — FEITO em 2026-12-10 (commit
   679af947247352e11b024d4b8680b15dda515cc5, deploy
   dpl_YCfYVazKn7q4bAAuT7ELBRLbTtVy READY). "Comprometido · próximos 6
   meses" de Parcelas passou a usar o committed TOTAL da projeção
   (`projection[].committed` somado nos 6 meses a partir do mês de
   referência, via `futureProjection` — a mesma fonte e a mesma definição
   do Fluxo de Caixa, que mostra os mesmos `committed` como "Sai" mês a
   mês); o gráfico empilhado parcelas+fixas virou gráfico de uma série
   com o `committed` por mês; textos em pt-BR atualizados; no Fluxo de
   Caixa só o comentário de cabeçalho mudou. Verificado com dados (modo
   mock, mês 2026-12, projeção de 66 meses): dez/26 R$ 6.791,41 + jan/27
   R$ 6.966,89 + fev/27 R$ 6.977,58 + mar/27 R$ 6.641,69 + abr/27 R$
   6.965,22 + mai/27 R$ 5.769,13 = R$ 40.111,92 — exatamente igual à soma
   dos "Sai" do Fluxo de Caixa nos mesmos 6 meses (diferença R$ 0,00).
   Ressalva: o banco continua inalcançável a partir desta VM (o pooler
   `.com` não aceita conexão direta daqui), então a verificação com dados
   usou o provedor mock; com dados reais a igualdade vale por construção
   (mesma fonte, mesma função, mesmo recorte) — a prova com os dados dele
   aguarda o login no celular. Typecheck 0 erros, build OK, ao vivo: GET
   / 307→/login, /api/dashboard 401, /login 200.
10. **Banco (.com)** — FEITO em 2026-12-10 (redeploy dpl_B9cY7SRBVeTKdxMnHk7G6FD2Hjhn READY, promovido a produção via assign_alias dos dois domínios). Host do pooler trocado de `.co` para `.com` (`aws-0-sa-east-1.pooler.supabase.com:5432`) na variável `DATABASE_URL` do Vercel (todos os targets) + `.env.local`; redeploy do commit 5a9c2cab; verificação ao vivo 307/401/200; sem erros de runtime na última hora; host `.com` resolve e aceita TCP 5432. Ressalva: nenhuma rota pré-login toca o banco (o login é só comparação de hash), então a prova definitiva de ponta a ponta aguarda o login dele no celular. Nada pago foi comprado.
11. **Pluggy** — PARCIALMENTE FEITO em 2026-12-10 (commit
   dbfe161881a142ba8826aaff0e1f59e7b1267fbe, deploy
   dpl_Ge3L5NVCpzitUfRYoYw5xfhqeGJt READY; só doc — nada no app precisou
   mudar). **O registro do webhook NÃO foi concluído: depende do usuário
   no painel da Pluggy** (ver abaixo).
   Endpoint e connect-token verificados ao vivo; fluxo no celular preparado.
   - **Endpoint verificado ao vivo** (`POST /api/pluggy/webhook`,
     produção): sem assinatura → `401 {"error":"Assinatura do webhook
     inválida."}` (log: "assinatura inválida — rejeitado."); com assinatura
     HMAC-SHA256 válida (`t=<unix>,v1=<hmac hex>` de `"<t>.<corpo>"`,
     segredo `PLUGGY_WEBHOOK_SECRET` do `.env.local`) → `200
     {"received":true}` para evento desconhecido (`test/ping`, ignorado
     com log) e para `item/updated` com itemId falso
     (`item-teste-inexistente-11`, log "evento recebido", sem gravar nada
     — `updateItemStatus` retorna cedo quando o item não existe e o
     `item/updated` nunca chama `savePluggyItem`; nenhum dado de teste
     foi persistido). `GET /api/pluggy/webhook` → 405. Rota continua
     fail-closed em produção sem segredo.
   - **Connect-token verificado no que é testável sem login:** `POST
     /api/pluggy/connect-token` sem sessão → `401 {"error":"Não
     autenticado."}` (o `middleware.ts` protege a rota; só
     `/api/pluggy/webhook` e `/api/auth` ficam fora dele). O caminho de
     código confere: rota → `createConnectToken` (`src/lib/pluggy/
     client.ts`) → SDK `createConnectToken(undefined, { clientUserId })`
     → API da Pluggy com as credenciais do servidor; o frontend só
     recebe o `accessToken` (30 min). A chamada autenticada (que geraria
     um token real) NÃO foi testada — exige a senha do app, que só o
     usuário tem no celular.
   - **Registro do webhook — BLOQUEADO, fica para o usuário:** o
     mecanismo existe na API (`POST /webhooks`, `createWebhook` no
     `pluggy-sdk@0.98`), mas (a) a gestão de webhooks por API é opt-in e
     vem DESABILITADA por padrão — sem ela a Pluggy responde `403
     WEBHOOKS_API_FEATURE_NOT_ENABLED` (docs Pluggy + tipos do SDK); e
     (b) as credenciais `PLUGGY_CLIENT_ID`/`PLUGGY_CLIENT_SECRET` não
     puderam ser obtidas: estão só no Vercel e o conector Vercel
     (`get_project_env`) devolveu só metadados (`decrypted: false`, sem
     valor) nas duas tentativas; não há cópia local (`.env.local` não as
     tem; o build local mantém `process.env.*` como referência, sem
     embutir o valor). O caminho suportado é o painel da Pluggy com o
     login dele (não há login da Pluggy salvo para o agente).
   - **O que o usuário precisa fazer (painel da Pluggy):** entrar em
     https://dashboard.pluggy.ai → Applications → escolher a aplicação
     do Settle → Configure → Webhooks → criar UM webhook com evento
     `all` e URL
     `https://dashboard-settle-meyksons-projects.vercel.app/api/pluggy/webhook`
     (o `all` cobre todos os eventos que a rota trata: `item/created`,
     `item/updated`, `item/error`, `item/deleted`,
     `item/login_succeeded`, `item/waiting_user_input`,
     `item/waiting_user_action`, `transactions/created|updated|deleted`,
     `connector/status_updated`). Confirmar que o segredo de assinatura
     (`whsec_…`) gerado lá é o mesmo que já está em
     `PLUGGY_WEBHOOK_SECRET` no Vercel — se gerar um novo, atualizar a
     variável no Vercel (Production + Preview + Development) e avisar
     para o redeploy; o segredo antigo pode ficar em
     `PLUGGY_WEBHOOK_SECRET_OLD` durante a rotação (a rota já aceita os
     dois). Depois de registrar, a primeira conexão real no app vai
     disparar `item/created` e o sync automático — dá para confirmar nos
     logs do Vercel (`[pluggy-webhook] evento recebido: item/created`).
   - **Fluxo no celular (quando ele for conectar o banco):** abrir o
     app → Cartões → botão de texto no canto superior direito → "Add
     via OpenFinance" → o widget Pluggy Connect abre (o app pede o
     connect-token ao servidor; nada de credencial aparece na tela) →
     escolher o banco → login bancário / autorização Open Finance →
     ao concluir, o app salva a conexão e sincroniza contas, faturas e
     parcelas sozinho; se a sincronização falhar, a conexão fica salva e
     há o botão "Sincronizar novamente". Sem o webhook registrado, a
     conexão e o sync inicial funcionam do mesmo jeito (vêm do
     `onSuccess` do widget); o que falta sem ele é só a atualização
     automática depois (novas transações, erro de login no banco, item
     apagado) — nesses casos o sync manual por cartão continua
     funcionando.
   - Ao vivo (sem login, após esta atualização de doc): GET / 307→/login,
     /api/dashboard 401, /login 200. Sem alteração de código: typecheck e
     build não rodaram (nada para compilar).
12. **Teste no celular** — só depois do onboarding corrigido; não pedir teste intermediário.
13. **Arquivos v1 no GitHub** — FEITO em 2026-12-10 (12 commits de deleção, um por arquivo, via `delete_file` do conector GitHub — o snapshot não apaga arquivos; deploy dpl_96urdq8XYiYSvFAVanizifCdHe8R READY, da head 037d6586572a). Antes de apagar, verificado: os 12 arquivos existiam na main (SHAs de blob: Dashboard b2e0ef4d, TransactionsPage 8bbff84d, CardsPage d8060504, FixedBillsPage 21a8c416, ProjectionChart 56d10fd9, MoneyTimeline fc80bacd, MonthSelector 975b46a9, BottomNav 9ec0f3f0, ThemeToggle 810e4507, RevenueChart 02819730, PluggyPanel be81b8f6, PluggyConnections 01dbd0ae); zero importações deles em `src/` (o `DashboardData` de `src/lib/types.ts` é só o tipo de dados da API, não o componente); as menções no README/docs são só texto histórico do plano (a Fase 8 já tinha atualizado o README e o diagrama). Arquivos apagados: `src/components/Dashboard.tsx` (3a0f5792), `TransactionsPage.tsx` (7b7c8cde), `CardsPage.tsx` (01e876c5), `FixedBillsPage.tsx` (91c7dbeb), `ProjectionChart.tsx` (432a19f3), `MoneyTimeline.tsx` (d7a79dd7), `MonthSelector.tsx` (594d5f62), `BottomNav.tsx` (7606c1d2), `ThemeToggle.tsx` (6ddb2069), `RevenueChart.tsx` (16c1e4e1), `PluggyPanel.tsx` (b4af502f), `PluggyConnections.tsx` (037d6586). Depois da deleção, verificado no GitHub que os 12 sumiram da main. Typecheck 0 erros, build OK no código local (sem mudança local — o local já estava limpo desde a Fase 8). Ao vivo (sem login): GET / 307→/login, /api/dashboard 401, /login 200. O CSS antigo já tinha sido podado no `globals.css` no push da Fase 8 (snapshot); nada mais restava para apagar. O artefato de prévia `dashboard-financeiro-segunda-view` não foi tocado (item 5).
14. **Mensagens de erro amigáveis em todo o app** (pedido 2026-12-10 12:28, após o item 13 ou junto com a revisão final) — FEITO em 2026-12-10 (commit 09aa3e686381226e0bc71ee4d629ed8e53d2dd5f, deploy dpl_22hADCj9MHWrKo8VmJnjGPdFCy7o READY). Nenhuma rota devolve mensagem interna; mensagem genérica amigável + detalhe técnico só no log do servidor; cliente nunca interpola texto técnico na interface; auditadas todas as mensagens visíveis (banners, toasts, erros de formulário, sheets, estados vazios) e reescritas em português claro, sem jargão. Verificado ao menos um caminho de erro ao vivo (abaixo).
   - **Servidor (a):** novo helper compartilhado `src/lib/friendly-error.ts` — `friendlyErrorMessage(err, fallback)` só deixa passar mensagens de validação já amigáveis do provedor (ex.: "Dê um nome para a conta.", "O valor precisa ser maior que zero.", "Cartão não encontrado."); qualquer outro texto (Prisma, rede, Pluggy, infra) vira o genérico da rota, e o erro cru vai só para `console.error` (`logApiError`). Aplicado em TODAS as 22 rotas de `src/app/api/` (confirmado por grep: 19 com `err.message` cru + `GET /api/pluggy/items`, que nem tinha try/catch e ganhou um + `POST /api/auth/login`, que vazava a dica de configuração), mantendo todos os status HTTP (incluindo o 501 do dashboard e os 404 por "não encontrad…", que continuam sendo detectados na mensagem sanitizada). Também sanitizado o erro por item de `syncAllItems` (`src/lib/pluggy/sync.ts`), que ia no `results` da resposta.
   - **Cliente (b):** `src/lib/v2/api.ts` — `apiFetch` não confia cegamente no servidor: só mensagens amigáveis passam (o antigo fallback `Erro ${status} em ${input}` sumiu); falha de rede vira "Não foi possível falar com o servidor. Verifique sua conexão e tente de novo." (nunca o `TypeError` cru). Novo `friendlyError(err, fallback)` usado em todos os `catch` das telas (V2Shell, CardsV2, MovesV2, CategoriesV2, WealthV2, FixedBillSheet). O banner de banco inacessível não interpola mais o erro: diz "O banco de dados não respondeu agora. Os números abaixo estão em zero até a conexão voltar — nada foi inventado." e ganhou botão "Tentar de novo" (Home, Movimentações e Análise — as três já recebiam `onRefresh`). O login sanitiza `data.error` com a mesma lista.
   - **Telas/sheets (c):** `CardsV2` — "Não foi possível carregar os cartões: {loadError}" virou "Não foi possível carregar os cartões." (o botão "Tentar de novo" já existia); sync/ciclo/add manual passam por `friendlyError`. `FixedBillSheet` — `{error}` cru virou `friendlyError` (validação amigável passa, o resto vira "Falha ao salvar conta." / "Falha ao excluir conta."). `PluggyConnectLauncher` — 4 vazamentos fechados: o erro do connect-token (que caía no "Pluggy não configurada. Defina PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET."), a interpolação do erro de sync ("...falhou: ${data.error}"), a do save ("...salvá-la aqui: ${saved.error}") e as mensagens do widget (`Não foi possível conectar: ${error.message}` / `...carregar o widget da Pluggy: ${error.message}`) — todas viraram texto fixo amigável. `AddTransactionSheet` já tinha `friendlySaveError` (item 8) e não mudou; `AtmMap`, `ProfileV2`, `OnboardingV2` e o login já estavam amigáveis e não mudaram.
   - **Mensagens de API reescritas (antes → depois):** "Parâmetro month inválido. Use YYYY-MM." → "Mês inválido." (dashboard, transactions, fixed-bills); "Nada para alterar (closeDay e/ou dueDay)." → "Nada para alterar."; "Informe isRecurring e/ou isFixed (true ou false)." → "Escolha o que marcar: recorrente e/ou fixa."; "action precisa ser 'confirm' ou 'dismiss'." → "Ação inválida."; "kind precisa ser 'fixed' ou 'recurring'." → "Tipo inválido."; "Informe o id da movimentação/sugestão/meta/bem." → "Movimentação/Sugestão/Meta/Bem não identificada(o)."; "Parâmetro itemId é obrigatório." → "Conexão não identificada." (pluggy/accounts, pluggy/items); "Falha ao criar connect token." → "Não foi possível abrir a conexão com o banco. Tente de novo."; "Login não configurado: defina APP_PASSWORD_HASH no ambiente." → "Login indisponível no momento. Tente de novo mais tarde." (só log). Os genéricos de cada rota ("Erro ao listar cartões." etc.) e as validações amigáveis do provedor não mudaram — só deixaram de vazar o texto cru quando a falha é interna.
   - **Verificação:** typecheck 0 erros, build OK. Servidor de produção local (mesmo build do deploy): mês inválido → 400 "Mês inválido."; POST transação inválida → 400 "Dê uma descrição para o lançamento."; POST cartão inválido → 400 "Dê um nome para o cartão (ex.: Nubank)."; PATCH cartão inexistente → 404 "Cartão não encontrado."; PATCH dia inválido → 400 "O dia de fechamento precisa ser de 1 a 31."; fluxos válidos seguem 200/201. O bug original reproduzido e fechado: com o banco inalcançável, `GET /api/cards` devolvia o `Invalid prisma.user.upsert()...` cru — agora devolve 500 `{"error":"Erro ao listar cartões."}` e o texto do Prisma (com stack) aparece SÓ no log do servidor. Grep final em `src/` por `prisma`, `upsert`, `500`, `fetch`, `stack`, `Error:`, `ECONN`, `timeout`: zero ocorrências em strings visíveis ao usuário (os acertos são identificadores de código — `fetch*`, `setTimeout`, `loadError` — e um comentário; logs de servidor podem conter). Ao vivo (sem login): GET / 307→/login, /api/dashboard 401 `{"error":"Não autenticado."}`, /login 200, /api/cards 401. Ressalva: o teste ao vivo de login com senha errada (401 "Senha incorreta.") não foi concluído — o POST à produção pediu aprovação e ela expirou sem resposta; não foi repetido. Os logs de runtime do deploy novo estão vazios até agora (nenhuma requisição autenticada desde o deploy); o detalhe técnico no log foi comprovado no servidor local com o mesmo build. Falta verificar no celular do usuário: o banner com "Tentar de novo" e os toasts com os dados reais dele.

## 8.1 Rodada de correção pós-teste no celular (2026-12-10)

Teste do usuário no iPhone em 2026-12-10 ~16:55 encontrou problemas reais no app publicado. Tarefas em ordem, uma por vez, cada uma com typecheck + build + push + deploy Vercel READY + verificação ao vivo; sem teste intermediário do usuário. O teste dele no celular continua sendo a validação final, não desta rodada.

1. **Diagnóstico do banco + vazamento de erro** — FEITO em 2026-12-10. A produção servia um deploy ANTIGO (dpl_8AVx, anterior ao item 14) por causa de um alias manual pinado — o alias foi movido para o deploy mais recente (dpl_Byxh) e verificado; o vazamento "invalid prisma user" estava no código antigo e está fechado no código atual. Segundo problema real: P2037 "too many connections for role dashboard_app" no Session pooler, que derrubou o 1º salvamento de perfil. Pendente: confirmar o host efetivo do DATABASE_URL no deploy atual + o P2037 (candidato: Transaction pooler 6543 com `?pgbouncer=true`, gratuito — a VM não consegue testar Postgres direto, o teste válido é pelos logs do Vercel após tráfego autenticado). **Resolvido na Tarefa 2 (item 2 abaixo):** `DATABASE_URL` trocada para o Transaction pooler 6543 + `?pgbouncer=true` (Vercel + `.env.local`) e validada pelos logs de runtime do deploy novo — o Prisma chega ao banco; os erros antigos de conexão eram do deploy antigo.
2. **Novo onboarding + senha por usuário** — FEITO em 2026-12-10 (Tarefa 2; commit e deploy a registrar após o push — ver abaixo). Campos APENAS Nome, Sobrenome, E-mail + foto opcional (galeria/câmera, compressão reutilizada); sem nome de usuário/empresa (removidos do schema, da migração, do onboarding, do perfil e do login). "Salvar e entrar" leva à etapa de senha com checklist ao vivo (mín. 8 caracteres, 1 maiúscula, 1 minúscula, 1 número, 1 especial); sem atalho que pule a senha. Login por nome completo OU e-mail (case-insensitive) + senha bcryptjs (10 rounds) em `users.passwordHash`; sessão passa a carregar o `uid` (token antigo sem `uid` continua válido até expirar e resolve para `'default'`); passphrase compartilhada (APP_PASSWORD_HASH) não é mais aceita — nenhum `process.env.APP_PASSWORD*` em `src/` (só comentários). Decisão: o onboarding do primeiro usuário ATUALIZA a linha `id='default'` (preserva todos os dados financeiros, todos com `userId='default'`); dados financeiros continuam os da casa (não multi-tenant). **Migração pendente de aplicação no painel do Supabase** (projeto DB_SETTLE, SQL editor): `supabase/migrations/20261210_auth_per_user.sql` (ADD firstName/lastName/passwordHash; DROP displayName/username/company; e-mail já existia com índice único). O código trata com erro amigável o caso de as colunas ainda não existirem (setup-status devolve `unavailable:true` e o login devolve 500 amigável). **Pooler trocado** no mesmo deploy: `DATABASE_URL` passou de `:5432` para o Transaction pooler `:6543 + ?pgbouncer=true` no Vercel (todos os targets) e no `.env.local` — a prova real do pooler é pelos logs de runtime após o deploy; se houver erros NOVOS de conexão, reverter para `:5432` sem pgbouncer. **Janela de exposição:** o primeiro acesso (`POST /api/auth/setup`) é público enquanto NENHUM usuário tem senha — depois da primeira senha, devolve 409 e só o login vale; o usuário deve fazer o primeiro acesso logo após o deploy. **Pendência explícita:** não há fluxo para a esposa/cunhado criarem suas senhas — o setup só cria a senha do usuário `'default'`; decidir depois como eles entram.
   - **Arquivos:** `prisma/schema.prisma`, `supabase/schema.sql`, `supabase/migrations/20261210_auth_per_user.sql` (novo), `src/lib/auth/password-rules.ts` (novo, client-safe), `src/lib/auth/password.ts` (server-only, bcryptjs), `src/components/v2/PasswordChecklist.tsx` (novo), `src/app/api/auth/setup-status/route.ts`, `src/app/api/auth/setup/route.ts`, `src/app/api/auth/set-password/route.ts` (novas), `src/app/api/auth/login/route.ts` (reescrito: `{identifier, password}`, 401 genérico), `src/app/login/page.tsx` (reescrito: modo login + modo primeiro acesso em 2 passos), `src/components/v2/OnboardingV2.tsx` (reescrito: perfil + senha), `src/lib/profile.ts`, `src/lib/types.ts`, `src/lib/db/repository.ts`, `src/lib/db/memory.ts`, `src/lib/db/prisma.ts`, `src/lib/data/provider.ts`, `src/lib/auth/session.ts` (`createSessionToken(userId)`, `getSessionUserId`), `src/app/api/profile/route.ts`, `src/components/v2/ProfileV2.tsx`, `src/components/v2/V2Shell.tsx` (gating: onboarding quando perfil incompleto OU sem senha), `src/lib/v2/api.ts`, `src/lib/friendly-error.ts`, `src/middleware.ts` (comentário), `.env.example` (bloco APP_PASSWORD removido), `docs/data-model.md` (tabela `users` atualizada), `package.json`/`package-lock.json` (`bcryptjs@^3.0.3`).
   - **Verificação local:** typecheck 0 erros; build OK (rotas `/api/auth/setup`, `/api/auth/set-password`, `/api/auth/setup-status` presentes). Harness `/tmp/test-auth.cjs`: mock 27/27 PASS (setup, validações 400 com a regra exata, segundo setup 409, login por nome/e-mail case-insensitive, senha errada 401 genérico, perfil sem `username`/`company`/`displayName`, sem vazamento técnico em nenhuma resposta); ponte do token antigo 7/7 PASS (set-password 409 após definir, login por nome + senha nova); modo db 10/10 PASS com o banco inalcançável da VM (setup-status `unavailable:true`, login/setup 500 amigável — não prova o pooler no Vercel). Viewport móvel (Chromium 390×844, CDP + interceptação Fetch — navegação direta a 127.0.0.1 é bloqueada pelo Local Network Access do build): **20/20 PASS** — fluxo A (primeiro acesso → senha → Home, onboarding não reaparece), fluxo B (logout → erro genérico com senha errada → login por nome completo → Home), fluxo C (token antigo → onboarding do shell → senha → Home; login por e-mail → Home); screenshots em `/tmp/task2-shots/` (a2: checklist de senha; c1: onboarding; a3: Home após setup). Grep final em `src/`: zero strings visíveis com `prisma`/`upsert`/`stack`/`ECONN`/`APP_PASSWORD_HASH` (só identificadores de código e comentários).
   - **Deploy:** commit `f181fb145265a7da3d84d34e56d217f8c5f2dddd` (push por snapshot, 30 arquivos), deploy `dpl_AtQQYTkxd8f2A72AgoMxELD613ZV` READY (produção, commit f181fb14). **Alias verificado e movido** (obrigatório: o alias é manual e não acompanha o push — a produção ainda servia o deploy antigo `dpl_Byxh`, buildId `uLxifykjn3RCBlWJ1-TFb`; `assign_alias` moveu `dashboard-settle-meyksons-projects.vercel.app` para `dpl_AtQQ`, e a verificação por md5/buildId confirmou: produção e deploy novo servem o mesmo build `KJHxbUGftnNM6sDFXleRN`). Smoke ao vivo: GET / → 307 para /login; /login → 200; /api/dashboard sem auth → 401 `{"error":"Não autenticado."}`. **Pooler 6543 VALIDADO — sem revert:** `GET /api/auth/setup-status` ao vivo devolve `{"needsSetup":false,"unavailable":true}` e o log de runtime do deploy novo mostra o erro `P2022: The column users.passwordHash does not exist in the current database` — ou seja, o Prisma CHEGOU ao banco pelo Transaction pooler 6543 + pgbouncer e a query rodou; a falha é só a coluna que ainda não existe. Nenhum erro NOVO de conexão nos logs do deploy novo (zero ocorrências de P2037 / "Can't reach" / ECONN nas últimas 100 linhas; os grupos de erro antigos — "Can't reach ...:5432" e "too many connections for role dashboard_app" — são todos do deploy antigo `dpl_8AVx`, último às 19:50:52Z). O detalhe técnico ficou só no log do servidor; a resposta ao usuário não vazou nada. **Bloqueio atual (fora da VM): a migração `20261210_auth_per_user.sql` ainda NÃO foi aplicada no banco ao vivo** — enquanto ela não for aplicada no SQL editor do Supabase (projeto DB_SETTLE), o primeiro acesso/login devolve erro amigável e ninguém entra; aplicar a migração é o próximo passo antes de qualquer teste no celular.
3. **Adicionar** — FEITO em 2026-12-10 (Tarefa 3). **Divergência exata:** não era o botão nem o CSS da sheet — o botão "Adicionar" existia no DOM e o `getBoundingClientRect` o colocava dentro do viewport (y 765–822 em 390×844, sheet de 556px cabendo nos 86% de altura). O problema era **empilhamento**: a `AddTransactionSheet` era renderizada dentro da `HomeV2`, ou seja, dentro do `.screen` (`src/components/v2/tokens.css`: `position:absolute; z-index:5`, que vira o teto de empilhamento de tudo dentro dele). O scrim (z-40) e a sheet (z-41) ficavam pintados **abaixo** da tabbar (z-26, filha direta do `.v2.device`) e da topbar (z-24). Os botões Cancelar/Adicionar do rodapé caem exatamente na faixa da tabbar — a pílula os cobria e roubava o toque. Prova: `document.elementFromPoint` no centro do "Adicionar" devolvia o botão "Análise" da tabbar (e no "Cancelar", o "Home"); o screenshot mostrava a tabbar brilhante e sem o véu do scrim por cima da sheet. Por isso o jsdom 26/26 do item 8 não pegou: jsdom não enxerga pintura nem oclusão. Na prévia a `#sheet-add` é filha direta do `.device` (z-41 > tabbar z-26) — e o sheet Mais do porto já seguia esse modelo. **Correção (modelo da prévia, sem mudar o salvamento):** a sheet saiu da `HomeV2` e passou a ser renderizada no `V2Shell` como filha direta do `.v2.device`, ao lado do sheet Mais; o estado `addOpen` subiu para o shell (a Home só chama `onOpenAdd`), trocar de mês continua fechando a sheet, e o salvamento (POST /api/transactions, refresh, troca de mês, toast) não mudou. Comentários no código marcam o posicionamento como obrigatório para não haver regressão.
   - **Arquivos:** `src/components/v2/V2Shell.tsx` (import + estado `addOpen` + render da sheet no nível do device), `src/components/v2/HomeV2.tsx` (sai o estado e o render da sheet; entra a prop `onOpenAdd`), `src/components/v2/AddTransactionSheet.tsx` (só o comentário de posicionamento obrigatório — nenhum comportamento alterado).
   - **Verificação local:** typecheck 0 erros; build OK. Viewport móvel (Chromium 390×844, CDP + interceptação Fetch, harness `/tmp/task3-verify.cjs`): **16/16 PASS** — sheet cabe sem rolagem interna, todos os campos visíveis sem rolar, `elementFromPoint` no Adicionar e no Cancelar devolve os próprios botões, sheet cobre a tabbar como na prévia, despesa salva (toast "Despesa adicionada", sheet fecha, lançamento aparece na lista de Movimentações), receita salva (categoria sugere "Receita", toast "Receita adicionada", aparece na lista), Cancelar fecha sem salvar; API direta em mock: POST despesa 201 e POST receita 201, e o GET do mês passa de 11 para 12 lançamentos com o novo incluído (harness `/tmp/task3-api-check.cjs`). Screenshots em `/tmp/task3-shots/` (v1: sheet aberta com Cancelar + Adicionar visíveis por cima da tabbar).
   - **Deploy:** commit `cfcab34c226953ef6d9abac3c9fedf36f136697a` (push por snapshot, 3 arquivos), deploy `dpl_8L5aDMsfEcp2TkKEykNDTQMxLMwr` READY (produção, commit cfcab34c). **Alias verificado e movido** (obrigatório: o alias é manual e não acompanha o push — a produção ainda servia o deploy `dpl_CkZf`, md5 `4426cbfc…`; `assign_alias` moveu `dashboard-settle-meyksons-projects.vercel.app` para `dpl_8L5a`, e a verificação por md5/buildId confirmou: produção e deploy novo servem o mesmo build `u0w19y2nnlbzsprBXIKDk`, md5 `1dfe1c8c…`). Smoke ao vivo: GET / → 307 para /login; /login → 200; /api/dashboard sem auth → 401 `{"error":"Não autenticado."}`.
   - **Observação para a auditoria (item 6):** o mesmo padrão de oclusão pode afetar as outras sheets renderizadas dentro de um `.screen` (ex.: o sheet de edição de `MovesV2.tsx` e os filtros de `ParcelsV2.tsx`, que vivem dentro das telas) — a Tarefa 3 só moveu a do Adicionar, por escopo; a auditoria deve testar cada sheet com `elementFromPoint` + screenshot, não só com jsdom/DOM.
4. **Bolinha vermelha na foto de perfil da Home** — FEITO em 2026-12-10 (Tarefa 4). **Onde estava:** `src/components/v2/V2Shell.tsx:451` — `<span className="dot" />` dentro do botão do avatar da topbar (o avatar é do shell, compartilhado por todas as abas); CSS em `src/components/v2/home.css:56` (`.v2 .avatar .dot`: 11px, `#ff453a`, `top:-1px; right:-1px`). Elemento puramente decorativo: estático, sem nenhum estado de notificação por trás (nada o liga/desliga). **Não era divergência do porto:** a prévia TEM a bolinha (topbars nas linhas 1066/1187/1228/1259, e o JS a recoloca via `dataset.hadDot`) — o usuário pediu a remoção mesmo assim.
   - **Correção:** removido SÓ esse `<span>` da topbar, com comentário no código ("Sem bolinha vermelha (.dot)... Não repor"). O CSS `.v2 .avatar .dot` ficou — continua em uso nos avatares grandes de Perfil (`ProfileV2.tsx:279`) e Onboarding (`OnboardingV2.tsx:208`), que NÃO foram tocados (fora do escopo: a queixa era só a da Home; fica para o usuário/auditoria decidir se a bolinha some de lá também). Nenhum outro indicador vermelho foi tocado.
   - **Verificação local:** typecheck 0 erros; build OK. Viewport móvel (Chromium 390×844, CDP + interceptação Fetch — a navegação direta a localhost é bloqueada pelo Local Network Access do build; harness `/tmp/task4/shot.cjs`, sessão local assinada para o modo mock): ANTES — bolinha presente (rect 52,15, 11×11, `rgb(255,69,58)`, visível); DEPOIS — `dotPresent:false`, avatar intacto (20,14, 44×44), resto da Home intacto; screenshots em `/tmp/task4/before-home-*.png` e `/tmp/task4/after-home-*.png`. (O servidor local mostra o banner de banco inalcançável + zeros — auth/perfil batem no Prisma e o banco não responde da VM; esperado e alheio a este item.)
   - **Deploy:** commit `6beb76305f0a273e5230e27cbc5e54b0b1bb674a` (push por snapshot, 1 arquivo), deploy `dpl_irQaQ9WehQNseU2vfKyihRTPLg95` READY (produção, commit 6beb7630). **Alias verificado e movido** (obrigatório: o alias é manual e não acompanha o push — a produção ainda servia o deploy `dpl_8L5a`, md5 `1dfe1c8c…`; `assign_alias` moveu `dashboard-settle-meyksons-projects.vercel.app` para `dpl_irQa`, e a verificação por md5 confirmou: os três domínios — deploy novo, `dashboard-settle.vercel.app` e o alias — servem o mesmo build, md5 `e64f5d20…`). Smoke ao vivo: GET / → 307 para /login; /login → 200; /api/dashboard sem auth → 401 `{"error":"Não autenticado."}`.
   - **Observação para a auditoria (item 6):** o ícone de lupa da barra "Pesquisar" renderiza gigante no porto — na prévia o SVG tem `width="19" height="19"`, mas o `IconSearch` do porto não tem tamanho e não existe regra `.search-pill svg` no CSS. Não corrigido aqui (fora do escopo); a auditoria deve tratar.
   - **Pendente:** confirmação visual final no celular do usuário, após a migração de auth ser aplicada (sem ela ninguém entra no app publicado).
5. **Rolagem** — FEITO em 2026-12-10 (Tarefa 5). **Causa exata:** não era o `.screen`/`.scroll` (a Fase 8 já tinha corrigido isso) e nem o pull-to-refresh (os listeners vivem só na `#home-scroll`). Era o cromo fixo sem `touch-action`: `.v2 .topbar` (`src/components/v2/tokens.css`, `position:absolute; z-index:24`) e `.v2 .tabbar` (pílula, `z-index:26`) não declaravam `touch-action` — ficava `auto` — e nenhum deles está dentro de um scroller: são filhos diretos do `.v2.device`, fora do `.screen`. Um arraste a partir deles caía no scroller raiz (o documento) e o iOS Safari movia a página inteira com rubber-band, levando topbar e tabbar junto — exatamente o relato do usuário (pílula e barra de busca). Agravante: `overscroll-behavior` só existia no `.scroll` (`contain`); no documento era `auto`, então nada bloqueava o encadeamento. Prova: `getComputedStyle` no app rodando mostrava `topbarTA: auto`, `tabbarTA: auto`, `htmlOB/bodyOB: auto`, com `documentElement.scrollHeight (844) == innerHeight (844)` — documento sem nenhuma faixa de rolagem, ou seja, o movimento que o usuário viu só pode ser o rubber-band do Safari, não rolagem de conteúdo. O Chromium headless confirma o limite do teste local: arrastar da pílula/busca não move nada nele nem antes da correção (não há rubber-band de documento sem faixa de rolagem no headless) — por isso a evidência local é o estilo computado + a bateria de toque, e o Safari real no iPhone continua sendo a prova final. A prévia tem a mesma lacuna (nenhum `touch-action` na topbar/tabbar dela) — a correção é um desvio deliberado do oráculo, justificado pelo relato no iPhone.
   - **Correção (só CSS, 2 camadas, sem mudar nenhum comportamento de toque):** (1) `.v2 .topbar` e `.v2 .tabbar` ganham `touch-action: none` (`src/components/v2/tokens.css`) — o gesto do navegador nunca começa a partir do cromo fixo; o tap continua funcionando (troca de aba, abrir Perfil/Busca/Análise/Cartões). Vale também para as topbars dos overlays (Cartões, Perfil, Busca usam a mesma classe `.topbar`). Comentários no código marcam como obrigatório, para não haver regressão. (2) `html` e `body` ganham `overscroll-behavior: none` (`src/app/globals.css`) — o documento nunca encadeia rolagem nem rubber-band, o que cobre também qualquer outro cromo fixo (ex.: botões do deck). Detalhe de build: o minificador funde as duas declarações e o CSS publicado traz só `html{overscroll-behavior:none}` — o comportamento é o mesmo (o viewport usa o valor do elemento raiz), a declaração do `body` fica como redundância explícita na fonte. Nada muda no `.scroll` (`touch-action: pan-y`, `overscroll-behavior: contain`), no carrossel, na tira de meses, no PTR nem nas sheets.
   - **Arquivos:** `src/components/v2/tokens.css` (topbar + tabbar), `src/app/globals.css` (`html` + `body`).
   - **Verificação local:** typecheck 0 erros; build OK. Viewport móvel (Chromium 390×844, CDP + `Input.dispatchTouchEvent` — toque de verdade, harness `/tmp/task5/verify.cjs`): **ANTES** (código sem a correção) — 22/24: os arrastes da pílula/busca já não moviam nada no headless (limite acima), e 2 falhas que eram do harness/dados, não do app (PTR medido com arraste rápido demais; Cartões medido no `.scroll` errado). **DEPOIS, com dados mock reais** (servidor local com `DATABASE_URL=` + `FINANCE_PROVIDER=mock`, para o repositório em memória devolver os cartões — com `DATABASE_URL` do `.env.local` o repo é Prisma e o banco não responde da VM, então o overlay de Cartões vinha vazio e sem rolagem): **24/24 PASS** — arrastar p/ cima e p/ baixo a partir da pílula (Home, Movimentações e Análise) e da barra de busca: `documentElement.scrollTop` 0, `scrollY` 0, `visualViewport.offsetTop` 0 e `topbarY`/`tabbarY` imóveis DURANTE o gesto e depois; conteúdo imóvel; arrastar da topbar do overlay Cartões: idem (`touch-action: none` medido); rolagem do conteúdo: Home 0→305→0, Movimentações 0→285, Análise imóvel no arraste da pílula, Cartões 0→585 (máx. 762)→0; pull-to-refresh da Home responde ao arraste longo e lento (opacidade 0→0,83, `ptr-wrap translateY(~99px)`) e reseta ao soltar; carrossel muda de slide (0→1); tira de meses rola (`scrollLeft` 822→944); taps continuam funcionando (abas trocam, busca abre, Cartões abre/fecha). Estilos computados depois: `topbarTA: none`, `tabbarTA: none`, `htmlOB/bodyOB: none`. No CSS publicado: `.v2 .topbar{...touch-action:none}` e `html{overscroll-behavior:none}` presentes.
   - **Observação (defeito latente, fora do escopo — não corrigido aqui):** o pull-to-refresh nunca dispara o refresh de fato: `PTR_TRIGGER = 260` (`src/components/v2/HomeV2.tsx:79`) é comparado com `pull = 110 * (1 − exp(−dy/90))`, que tende a no máximo 110 — `p.ready` nunca é verdadeiro. Só a resposta visual (spinner + deslocamento) funciona, como a Fase 8 já tinha verificado. Fica para o usuário/auditoria decidir se o gatilho volta a ser ~260px de arraste bruto (como na prévia) ou se o `pull` passa a escalar até 260.
   - **Deploy:** commit `90cdfe63ffb5c2963d83c129a7f1ceb3d99d7b11` (push por snapshot, 2 arquivos), deploy `dpl_F8uWzS1tvDJ9GsZRTFPxbs9WUNPB` READY (produção, commit 90cdfe63). **Alias verificado e movido** (obrigatório: o alias é manual e não acompanha o push — a produção ainda servia o deploy `dpl_DQDf`, md5 `85c4ae33…`; `assign_alias` moveu `dashboard-settle-meyksons-projects.vercel.app` para `dpl_F8uW`, e a verificação por md5 confirmou: os três domínios — deploy novo, `dashboard-settle.vercel.app` e o alias — servem o mesmo build, md5 `7323a9e8…`). Smoke ao vivo: GET / → 307 para /login; /login → 200; /api/dashboard sem auth → 401 `{"error":"Não autenticado."}`; `GET /api/auth/setup-status` → 200 `{"needsSetup":false,"unavailable":true}` (a migração de auth continua sem aplicar — bloqueio conhecido, fora desta tarefa).
   - **Pendente:** confirmação no Safari real no iPhone do usuário, após a migração de auth ser aplicada (sem ela ninguém entra no app publicado): segurar a pílula e arrastar p/ cima, e arrastar a partir da barra de busca, não podem mover a página; a rolagem do conteúdo, o pull-to-refresh, o carrossel e a tira de meses devem continuar como antes.
6. **Auditoria sistemática COMPLETA (prévia × porto)** — FEITO em 2026-12-10 (Tarefa 6). Tela por tela, botão por botão, sheet por sheet, fluxo por fluxo e design, com Chromium real + `elementFromPoint` + screenshots (jsdom não enxerga pintura nem oclusão). Correções 1–5 re-verificadas e sustentadas (Adicionar clicável, bolinha fora da Home, `touch-action: none` na topbar/tabbar). Fluxos verificados em mock: primeiro acesso (2 passos + checklist de senha) → Home; logout → senha errada (erro amigável "Nome, e-mail ou senha incorretos.") → login por nome completo → Home; onboarding do shell (sessão válida + perfil incompleto) → senha → Home; Adicionar despesa/receita, edição de lançamento (toast "Lançamento salvo"), filtros, metas, cadastro de bem (Patrimônio total R$ 350.000,00 após cadastrar "Apartamento Teste"), sync, busca ("nubank" → 6 resultados). Responsivo verificado: 768×1024 (device 430×932 centrado, raio 44px), 1280×800 (430×768) e 1440×900 (430×864) — sem overflow horizontal, último item acima da nav em todos; sheets e tabbar dentro da moldura.
   - **F1 — Sheets de Movimentações oclusas pela tabbar (mesma classe de bug da Tarefa 3).** Filtros e Editar lançamento eram renderizados dentro do `.screen` (z-5): o rodapé (Ver resultados/Limpar filtros, Salvar/Cancelar) caía sob a pílula e o toque ia para a aba Análise. **Correção:** `createPortal` das duas sheets (+ scrims) para `.v2.device` (`src/components/v2/MovesV2.tsx`: estado `deviceEl` + `const sheets`), mesmo modelo da Tarefa 3; estado/handlers continuam no MovesV2. Verificação: após rolagem interna, "Ver resultados" e "Salvar" em y 765–822 com `elementFromPoint` devolvendo os próprios botões e `tabCoveredBy: "cta"`; "Ver resultados" fecha a sheet; edição salva (toast "Lançamento salvo"). O rodapé abaixo da dobra ao abrir NÃO é divergência — a prévia (`sheet-filters`) é idêntica.
   - **F2 — Lupa da busca gigante (76×76).** `IconSearch` sem tamanho e sem regra `.search-pill svg`. **Correção:** `.v2 .search-pill svg { width:19px; height:19px; }` (`src/components/v2/home.css`), como a prévia (19×19). Verificação: medido 19×19.
   - **F3 — Pull-to-refresh NUNCA disparava.** `p.ready = pull >= 260` com `pull` resistido (máx. 110). **Correção:** gatilho no arraste bruto (`p.ready = dy >= PTR_TRIGGER`), opacidade do spinner `(dy-175)/65` e rotação `off*4.2` (`src/components/v2/HomeV2.tsx`), como a prévia. Verificação: arraste real de 420px (CDP, 30 passos) — fetches de `/api/dashboard` foram de 1 para 2 (antes da correção ficava em 1).
   - **F4 — "R$ R$" em Cartões (6 lugares).** `formatBRL` já inclui "R$". **Correção:** removido o prefixo "R$ " em `src/components/v2/CardsV2.tsx` (limite, consumido, disponível, fatura atual — lista e detalhe). Verificação: grep `R$ {formatBRL`/`R$ ${formatBRL` em `src/` = 0; screenshots sem "R$ R$".
   - **F5 — Regra legada v1 `.ccard` poluindo as linhas v2.** `src/app/globals.css:111-130` (`.ccard` vertical 238px + círculo `::before`) colidia com a linha horizontal `.v2.ccard` — as linhas renderizavam como pilhas verticais altas. **Correção:** removidas só `.ccard` e `.ccard::before` (os gradientes `.cc-*` ficaram). Verificação: linhas com `flexDirection: row`, altura 136px (era 238px), sem círculo decorativo.
   - **F6 — Logos dos cartões eram TEXTO; chip cobria a variant.** Mini-card e big-card mostravam "NUBANK"/"Ultravioleta" em texto. **Correção:** 6 PNGs extraídos da prévia (`BANK_LOGOS`/`BRAND_LOGOS`) e embutidos como base64 em `src/components/v2/cardLogosData.ts` (o push por snapshot só aceita UTF-8 — os PNGs não podem ir como binários em `public/`), com helper `src/components/v2/cardLogos.tsx` (`bankLogoSrc` por `gradient`, `brandLogo` por `variant`: "visa" → Visa, demais → Mastercard, variant vazia → sem logo; `gradient: 'default'` → sem logo) e `<img>` nos mini-cards (lista + Home) e no big-card, com as regras `.big-card .mc-logo/.mc-brand` da prévia em `src/components/v2/cards.css`. Verificação: 4/4 mini-cards e big-card com `naturalWidth > 0`; chip não cobre mais nada.
   - **F7 — "Os dias 5 e 5".** Período de um dia só (5–5 no mock) gerava "Os dias 5 e 5 somam…". **Correção:** singular "O dia 5 soma…" / "do dia 5" quando `startDay === endDay` (`src/components/v2/HomeV2.tsx`, 2 pontos). Verificação: texto "O dia 5 soma" presente, "Os dias 5 e 5" ausente.
   - **F8 — Rodapé do detalhe do cartão abaixo da dobra (Fechar/Salvar ciclo).** A sheet inteira rolava (scrollH 851 vs clientH 725). **Correção:** modelo da prévia (`#sheet-card` → `.sheet-scroll` + `.sheet-topblur`, CSS novo em `src/components/v2/moves.css`): conteúdo rolável em `.sheet-scroll`, Fecha/Vence + Fechar/Salvar ciclo fixos em `.sheet-foot` (`src/components/v2/CardsV2.tsx`). Verificação: ao abrir, Fechar/Salvar ciclo em y 765–822 com `elementFromPoint` devolvendo os próprios botões, `needsScroll: false`.
   - **F9 — Mock sem receita (só mock).** `rawTransactionsFor` gerava só DEBIT — Movimentações mostrava "Entradas +R$ 0,00" enquanto Home/Análise mostravam "Receita do mês R$ 14.357,00". **Correção:** lançamento CREDIT "Receita · MK Data Solutions" no dia 5 com `revenueFor(month)` (`src/lib/data/mock.ts`). Verificação: "Entradas +R$ 14.357,00", Total R$ 17.714,15, Saldo +R$ 10.999,85. Sem impacto em produção (provedor mock não é usado lá).
   - **F10 — Rótulos do eixo X do Fluxo de Caixa lotados.** O porto rotulava todos os 12 meses; a prévia rotula só o primeiro e o último. **Correção:** `src/components/v2/ProjScrubChart.tsx` rotula só extremos (o mês sob o cursor continua na linha de leitura). Verificação: eixo mostra só "dez/2026" e "nov/2027". (Nita pré-existente, igual na prévia: a linha do ano ultrapassa ~5px a base do SVG — a prévia faz o mesmo, viewBox 170 com rótulo em y=178; não corrigido.)
   - **F11 — Deck slide 1 apresentava projeção como fato.** "Saiu · R$ 8.523,02" era `ritmo.projectedEnd` (projeção fim de mês), sem o qualificador que a aba Análise já tem ("Projeção no ritmo de hoje"), e contradizia a Home ("Despesas do mês R$ 3.357,15", só lançados). **Correção:** legenda no slide 1 quando o mês é vigente — "Projeção no ritmo de hoje — mantendo o ritmo, o mês fecha com X% da receita gasta." (`src/components/v2/AnalysisDeck.tsx`, mesma frase da aba). Verificação: legenda presente no slide 1.
   - **APENAS LISTADAS (sem correção):** **A1** bolinha vermelha continua nos avatares grandes de Perfil (`ProfileV2.tsx:279`) e Onboarding (`OnboardingV2.tsx:208`) — o usuário só pediu a da Home; confirmado visualmente (dot `rgb(255,69,58)`). **A2** "+ Adicionar cartão" e CTAs em menta vs pílula branca da prévia — desvio deliberado de marca (primário menta, documentado em `tokens.css`; a marca Sora/mint foi aprovada). **A3** detalhe do cartão da prévia mostra "Parcelas abertas" por cartão; o porto não mostra (mesma info existe no overlay Parcelas; adicionar exigiria busca que a sheet não faz). **A4** item 7 (fundos sólidos vs vidro) continua em espera — não tocado. **A5** "Saldo atual R$ 0,00" no mock é estado vazio honesto (contas vêm do Pluggy; o mock não tem contas) — não é bug. **A6** data do Adicionar exibe "12/10/2026" no Chromium da VM por locale en-US (MM/DD/YYYY) — o valor é `2026-12-10`, correto; no iPhone pt-BR aparece 10/12/2026.
   - **Verificação local:** typecheck 0 erros; build OK. Chromium 390×844 (harness CDP + `elementFromPoint`): bateria de verificação pós-correção — F1 (filtros + edição), F2 (19px), F3 (fetch 1→2), F4 (grep 0 + screenshots), F5 (row/136px), F6 (logos `naturalWidth > 0`), F7 (texto), F8 (rodapé visível ao abrir), F9 (Entradas R$ 14.357,00), F10 (2 rótulos), F11 (legenda) — todos PASS; regressões 1–5 sustentadas (redDotHome false, touch-action none, Add clicável). Responsivo pós-correção: 768 (device 430×932, Add com Cancelar/Adicionar em y 899 clicáveis), 1280 (430×768, Cartões OK), 1440 (430×864, último item 726 < nav 799). Login/primeiro acesso/onboarding re-verificados nesta rodada (fluxos A/B/C). Evidência: as medições e contagens acima (o `/tmp` da VM é efêmero — os screenshots da bateria foram apagados pela limpeza do `/tmp` depois da verificação; as verificações numéricas estão registradas aqui).
   - **Deploy:** commit `cb7ba27e73eb947fb61b448e22763d5aba15f113` (push por snapshot, 13 arquivos), deploy `dpl_CD9g9qjm76xu33BxB1BPABpkpNCj` READY (produção, commit cb7ba27e). **Alias verificado e movido** (obrigatório: o alias é manual e não acompanha o push — a produção ainda servia o deploy `dpl_67Xg`, md5 `3fd03825…`; `assign_alias` moveu `dashboard-settle-meyksons-projects.vercel.app` para `dpl_CD9g`, e a verificação por md5/buildId confirmou: os três domínios — deploy novo, `dashboard-settle.vercel.app` e o alias — servem o mesmo build `LoLfDVNkxeFIPs6MJFKoN`, md5 `09541d92…`). Smoke ao vivo: GET / → 307 para /login; /login → 200; /api/dashboard sem auth → 401 `{"error":"Não autenticado."}`; `GET /api/auth/setup-status` → 200 `{"needsSetup":false,"unavailable":true}` (a migração de auth continua sem aplicar — bloqueio conhecido, fora desta tarefa).
   - **Pendências (fora desta tarefa):** migração de auth `20261210_auth_per_user.sql` continua sem aplicar no Supabase — ninguém entra no app publicado; validação final é o teste no celular do usuário após a migração. Decisões pendentes do usuário: A1 (bolinha em Perfil/Onboarding), A2 (menta vs branco), A3 ("Parcelas abertas" no detalhe).

**Requisito RESPONSIVO (usuário, 2026-12-10 17:20):** o app é mobile-first, mas deve se adequar a TODOS os dispositivos — tablet e navegador de desktop também — para que ele possa acompanhar pelo computador quando quiser. Na auditoria final, além do viewport móvel, verificar também viewports de tablet e de desktop: layout, rolagem, sheets, pílula de navegação e telas não podem quebrar em telas largas; o conteúdo deve se adaptar sem perder o desenho. O celular continua sendo a experiência principal e precisa ficar perfeita; o desktop é o mesmo app se adaptando, não uma versão separada.

## 8.2 Rodada de correção 2 pós-primeiro-acesso (2026-12-11)

A migração de auth foi aplicada no Supabase em 2026-12-11 ~07:32 e o usuário fez o primeiro acesso ~07:38 no celular: login e foto funcionaram, mas a Home mostrou o banner "Não consegui carregar seus dados" com números em zero, o card da Pluggy colado no banner, bolinha vermelha no avatar do Perfil sem foto e a rolagem inicial deslocada. Verificação somente-leitura no Supabase (~07:45): usuário `default` registrado corretamente (nome, e-mail, foto e senha); dados financeiros praticamente inexistentes (transactions=1, cards/accounts/fixed_bills/pluggy_items/installments=0) — os zeros são o estado real; sem divergência de `userId`. Tarefas em ordem, cada uma com typecheck + build + push + deploy READY + alias verificado/movido + smoke ao vivo; o teste no celular do usuário é a validação final.

1. **Falha ao carregar dados (causa raiz: exaustão de conexões do pooler)** — FEITO em 2026-12-11. **Evidência (logs de runtime do Vercel, 10:38 UTC):** P2037 "too many connections for role dashboard_app" em /api/category-goals, /api/pluggy/items, /api/fixed-bills e P1017 "Server has closed the connection" em /api/dashboard, /api/accounts, /api/transactions, /api/physical-assets — todas as leituras falhando juntas no mesmo segundo. **Causa exata:** a role `dashboard_app` tem CONNECTION LIMIT 10 (`supabase/least-privilege-role.sql`) e a DATABASE_URL (Transaction pooler 6543 + `pgbouncer=true`) não trazia `connection_limit` — cada instância de função abria o pool padrão do Prisma (CPUs×2+1); a Home dispara 7 pedidos de API em paralelo, cada um podendo cair numa instância própria, e o burst estourava o limite da role. Login/setup funcionavam por serem pedidos únicos sequenciais. Não era a migração (schema sincronizado, zero referências a colunas removidas), nem escopo de userId, nem dado vazio quebrando rota. **Correção:** (a) `src/lib/db/prisma.ts` anexa `connection_limit=1&pool_timeout=20` à DATABASE_URL quando `pgbouncer=true` está presente (recomendação oficial Prisma p/ serverless+PgBouncer; 7 pedidos paralelos = no máximo 7 conexões do servidor < limite 10); (b) retry curto (3 tentativas, backoff) só nas LEITURAS em erros transitórios do pooler (P1017/P2037/P2024) via extensão do cliente — escritas não repetem (risco de duplicar); (c) `V2Shell` repete o carregamento uma vez automaticamente antes de mostrar o banner; (d) distinção erro × vazio: com banco conectado e sem dados, zeros + mensagem de estado vazio, sem banner; a dica "Conecte suas contas…" não aparece mais junto do banner de erro (`HomeV2` exige `!loadError`); (e) `/api/dashboard` devolve 500 em falha (era 501, único fora do padrão). `.env.example` documenta o Transaction pooler + parâmetros automáticos.
   - **Verificação local:** typecheck 0 erros; build OK. Chromium real 390×844 (Playwright + interceptação de API sobre o build local em modo mock): **10/10 PASS** — A) banco vazio: sem banner, mensagem de estado vazio, total R$ 0,00 honesto, card Pluggy visível (0 conexões); B) falha real (500 em tudo): banner visível após o retry (dashboard chamado 2×), sem dica de estado vazio; C) falha transitória (1ª rodada 500, 2ª ok): sem banner, estado vazio carregado; D) mock normal: números, sem banner. Banco de produção inalcançável da VM (setup-status local `unavailable:true`, erro amigável, sem crash) — a prova do `connection_limit=1` contra o banco real é pelos logs de produção pós-deploy (ausência de P2037/P1017 em tráfego novo) + teste no celular do usuário; sem a senha dele, nenhuma rota autenticada foi provada ao vivo nesta tarefa.
   - **Deploy:** commit `60578ce45d506a269c5722dcd5f2c4ea47b19e78` (push por snapshot, 6 arquivos), deploy `dpl_AjMjACqKDhEQnUS7W2Vbh8HhSSoY` READY (produção, commit 60578ce4). **Alias verificado e movido** (`dashboard-settle-meyksons-projects.vercel.app` → `dpl_AjMj`; md5 idêntico `d196de00…` nos três domínios). Smoke ao vivo: GET / → 307; /login → 200; /api/dashboard sem auth → 401; /api/auth/setup-status → 200 `{"needsSetup":false}`. Logs de erro do deploy novo (30 min, tráfego do smoke): nenhum. Pendente: tráfego autenticado em burst no celular do usuário (prova final do pooler).
2. **Espaçamento na Home (card Pluggy × banner de erro)** — FEITO em 2026-12-11. **Causa:** a regra de respiro entre cards é `.card + .card {margin-top:14px}`, mas o card da Pluggy é `.promo` (não `.card`) e o banner de erro é `.card` sem margem própria — promo→banner ficava com gap 0 (captura do usuário). **Correção fiel à prévia** (promo `margin-top:18px`, card→card `14px`): o banner ganha a classe `load-error` com `margin-top:18px` (sozinho após as ações rápidas, ocupa o lugar do promo) e `.promo + .load-error {margin-top:14px}` (ritmo card→card quando os dois aparecem). Arquivos: `src/components/v2/HomeV2.tsx` (classe), `src/components/v2/home.css` (regras).
   - **Verificação local:** typecheck 0 erros; build OK. Chromium real 390×844 (cenário de erro forçado via interceptação): **4/4 PASS** — gap promo→banner medido 14px (era 0), gap ações→promo 18px; dispensando o promo, banner com `margin-top:18px` e gap 18px das ações rápidas; screenshots em `~/workspace/settle-verify/shots/t2-*.png`.
   - **Deploy:** commit `9eaaefceafb695964824b851115f38241feab01f` (push por snapshot, 3 arquivos), deploy `dpl_5HyPCeK3RtMQ6wcwfpVz9u4v6bog` READY. **Alias movido** (md5 idêntico `30c5a5b5…` nos três domínios). Smoke: 307/200/401, setup-status `{"needsSetup":false}`.
3. **Card da Pluggy condicional** — FEITO em 2026-12-11. **Regra do usuário:** o card "Seus cartões, sem planilha" só aparece quando NÃO existe nenhuma conexão Pluggy; havendo conexão, não aparece mais. **Estado anterior:** `showPromo = pluggyCount === 0` já existia, mas `pluggyCount` nascia `0` no shell — o card piscava durante o carregamento e aparecia mesmo com conexão quando o carregamento falhava (contagem nunca atualizada). **Correção:** `pluggyCount` nasce `null` (desconhecido) no `V2Shell`; o card só aparece com zero conhecido; em falha de carregamento mantém o último valor conhecido. `ProfileV2` mostra "— em uso" enquanto desconhecido (número nunca mente). Arquivos: `src/components/v2/V2Shell.tsx`, `src/components/v2/HomeV2.tsx`, `src/components/v2/ProfileV2.tsx`. Com `pluggy_items=0` no banco real, o card continua visível para o usuário por enquanto — correto pela regra.
   - **Verificação local:** typecheck 0 erros; build OK. Chromium real 390×844: **6/6 PASS** — A) 0 conexões: card visível; B) 1 conexão: card ausente; C) falha de carregamento: banner presente e card ausente; D) resposta lenta de `/api/pluggy/items` (7s): sem flash durante o carregamento, card aparece só após confirmar 0 conexões. Screenshots em `~/workspace/settle-verify/shots/t3-*.png`.
   - **Deploy:** commit `2eaeded64d01be74aa0dd0e99e1956a5692d5863` (push por snapshot, 4 arquivos), deploy `dpl_CRAgUmZWig1ghYPgpgo7ePaUT77d` READY. **Alias movido** (md5 idêntico `8b4a23a6…` nos três domínios). Smoke: 307/200/401, setup-status `{"needsSetup":false}`.
4. **Bolinha vermelha no avatar do Perfil** — FEITO em 2026-12-11 (resolve o item A1 da auditoria da rodada anterior). Removido o `<span className="dot" />` do avatar grande do Perfil (`ProfileV2.tsx`) e do Onboarding (`OnboardingV2.tsx`) — era incondicional, elemento decorativo sem estado por trás — e as regras CSS `.avatar .dot` / `.avatar.has-photo .dot` de `home.css` (nenhum outro uso; comentários no código marcam "não repor"). A exibição da foto não muda.
   - **Verificação local:** typecheck 0 erros; build OK; grep `className="dot"` em `src/` = 0. Chromium real 390×844: **6/6 PASS** — A) Perfil sem foto: inicial "M" + badge de câmera, sem bolinha; B) Perfil com foto: foto exibida (`naturalWidth > 0`), sem bolinha; C) Home: avatar da topbar sem bolinha (regressão). Screenshots em `~/workspace/settle-verify/shots/t4-*.png`.
   - **Deploy:** commit `3514f77f727b9032723c36a455a4a2e7a8e76ccc` (push por snapshot, 4 arquivos), deploy `dpl_G6VWQDnxK3dqj5v5w3C5SbNvxsh1` READY. **Alias movido** (md5 idêntico `84a50a94…` nos três domínios). Smoke: 307/200/401, setup-status `{"needsSetup":false}`.
5. **Rolagem inicial no topo** — FEITO em 2026-12-11. **Relato:** o app abria com a Home levemente rolada, informações do topo fora da visão. **Análise:** as telas remontam a cada troca de aba e os overlays desmontam ao fechar (rolagem nasce em 0), mas três mecanismos ainda podiam deslocar: (1) restauração de rolagem do navegador (documento + scrollers internos) ao recarregar/voltar; (2) scroll anchoring ajustando o `.scroll` quando conteúdo assíncrono (banner/card/dados) entra acima da âncora; (3) reabrir overlay durante a animação de fechamento, antes de desmontar. **Correção:** `history.scrollRestoration = 'manual'` + `window.scrollTo(0,0)` na abertura do shell; tela ativa resetada ao topo a cada troca de aba; overlays resetados ao topo a cada abertura (efeito no `V2Shell`, dois frames após o `open` para o `.scroll` já estar montado); `overflow-anchor: none` no `.v2 .scroll` (`tokens.css`, com comentário "não remover"). Arquivos: `src/components/v2/V2Shell.tsx`, `src/components/v2/tokens.css`.
   - **Verificação local:** typecheck 0 erros; build OK. Chromium real 390×844 com arraste de toque real (CDP): **12/12 PASS** — A) abertura com Home no topo, `scrollRestoration: manual`, `overflow-anchor: none` computado, documento em 0; conteúdo rola com arraste (scrollTop 335–545); Movimentações abre no topo; volta para Home no topo; B) reload após rolar 400px: Home e documento no topo; C) banner de erro inserido tardiamente (API com delay): rolagem permanece no topo; D) overlay Cartões rolado a 381px, fechado e reaberto em 200ms (durante o fechamento): volta ao topo. Screenshots em `~/workspace/settle-verify/shots/t5-*.png`. **Pendente:** Safari real no iPhone do usuário (validação final, como nas rodadas anteriores).
   - **Deploy:** commit `990f7b354621631230764ee99a9e191cef7da19b` (push por snapshot, 3 arquivos), deploy `dpl_8fbws5oqRmuo6r25sUtYNSgZmLBR` READY. **Alias movido** (md5 idêntico `231839bd…` nos três domínios). Smoke: 307/200/401, setup-status `{"needsSetup":false}`.

**Resumo da rodada 2 (2026-12-11):** 5 tarefas entregues, cada uma com typecheck + build + push + deploy READY + alias movido/verificado por md5 + smoke ao vivo (307/200/401, setup-status `needsSetup:false`). Commits/deploys: T1 `60578ce4`/`dpl_AjMj`, T2 `9eaaefce`/`dpl_5HyP`, T3 `2eaeded6`/`dpl_CRAg`, T4 `3514f77f`/`dpl_G6VW`, T5 `990f7b35`/`dpl_8fbw`. Verificação local em Chromium real 390×844 com interceptação de API sobre o build em modo mock (harness durável em `~/workspace/settle-verify/`, screenshots em `~/workspace/settle-verify/shots/`): T1 10/10, T2 4/4, T3 6/6, T4 6/6, T5 12/12. **O que NÃO foi provado ao vivo** (sem a senha do usuário e com o banco inalcançável da VM): nenhuma rota autenticada contra o banco real — em especial o burst de 7 pedidos da Home com `connection_limit=1` (a evidência é: causa raiz nos logs + matemática de conexões 7 ≤ limite 10 + retry em duas camadas + zero erros nos deploys novos no tráfego de smoke). **Pendências para o teste no celular do usuário:** abrir o app e confirmar Home sem banner (zeros + estado vazio honesto, card da Pluggy visível porque ainda há 0 conexões), espaçamento, Perfil sem bolinha, rolagem inicial no topo no Safari real; depois, conectar a Pluggy (o card some sozinho) e o registro do webhook no painel da Pluggy (item 11 parcial, continua pendente). Item 7 (fundos sólidos vs vidro) segue em espera por decisão dele.

## 8.3 Rodada 3, entrega 1 — performance/fundação, números se conversando, validação do Adicionar + conta manual (2026-12-11)

Relato do usuário após o primeiro lançamento de teste (única transação no banco, sem cartão/conta): Movimentações ficou "carregando dados" por mais de 2 min, o lançamento levou ~15 min para aparecer e a Home mostrou Total a pagar R$ 0,00. Logs de produção: dois timeouts de runtime de 300s em `/api/dashboard` (2026-12-11 11:57:43Z e 11:57:48Z) e burst de rotas às ~12:17Z com `/api/dashboard` só às 12:21Z. Escopo desta entrega: tarefas 1–3 da rodada 3 (as tarefas 4–15 ficam para as próximas entregas; item 7 fundos sólido/vidro e mapa ATM continuam em espera).

### Tarefa 1 — Performance

- **Causa (medida, não chutada):** o shell disparava 7 rotas em paralelo e só atualizava quando TODAS resolviam; `/api/dashboard` rodava 6 métodos em paralelo e cada método recarregava o banco (`getCards` carregava transações do mês; summary/projection/checklist/history chamavam cartões/fixas/parcelas/receita/transações de novo; `getProjection` fazia loop sequencial de 66 meses recarregando tudo; `mergedTransactions(month)` fazia 4 leituras por mês; sugestões carregavam 6 meses sequencialmente). Quase todo método do repositório Prisma chamava `ensureDefaultUser()` (upsert de escrita devolvendo a linha inteira do usuário, inclusive a foto) mesmo em leitura, uma vez por instância fria. O Adicionar aguardava o refresh completo do shell antes de fechar a sheet.
- **Medição antes/depois (repo em memória instrumentado, 2 cartões/280 lançamentos/14 meses, script de contagem):** carregamento completo da Home = **1.629 chamadas ao repositório** antes (≈1.711 consultas Prisma, pois `listFixedBills` faz 2; sem contar os upserts de `ensureDefaultUser` por instância fria) → **16 chamadas** depois (17 consultas Prisma: `listFixedBills` continua 2). Redução de ~99%. Tempo local em memória não é representativo (CPU local ~50–100ms nos dois casos; o custo em produção é round-trip enfileirado com `connection_limit=1`) — tempo autenticado de produção não é provável da VM e não foi inventado; a rota devolve `Server-Timing` e loga `[timing] GET /api/bootstrap Nms` (sem dado sensível) para prova no painel da Vercel. Local (mock, build de produção): bootstrap 120ms.
- **Correção:** novo `GET /api/bootstrap?month=YYYY-MM` — o provedor carrega o dataset base UMA vez (`loadDataset`: uma consulta por tabela, intervalo limitado — transações de 8 meses antes do mês até o horizonte de 66 meses, mês corrente sempre incluído, lançamentos de conta manual de qualquer data só quando existe conta manual) e o motor puro `src/lib/data/engine.ts` calcula summary/faturas/categorias/timeline/checklist/histórico/projeção(66) em memória. Payload enxuto: hints de descrição limitados a 50 descrições distintas dos últimos 6 meses. Rotas individuais continuam funcionando, agora também sobre o dataset/motor (dashboard, summary, projection, checklist) ou com poucas consultas de intervalo (transactions 4, suggestions 6). `ensureDefaultUser()` saiu de todas as leituras (e de deletes sem FK); nas escritas que exigem FK ele seleciona só `id`. Todos os `select` do repositório Prisma ficaram enxutos (só colunas usadas; nada de `photoUrl` passeando).
- **Cliente:** uma chamada bootstrap em vez de 7; cache por mês em memória (troca de mês instantânea do cache + revalidação em background sem apagar dados); retry limitado (3 tentativas, backoff 700ms/1,8s) só em falha transitória (rede/5xx, status carregado no erro — 4xx não repete); loading não apaga dados já exibidos; distinção vazio × erro de conexão da rodada 2 preservada (banner só quando não há dado para mostrar; com dado em tela e refresh falhando, toast avisa e o dado fica). Sem polling.
- **Adicionar instantâneo:** sheet fecha + toast imediatamente após o POST; o shell insere o lançamento retornado otimisticamente (se o mês bate; senão troca de mês) e revalida em background; se a revalidação falhar, o lançamento salvo NÃO some e o toast diz que os totais não atualizaram.

### Tarefa 2 — Números se conversando

- **Definição única:** Total a pagar(M) = faturas vencendo em M + fixas fora do cartão vencendo em M + débitos de conta/órfãos vencendo em M. O `committed` da projeção é EXATAMENTE esse total mês a mês (antes era "faturas por ciclo + fixas", que não conversava com a Home nem incluía conta) — Fluxo de Caixa e "Comprometido 6 meses" de Parcelas somam os mesmos `committed`. `actual` de meses passados é o mesmo total realizado; `projectedBalance` do summary continua receita − total a pagar; `startsNegative` continua committed > receita registrada do mês (0 sem registro, sem jitter).
- **Conta manual sem migração:** vive em `accounts` (`pluggyId` NULL, type BANK, `balance` = saldo inicial) com tipo/dia codificados no `subtype`: `MANUAL|kind=corrente|dueDay=10` (`dueDay=0` = na hora). Trade-off: sem colunas próprias e sem `accountId` na transação, a ligação continua pelo nome (`accountLabel`) — por isso nome de conta duplicado é **rejeitado** na criação (não desambiguado), e renomear conta no futuro exigirá migração ou atualização dos rótulos. Lançamentos órfãos antigos com o mesmo rótulo passam a ser da conta nova (saldo já nasce derivado deles).
- **Vencimentos:** débito em conta manual com dia fixo vence nesse dia do mês seguinte ao lançamento (clamp no fim do mês); "na hora", conta conectada e órfão legado vencem na data do lançamento (nenhum vencimento futuro inventado). Órfão entra nos totais, aparece identificado como "Sem cartão ou conta" (Home, Movimentações, timeline agrupada por vencimento+conta) e, ao editar, exige escolher cartão/conta. No sheet, conta com dia fixo mostra "Entra no Total a pagar de jan, vence dia 10".
- **Categorias/gasto:** débitos de cartão no ciclo + débitos de conta/órfão no mês do lançamento + fixas fora do cartão (agrupadas em "Contas fixas", pois a fixa não tem categoria) + parcelas sem transação correspondente ("Compras parceladas"). Sem dupla contagem: fixa paga no cartão não entra de novo; parcela que já é transação do cartão não soma a definição também — **isso também corrigiu a fatura**, que somava transação da parcela + definição (o sync da Pluggy cria a definição a partir da própria transação). "Gasto este mês" da Home agora usa `summary.spendOneOff/spendTotal` (mesma base das categorias), não mais a soma do mês-calendário.
- **Saldo de conta manual derivado:** saldo inicial + créditos até hoje − débitos com vencimento até hoje (agendado futuro não derruba o saldo atual; derruba o Saldo previsto via Total a pagar). Conta conectada mantém o saldo armazenado. Receita do mês soma créditos de conta manual/órfãos à tabela `revenues` (crédito conectado não dobra: já está na tabela via sync). Regra aprendida de recorrência agora classifica de fato (antes o `false` gravado vencia a regra no provedor de banco; precedência: flag > edição manual > regra > base).
- **Limite conhecido:** fixa fora do cartão + lançamento manual da mesma obrigação (ex.: aluguel como fixa E como Pix lançado) contam os dois — não há ligação entre os registros para deduplicar com segurança; o modelo continua sendo um ou outro.

### Tarefa 3 — Validação do Adicionar + fluxo de conta

- Sem nenhum cartão OU conta: Adicionar bloqueado com mensagem amigável e botões "Adicionar cartão" (fluxo de cartões existente) e "Adicionar conta" (sheet nova, filha direta do `.v2.device`); criando a conta a partir do bloqueio, volta ao Adicionar já com ela selecionável. Validação também no servidor/provedor (400 amigável pt-BR, nunca interno): sem instrumento cadastrado, sem instrumento escolhido, cartão/conta inexistente e canal incoerente são recusados em `POST /api/transactions` e na edição (`PATCH`).
- Novo `POST /api/accounts` + provider/repo: nome não vazio (≤60), tipo corrente/poupança/carteira, saldo inicial numérico (máscara BRL já nesta entrega), dueDay 0–31, nome duplicado rejeitado. Sheet "Nova conta" no estilo da prévia, toast de sucesso, conta aparece no Adicionar, em Movimentações (filtro/edição) e na nova seção Contas do Patrimônio (com botão Adicionar conta). Canal da conta no Adicionar é Pix/Débito escolhido (antes marcava `debito` sempre, errado para Pix).

### Verificação

- **Testes automatizados:** `~/workspace/settle-verify/test-r3-e1.cjs` — **38/38** (órfão nos totais/categorias/timeline; manual dia fixo nov→dez/dez→jan e clamp de fevereiro; na hora/conectada; saldo derivado antes/depois do vencimento; fixa no cartão sem dupla; parcela transação+definição sem dupla e definição sozinha; committed == totalToPay em 3 meses e projeção de 66; receita manual sem dobrar conectada; regra aprendida × flag; validações de instrumento/conta duplicada/dueDay; bootstrap dez/jan; editar órfão exige instrumento).
- **Chromium real 390×844** (`verify-r3-e1.mjs`, interceptação com estado, refresh forçado a 2,5s): **17/17 PASS** — só bootstrap+profile no carregamento (nenhuma rota do burst antigo), Home com órfão no total e identificado, Adicionar bloqueado orientando, botões críticos não oclusos (`elementFromPoint`), máscara BRL `1.000,00`, criar conta → volta ao Adicionar com Pix/Débito e aviso de vencimento, sheet fecha na hora com toast mesmo com refresh pendente, lançamento aparece na hora em Movimentações (otimista) e permanece após o refresh. Screenshots `~/workspace/settle-verify/shots/r3e1-*.png`. Smoke local com bootstrap real do mock (sem interceptação): Home/Movimentações/Análise carregam, hits só profile+bootstrap.
- **Typecheck + build:** 0 erros; `/api/bootstrap` na lista de rotas do build.
- **Deploy:** push por snapshot + deploy Vercel READY + alias manual + md5 nos 3 domínios + smoke via `deliver.mjs` — commit/deploy/md5 registrados no relatório da entrega (este arquivo vai no mesmo push, então o hash final não pode estar aqui dentro).
- **Pendências exatas para o teste no celular do Meykson:** abrir o app e confirmar carregamento rápido da Home/Movimentações; o lançamento de teste órfão agora aparece no Total a pagar de dezembro identificado como "Sem cartão ou conta"; tocar Adicionar (bloqueado, pois ainda não há cartão/conta) → Adicionar conta → criar conta (na hora ou dia fixo) → lançar Pix e ver aparecer na hora; conferir o mês do vencimento no Total a pagar; Safari real. Sem a senha dele, nenhuma rota autenticada contra o banco real foi provada da VM — a prova de produção é o `Server-Timing`/log `[timing]` do bootstrap + o teste no celular.

## 8.4 Rodada 3, entrega 2 — Adicionar em Movimentações, animações das sheets, máscara BRL, categoria inteligente (2026-12-11)

Escopo: tarefas 4, 5, 8 e 10 da rodada 3 (6, 7, 9, 11–15 ficam para as próximas entregas; fundos sólido/vidro e mapa ATM seguem em espera).

### Tarefa 4 — Botão Adicionar em Movimentações
- Botão `+ Adicionar` (pill-btn menta da prévia) na linha de Filtros de Movimentações, dentro do scroll (nunca sob a pílula inferior). Abre a MESMA sheet do shell (`addOpen` no `V2Shell`, prop `onOpenAdd` no `MovesV2`) — mesmo bloqueio sem instrumento, mesmo retorno após criar conta, mesma inserção otimista da entrega 1.

### Tarefa 5 — Animações fluidas de todas as sheets
- **Auditoria (14 sheets):** Adicionar, Nova conta e Conta fixa retornavam `null` fechadas e montavam já com `.on` (abertura seca, sem exit). Filtros/Editar (Movimentações), adicionar cartão/manual/OpenFinance/detalhe do cartão (Cartões), filtro de cartão (Parcelas), meta de categoria, foto (Perfil e Onboarding) e Mais ficavam montadas alternando `.on` (animavam, mas o scrim usava `display:none→block`, matando o fade, e o conteúdo fechado continuava focável). Seletor de mês não é sheet (strip da Home + `<select>` em Movimentações).
- **Correção:** padrão compartilhado em `src/components/v2/Sheet.tsx` — `useSheetPresence` (mount sem `.on` → `.on` no frame seguinte → exit animado antes de desmontar), `<Sheet>`/`<Scrim>` com `aria-hidden` + `inert` quando fechada. CSS (`moves.css`): scrim sem `display:none` (fade de opacity), sheet fechada com `visibility:hidden` (só após o slide) + `pointer-events:none`; abertura/fechamento sempre a transition spring do Mais (0,58s). Conteúdo retido durante a saída (editar lançamento, detalhe do cartão, meta, conta fixa). Portal/empilhamento, fechar tocando fora, arrastar o Mais e reduce-motion preservados.

### Tarefa 8 — Máscara BRL em todos os campos de valor
- **Auditoria (7 campos):** Adicionar, editar lançamento, conta fixa, limite do cartão manual, meta de categoria, bem físico e saldo inicial da conta — todos no componente compartilhado `MoneyInput` (`src/components/v2/MoneyInput.tsx`) + lógica pura única `src/lib/money.ts` (as 3 cópias de `parseBRLInput` e a máscara de centavos do saldo inicial foram removidas/unificadas).
- **Semântica:** dígitos são reais inteiros — `10 → R$ 10,00`, `1000 → R$ 1.000,00`; a vírgula abre os centavos (`10,5 → R$ 10,50`). Colar `1.234,56`/`1234.56`/`R$ 50` funciona (inclusive por cima de valor existente); apagar, valor inicial do banco e campo vazio tratados; `inputMode="decimal"`; a API recebe sempre número.

### Tarefa 10 — Categoria inteligente + autocomplete
- Seletor de categoria com ícones SVG + busca (`CategoryPicker`, painel inline na sheet, sem digitar livre), no Adicionar e na edição de lançamento. Lista canônica (`src/lib/categories.ts`): Moradia, Mercado, Alimentação, Transporte, Assinaturas, Saúde, Lazer, Educação, Compras, Viagem, Outros, Receita + categorias reais presentes nos dados dele (sem renomear/sumir). Ícones novos: Alimentação, Educação, Compras, Viagem.
- Sugestão a partir da descrição: 1º o aprendido dos lançamentos reais (hints do bootstrap), depois regras transparentes por palavra-chave; selo discreto "sugerida"; escolha manual nunca é sobrescrita.
- Autocomplete de descrição só do histórico real (payload limitado do bootstrap, teto 50 — nenhum request por tecla, nenhum endpoint novo); busca sem acento/caixa; selecionar preenche descrição + categoria; sem histórico, nenhuma sugestão (estado honesto).

### Verificação
- **Testes puros:** `~/workspace/settle-verify/test-r3-e2.cjs` — **54/54** (digitar 10/100/1000, vírgula+centavos, apagar, colar 3 formatos + por cima, parse, valor inicial, canônicas/busca, aprendido×regra, autocomplete). Regressão entrega 1: `test-r3-e1.cjs` **38/38** e `verify-r3-e1.mjs` **17/17** (expectativas de máscara/fechamento atualizadas para a semântica nova).
- **Chromium real 390×844** (`verify-r3-e2.mjs`, mock só no harness): **20/20 PASS** — botão em Movimentações + Salvar não oclusos (`elementFromPoint`), amostragem de `transform` na abertura de Adicionar/Filtros/Mais mostrando a transition spring (translateY de ~762/681/382px até 0 com overshoot negativo, 9–14 valores distintos — não salto seco), sheet fechada invisível/sem clique/inert/aria-hidden e desmontando após o exit, autocomplete "Pão" → histórico com categoria + selo, manual não sobrescrita, máscara digitando/colando, POST com número + categoria sugerida, edição com valor inicial formatado, bloqueio sem instrumento a partir de Movimentações. Screenshots `~/workspace/settle-verify/shots/r3e2-*.png`.
- **Typecheck + build:** 0 erros. **Deploy:** push por snapshot + deploy READY + alias manual + md5 nos 3 domínios + smoke via `deliver.mjs` — commit/deploy/md5 no relatório da entrega.
- **Pendências exatas para o teste no celular:** abrir Movimentações e lançar pelo novo botão; sentir a abertura/fechamento das bandejas (Adicionar, Filtros, Mais) no Safari real; digitar valor (10, 1000, vírgula+centavos) e colar um valor; digitar uma descrição conhecida e ver autocomplete/categoria sugerida; trocar a categoria à mão e confirmar que a sugestão não sobrescreve.

## 8.5 Rodada 3, entrega 3 — um botão só, marca Open Finance, cor sem bancos, mapa de caixas (2026-12-11)

Escopo: tarefas 6, 7, 9 e 15 da rodada 3 (11–14, Perfil/Segurança/textos/rodapé, ficam para a entrega 4; fundos sólido/vidro seguem em espera).

### Tarefa 6 — Um botão só em Meus cartões
- Estado vazio de "Meus cartões" perdeu os dois botões ("Add manual" / "Conectar via OpenFinance"): ficou um único "Adicionar cartão" em largura total, abrindo a mesma bandeja do "+ Adicionar cartão" do topo. Estado vazio honesto preservado.

### Tarefa 7 — Marca Open Finance, sem "Pluggy" nas páginas
- **Textos:** removida a palavra "Pluggy" de todos os textos visíveis fora do Perfil (Home promo/vazio/investimentos, Movimentações, Parcelas, Análise, deck, Fluxo de Caixa, Patrimônio, Cartões inteiro — tile, contador, bandejas, detalhe, toast de sync —, checklist do engine "Conta conectada via Open Finance" e mensagem de erro da rota de auth). Frases reescritas com naturalidade ("Conecte via Open Finance…", "chegam da conexão com o banco", "sincronização do banco"). Grep final: fora do Perfil só restam comentários e identificadores internos (fetchPluggyItems, pluggyCount etc.). O nome do provedor só aparece dentro do widget, após clicar em conectar.
- **Logo:** `src/components/v2/OpenFinanceLogo.tsx` — SVG inline desenhado fielmente a partir da marca oficial (o download oficial em SVG do manual v.25.00.00, openfinancebrasil.atlassian.net, não abriu como texto nesta sessão): símbolo = anel grafite aberto no quadrante superior esquerdo com três segmentos azul-claro, cores oficiais da paleta do manual (azul-claro #147d96, grafite #3c3c3c), sem gradiente/sombra. Símbolo sozinho como ícone (permitido pelo manual em ambiente digital) e marca horizontal símbolo + "openfinance" (open forte, finance leve) no tile branco do card de conexões.
- **Bandeja de adicionar:** opção Open Finance primeiro e em destaque (fundo/borda, logo como ícone em tile branco, selo "Recomendado"); manual continua visível logo abaixo.
- **Contador:** removida a frase explicativa "N de 5 / no máximo 5" da bandeja de conexão; contador e barras ficam como aprovados.
- **Modal de conexão (causa raiz):** o SDK injeta overlay `position:fixed` + modal em fluxo dentro do elemento de montagem; montado dentro da sheet (transform + backdrop-filter + overflow), o fixed virava relativo à sheet e o modal ficava recortado dentro da bandeja. Agora o widget monta via portal no nível do `.v2.device`, num host próprio (`.connect-host`, z 55 — acima de overlay 30/tabbar 26/sheet 41, abaixo do toast 60) que é o bloco contenedor do fixed e centraliza o modal do SDK (92% × até 640px, raio 24) sobre a página de Cartões, com backdrop com blur. A bandeja fecha atrás; cancelar/fechar volta para Cartões intacta. Andamento (salvando/sincronizando) e retentativa de sync aparecem num cartão centralizado no mesmo host.
- **Toasts:** cancelar, erro do widget, erro de carga, erro de token e sucesso vão pelo toast branco do shell — nenhuma mensagem inline presa na bandeja. Bug achado na verificação: fechar o widget ainda carregando rejeita o init com "Component closed" e virava toast de falha de carga; agora é tratado como cancelamento ("Conexão cancelada — nenhuma conta foi conectada.").

### Tarefa 9 — Cor do cartão sem nomes de bancos
- Opções do cadastro manual agora são só cor: Padrão, Roxo, Azul-escuro, Preto, Azul. Valores/gradientes internos inalterados. Placeholder do nome também perdeu o exemplo com banco.

### Tarefa 15 — Mapa de caixas: consertado (não caiu para o anel)
- **Diagnóstico com evidência:** tiles escuros do ArcGIS e geolocalização funcionavam (Chromium: 6/6 tiles, CSP e Permissions-Policy corretos); o que quebrava era a busca — 3 POSTs em paralelo aos 3 espelhos do Overpass, raio de 5 km node+way: espelhos respondiam 429 e o principal, timeout/banimento (IP da VM banido em overpass-api.de, provado por curl; a consulta de 5 km levou 15,7–57 s). Com todos falhando, o véu de erro cobria o mapa e nenhum pino aparecia; um bug de guarda (`drawnRef` inicial igual ao estado "sem itens") impedia até o ponto verde da posição de desenhar. Seletor CSS do Leaflet também estava errado (`.atm-mini-map .leaflet-container` descendente; a classe vai no próprio elemento).
- **Correção gratuita e dentro do uso justo:** espelhos em sequência (não em paralelo) com abort de 14 s, raio de 2 km primeiro e 5 km só se vazio, `out center 60`, cache local de 24 h por posição arredondada, ponto da posição desenhado ao localizar, erro/vazio como pílula no topo com o mapa visível (nunca véu escondendo o mapa), atribuição "© OpenStreetMap · © Esri" visível, estados honestos preservados (negada/vazio/erro com "Tentar de novo"; vazio avisa que são dados abertos comunitários). CSP não precisou mudar (domínios já liberados, só os necessários).
- **Limite da prova:** da VM o Overpass real está banido/lento, então os pinos foram provados com resposta do Overpass mockada só no harness + tiles reais; a busca real depende da rede do celular (pendência de teste abaixo).

### Verificação
- **Chromium real 390×844** (`verify-r3-e3.mjs`, mock só no harness): **22/22 PASS** — Home/Cartões sem "Pluggy" visível, um botão só no vazio, tile com logo, contador 0 de 5, mapa com 3 pinos + tiles reais + ponto da posição + atribuição, bandeja com Open Finance em destaque/logo/selo e manual visível (elementFromPoint sem oclusão), cores só de cor, bandeja de conexão sem "N de 5" e sem "Pluggy", modal via portal filho do `.v2.device` centralizado (desvio 0px), bandeja fechada atrás, cancelar → toast branco exato e Cartões intacta. Screenshots `~/workspace/settle-verify/shots/r3e3-*.png`.
- **Regressões:** test-r3-e1 38/38, test-r3-e2 54/54, verify-r3-e1 17/17, verify-r3-e2 20/20. Typecheck + build: 0 erros.
- **Deploy:** push por snapshot + deploy READY + alias manual + md5 nos 3 domínios + smoke via `deliver.mjs` — commit/deploy/md5 no relatório da entrega.
- **Pendências exatas para o teste no celular:** estado vazio de Cartões com um botão só; bandeja com Open Finance em destaque; conectar de verdade via Open Finance (modal centralizado, autorização no banco, sucesso/sync e cartões aparecendo) e cancelar no meio (toast branco, volta para Cartões); permissão de localização no Safari e mapa carregando com caixas reais perto dele (rede do celular para o Overpass); cores do cadastro manual sem bancos.

## 8.6 Rodada 3, entrega 4 (final) — banner do plano, Segurança real, Excluir conta (UI), textos e rodapé (2026-12-11)

Escopo: tarefas 11, 12, 13 e 14 da rodada 3 + o "Pluggy" visível que restava no Perfil (tarefa 7). Fundos sólido/vidro seguem em espera.

### Tarefa 11 — Dados pessoais sem banner do plano
- Removido o card "Plano / Contas em BRL · até 5 conexões · N em uso" de Perfil → Dados pessoais (e a prop `pluggyCount` do ProfileV2, que só servia a ele). O cartão "Super Premium" da tela principal do Perfil ficou (não era o banner pedido). Nada mais mudou nessa tela além do texto final (tarefa 14).

### Tarefa 12 — Segurança: troca de senha + sessões reais por aparelho
- **Desenho:** o cookie assinado passa a carregar `sid` aleatório forte (256 bits) além de `uid`/`exp`. Nova tabela `sessions` (id = hash SHA-256 do sid, nunca o sid puro; userId FK cascade; deviceLabel do user-agent — "iPhone · Safari", "Computador Windows · Chrome", "Tablet Android · Chrome"; userAgent truncado em 300; createdAt/lastSeenAt/expiresAt/revokedAt; índice por userId; GRANT explícito para `dashboard_app`). Arquivos: `supabase/migrations/20261211_sessions.sql`, `prisma/schema.prisma` (model Session), `supabase/schema.sql` (18 tabelas), `supabase/least-privilege-role.sql` (sessions na lista). Núcleo puro/testável em `src/lib/auth/session-store.ts` + `device-label.ts`; cola Prisma/Next em `src/lib/auth/sessions.ts`; token em `session.ts` (edge-safe, middleware continua só assinatura).
- **Validação:** `requireSession(req)` no início de TODAS as rotas /api de dados/ação — accounts, bootstrap, cards, cards/[id], category-goals, dashboard, fixed-bills, fixed-bills/[id], physical-assets, pluggy/accounts, pluggy/auth, pluggy/connect-token, pluggy/items, pluggy/sync, pluggy/transactions, profile, recurrence/suggestions, transactions, transactions/[id], transactions/flag + as novas account/sessions e account/change-password. Exceções (sem requireSession): auth/login, auth/setup, auth/setup-status (públicas por desenho), pluggy/webhook (segredo próprio) e auth/logout (revoga a própria sessão e limpa o cookie; tem que funcionar mesmo revogado). auth/set-password verifica via requireSession dentro da rota. Revogado/expirado → 401 amigável ("Sua sessão foi encerrada neste aparelho. Entre novamente.") e o cliente (`src/lib/v2/api.ts`) volta para /login ao receber 401. Uma consulta indexada por pedido; `lastSeenAt` regrava no máximo 1×/hora por sessão (update condicional).
- **Emissão/rotação:** login, setup, set-password e troca de senha geram sid novo + registro + cookie novo. Token legado sem sid (ou com sid sem registro, emitido antes da migração) é aceito e ganha registro no primeiro bootstrap (upgrade transparente, cookie rotacionado quando o sid é novo; resposta do bootstrap anexa o Set-Cookie inclusive no caminho de erro de dados). Caveat de transição: um aparelho só aparece na lista depois do primeiro uso pós-migração; "desconectar outros" antes desse primeiro uso não o alcança (depois, alcança sempre — revogação é por `revokedAt`, nunca delete).
- **Antes da migração ser aplicada (estado atual em produção):** a tabela não existe → o erro (P2021/42P01/42501) é capturado, o app cai para o cookie stateless de antes (login e tudo o mais funcionam, nenhum 500; estado "tabela ausente" em cache de 60s por instância, log uma vez por instância) e a tela de sessões mostra o estado honesto "Registro por aparelho a caminho" — nenhuma lista fingida. Erro de banco de outra natureza na conferência de sessão → 503 amigável (bootstrap do cliente repete 5xx). Sem `DATABASE_URL` (dev local), registros em memória do processo.
- **Troca de senha** (`POST /api/account/change-password` + folha em Segurança): senha atual + nova + confirmação, checklist ao vivo com as mesmas regras do onboarding, bcrypt no banco (`updatePasswordHash` no repositório memória/Prisma), erros amigáveis (atual errada, nova fraca com as regras, confirmação diferente, nova igual à atual), rate limiting no padrão do login com contador próprio (`change-password`, 5 falhas/IP/15min — não bloqueia o login e vice-versa). Sucesso: revoga as outras sessões (inclusive o registro antigo deste aparelho), rotaciona a atual e mostra toast; antes da migração a senha troca igual e o toast não promete desconexão (`sessionsEnabled: false`).
- **Lista/desconectar** (`GET/POST /api/account/sessions`): limite 20, só ativas, recentes primeiro, aparelho atual marcado ("Este aparelho"), último acesso dos outros, desconectar por aparelho e "Desconectar outros aparelhos", ambos com folha de confirmação e toast. O próprio aparelho não se desconecta pela lista (400 amigável; sair é pelo "Sair" do Perfil). O id exposto à tela é o hash — não forja cookie.

#### Migração de sessões — AÇÃO PENDENTE (aplicar com o Meykson)
A VM não aplica migração (sem navegador/token; banco direto inacessível). **Onde:** Supabase, projeto **DB_SETTLE** → **SQL Editor** → New query → colar o conteúdo de `supabase/migrations/20261211_sessions.sql` → Run. É idempotente. SQL pronto para colar:

```sql
CREATE TABLE IF NOT EXISTS "sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceLabel" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "sessions_userId_idx" ON "sessions"("userId");
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'sessions_userId_fkey'
    ) THEN
        ALTER TABLE "sessions"
            ADD CONSTRAINT "sessions_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "sessions" TO dashboard_app;
```

**Depois de aplicada** (ativa sozinha em até ~1 minuto, sem novo deploy): cada login cria registro; quem já estava logado ganha o registro no próximo carregamento, sem entrar de novo; Perfil → Segurança passa a listar os aparelhos de verdade. **Teste:** entrar em 2 aparelhos, abrir Segurança nos dois, desconectar um pelo outro — o desconectado volta para o login ao recarregar; trocar a senha num aparelho e conferir que o outro foi desconectado.

### Tarefa 13 — Excluir conta (só UI; destruição NÃO ligada)
- Na tela Segurança, "Sair da conta" foi substituído por "Excluir conta": ícone de coração quebrado (SVG novo em icons.tsx), card levemente vermelho, fluxo em folha — passo 1 pergunta/confirma (com saída "Manter minha conta" e orientação de usar "Sair" do Perfil), passo 2 exige digitar **EXCLUIR** (botão desabilitado até digitar), passo 3 é a mensagem honesta: a exclusão ainda não foi ativada nesta versão e **nada foi apagado**. Nenhuma chamada de exclusão existe; o ponto de ligação futuro está documentado em `confirmDeleteAccount` no ProfileV2. O "Sair" da tela principal do Perfil foi mantido (não foi removido). **Decisões pendentes do Meykson:** manter também um "Sair" dentro de Segurança? E quando a exclusão real for ativada, apaga os dados financeiros ou só o login?

### Tarefa 14 — Textos e rodapé
- Segurança: "Suas credenciais bancárias não ficam aqui" virou **"A senha do seu banco nunca passa pelo Settle"** + explicação direta (autorização no Open Finance direto com o banco; o app recebe só os dados sincronizados; a senha do banco não é pedida, não passa e não fica guardada).
- "Pluggy" removido de todos os textos visíveis do Perfil (banner do plano, card de credenciais e 3 respostas do FAQ reescritas com naturalidade). Grep final em todo o app: em telas (components/app) só resta comentário interno; o nome sobrevive apenas em código interno/identificadores (fetchPluggyItems, pluggyCount, rotas /api/pluggy/*, lib/pluggy/* com erros internos filtrados pela barreira de mensagens amigáveis), na fonte de receita gravada pelo sync (`source: 'Pluggy'`, dado interno) e dentro do fluxo de conexão (widget), como decidido na entrega 3.
- Rodapés auditados por grep ("Settle · versão 2" existia em 2 lugares: Perfil principal e Configurações): ambos viraram o rodapé de marca `SettleFooter` — logo pequena (logo.ts, creme) + **"Settle · version 1.0.0.2"** + **"Suas contas, resolvidas."** logo abaixo; o mesmo rodapé fecha a tela Segurança. Login/splash já tinham logo+slogan (sem versão) e não foram mexidos.
- "Foto e nome ficam salvos na sua conta" removido do rodapé do Perfil; equivalentes removidos em Dados pessoais ("A foto e os dados ficam salvos na sua conta") e no onboarding ("A foto, o nome e o e-mail ficam salvos na sua conta").

### Verificação
- **Testes puros:** `~/workspace/settle-verify/test-r3-e4.cjs` — **71/71** (regras de senha; deviceLabel iPhone/iPad/Android celular+tablet/Mac/Windows Chrome+Edge/Linux Firefox/sem UA; token com sid/legado/adulterado; hash SHA-256 ≠ sid; vereditos ok/revogado/expirado/outro usuário; throttle de lastSeen; store em memória listar/desconectar/troca revoga outras/limite/touch; detecção de tabela ausente P2021/42P01/42501 × erro de pool; rate-limit com escopo separado; mensagens amigáveis novas × interno barrado).
- **Rotas reais locais** (`api-r3-e4.mjs`, build de produção local, mock + memória, conta de teste descartável): **28/28** — setup emite sid+registro, lista 1→2 aparelhos, desconectar → 401 amigável no bootstrap e em rota de dados, não desconecta a si mesmo, troca de senha (errada/fraca/confirmação/sucesso com rotação e revogação dos outros + cookie antigo), senha antiga recusada/nova entra, logout revoga, sem cookie 401, setup-status pública.
- **Chromium real 390×844** (`verify-r3-e4.mjs`, mock só no harness): **32/32 PASS** — Perfil/Dados pessoais sem banner e sem "Pluggy", rodapé novo com logo nos 3 lugares, Segurança sem "Sair da conta" e com coração quebrado, estado honesto sem tabela, lista real com atual/último acesso, desconectar com confirmação+toast, troca de senha com checklist/erro/sucesso, Excluir conta até a mensagem honesta, FAQ sem "Pluggy", botões críticos sem oclusão (`elementFromPoint`). Screenshots `~/workspace/settle-verify/shots/r3e4-*.png`.
- **Regressões:** test-r3-e1 38/38, test-r3-e2 54/54, verify-r3-e1 17/17, verify-r3-e2 20/20, verify-r3-e3 22/22. Typecheck + build: 0 erros; rotas novas `/api/account/sessions` e `/api/account/change-password` na lista do build.
- **Deploy:** push por snapshot + deploy Vercel READY + alias manual + md5 nos 3 domínios + smoke via `deliver.mjs` — commit/deploy/md5 no relatório da entrega. Produção sobe ANTES da migração de sessões por desenho (fallback stateless + estado honesto); nenhuma rota autenticada real foi provada contra o banco de produção da VM (sem a senha do Meykson).
- **Pendências exatas:** (1) aplicar a migração de sessões no Supabase DB_SETTLE (SQL acima) e testar login em 2 aparelhos + desconectar + troca de senha revogando o outro; (2) no celular, antes da migração: Dados pessoais sem banner, Segurança com estado honesto, trocar a senha de verdade (vale já, mesmo sem a tabela), fluxo Excluir conta até a mensagem honesta, rodapé novo, FAQ; (3) decisão do Meykson sobre Excluir conta (manter "Sair" também em Segurança? apagar dados financeiros ou só login?) antes de ligar a destruição real.

## 8.7 Ajuste pós-rodada 3 — anel de limite, excluir manual, cartão conectado, categorias, conexão e investimentos (2026-12-11)

Relatos do teste no celular após a rodada 3 e após a primeira conexão Open Finance (Nubank conta + cartão Ultravioleta). Processo novo pedido pelo Meykson durante a rodada: verificar localmente por tarefa e push/deploy/alias uma única vez no fim. As tarefas 1–3 já tinham sido publicadas antes da mudança (commits `d8b320e8`/`b9635c7b`/`f10768e4`); as tarefas 4–11 foram verificadas localmente e sobem no push/deploy único que inclui esta seção (hash final no relatório da entrega, pois este arquivo vai no mesmo push).

### Tarefa 1 — Mapa de caixas substituído pelo anel de limite
- Removidos `AtmMap.tsx`, CSS do mapa, Leaflet/`@types/leaflet`, CDNs/tiles/Overpass da CSP e geolocalização da Permissions-Policy (`geolocation=()`).
- Anel no mesmo espaço em Cartões, só com dados já carregados: limite total, consumido, disponível e percentual; estado vazio honesto; consumo de cartão sem limite informado não é escondido; disponível negativo é exibido sem maquiagem. A tarefa 4 refinou a fonte para o limite ajustado quando existe.

### Tarefa 2 — Excluir movimentação manual
- Origem explícita e segura: manual só quando `pluggyId` vazio **e** id `tx-manual-*` (importado antigo tinha `pluggyId` nulo); sync passa a persistir `pluggyId`. UI recebe só `manual?: boolean`, nunca o id do provedor.
- `DELETE /api/transactions/[id]` autenticado, escopado ao dono, só manual; importado → 403 amigável, inexistente/outro dono → 404, sem auth → 401. Apaga transação + overrides/flags dela em transação; regra aprendida genérica por descrição é mantida.
- UI na edição com confirmação (descrição/valor/data), otimista com rollback completo, toast, revalidação do bootstrap; importado não tem a ação, só explicação curta.

### Tarefa 3 — Valor centralizado verticalmente
- Causa: `.v2 .tx { align-items:flex-start }`. Correção na raiz para `align-items:center`; classe compartilhada por Movimentações, recentes da Home e Busca. Medição em Chromium: diferença de centro ≤0,51px, inclusive descrição longa.

### Tarefas 4–6 — Cartão conectado, banco identificado, layout
- Detalhe conectado sem edição de fecha/vence (servidor também recusa PATCH de ciclo); manual continua editável. Ciclo derivado de faturas → `balanceCloseDate/balanceDueDate` → padrão das transações; fechamento ausente é dito honestamente, estimativa só interna de cálculo.
- Limites com os nomes pedidos: **Limite total** (`creditLimit`) e **Limite ajustado** (`customizedLimitAmount`, só quando existe); consumido + disponível fecham com o ajustado. Caso real: total R$ 42.500,00, ajustado R$ 17.253,00, consumido R$ 10.424,24, disponível R$ 6.828,76. Lista, detalhe, anel e Home usam o mesmo limite efetivo (ajustado quando existe, teto real de uso). Pagamento mínimo e finais principal/adicional exibidos.
- Sync grava limites/mínimo/adicionais/banco/código/ciclo; cartão legado dispara uma atualização automática silenciosa ao abrir Cartões. Saldo da conta-cartão (dívida) não soma mais como saldo em contas/patrimônio.
- `src/lib/banks.ts`: identificação por código de compensação → instituição/marketingName/conector → nome do cartão; grandes bancos/fintechs cobertos, desconhecido com skin padrão + iniciais, sem logo errado. Ultravioleta: card preto, logo Nubank legível, “Nubank Ultravioleta”, “Mastercard Black”. Manual mantém cor escolhida.
- Layout do card em grade e sync-card empilhado, sem quebra bagunçada em 390px.
- Migração pendente: `supabase/migrations/20261211_connected_card.sql` (idempotente; app funciona antes, separação total × ajustado aparece após aplicar + sync).

### Tarefas 7–9 — Categorias padrão que aprendem, linha limpa, sem zoom
- Só as 12 categorias padrão existem; seletor e servidor recusam fora do padrão. `mapBankCategory()` mapeia correspondência clara pt/en; ambíguo (Outros do banco, transferência/Pix, pagamento de fatura, investimento, taxas, serviços) cai na fila. Rótulo cru do banco nunca é exibido como categoria, só como pista na revisão.
- Precedência na leitura: escolha manual > regra aprendida > mapeamento claro > fila “A categorizar” (estado âmbar, não selecionável, sem meta; totais fecham). Fila com contador discreto em Movimentações e revisão um por vez com progresso, pular/sair; categorizar resolve iguais pendentes e aprende regra descrição→categoria com critério anti-genérico documentado. Sync não desfaz escolha nem regra.
- Migração pendente: `supabase/migrations/20261211_category_rules.sql` (`recurrence_rules.category`); antes dela, aprendizado persiste via overrides e é derivado na leitura.
- Sugestões de recorrência recolhidas por padrão; linha sempre mostra lançamento e valor. Inputs focáveis ≥16px em todo o app (auditoria automatizada), viewport sem `maximumScale`/`userScalable=false`; zoom final só se prova no Safari real.

### Tarefa 10 — Conexão Open Finance mais direta
- Props conferidas nos tipos instalados: `selectedConnectorId`, `connectorIds`, `forceOauthInBrowser`, `allowFullscreen`, `countries`, `language`. Servidor descobre o conector MeuPluggy por nome exato normalizado fora de sandbox (ou env `PLUGGY_MEU_CONNECTOR_ID`), com cache só de sucesso; falha degrada para seleção normal sem pré-seleção falsa.
- Widget com `selectedConnectorId` + `connectorIds:[id]` + `forceOauthInBrowser:false` + `allowFullscreen:false` + `countries:['BR']`, no modal centralizado sobre Cartões; cancelar → toast branco.
- Limite documentado: termos do widget e login/autorização Meu Pluggy continuam exigidos no fluxo gratuito; seleção direta de banco sem esse login é produção paga. Popup OAuth nasce no iframe do widget e no Safari pode virar outra guia — fora do nosso controle; retorno salva+sincroniza.

### Tarefa 11 — Investimentos no padrão Meu Pluggy
- Sync espelha todas as posições em `investment_positions` com os campos do padrão; leitura/bootstrap só ACTIVE com saldo > 0 em BRL, maior primeiro, campos enxutos. Resgatada/zerada/pendente fora de lista, total e contagem.
- Por posição: nome curto subtype+emissor, saldo, aplicado, rendimento bruto derivado `amount − amountOriginal` (reserva `amountProfit`), impostos à parte, líquido quando difere, taxa legível (CDI/IPCA+/prefixado/Selic), vencimento, isenção. Null vira ausente, nada inventado.
- Sem dupla contagem: `automaticallyInvestedBalance` já está no saldo da conta; conta INVESTMENT de item com posição contável é substituída pelas posições; sem posição, mantém saldo da conta. `computeWealth` único em Home, Patrimônio/Investimentos, Análise, deck e Fluxo de Caixa (definição de saldo real unificada; legendas de Análise/deck corrigidas para fechar com bens físicos).
- Migração pendente: `supabase/migrations/20261211_investment_positions.sql` (idempotente, FK + GRANT ao `dashboard_app`); antes dela leitura `[]`/escrita `null` honesto e app funciona como antes.

### Verificação e pendências
- Typecheck/build 0 erros em cada entrega local. Testes: anel 22/22; excluir/alinhar rotas 22/22 + 10/10 e Chromium 23/23; conectado puros 56/56 e Chromium 25/25; categorias puros 57/57 e Chromium 27/27; investimentos/conexão puros 58/58 e Chromium 21/21; regressões r3 e1/e2/e4 verdes. Screenshots `~/workspace/settle-verify/shots/r37-*.png`.
- Migrações a aplicar no SQL Editor do Supabase DB_SETTLE (app funciona antes, cada uma ativa sem novo deploy): sessões (`20261211_sessions.sql`, da rodada 3), cartão conectado, category_rules e investment_positions. Depois, sincronizar em Cartões.
- Teste no celular é o gate: anel e cartão Nubank reais, excluir manual real, importado sem excluir, fila de categorização real, busca sem zoom no Safari, conexão caindo direto no MeuPluggy e retorno do OAuth, posições CDB reais sem resgatadas e total batendo com a Home. Nenhuma rota autenticada contra o banco real foi provada da VM.

## 8.8 Ajuste pós-rodada 3.7 — skin Ultravioleta, card de Cartões e auditoria de ciclo (2026-12-11)

Relatos do teste no celular após a primeira conexão (Nubank conta + Ultravioleta fecha 03/vence 10) e após as 4 migrações aplicadas. Processo: verificação local por tarefa, push/deploy/alias/smoke uma única vez no fim.

### Tarefa 1 — Skin específica do Nubank Ultravioleta
- Correção do Meykson: Ultravioleta é **roxo escuro com degradê**, não preto. `ULTRAVIOLET_GRADIENT` em `src/lib/banks.ts`: `#5e1a96 → #38105f → #1c0533`, bem mais escuro que o roxo do Nubank comum (`#9c4dff→#820ad1→#5b0a99`, intacto); logo Nubank branco com contraste 10,17:1 sobre o stop mais claro.
- Identificação automática `isNubankUltraviolet(bank, cardName, variant)`: banco Nubank (código 260/Nu Pagamentos) e (nome `ultraviolet-black`/`Ultravioleta` ou nível BLACK); Platinum/Gold explícito vence "Black" contraditório; Black de outro banco não vira Ultravioleta. Usada em `src/lib/pluggy/mapper.ts` e `src/components/v2/cardLogos.tsx`.
- Cartão já conectado não precisa reconectar: skin derivada na leitura do `gradient: 'nubank-ultraviolet'` gravado (ou nome/variant); lista, Home e detalhe mudam com o deploy.

### Tarefa 2 — Card da lista de Cartões redesenhado
- `.card-tile` em `src/components/v2/CardsV2.tsx` + `cards.css`: o ciclo não divide mais linha com o valor (era o truncamento "fecha 03 · vence 10 · limite...").
- Cabeçalho: mini-card com skin/logo + nome (Sora) + bandeira/nível/final + chevron. Grade 2 colunas: **Consumido** (+ % do limite efetivo) × **Limite total** (+ "ajustado" quando existe; só ajustado é rotulado como tal; nenhum número inventado, %/barra sempre sobre o limite efetivo). Barra de uso. Linha curta **FECHA dia X · VENCE dia Y**. Rodapé conectado: "Conectado via Open Finance" e "Última sincronização" cada um em sua linha.
- Manual sem limite/ciclo: "não informado"/"a definir", sem barra nem %, estado honesto. Alturas em 390px: conectado 240px, manual com limite 183px, manual sem limite 204px. Home mantém a linha compacta com a skin nova; detalhe, anel, botão único e sync intactos; valores respeitam "ocultar valores".

### Tarefa 3 — Ciclo × Total a pagar: auditoria (sem mudança de comportamento)
- Auditoria somente-leitura em `~/workspace/settle-verify/audit-ciclo-total-a-pagar.md`. Veredito: o cálculo já segue o modelo do Meykson (cartão pela fatura que **vence** no mês; conta sem vencimento pelo mês do lançamento); o desencontro é o mês de referência da Home e a semântica de "a pagar" (obrigação do mês, não restante — fatura já paga continua no total e o Saldo previsto a subtrai de novo).
- Achados: bases divergentes na mesma tela (categorias/"Fatura atual" pelo ciclo que fecha × Total pelo que vence); pagamento de fatura na conta conectada pode dobrar com a fatura (risco nº 1 ao conectar mais cartões, sem filtro hoje); valor da fatura do banco é descartado e reconstruído das transações; clamp fecha 31/vence 29 pode fazer uma fatura sumir do Total; Fluxo de Caixa/"Comprometido 6 meses" já estão na regra estrita.
- Aguardando definição do Meykson: (A) hero da Home no mês corrente (mês selecionado × próximo vencimento × restante a partir de hoje); (B) obrigação do mês × restante não pago; (C) alinhar categorias/"Fatura atual" ao vencimento ou rotular o ciclo; (D) exceção da conta manual com dia fixo. Nada implementado até ele responder.

### Verificação e pendências
- Typecheck/build limpos. Puros: `test-r38-ultraviolet.cjs` 28 ok, `test-r37-connected.cjs` 56 ok. Chromium 390px: `verify-r38-card-tile.mjs` 20 PASS (zero truncamento nos textos essenciais, elementFromPoint nos tiles/botões, anel coerente), `verify-r37-connected.mjs` 25 PASS. Screenshots `~/workspace/settle-verify/shots/r38-*.png`.
- Teste no celular é o gate: tom do roxo escuro degradê vs cartão físico, altura do tile conectado, e as decisões A–D da Tarefa 3. Nenhuma rota autenticada contra o banco real foi provada da VM.

## 8.9 Total despesas pelo ciclo, limites, zoom, Movimentações pelo ciclo e investimentos (2026-12-11)

Relatos do teste no celular após a §8.8 e definição fechada do Meykson: ele recebe perto do dia 05 e paga com isso o consumo do mês anterior; o cartão fecha dia 03 e a partir daí tudo entra na próxima fatura; lançamento sem vencimento/ciclo (manual/conta) fica no mês do lançamento. Processo: verificação local por tarefa, push/deploy/alias/smoke uma única vez no fim. As 4 migrações de 2026-12-11 já estavam aplicadas.

### Tarefa 1 — Home "Total despesas [mês]" + saldo previsto com receita
- **Total despesas(M)** (mês de consumo, fonte única no motor `expenseTotals`): por cartão, a fatura que **vence em M+1** (fecha 03/vence 10 → dezembro = ciclo 04/dez–03/jan, vencido 10/jan; cartões com fechamentos diferentes contribuem cada um sua fatura que vence em M+1); conta/manual/órfão pelo mês do lançamento; parcela de cartão no ciclo da fatura sem dobrar; fixa fora de cartão no mês; fixa no cartão não soma de novo.
- **Dia do fechamento:** compra em 03/dez entra na fatura que fecha nesse dia (vence 10/dez, despesa de novembro); ciclo novo começa 04/dez — regra dos dados do banco (`billClosingDate`/`billForecast`). A frase "a partir do dia 03 tudo entra na próxima" foi interpretada assim; confirmar com o Meykson se ele quis ≥03 na próxima fatura (mudaria a fronteira e divergiria da fatura do banco).
- **Pagamento de fatura não dobra** (risco nº 1 da auditoria): débito de conta reconhecido só por critério fechado (categoria crua exatamente "pagamento de fatura"/"credit card payment" ou descrição no padrão fechado, sem sufixo de/do/da; nunca manual, nunca categorizado por ele, só com cartão no app); continua listado em Movimentações como "não soma", fora de total/categorias/timeline/ritmo/maiores gastos.
- **Saldo previsto = saldo atual + receita prevista − total despesas**, parcelas rotuladas no slide. Receita prevista só de crédito fixo/recorrente cadastrado ainda a receber (já recebida no mês = 0, não dobra; sem cadastro = 0 honesto). Não existe UI própria de cadastro de receita fixa — hoje é a flag fixa/recorrente no lançamento.
- Consistência: Home, categorias/Gasto do mês (`spendTotal === totalExpenses`), histórico, Análise, Fluxo (`committed`) e Comprometido 6 meses na mesma definição. Bases de caixa rotuladas: timeline "Próximos vencimentos" (o que vence no mês) e total mensal de Parcelas (mês-calendário da parcela).

### Tarefa 4 — Movimentações pelo ciclo (só despesas)
- Bootstrap entrega `transactionsForExpenseMonth` do motor: despesa de cartão do ciclo consumido no mês; receita/conta/manual pelo lançamento. Rótulo discreto da janela por cartão ("Nubank Ultravioleta · ciclo 04/dez–03/jan") e reconciliação na tela: despesas listadas + fixas + parcelas sem lançamento = Total despesas. Filtros/busca/edição/exclusão/categorização sobre esse conjunto, ordenação por data mantida.

### Tarefa 2 — Limites "não informado" indevido
- Causa raiz em cadeia: cartão gravado antes da migração `connected_card` (colunas novas nulas, fallback legado mascarava); auto-sync ao abrir Cartões com gatilho estreito demais (`limit <= 0 || !bankKey`), falha silenciosa e item marcado como tentado pela sessão inteira; UI afirmava "não informado pelo banco" sem sync pós-migração, duplicado no tile e no detalhe, disponível como "—".
- Correção: `src/lib/card-limits.ts` (necessidade de sync por qualquer campo ausente, estados known/pending/syncing/failed/not-informed, fusão que preserva em payload silencioso e remove ajustado retirado); sync grava total/ajustado/consumido/disponível/mínimo/adicionais no cartão já conectado, sem reconectar; falha visível e reabrir Cartões tenta de novo; "não informado pelo banco" só após sync concluído com campos ainda ausentes, uma vez por contexto; disponível no tile, detalhe e anel coerentes. Caso real: total R$ 42.500,00, ajustado R$ 17.253,00, consumido R$ 10.424,24, disponível R$ 6.828,76.

### Tarefa 5 — Investimentos não vieram
- Causa raiz: página de Patrimônio/Investimentos já existia e adequada; posições só gravam num sync, o último foi antes da migração `investment_positions` (gravou null) e nada disparava novo sync; vazio dizia "BTG e XP · A CONECTAR" mesmo conectado, sem ação.
- Correção: abrir Patrimônio conectado sem posições dispara uma sincronização automática (sem polling; falha tenta ao reabrir; botão "Sincronizar investimentos" sempre visível quando conectado); vazio honesto por estado; sync sem posições não finge sucesso. Sem reconectar; só ACTIVE com saldo na lista/total, sem dupla contagem.

### Tarefa 3 — Zoom no Safari
- Causa raiz: a §8.7 media a fonte com a tela assentada; o zoom nascia no instante do foco com tamanho efetivo <16px — toque que foca encolhia o campo (`.search-pill:active` scale .90 = 14,4px; `select.chip` .94 = 15,0px), foco automático aos 380ms no meio da animação do overlay (0,58s), animações de tela com scale, 16px sem margem, double-tap zoom liberado (`touch-action:auto`) e nenhuma restauração pós-teclado (nenhum `blur()` no app).
- Correção sem travar a escala: fonte 17px em todo campo que abre teclado; sem scale no toque que foca; `screenIn`/`fadeUp` sem scale; busca foca aos 700ms e desfoca ao fechar; `touch-action:manipulation` em body/botões/campos/sheet/overlay; `-webkit-text-size-adjust:100%`; blur ao fechar sheet e `ViewportGuard` restaurando scroll ao fim do foco/teclado. `maximum-scale`/`user-scalable=no` NÃO aplicado (trade-off de acessibilidade registrado; decisão do Meykson se quiser travar em 100%). Ressalva: campos dentro do iframe do widget de conexão são cross-origin, fonte não controlável daqui.

### Verificação e pendências
- Typecheck e build de produção limpos na integração. Puros: r39-despesas-ciclo 41, r39-limits-investments 50, regressões r3-e1 38, r3-e2 54, r3-e4 71, r37-categories 57, r37-connected 56, r37-investments 58, r38-ultraviolet 28 — todos verdes. Chromium 390px: r39-despesas-ciclo 10 PASS, r39-limits-investments 32/32, r39-zoom 13/13 (46 campos a 17px efetivos). Screenshots `r39-*.png` em `~/workspace/settle-verify/shots/`. Carrossel conferido nos screenshots: centrado (Tailwind preflight = border-box; alerta do worker era falso positivo). Regressões conhecidas não desta rodada: verify-r37-categories-moves-zoom 26/27 (oclusão marginal do card da fila sob a tabbar) e verify-r37-limit-ring 21/22 (asserção obsoleta do tile antigo).
- Teste no celular é o gate: Home "Total despesas dezembro" e saldo previsto com as parcelas; Movimentações com rótulo do ciclo e soma fechando; abrir Cartões e limites aparecerem sozinhos com disponível; abrir Patrimônio e CDBs ativos aparecerem sozinhos; busca/select/double-tap/fechar sheet sem zoom no Safari. Confirmar a fronteira do dia do fechamento (compra em 03/dez). Nenhuma rota autenticada contra o banco real foi provada da VM.

## 8.10 Animação de carregamento, Movimentações sem textão e diferença do Total despesas (2026-12-11)

Relatos do teste no celular após a §8.9: números em 0 enquanto os dados do banco não chegam (parecendo erro); Movimentações com texto explicativo demais e precisando mostrar a fatura do ciclo atual; "Total despesas dezembro" R$ 10.067,47 × fatura até o momento R$ 4.899,66. Processo: verificação local por tarefa, push/deploy/alias/smoke uma única vez no fim.

### Tarefa 3 — Diferença do Total despesas: bases diferentes + bugs reais
- A maior parte era comparação de bases: a fatura do banco é só o lançado do ciclo até o momento; o Total despesas é o ciclo completo conhecido (lançado − estornos + parcelas do ciclo a lançar) + conta/manual do mês + fixas — e nada disso estava visível em valores na Home.
- Bugs corrigidos: pagamento de fatura com sufixo do banco ("do Nubank") dobrava; estorno/crédito no cartão não abatia a fatura reconstruída ("Pagamento recebido" continua sem abater, quita o ciclo anterior); parcela podia dobrar (descrição divergente entre transação e definição; definição duplicada de syncs antigos).
- `summaryFor` expõe `expenseBreakdown` exato e a Home mostra decomposição curta em valores sob o total (cartão/ciclo, conta/manual, fixas, parcelas a lançar e estornos quando houver). Categorias e Movimentações usam a mesma fatura (fonte única).
- Decisão mantida: hero continua ciclo completo conhecido (Saldo previsto/Comprometido precisam do compromisso inteiro); confirmar com o Meykson se prefere fatura parcial no hero. Se o dado real tinha os padrões corrigidos, o total de dezembro cai após o deploy — conferir a decomposição no celular.
- Prova: `test-r310-total.cjs` reproduz R$ 4.899,66 → R$ 10.067,47 decomposto centavo a centavo (31/31); regressões puras verdes.

### Tarefa 2 — Movimentações limpa, fatura do ciclo atual
- Removidos os dois parágrafos explicativos da §8.9 (ciclo/reconciliação) e o CSS `.mv-note`. No lugar, indicador curto por cartão sob o seletor de mês: "FATURA ATUAL · VENCE 10/JAN / Nubank Ultravioleta — valor" (exato do `expenseBreakdown`); fora do mês corrente, "Fatura de {mês}". Lista do ciclo, filtros/busca/edição/exclusão/categorização intactos. Chromium 390px 32/32, screenshots `r310-movimentacoes-*.png`.

### Tarefa 1 — Animação enquanto os dados não chegam
- Novo `LoadingValue` + `loading.css`: carregando = skeleton/shimmer vidro+menta com largura reservada; erro sem dado = "—" discreto; pronto = número entrando com opacity+translateY (sem scale/zoom); sincronizando com valor conhecido = brilho sem esconder/zerar; barras indeterminadas e arco do anel girando. Aplicado em Home (carrossel, decomposição, patrimônio, cartões, vencimentos, recentes, categorias), Movimentações (totais, fatura, lista), Cartões (tile, detalhe, anel, conexões; limite ausente com sync pendente = skeleton, não "não informado") e Patrimônio/Investimentos (conectado sem posições sincronizando = skeleton, nunca R$ 0,00). Zero só quando o dado real é zero; mês em cache sem skeleton; reduced-motion e ocultar valores respeitados. Nenhuma chamada nova, sem polling.
- Chromium 390px 34/34 (sem salto de layout medido, zero real e erro distintos), screenshots `r310-loading-*.png`. Fora do escopo: aba Análise ainda mostra zeros com "Carregando seus dados…" durante o carregamento; pref "ocultar valores" salva não é aplicada na abertura (pré-existente, descoberto no teste).

### Verificação e pendências
- Typecheck e build de produção limpos na integração; puros e Chromium das três tarefas verdes (acima).
- Teste no celular é o gate: decomposição do Total despesas batendo com o banco linha a linha; Movimentações limpa com fatura atual; abrir o app e trocar de mês sem zeros fingindo erro; limites/investimentos sincronizando com animação. Nenhuma rota autenticada contra o banco real foi provada da VM.

## 8.11 Total despesas até o momento, fatura atual exata e lista do ciclo completa (2026-12-11)

Decisão do Meykson, substituindo a base de ciclo completo da §8.10: "quero o ciclo do periodo ou seja até o momento, o ciclo completo não faz sentido! os valores de parcelas, eu vejo em parcelas que é o que estaria em aberto nos proximos ciclos" e "eu quero ver 4899.66 e todas as movimentacoes do ciclo! para que os calculos façam sentido! arrume para mim".

- **Hero até o momento:** Total despesas(M) = fatura do ciclo consumido em M já lançada até o momento (lançado − estornos, **sem parcelas do ciclo a lançar**) + conta/manual/órfão do mês + fixas fora de cartão do mês. No caso dele: R$ 5.099,66 − R$ 200,00 = fatura atual R$ 4.899,66; + R$ 2.167,81 + R$ 2.150,00 = R$ 9.217,47. Motor: `invoiceDetail.postedTotal` (lançado − estornos) é a base do hero; `expenseTotals.totalCards/totalExpenses` usam `postedTotal`, e expõem `installmentsToPostTotal` + `committedTotal` (hero + parcelas a lançar) para a base de compromisso.
- **Saldo previsto na mesma base:** saldo atual + receita prevista do mês − total despesas até o momento. Decomposição sob o total sem a linha "inclui parcelas do ciclo a lançar" (removida); a linha de cartão/ciclo é a fatura atual exata, o mesmo valor da "Fatura atual" de Movimentações. Correção visual junto: slide do carrossel com largura fixa de 100% — a linha longa da decomposição esticava o slide e cortava o valor à direita em 390px.
- **Parcelas só onde são compromisso futuro:** Parcelas (abertas/a lançar) e projeções — Fluxo de Caixa e Comprometido 6 meses seguem com `committed` = hero + parcelas a lançar do ciclo (dezembro do caso: R$ 10.067,47), agora rotulados como compromisso e explicitamente diferentes do hero ("Na Home, o Total despesas é só até o momento"). Timeline de vencimentos (base de caixa) mantém o compromisso completo da fatura que vence. Categorias, "Gasto do mês", histórico e Análise na base até o momento (bucket "Compras parceladas" de parcelas sem lançamento removido; parcela já lançada conta na categoria dela; ritmo da Análise abate estornos).
- **Lista do ciclo completa e somando a fatura:** lançamento de cartão, débito **ou crédito**, segue a janela do ciclo em `transactionsForExpenseMonth` (fonte única). Antes o estorno seguia o mês do lançamento: estorno de 01–03/jan sumia da lista de dezembro e o de 02/dez sobrava nela. Agora débitos do ciclo − estornos listados = fatura atual, centavo a centavo; + conta/manual listados + fixas = Total despesas. "Pagamento recebido" continua listado, rotulado "pagamento recebido · não soma" e fora dos totais de Movimentações (antes inflava Entradas); idem pagamento de fatura na conta.
- **Verificação:** novo `test-r311-ate-o-momento.cjs` 45/45 (cenário exato, bordas 03/dez fora, 04/dez dentro, 03/jan dentro, 04/jan fora, estorno 02/jan dentro abatendo, parcela lançada dentro, soma da lista = R$ 4.899,66, committed − hero = R$ 850,00). Regressões puras atualizadas para a nova base onde codificavam a antiga (r39, r310, r3-e1) e todas verdes: r3-e1 41, r3-e2 54, r3-e4 71, r310 33, r37-categories 57, r37-connected 56, r37-investments 58, r38 28, r39-ciclo 41, r39-limits 50. Typecheck e build limpos. Chromium 390px `verify-r311-ate-o-momento.mjs` 25/25, screenshots `r311-home-ate-o-momento.png` e `r311-movimentacoes-fatura-atual.png` em `~/workspace/settle-verify/shots/` (mock só no harness).
- **Pendências:** sem push/deploy nesta tarefa (coordenador faz o único no fim da rodada); teste no celular é o gate — Home com R$ 4.899,66 na linha do cartão e Movimentações com todas as compras do ciclo somando esse valor. Nenhuma rota autenticada contra o banco real foi provada da VM.

## 8.12 Lógica genérica de ciclo provada: qualquer cartão, conservação total (2026-12-11)

Esclarecimento do Meykson: R$ 4.899,66 era só a referência do banco naquele momento — conforme compras e recorrentes forem debitados, o valor muda. O garantido é a LÓGICA: cálculos mostrando exatamente o que está no banco, sempre por ciclo, genérica para quando ele adicionar outros cartões. Esta seção é a definição conferível; a prova é `test-r312-dois-cartoes.cjs` (53/53, mock só no harness).

### A lógica, cartão a cartão (nada hardcoded de um banco)
- **Cada cartão carrega seu próprio fechamento/vencimento** (`closeDay`/`dueDay` vindos do banco no sync, ou cadastrados no cartão manual). O motor (`engine.ts`) e a matemática de ciclo (`billing.ts`) só leem esses dois dias do cartão em questão — não existe dia 03, dia 10 nem nome de banco em cálculo nenhum (auditoria §8.12 abaixo). Banco identificado (nome/logo/cor) é só apresentação, a partir de uma tabela genérica de bancos.
- **Ciclo de um cartão:** a fatura do mês M cobre do dia seguinte ao fechamento de M−1 até o dia do fechamento de M (compra NO dia do fechamento entra na fatura que fecha nesse dia, como no banco). Vencimento: `dueDay` no mesmo mês se `dueDay > closeDay`, senão no mês seguinte. Fechamento 29–31 em mês curto: vale o último dia do mês (clamp), e o ciclo seguinte começa no dia seguinte — sem buraco nem sobreposição.
- **Total despesas(M) até o momento** = soma, por cartão, da **fatura atual do ciclo que vence em M+1** + débitos de conta/manual/órfão **lançados em M** (sem ciclo) + fixas fora de cartão. Exemplos no mesmo dezembro: cartão fecha 03/vence 10 contribui o ciclo 04/dez–03/jan (vence 10/jan); cartão fecha 20/vence 27 contribui 21/dez–20/jan (vence 27/jan) — compra de 01–20/dez nesse cartão é despesa de novembro, porque a fatura dela vence 27/dez. Cada cartão contribui exatamente uma fatura por mês de despesas.
- **Fatura atual de cada cartão** = débitos lançados do ciclo até o momento − estornos/créditos do ciclo (parcela já lançada entra como débito; parcela ainda a lançar fica fora — Parcelas/projeção, compromisso). É o mesmo número que o banco mostra como fatura atual e muda conforme novos lançamentos entram. "Pagamento recebido" não abate (quita o ciclo anterior); "pagamento de fatura" na conta não soma (a fatura já contou pelo ciclo) — os dois continuam listados em Movimentações como "não soma".
- **Movimentações(M)** lista, por cartão, todos os lançamentos (débito e crédito) da janela do ciclo dele + conta/manual/órfão lançados em M. Débitos listados − estornos listados = fatura atual de cada cartão; somando os cartões + conta/manual listados + fixas = Total despesas(M), centavo a centavo.
- **Conservação:** cada lançamento cai em exatamente um ciclo/mês — somando o Total despesas de todos os meses de um período longo, cada despesa aparece exatamente uma vez (idem a base de caixa: somando as faturas que vencem mês a mês). Provado com 615 lançamentos em 6 cartões (fecha/vence 03/10, 20/27, 31/30, 29/29, 28/05, 01/08), bordas de fechamento, estornos, parcela lançada, fevereiro com clamp e virada de ano: Σ 30 meses fecha com Σ lançamentos e cada lançamento aparece em exatamente 1 mês de Movimentações. E a bijeção fatura↔mês de vencimento foi varrida para os 31×31 pares fecha/vence possíveis.
- **Cartão novo conectado:** entra com o fechamento/vencimento dele e passa a contribuir sua fatura atual ao Total despesas e sua janela a Movimentações; os cartões existentes não mudam em nada (provado: fatura do cartão A idêntica com e sem o cartão B no dataset). Conta nova idem: débitos pelo mês do lançamento. Se o banco não informar o fechamento, o cálculo usa estimativa documentada (7 dias antes do vencimento) e a tela diz "fechamento não informado pelo banco" — nunca apresenta estimativa como fato; quando o sync revelar o dia real, a estimativa sai sozinha.

### Auditoria de hardcode e correções desta rodada
- **Motor/UI de ciclo: nenhum hardcode de Nubank/03/10.** Nomes de banco aparecem só na tabela genérica de identificação visual e em exemplos de texto; "Pluggy" não aparece em texto renderizado (só comentários/identificadores internos e dentro do widget de conexão). Constantes pessoais restantes, fora do ciclo: `INCOME_DAY = 5` (dia de receita da timeline, modelo declarado do Meykson) e o fallback de ciclo desconhecido acima.
- **Bug real de conservação corrigido** (`billing.ts`): cartão fecha 29–31/vence 29–31 tinha, pelo clamp de fevereiro, duas faturas vencendo no mesmo mês e nenhuma no seguinte — o Total despesas dobrava uma fatura e perdia outra (ex.: fecha 31/vence 30, fatura de fevereiro contada em janeiro E fevereiro, a de janeiro nunca). Correção: o mês de vencimento é deslocamento fixo do par (closeDay, dueDay) sem clamp — bijeção para qualquer par. Cartões comuns (03/10, 20/27, 28/05…) não mudam em nada.
- **Dia inventado removido** (`db.ts`/`mock.ts`): conta fixa criada ao confirmar sugestão nascia com `day: card?.dueDay ?? 10` (dia 10 fixo, e dia 0 se o cartão não tinha vencimento). Agora o dia é o dia modal em que a cobrança realmente cai nos lançamentos que geraram a sugestão.
- **FAQ genérico** (`ProfileV2.tsx`): "O Nubank fecha no dia 1" e "fecha dia 3, por exemplo" viraram explicação genérica (exemplo fecha 20/vence 27, até o momento igual ao banco, cartão novo não muda os outros).

### Verificação
- Novo `test-r312-dois-cartoes.cjs` 53/53: dois cartões no mesmo mês (faturas A R$ 1.950,25 e B R$ 1.450,00, Total despesas dez R$ 4.750,76 centavo a centavo, lista por cartão somando cada fatura, bordas nov/jan e virada de ano, cartão novo sem efeito nos outros), bijeção 31×31 e conservação 30 meses/615 lançamentos.
- Regressões puras verdes: r3-e1 41, r3-e2 54, r3-e4 71, r310 33, r311 45, r37-categories 57, r37-connected 56, r37-investments 58, r38 28, r39-ciclo 41, r39-limits 50. `tsc --noEmit` e build de produção limpos.
- Chromium 390px `verify-r312-faq-generico.mjs` 8/8 (FAQ novo, Home intacta 9.217,47/4.899,66, sem "Pluggy", sem overflow), screenshot `r312-faq-generico.png` em `~/workspace/settle-verify/shots/`.
- Sem push/deploy nesta tarefa (coordenador faz o único no fim da rodada — há mudança de código, então precisa); teste no celular é o gate. Nenhuma rota autenticada contra o banco real foi provada da VM.

## 8.13 Ciclo em qualquer mês, recorrência com prazo e exclusão com escopo, zoom travado em 100% (2026-12-11)

Três tarefas na mesma rodada/push único do coordenador (junto com a §8.12, ainda não pushada). O Meykson vai testar página por página, parcelamento por parcelamento e despesas fixas dentro do cartão.

### Tarefa A — Ciclo sempre, em qualquer mês
- **Já existia e foi provado mês a mês:** Home (Total despesas/decomposição), Movimentações (lista do ciclo + indicador de fatura por cartão), categorias/histórico/Análise e projeção já derivavam do ciclo do mês selecionado para cada cartão (fatura que vence em M+1), com pagamento de fatura/pagamento recebido listados como "não soma". Navegar para trás mostra o ciclo fechado daquele mês; para frente, o ciclo daquele mês.
- **Bug corrigido:** o detalhe do cartão mostrava "Fatura atual" com o ciclo que **fecha** no mês selecionado (em dezembro, fecha 03: ciclo 04/nov–03/dez) somando parcelas a lançar — divergia da fatura atual da Home/Movimentações (04/dez–03/jan, até o momento). Agora `summary.cards` expõe `expensePostedTotal/expenseCycle*/expenseDueDate` (ciclo de consumo do mês) e o detalhe mostra esse valor, rotulado "Fatura atual" só no mês corrente e "Fatura de {mês}" fora dele. `invoiceTotal` (ciclo que fecha) segue só como base de limite manual. Rótulo da fatura em Movimentações encurtado (mês sem ano) para não sobrepor o valor.
- **Prova:** `test-r313-ciclo-recorrencia.cjs` navega out/26–mar/27 com dois cartões (fecha 03/vence 10 e fecha 20/vence 27): fatura de cada mês = soma das movimentações listadas daquele ciclo por cartão, total fecha, categorias = total, detalhe = decomposição, conservação (nenhum lançamento em 2 meses; Σ meses = Σ lançamentos), pagamento de fatura listado sem somar em todo mês.

### Tarefa B — Recorrência mensal com prazo e exclusão com escopo
- **O que existia:** `fixed_bills` sem janela (valia para todo mês passado/futuro), exclusão apagava o cadastro inteiro (reescrevia meses passados), fixa no cartão sumia da projeção quando ainda não lançada, fixa fora do cartão dobrava quando o débito real já existia, listas mostravam todas as contas em qualquer mês.
- **Modelo:** ocorrência mensal no mês de **consumo** com `startMonth` (cadastro novo nasce no mês selecionado; legado sem início vale desde sempre; sugestão confirmada nasce no primeiro mês detectado), `endMonth` opcional (prazo final inclusive; vazio = sem prazo, repete até cancelar) e `skippedMonths` (exceções um a um). No cartão a data de cobrança é o dia cadastrado do mês-calendário que cai no ciclo daquele mês de consumo (ex.: fecha 03, Netflix dia 02 → ocorrência de dezembro cobra 02/jan); fora do cartão, dia do próprio mês.
- **Números sem dobrar (fonte única `fixedOccurrencesForMonth`):** cobrança já lançada conta uma vez só onde caiu (fatura do ciclo ou débito de conta — nome equivalente + valor próximo); fixa fora do cartão sem lançamento entra no hero; ocorrência sem lançamento no cartão (fixa ou recorrente) e recorrente fora do cartão entram só no compromisso (committed/Fluxo/Comprometido 6 meses/timeline), nunca no hero até o momento. Isso muda a base de compromisso das §8.10–8.12: committed agora é hero + parcelas a lançar + fixas/recorrentes a lançar (testes r39/r310/r311/r312 atualizados nessa base, valores conferidos).
- **Exclusão com escopo:** tocar Excluir no editor pergunta no próprio sheet — "Apagar só a de {mês} ou a deste mês e todas as seguintes?" — "Só a de {mês}" grava exceção naquele mês; "A de {mês} e todas as seguintes" grava prazo final no mês anterior, sem tocar nos passados consolidados; excluir a partir do primeiro mês apaga o registro. API: `DELETE /api/fixed-bills/[id]?scope=month|fromMonth&month=YYYY-MM` (sem escopo = exclusão total, compatibilidade). Editor ganhou "Começa em" e "Último mês · opcional" (vazio = sem prazo, texto curto); listas (Parcelas/Contas fixas) mostram só ocorrências ativas do mês selecionado, selo "até {mês}" quando há prazo, e o total recorrente vem do motor (`summary.totalFixed`).
- **Banco:** migração idempotente `supabase/migrations/20261211_fixed_bill_window.sql` (colunas `startMonth/endMonth/skippedMonths` em `fixed_bills`; sem GRANT novo, tabela já acessada) **preparada e NÃO aplicada**. Antes dela o app funciona por completo: sem as colunas, a janela é codificada num marcador no `detail` (removido na leitura, mesmo espírito da conta manual no subtype) e migrada para as colunas na primeira gravação pós-migração.

### Tarefa C — Zoom no Safari do iPhone
- **Diagnóstico:** viewport já era `width=device-width, initial-scale=1, viewport-fit=cover`; o quadro é fluido (`width:100%; max-width:430px`, sem largura fixa maior que a tela); documento não rola (rolagem interna por desenho, `100dvh`, overscroll contido); overflow horizontal medido = 0 em 390/393/430 (Home/Movimentações/Parcelas/sheet). Ou seja: **não é a rolagem interna nem overflow** — é o zoom automático do Safari (foco/double-tap/heurística) reaplicando ~120% a cada ação, mesmo com as causas da §8.9 tratadas (campo ≥17px, touch-action manipulation, ViewportGuard). Migrar para rolagem do documento não corrigiria e quebraria tabbar/PTR/blur — **rolagem interna mantida**.
- **Correção (decisão autorizada pelo Meykson, pedida repetidamente):** escala travada em 100% — `maximumScale: 1, userScalable: false` no viewport + `overflow-x: clip` em html/body como contenção. **Trade-off de acessibilidade:** pinch de ampliação fica limitado no Safari; quem precisa ampliar usa o zoom do próprio Safari (menu aA, que continua funcionando por site) ou o Zoom do iOS. Registrado aqui para não ser revertido sem decisão dele.
- **Checklist Safari real (gate no celular):** abrir o app (deve abrir em 100%, sem ajuste no aA); trocar de aba; abrir/fechar sheet (Parcelas, editor de conta, busca); buscar e fechar o teclado; rolar Home/Movimentações; voltar um mês e retornar — em tudo, escala permanece 100% sem voltar o zoom de ~120%. Se o Safari tiver zoom por site salvo de antes, ajustar uma vez no aA para 100% e repetir as ações.

### Verificação
- Novo `test-r313-ciclo-recorrencia.cjs` **100/100** (tarefas A+B, provedor em memória e fallback de detail). Regressões puras verdes: r3-e1 41, r3-e2 54, r3-e4 71, r310 33, r311 45, r312 53, r37-categories 57, r37-connected 56, r37-investments 58, r38 28, r39-ciclo 41, r39-limits 50. `tsc --noEmit` e build de produção limpos.
- Chromium `verify-r313-ciclo-recorrencia-zoom.mjs` **26/26**: 390px (meta com trava, escala 1, sem overflow em Home/Movimentações/sheet; fatura atual dez, fatura de novembro ao voltar um mês com pagamento não somando; editor com prazo; pergunta de escopo; DELETE `scope=month&month=2026-12`), 393/430px (innerWidth exato, escala 1, sem overflow em Home/Movimentações/Parcelas). Screenshots `r313-exclusao-escopo.png`, `r313-movimentacoes-mes-passado.png`, `r313-editor-recorrencia-prazo.png`, `r313-home-430.png` em `~/workspace/settle-verify/shots/` (mock só no harness).
- Sem push/deploy nesta tarefa (coordenador faz o único no fim da rodada, junto com a §8.12); migração NÃO aplicada; teste no celular é o gate (ciclo mês a mês, Netflix com/sem prazo e exclusão com escopo, zoom em 100% após qualquer ação). Nenhuma rota autenticada contra o banco real foi provada da VM.

## 8.14 Fatura pelo forecast do banco, não-despesas fora, fonte única em todas as páginas e Movimentações por origem (2026-12-11)

Diagnóstico com dados reais (dezembro/2026, cartão fecha 03/vence 10): o Total despesas mostrava R$ 8.290,45 ("oito mil e pouco") contra a fatura atual real de R$ 4.745,10 ("quatro e pouco"). Três causas: (1) a janela por data errava na borda do fechamento — parcelas datadas 03/dez (R$ 2.130,55) já eram da fatura de janeiro segundo o banco; (2) débitos de conta incluíam não-despesas de R$ 4.462,02 (transferência para ele mesmo "Same person transfer" R$ 3.062,02 + "Aplicação RDB" R$ 1.400,00); (3) páginas recalculando por conta própria — Movimentações somava entradas+saídas em absoluto (~R$ 21.891,29, os "~20 mil") e a Análise apresentava projeção por ritmo (~R$ 23 mil) como "Gastos do mês".

- **Fatura do lançamento = forecast do banco:** `invoiceMonthForTransaction` (`billing.ts`) usa o mês de fatura informado pela conexão (`billForecast`) quando presente — débito e estorno — em `invoiceDetail`, `cardCreditsInCycle`, `categoriesFor`, `transactionsForExpenseMonth`, `fixedOccurrencesForMonth` (cobrança lançada) e detalhe do cartão (via summary). Sem forecast (manual), mantém a janela por `closeDay`. Conservação: cada lançamento em exatamente uma fatura; `cycleStart/cycleEnd` exibidos seguem a janela teórica. Parcela já lançada com forecast conta no `postedTotal` e a definição não dobra — nem na fatura do forecast nem na teórica da data (compromisso); parcelas a lançar seguem fora do hero. Prova nos dados: forecast 2027-01 soma R$ 4.745,10 e forecast 2026-12 soma R$ 8.441,67 (o pagamento de fatura de 07/dez), sem os lançamentos de 03/dez.
- **Não-despesas de conta fora dos totais, visíveis como "não soma":** critério conservador documentado em `categories.ts` (`isNonExpenseAccountDebit`/`isNonRevenueAccountCredit`/`nonExpenseLabel`). Transferência para si mesmo/interna só pelo rótulo cru exato do banco ou descrição explícita de mesma titularidade — "Transferência enviada pelo Pix" sozinha não reconhece (Pix para Daniel/Caixa/Portoseg/Biei Park continua despesa); aplicação pelo rótulo de investimento exato ou descrição fechada "Aplicação RDB/CDB/…"; resgate (crédito) só por descrição fechada de resgate — rendimento continua receita. Fora de Total despesas, categorias, timeline de vencimentos e receita (o agregado bruto do sync é abatido no motor, sem depender de re-sync; receita prevista/projetada idem). **A escolha dele vence:** lançamento manual ou já categorizado numa categoria padrão conta como ele classificou — o reconhecimento só age sobre pendente de categorização, que também sai da fila "A categorizar" e da detecção de recorrência.
- **Fixa 'cartao' sem cartão não conta:** origem investigada — sugestão de recorrência aceita: lançamento de conta sem canal caía no fallback `'cartao'` sem `cardId` (`recurrence.ts`), gerando a fixa "Transferência enviada pelo Pix|Aline Cortes Pacheco" (detail "Cartão ·", R$ 1.300,00) que inflava o compromisso. Correções: canal de sugestão sem cartão é `debito`; confirmar sugestão 'cartao' sem cartão resolvido vira débito; criar/editar fixa no cartão exige escolher o cartão (servidor + editor, mensagem amigável); no motor, fixa 'cartao' sem cartão vale 0 em hero e compromisso; nas listas ela aparece com selo "Sem cartão" para ele conferir/corrigir — o registro dele não foi apagado.
- **Fonte única em todas as páginas (§8.14, ampliação):** nenhuma página recalcula total da lista crua. Movimentações: número grande = Total despesas do motor (igual à Home); Entradas = créditos de conta que são receita, Saídas = o mesmo total; com filtro, vira "Despesas do filtro" (despesas que somam do filtrado); folha de Filtros na mesma base (por fonte = despesas que somam da fonte; "Todos" = Total despesas). Análise aba+deck: "Gastos do mês"/"Saiu" = Total despesas até o momento; projeção por ritmo derivada dele, rotulada "projeção por ritmo, separada do total", só no capítulo/slide Ritmo; maiores gastos só com despesas que somam e denominador = total do motor. Auditoria das demais: Home (carrossel/decomposição/categorias/recentes), Cartões (tile/detalhe/anel via summary + limite do banco), Categorias (total = `spendTotal` do motor), Parcelas/Fixas (fixas = `summary.totalFixed`, sem recálculo de reserva; comprometido 6 meses = `committed` da projeção, rotulado), Fluxo de Caixa (`projection[]`, base compromisso rotulada), Patrimônio (`computeWealth` único), Busca (saídas que somam × entradas, nunca absoluto somado).
- **Movimentações por origem (pedido do Meykson):** seções com cabeçalho curto (nome + subtotal) — uma por cartão (subtotal = fatura do ciclo), conta (despesas de conta que somam; pagamento de fatura/transferência para si/aplicação listados "não soma", fora do subtotal), manuais e contas fixas quando houver. Soma dos subtotais = Total despesas da Home, centavo a centavo. Filtro/busca refletem nas seções/subtotais; edição/exclusão/categorização intactas.

| Página | Total (cenário dez/2026) | Base |
|---|---|---|
| Home — Total despesas | R$ 5.958,98 | fatura R$ 4.745,10 + conta/manual R$ 1.213,88 + fixas R$ 0 |
| Movimentações — número grande e soma das seções | R$ 5.958,98 | cartão R$ 4.745,10 + conta R$ 1.013,38 + manuais R$ 200,50 |
| Análise (aba e deck) — Gastos do mês | R$ 5.958,98 | mesmo total; ritmo é projeção separada e rotulada |
| Categorias | R$ 5.958,98 | `spendTotal` do motor |
| Cartões — detalhe Fatura atual | R$ 4.745,10 | forecast do banco |
| Parcelas/Fluxo — comprometido dez | R$ 5.958,98 | compromisso (sem parcela/fixa a lançar neste cenário) |

- **Verificação:** novo `test-r314-forecast-nao-despesa.cjs` **57/57** (cenário real anonimizado, conservação entre meses, critério conservador, estorno por forecast, receita sem resgate, origem da fixa órfã, igualdade entre páginas). Regressões puras todas verdes: r3-e1 41, r3-e2 54, r3-e4 71, r310 33, r311 45, r312 53, r313 100, r37-categories 57, r37-connected 56, r37-investments 58, r38 28, r39-ciclo 41, r39-limits 50. `tsc --noEmit` e build de produção limpos. Chromium 390px `verify-r314-forecast-secoes.mjs` **24/24** (Home/Movimentações com seções e subtotais/Análise com o mesmo R$ 5.958,98, filtro refletindo, sem overflow/oclusão, sem "Pluggy"), screenshots `r314-home-total-despesas.png`, `r314-movimentacoes-secoes.png`, `r314-analise-gastos-mes.png` em `~/workspace/settle-verify/shots/` (mock só no harness).
- **Pendências:** sem push/deploy nesta tarefa (coordenador faz o único no fim da rodada e a prova final somente leitura no banco real); Meykson conferir a fixa "Sem cartão" de R$ 1.300,00 (escolher o cartão, mudar a forma de pagamento ou excluir); teste no celular é o gate.

## 8.15 Fatura do ciclo é o número grande, saldo baseado no ciclo e auto-sync ao abrir (2026-12-11)

Diagnóstico com dados reais, somente leitura (GETs na API de produção com a configuração local; nenhuma escrita no banco real; o pooler direto continua inalcançável da VM): a fatura atual no app estava R$ 4.745,10 e a do banco, confirmada pelo Meykson, R$ 4.899,66 — diferença de R$ 154,56. Reconciliação lançamento a lançamento do cartão (fecha 03/vence 10): débitos com forecast da fatura atual (2027-01) somam exatamente R$ 4.745,10 — parcelas datadas 03/dez R$ 2.130,55 + compras de 05–10/dez R$ 2.614,55, todos PENDING e incluídos; nenhum débito sem forecast, nenhum com forecast divergente, nenhum estorno/crédito além do "Pagamento recebido" de 07/dez (R$ 8.441,67, corretamente fora — quita a fatura de dezembro, que por forecast soma os mesmos R$ 8.441,67). O lançamento mais recente gravado é de 10/dez e a última sincronização era 11/dez às 15:22 (-03): os R$ 154,56 são lançamento(s) posterior(es) ao último sync, ainda não gravados — não há item nomeável no banco do app, e inventar um seria mentir. A causa não era a regra do motor: abrir Cartões só sincronizava quando faltava limite gravado e Movimentações nunca sincronizava, então o número do último sync ficava na tela como se fosse o atual.

Modelo fechado pelo Meykson nesta rodada ("o app mostra 5.958,98, não esses 4.745,10"; "o saldo sempre tem que se basear na fatura/ciclo… nada fora do ciclo… lógica genérica para qualquer banco"):

- **Hero = fatura(s) do ciclo até o momento.** Número grande da Home, Movimentações e Análise (`summary.heroTotal` = soma das faturas atuais dos cartões no ciclo do mês selecionado; com um cartão, exatamente a fatura atual dele — R$ 4.899,66 após o sync). Conta/manual/fixas continuam visíveis na decomposição sob o hero e nas seções de Movimentações, fora do número grande; o total geral (faturas + conta/manual + fixas, R$ 6.113,54 no cenário) aparece só como linha secundária rotulada "Total geral do mês". Seções de conta/manuais marcadas "fora do cálculo do ciclo". Categorias somam o total geral, rotulado como tal.
- **Saldo previsto baseado no ciclo:** saldo atual + receita prevista do mês − fatura(s) do ciclo − fixas/recorrentes do ciclo/mês (`summary.cycleFixedTotal`, fonte única `fixedOccurrencesForMonth.cycleAmount`: fixa no cartão já lançada já está na fatura e não dobra; no cartão sem lançamento entra pelo valor da ocorrência; fora do cartão entra pelo valor lançado/cadastrado uma vez). Movimentação de conta/manual fora do ciclo não entra no Saldo previsto. A decomposição do slide mostra as quatro parcelas.
- **Auto-sync ao abrir, sem reconectar e sem polling:** decisão pura em `src/lib/v2/auto-sync.ts` — conexão ativa sem sincronizar há 15 min ou mais (ou nunca) sincroniza uma vez ao abrir o app, Cartões ou Movimentações (sequencial por conexão, tentativa dentro da janela não repete nem em falha, reabrir depois dela tenta de novo; conexão inativa não sincroniza sozinha). Bootstrap passa a expor `connections` (id/status/última sincronização, sem segredo). Movimentações mostra "Sincronizando com o banco…" / "Atualizado às HH:MM" / "Última atualização às HH:MM" em falha com toast amigável — número velho nunca se apresenta como atual. Cartões mantém o auto-sync de limites e ganha o por desatualização, sem sync em paralelo com o do shell (recarrega a lista quando o do shell conclui). Depois do sync, bootstrap revalida e fatura/lista/totais fecham pela mesma fonte única.
- **Genérico, sem remendo por instituição:** forecast do banco quando presente, janela pelo fechamento do próprio cartão quando ausente (débito sem forecast na janela do ciclo atual entra na fatura atual), estorno/crédito abate a fatura do forecast/janela, pagamento recebido não abate, conservação (cada lançamento em exatamente uma fatura). Nenhum hardcode de banco, dia, descrição ou valor no caminho novo.

| Página | Antes (gravado até 10/dez) | Depois do sync |
|---|---|---|
| Home — número grande | R$ 5.958,98 (geral) | R$ 4.899,66 (fatura do ciclo) |
| Home — total geral secundário | — | R$ 6.113,54 |
| Movimentações — número grande / seção cartão | R$ 5.958,98 / R$ 4.745,10 | R$ 4.899,66 / R$ 4.899,66 |
| Análise — Gastos do mês | R$ 5.958,98 | R$ 4.899,66 (total geral secundário) |
| Cartões — detalhe Fatura atual | R$ 4.745,10 | R$ 4.899,66 |
| Saldo previsto | saldo + receita − geral | saldo + receita − fatura − fixas do ciclo |

- **Verificação:** novo `test-r315-fatura-sync.cjs` **41/41** (cenário real anonimizado antes/depois do sync fechando nos R$ 4.899,66, hero × total geral, Saldo previsto do ciclo, sem forecast na janela, estorno/cashback, conservação, decisão do auto-sync e segundo cartão/banco fictício fecha 20/vence 27 fechando a fatura pela mesma regra sem configuração nova, com fixas do ciclo sem dobrar). Regressões puras todas verdes: r3-e1 41, r3-e2 54, r3-e4 71, r310 33, r311 45, r312 53, r313 100, r314 57, r37-categories 57, r37-connected 56, r37-investments 58, r38 28, r39-ciclo 41, r39-limits 50. `tsc --noEmit` e build de produção limpos. Chromium 390px `verify-r315-fatura-sync.mjs` **24/24** (abrir com sync de 3h atrás dispara exatamente 1 sync; Home hero R$ 4.899,66 com total geral secundário e Saldo previsto do ciclo; Movimentações/Análise/Cartões/detalhe no mesmo valor; rótulo "Atualizado às HH:MM"; sem repetir sync fresco; sem overflow; sem "Pluggy"), screenshots `r315-home-pos-sync.png`, `r315-movimentacoes-pos-sync.png`, `r315-analise-pos-sync.png`, `r315-cartoes-pos-sync.png`, `r315-detalhe-cartao-pos-sync.png` em `~/workspace/settle-verify/shots/` (mock só no harness).
- **Pendências:** se a fonte Open Finance ainda não tiver entregue o lançamento de 11/dez no momento do sync, a fatura fecha no próximo sync em que ele chegar (abrir o app/Cartões/Movimentações depois da janela de 15 min tenta de novo, sem reconectar) — o rótulo de atualização diz de quando é o número. Teste no celular é o gate: abrir o app e conferir hero = fatura do banco, decomposição e Saldo previsto do ciclo.

## 8.16 Sync que funciona: sequenciado com o bootstrap, retry transitório e rótulo da fonte (2026-12-11)

Print 19:22 de 11/12: Home Total despesas dezembro R$ 4.745,10 × fatura real R$ 4.899,66 (diferença R$ 154,56). Logs de produção: bootstrap 19:19:08 (10,5s), POST /api/pluggy/sync com ERRO às 19:20:33 — P2024 "Timed out fetching a new connection from the connection pool (pool timeout 20, connection limit 1)" em `prisma.session.findUnique` dentro do `requireSession`, concorrendo com o bootstrap na conexão única; bootstraps 19:21:55 (11,7s) e 19:22:18 (10,1s). Ou seja: o auto-sync da §8.15 DISPAROU, mas morreu na conferência de sessão — e a tentativa ficava marcada como consumida (`autoSyncAttemptsRef`), bloqueando retry por 15 min na mesma sessão. Correção sem aumentar `connection_limit` e sem tocar no free tier:

- **Sequenciamento:** o shell espera o bootstrap em voo assentar antes de disparar o sync (e reavalia as conexões frescas); o brilho de "sincronizando" no total já aparece na abertura. Abertura de Cartões e pós-sync manual também sequenciais (lista → bootstrap), nunca pedidos pesados em paralelo disputando a fila do pool. Retry dentro do `requireSession` foi descartado: o pool_timeout já esperou 20s; repetir no servidor só seguraria a função por mais 20–40s.
- **Retry transitório no cliente:** `syncPluggyItem` repete até 3 tentativas com backoff 2,5s → 6s em rede/408/429/5xx (decisão pura em `src/lib/v2/auto-sync.ts`), valendo para auto-sync e botões manuais (Cartões/Patrimônio); sync é idempotente (upserts). A rota devolve **503** (não 500) em erro transitório de banco (P2024/P1017/P1001/P1002/P2037, `isTransientDbError`), mensagem amigável pt-BR como sempre.
- **Tentativa transitória não é consumida:** sucesso/falha permanente consomem a janela de 15 min; falha transitória só esfria 60s e agenda até 3 novas tentativas (65s de intervalo, sem polling) — depois, só reabrir/trocar de tela. No cenário real (morreu 19:20:33), às 19:22 já podia tentar de novo.
- **Atualização forçada na fonte: NÃO suportada no MeuPluggy.** O SDK expõe `updateItem` (PATCH /items/:id), mas a documentação oficial (https://docs.pluggy.ai/pt/docs/connections/item) diz que o item proxy do conector MeuPluggy "não pode ser atualizado manualmente" / "sem atualização/PATCH" — ele reflete o item original, coletado automaticamente **a cada 24 horas, gratuitamente**. Disparar PATCH só geraria erro; o sync continua GETs do que a fonte já coletou. Em compensação, o sync lê o item e devolve `sourceUpdatedAt` (hora da coleta na fonte): o rótulo perto do total da Home (e em Movimentações, mesma decisão pura `syncStatusLabel`) diz "Sincronizando com o banco…" com brilho no hero, depois "Dados do banco às HH:MM" (com dd/mm se não for hoje) — copiar agora um dado coletado de madrugada não vira "atualizado agora"; sem a hora da fonte, "Atualizado às HH:MM" do último sync, e em falha "Última atualização…". O número atualiza no lugar ao concluir, sem trocar de tela.
- **Verificação:** novo `test-r316-sync-retry.cjs` **52/52** (retry/backoff por status, tentativa transitória liberando após o cooldown no cenário 19:20→19:22, agenda limitada, rótulo em todos os estados incl. fonte de hoje/outro dia, classificador P2024, ausência de `updateItem` no caminho + `sourceUpdatedAt`, e `syncPluggyItem` repetindo de verdade com fetch mockado: 503,503,200 conclui; 503 persistente desiste após 3 expondo status; 400 não repete; rede repete). Regressões puras verdes: r315 41, r314 57, r313 100, r312 53, r311 45, r310 33, r39-ciclo 41, r39-limits 50, r38 28, r37-investments 58, r37-connected 56, r37-categories 57, r3-e4 71, r3-e2 54. `tsc --noEmit` limpo. (r3-e1 com 1 falha alheia a esta frente: expectativa antiga "Cadastre um cartão ou uma conta" × mensagem atual "Escolha um cartão ou uma conta para este lançamento.")
- **Pendência honesta:** lançamento feito hoje só entra quando a fonte coletar (MeuPluggy: 1×/24h) — nenhum sync do app acelera isso; o rótulo "Dados do banco de HH:MM" é o que diz de quando o número é. Teste no celular é o gate: abrir com sync velho → brilho no total + "Sincronizando com o banco…", número e rótulo atualizam no lugar.

## 8.17 Performance percebida: navegação e edição sem esperar rede (2026-12-11)

Relato do Meykson: sincronização lenta, trocar de página 1–1,5 min, editar lançamento demora muito. Logs reais: `GET /api/bootstrap` 10–12s, `/api/transactions` ~6s, `/api/dashboard` ~8,3s. Auditoria pelo código (pooler inalcançável da VM; medições locais/harness):

- **Bootstrap = 18 consultas seriais.** Sessão (1) + dataset (17: cartões, contas, transações de −8 a +66 meses, regras, flags, overrides, parcelas, fixas em 2 consultas, receitas, categorias, conexões, metas, patrimônio, investimentos, sugestões em 2 consultas). Com `connection_limit=1` o `Promise.all` enfileira tudo numa conexão só: cada consulta paga o RTT função→banco. O banco está em **sa-east-1 (São Paulo)** e nenhuma rota declarava região — função fora de gru1 paga ~120ms+ por consulta, ×18, mais cold start (Prisma/Next). Payload não é o problema: simulação local (150 lançamentos + 100 pendentes + projeção de 66) = ~83KB sem gzip.
- **Editar = ~11 consultas + bootstrap inteiro com a sheet aberta.** PATCH (findTransaction 4 + validar instrumento listando cartões E contas 2 + override + aprendizado listando TODAS as regras 2 + flag/regra) e depois `await onRefresh()` — a tela esperava tudo. Marcar recorrente/fixa, resolver sugestão, categorizar (um upsert aguardado por lançamento igual) e salvar meta/bem/conta fixa/cartão tinham o mesmo padrão de esperar a revalidação.
- **Trocar de página esperava rede à toa.** Cartões disparava `/api/cards` (6 consultas) + `/api/pluggy/items` a cada abertura, com skeleton, mesmo com cartões/conexões já no bootstrap. Trocar de mês revalidava sempre, mesmo com cache de segundos; rolar o strip empilhava bootstraps sem abort nem dedupe, disputando a conexão única com sync/edição (a §8.16 sequenciou o sync; esta frente fecha o resto). Bundle inicial: chunk da página ~443KB (12 overlays + logos) antes da primeira pintura.

Correções (números não mudam; zero mock no app; sem polling):

- **Região:** `preferredRegion = 'gru1'` na página e nas rotas de API (exceto sync/webhook da fonte, frente §8.16) — função junto do banco e do usuário. Se o plano/projeto ignorar a preferência, o restante abaixo continua valendo; conferir a região no painel da Vercel é o gate.
- **Bootstrap 18 → 15 consultas:** fixas com pagamentos do mês na mesma consulta (relação), sugestões dispensadas+confirmadas numa consulta só. Edição: validar instrumento lista só o lado escolhido, aprendizado busca a regra pela chave única, categorizar grava os iguais em lote (uma transação). Índice novo `(userId, accountLabel)` em transactions (migração `20261211_perf_index_account_label.sql`, aplicar no painel; antes dela, só mais lento no saldo de conta manual).
- **Navegação instantânea:** cache de bootstrap fresco por 45s não revalida (mutação/auto-sync/pull-to-refresh forçam); single-flight com abort — pedido igual junta no que está em voo, pedido mais novo aborta o anterior em vez de disputar o banco. Cartões abre semeado do bootstrap (cartões + conexões) e revalida em segundo plano só se a última busca passou de 45s ou após sync/edição; falha em segundo plano mantém o dado conhecido.
- **Edição otimista (<1s percebido):** editar, marcar recorrente/fixa, resolver sugestão e categorizar refletem na lista/fila na hora, sheet fecha, gravação e revalidação correm em segundo plano; falha = rollback completo (lista + cache) e toast amigável pt-BR. Meta, bem, conta fixa e ciclo/cartão manual confirmam na hora e revalidam atrás. Bootstrap em voo anterior à edição é abortado para não sobrescrever o otimista com dado velho.
- **Bundle:** overlays via dynamic import com preload em idle — chunk da página 443KB → 297KB (−33%) no build local.

Verificação: novo `test-r317-perf.cjs` **12/12** (TTL, edição otimista/rollback, iguais da fila, payload simulado); Chromium 390px `verify-r317-perf.mjs` **13/13** com rede lenta simulada (PATCH de 5s: lista reflete em <1s e sheet fecha; PATCH falhando: rollback + toast; troca de abas com zero bootstrap novo; Cartões abre com dado conhecido mesmo com `/api/cards` de 5s; sem overflow; sem "Pluggy"), screenshots `r317-edicao-otimista.png`, `r317-rollback.png`, `r317-cartoes-seed.png`. Regressões puras todas verdes (r3-e1 41 incl. a mensagem de instrumento vazio restaurada, r3-e2 54, r3-e4 71, r310 33, r311 45, r312 53, r313 100, r314 57, r315 41, r316 52, r37 57/56/58, r38 28, r39 41/50) e visual §8.15 24/24. `tsc --noEmit` e build de produção limpos.

Limites honestos: os tempos "depois" são locais/harness — o ganho real depende de a função rodar mesmo em gru1 (conferir no painel/logs: Server-Timing do bootstrap) e do cold start do free tier (primeira abertura após idle continua pagando Prisma/Next + pooler; o que some é esperar isso a cada troca de página/edição). Sync continua limitado pela fonte (§8.16). Teste no celular é o gate: trocar de aba/mês e editar um lançamento têm que ser imediatos mesmo com a rede lenta.

## 8.18 Sincronização diária às 17h (2026-12-11)

Pedido do Meykson: deixar a sincronização do app todo dia às 17h (America/Sao_Paulo), para pegar os dados assim que a coleta diária da fonte Open Finance tiver acontecido — o dado fresco esperando por ele, sem depender de abrir o app. Não substitui a sincronização ao abrir (§8.15/§8.16) e não acelera a coleta da fonte (MeuPluggy coleta 1×/24h, item proxy sem atualização manual — §8.16): o cron só copia para o banco do app o que a fonte já coletou.

- **Agendamento:** `vercel.json` com um cron diário `0 20 * * *` (UTC) → 17:00 em São Paulo (sem horário de verão), dentro do limite do plano gratuito (cron diário). Rota `GET /api/cron/sync`, região gru1, `maxDuration` 60s.
- **Proteção fail-closed:** a Vercel Cron envia `Authorization: Bearer <CRON_SECRET>`; decisão pura em `src/lib/cron-auth.ts` (comparação em tempo constante): sem segredo no servidor → 500 sem sincronizar; header errado → 401; exato → sincroniza. Rota fora do middleware de sessão (como o webhook), autenticando na própria rota. `CRON_SECRET` gerado e cadastrado só nas variáveis de ambiente de produção da Vercel — nunca no código/git (`.env.example` documenta a variável vazia).
- **Mesma lógica do sync manual/auto-sync:** `syncAllItems` (conexões em sequência, respeitando a conexão única do banco; upserts idempotentes), com retry transitório por item que falhar (até 2 repetições, espera 2,5s → 6s, mesma política do cliente §8.16), sem polling. Resposta só com contagens (sincronizadas/falhas), erro amigável pt-BR, detalhe técnico só no log.
- **Verificação:** novo `test-r318-cron-sync.cjs` **24/24** (fail-closed sem segredo, 401 com header errado, ok com Bearer exato, agendamento 20:00 UTC = 17h São Paulo, rota fora do middleware, reuso de syncAllItems/syncItem sem updateItem, nenhum segredo no código); harness da rota: sem segredo → 500, sem header/header errado → 401, header certo → 200 sincronizando (sem conexões no harness); regressões r316 52/52, r315 41/41, r317 12/12; `tsc --noEmit` e build de produção limpos (rota `/api/cron/sync` no build).
- **O que esperar:** todo dia às 17h o app busca os dados mais recentes que a fonte coletou; ao abrir depois disso, o número já está atualizado, com o rótulo dizendo de quando são os dados do banco. Compra feita depois da coleta da fonte continua entrando só na coleta seguinte — nenhum sync do app acelera isso no plano gratuito.
