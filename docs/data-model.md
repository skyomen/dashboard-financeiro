# Modelo de dados — Dashboard Financeiro

> Fonte da verdade do banco: `prisma/schema.prisma` (Postgres).
> DDL pronto para o Supabase: `supabase/schema.sql` (mesmo DDL da migration
> `prisma/migrations/20261209_init/migration.sql`).
> Contrato da UI: `src/lib/types.ts`. Interface de persistência:
> `src/lib/db/repository.ts` (`FinanceRepository`).
> Hoje o app roda com o provedor mock (`src/lib/data/mock.ts`) + repositório
> em memória (`src/lib/db/memory.ts`); nada aqui é dado real.

## Convenções

- **Origem** de cada campo: `Pluggy` (vem do sync), `Manual` (usuário cria/edita
  na UI), `Derivado` (calculado em tempo de execução — não persiste, ver
  seção "Derivados"), `Sistema` (gerado pelo banco/app).
- **Valores monetários**: sempre `Decimal(12,2)` no banco; `number` em reais
  nos tipos da UI.
- **Mês**: sempre a chave `'YYYY-MM'` (`MonthKey`).
- **Usuário único**: o app hoje usa `userId = 'default'` (ver `mock.ts`);
  todas as tabelas já têm `userId` para o dia em que houver login
  multiusuário.
- **Nomes das tabelas**: os mesmos do Prisma (`@@map`), em `snake_case`
  no Postgres e em `PascalCase` no Prisma.

---

## 1. `users` — usuário

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — (chave de tudo) |
| `email` | `String` @unique | Cadastro (primeiro acesso) | Login (nome ou e-mail) |
| `firstName` | `String?` | Cadastro (primeiro acesso) | Login (nome completo), Perfil |
| `lastName` | `String?` | Cadastro (primeiro acesso) | Login (nome completo), Perfil |
| `passwordHash` | `String?` | Primeiro acesso / onboarding | Login (bcryptjs, 10 rounds) |
| `photoUrl` | `String?` | Cadastro (primeiro acesso) | Perfil, avatar do topo |
| `createdAt` | `DateTime` | Sistema | — |

Login por usuário (Tarefa 2, 2026-12-10): o primeiro acesso cadastra
nome, sobrenome, e-mail, foto (opcional) e senha — a senha fica SÓ como
hash bcryptjs. O login aceita o nome completo ou o e-mail (sem
diferenciar maiúsculas/minúsculas) + senha. A linha `id = 'default'` é
a do usuário único da casa: o onboarding atualiza ELA (não cria linha
nova), então todos os dados financeiros (que têm `userId = 'default'`)
continuam acessíveis. Os dados financeiros são os da casa (não
multi-tenant): a identidade de login não os separa. A passphrase
compartilhada (APP_PASSWORD_HASH) deixou de ser o acesso.

Relações: cartões, categorias, transações, parcelas, contas fixas, receitas,
itens Pluggy, regras de recorrência, flags, overrides, metas, patrimônio,
contas, pagamentos de fixas, fixas excluídas e sugestões resolvidas.

## 2. `cards` — cartões de crédito

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema / Pluggy (`Account.id` vira `Card.id` no mapper) | Todas as páginas |
| `userId` | `String` | Sistema | — |
| `name` | `String` (ex.: Nubank) | Pluggy (`Account.name`) / Manual | Cartões, Visão geral |
| `variant` | `String` (ex.: Ultravioleta) | Pluggy (`Account.subtype` ou `creditCardMetadata.brand`) / Manual | Cartões |
| `last4` | `String` | Pluggy (`Account.number`, últimos 4) / Manual | Cartões |
| `gradient` | `String` @default("default") | Manual (tema visual do cartão; a Pluggy não devolve cor) | Cartões |
| `limit` | `Decimal(12,2)` | Manual — **a Pluggy não devolve limite direto** (ver `mapper.ts`, TODO: virá da fatura/contrato) | Cartões (limite consumido) |
| `closeDay` | `Int` (1–31) | Pluggy (`PluggyBill.closeDate`, via `mapPluggyBill`) / Manual (editável na página de Cartões, `PATCH /api/cards/[id]`) | Visão geral, Cartões, Projeção |
| `dueDay` | `Int` (1–31) | Pluggy (`PluggyBill.dueDate`) / Manual (editável como `closeDay`) | Visão geral, Cartões, Projeção |
| `recurringCost` | `Decimal(12,2)` | **Derivado (recomendado)** — no mock é estático; no provedor real deve ser derivado das transações confirmadas como recorrentes, para não contar duas vezes com as contas fixas criadas a partir de sugestões | Cartões (informativo) |

**Regra de negócio** (`src/lib/billing.ts`): a fatura do mês M cobre os
gastos do dia `closeDay + 1` do mês M-1 até o dia `closeDay` do mês M; o
vencimento é o `dueDay` (se `dueDay > closeDay`, vence no mesmo mês; senão,
no mês seguinte). Dia 31 em fevereiro vale o último dia do mês.

## 3. `categories` — categorias de gasto

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `name` | `String` | Pluggy (`Transaction.category`, ex.: "Alimentação") / Manual | Visão geral (Gastos por categoria), Movimentações |
| `color` | `String` (hex) | Manual (cor por categoria; no mock é fixa em `CATEGORIES`) | Visão geral (gráfico) |

`@@unique([userId, name])`. A categoria de uma transação é texto livre em
`transactions.category`; esta tabela guarda a paleta e permite renomear/
recolorir sem tocar nas transações.

## 4. `transactions` — movimentações (o coração do app)

Quase tudo deriva daqui: faturas do ciclo, total a pagar, categorias, linha
do tempo e projeção.

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema / Pluggy (`PluggyTransaction.id` vira `Transaction.id` no mapper) | Movimentações (edição, flags) |
| `userId` | `String` | Sistema | — |
| `cardId` | `String?` | Pluggy (conta de cartão da transação) / Manual (edição) | Cartões, Movimentações |
| `pluggyId` | `String?` @unique | Pluggy (`PluggyTransaction.id`) — **evita duplicar no sync** | Sync Pluggy |
| `description` | `String` | Pluggy / Manual (edição) | Movimentações (busca, detecção de recorrência) |
| `category` | `String` | Pluggy (`category`, fallback "Outros") / Manual (edição) | Visão geral, Movimentações |
| `amount` | `Decimal(12,2)` | Pluggy (`abs(amount)`) / Manual (edição) | Todas |
| `date` | `DateTime` | Pluggy / Manual (edição — se mudar de mês, o lançamento move de mês) | Todas (atribuição ao ciclo) |
| `type` | `String` (`DEBIT` \| `CREDIT`) | Pluggy / Manual | Visão geral, Movimentações |
| `status` | `String` (`POSTED` \| `PENDING`) | Pluggy | Movimentações |
| `installmentNumber` | `Int?` | Pluggy (`creditCardMetadata.installmentNumber`) | Parcelas, Movimentações |
| `totalInstallments` | `Int?` | Pluggy (`creditCardMetadata.totalInstallments`) | Parcelas, Movimentações |
| `billForecast` | `String?` (`'YYYY-MM'`) | Pluggy (`creditCardMetadata.billForecastDate`) | Parcelas |
| `paymentType` | `String?` (`SINGLE` \| `INSTALLMENT`) | Pluggy (`creditCardMetadata.paymentType`) | Parcelas, detecção de recorrência (parcelas são ignoradas) |
| `channel` | `String?` (`'cartao'` \| `'pix'` \| `'boleto'` \| `'debito'`) | Pluggy (inferido da conta: cartão vs. conta corrente) / Manual (edição) | Movimentações (filtros), detecção de recorrência |
| `accountLabel` | `String?` (ex.: "Conta corrente") | Pluggy (nome da conta não-cartão) / Manual | Movimentações |
| `isRecurring` | `Boolean` @default(false) | Manual (flag) / Derivado (regra aprendida; ver `recurrence_rules`) | Movimentações, Contas fixas |
| `isFixed` | `Boolean` @default(false) | Manual (flag) / Derivado (regra aprendida) | Movimentações, Contas fixas |
| `recurrenceSource` | `String?` (`'auto'` \| `'manual'` \| `'learned'`) | Sistema — como a classificação chegou: detectada por padrão, marcada pelo usuário, ou herdada de regra aprendida | Movimentações |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

`@@index([userId, date])` — as leituras são sempre por mês.

**Prioridade na hora de exibir** (ver `getTransactions()` no mock): flag
manual (`tx_flags`) vence o override (`tx_overrides`), que vence a regra
aprendida (`recurrence_rules`), que vence o valor gravado na transação.

## 5. `installments` — parcelas em aberto

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema / Pluggy | Parcelas |
| `userId` | `String` | Sistema | — |
| `cardId` | `String` | Pluggy (conta da parcela) / Manual | Parcelas, Cartões |
| `pluggyId` | `String?` @unique | Pluggy (id da transação/parcela) — **evita duplicar no sync** | Sync Pluggy |
| `name` | `String` | Pluggy (`description` da compra parcelada) / Manual | Parcelas |
| `total` | `Int` | Pluggy (`totalInstallments`) / Manual | Parcelas |
| `monthlyAmount` | `Decimal(12,2)` | Pluggy (`amount` da parcela) / Manual | Parcelas, Projeção |
| `startMonth` | `String` (`'YYYY-MM'`) | Pluggy (`purchaseDate` + `installmentNumber`) / Manual | Parcelas, Projeção |
| `endMonth` | `String` (`'YYYY-MM'`) | Derivado (`startMonth + total - 1`) / Manual | Parcelas, Projeção |
| `chargeDay` | `Int` (1–31) | Pluggy (dia da cobrança no cartão) / Manual | Parcelas — **define em qual ciclo (fatura) o valor mensal cai** |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

Derivados (não persistem): `current` (parcela atual no mês, 1-based) e
`remainingAmount` (valor restante), calculados de `startMonth`/`total`/
`monthlyAmount` no mês selecionado.

## 6. `fixed_bills` — contas fixas e recorrentes

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | Contas fixas |
| `userId` | `String` | Sistema | — |
| `cardId` | `String?` | Manual (quando `paymentMethod = 'cartao'`) / Pluggy (sugestão confirmada com cartão) | Contas fixas ("Na fatura") |
| `name` | `String` (ex.: Aluguel) | Manual (CRUD) / Derivado (sugestão de recorrência confirmada como fixa) | Contas fixas, Visão geral |
| `detail` | `String?` (ex.: "Apartamento · Pix") | Manual / Derivado (sugestão) | Contas fixas, linha do tempo |
| `day` | `Int` (1–31) | Manual / Derivado (dia de vencimento da sugestão) | Contas fixas, linha do tempo |
| `amount` | `Decimal(12,2)` | Manual / Derivado (mediana da sugestão) | Contas fixas, Visão geral, Projeção |
| `paymentMethod` | `String` @default("pix") (`'cartao'` \| `'pix'` \| `'boleto'` \| `'debito'`) | Manual (CRUD) / Derivado (canal da sugestão) | Contas fixas, Visão geral |
| `isFixed` | `Boolean` @default(true) | Manual / Derivado | Contas fixas (só `isFixed` entra no total de fixas e na projeção) |
| `isRecurring` | `Boolean` @default(false) | Manual / Derivado | Contas fixas (seção "Recorrentes") |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

**Regra anti-duplicidade**: contas pagas no cartão (`paymentMethod =
'cartao'`) já estão dentro da fatura (a cobrança aparece como movimentação
do ciclo) e **não** somam no total de fixas — na página levam o selo
"Na fatura". Recorrentes sem valor fixo (`isFixed = false`, ex.: Netflix,
Spotify) não entram no total de fixas nem na projeção como conta fixa;
ficam na seção "Recorrentes" da página de Contas Fixas.

**`paid` não é coluna**: no mock, `FixedBill.paid` é sempre `false`. O
pagamento real de uma fixa num mês vive em `fixed_bill_payments`
(abaixo); o provedor deriva `paid` dali.

## 7. `fixed_bill_payments` — pagamento da fixa no mês

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `fixedBillId` | `String` | Sistema (referência) | Contas fixas |
| `month` | `String` (`'YYYY-MM'`) | Manual (usuário marca como paga) | Contas fixas (checklist "Contas fixas pagas") |
| `paidAt` | `DateTime` @default(now()) | Sistema | Contas fixas |

`@@unique([fixedBillId, month])` — uma fixa só pode ser marcada como paga
uma vez por mês.

## 8. `revenues` — receita mensal

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `month` | `String` (`'YYYY-MM'`) | Pluggy (sync, ver abaixo) / Manual | Visão geral, Projeção, Fluxo de caixa |
| `amount` | `Decimal(12,2)` | Pluggy / Manual | Visão geral, Projeção |
| `source` | `String?` (ex.: Salário, Freelance, Dividendos) | Pluggy (categoria da receita) / Manual | Visão geral |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

`@@unique([userId, month, source])` — várias fontes de receita no mesmo mês.

### Receita mensal: duas opções (recomendação: opção A)

- **Opção A (recomendada) — tabela `revenues` alimentada pelo sync:**
  o sync da Pluggy soma as transações `CREDIT` do mês por fonte/categoria
  e grava (upsert) em `revenues`. O provedor lê a tabela. Vantagens: a
  receita fica explícita e editável (o usuário pode corrigir/ajustar o
  salário do mês), funciona mesmo sem transações sincronizadas naquele mês
  e é a mesma fonte que a projeção usa como `expectedRevenue`.
- **Opção B — somar `CREDIT` da Pluggy por mês em tempo de execução:**
  `SELECT sum(amount) FROM transactions WHERE type = 'CREDIT' AND
  date_trunc('month', date) = :mes`. Funciona sem tabela extra, mas a
  receita deixa de ser editável, depende do histórico sincronizado
  completo (um mês sem sync fica com receita zero) e mistura receita
  real com estornos/reembolsos de cartão, que também são `CREDIT`.

O mock usa uma terceira forma (valor determinístico fictício, `revenueFor()`,
com julho menor — é o mês que já começa negativo). No provedor real, usar
a opção A.

## 9. `pluggy_items` — conexões Pluggy (Open Finance)

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `itemId` | `String` @unique | Pluggy (devolvido pelo widget Connect no `onSuccess`) | Pluggy (painel de conexões) |
| `connectorId` | `String?` | Pluggy (id do conector/banco do item) | Pluggy |
| `connectorName` | `String?` | Pluggy (nome do banco, ex.: Nubank) | Pluggy |
| `status` | `String` @default("ACTIVE") (`ACTIVE` \| `LOGIN_ERROR` \| `OUTDATED`...) | Pluggy (webhook / sync) | Pluggy |
| `lastSyncAt` | `DateTime?` | Sistema (atualizado a cada sync e no webhook) | Pluggy ("última sincronização") |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

## 10. `accounts` — contas bancárias / de investimento da Pluggy

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `pluggyId` | `String?` @unique | Pluggy (`Account.id`) | Sync Pluggy |
| `itemId` | `String?` | Pluggy (`Account.itemId` — conexão de origem) | Pluggy |
| `type` | `String` (`BANK` \| `CREDIT_CARD` \| `INVESTMENT`...) | Pluggy (`Account.type`) | Visão geral (saldos), segunda view (Patrimônio) |
| `subtype` | `String?` | Pluggy (`Account.subtype`) | Visão geral |
| `name` | `String` | Pluggy (`Account.name`) | Visão geral, Movimentações (`accountLabel`) |
| `balance` | `Decimal(12,2)` @default(0) | Pluggy (`Account.balance`) — **saldo real** | Visão geral (saldo atual de todas as contas), segunda view (Patrimônio total) |
| `currencyCode` | `String` @default("BRL") | Pluggy (`Account.currencyCode`) | Visão geral |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

Contas de cartão de crédito também aparecem aqui; o modelo `Card` do app
(com `closeDay`/`dueDay`/limite) é derivado delas + das faturas
(`mapPluggyAccountToCard`).

> Decisão do usuário (2026-12-10, item 4 da finalização): contas em USD
> não são exibidas nem entram em nenhum total ou lista — `GET
> /api/accounts` já as exclui da resposta. A coluna `currencyCode`
> continua existindo (campo da Pluggy), mas nada no app soma, lista ou
> mostra saldo em dólar.

### Posições de investimento (`investment_positions`, tarefa 11)

Cada posição individual da conexão (CDB, LCI, fundo...) no padrão da
API de investimentos: `id` (id da posição), `itemId`, `name`
("CDB - <emissor>"), `type`/`subtype`, `currencyCode`, `balance`
(saldo atual), `amount` (bruto), `amountOriginal` (aplicado),
`amountProfit`, `amountWithdrawal` (líquido), `taxes`/`taxes2`,
`value`/`quantity`, `rate`/`rateType`/`ratePeriodicity`/
`fixedAnnualRate`, `taxExempt`, `code`/`isin`, `issuer`/`issuerCNPJ`,
datas (`issueDate`, `purchaseDate`, `gracePeriodDate`, `dueDate`) e
`status` (`ACTIVE` | `PENDING` | `TOTAL_WITHDRAWAL`). Migração:
`supabase/migrations/20261211_investment_positions.sql`; antes dela o
app funciona sem posições (fallback no repositório).

Regras (código: `src/lib/investments.ts` + `computeWealth`):

- O sync espelha TODAS as posições do item (inclusive resgatadas e
  zeradas — histórico); a leitura para a tela filtra só **ACTIVE com
  saldo > 0 em BRL**. Resgatada/zerada nunca aparece na lista nem
  entra em total ou contagem, e não passeia no bootstrap (egress).
- O saldo que conta no patrimônio é o `balance` da posição.
  Rendimento exibido é o bruto derivado `amount − amountOriginal`
  (reserva: `amountProfit` do banco); impostos vão à parte e o
  líquido (`amountWithdrawal`) aparece quando difere do saldo.
- **Sem dupla contagem:** o `automaticallyInvestedBalance` de uma
  conta bancária já está dentro do saldo da própria conta — nunca é
  somado de novo nem vira posição. Posições são separadas e somam
  como investimentos. Conta `INVESTMENT` conectada e posições do
  **mesmo item** não dobram: havendo posição contável do item, as
  posições substituem o saldo da conta de investimento daquele item;
  item sem posição contável mantém o saldo da conta.
- `computeWealth` é a definição única de patrimônio (Home,
  Patrimônio/Investimentos, Análise e deck mostram o mesmo total).

### Conexão mais direta (tarefa 10)

O servidor descobre o id do conector MeuPluggy (env
`PLUGGY_MEU_CONNECTOR_ID` ou `fetchConnectors({ name: 'MeuPluggy' })`
com casamento de nome exato, cache em memória) e o entrega junto do
connect token; o widget recebe `selectedConnectorId` +
`connectorIds: [id]` (pula a lista de instituições, cai direto no
MeuPluggy), `forceOauthInBrowser: false` explícito (a prop vence a
configuração da API que forçaria outra guia),
`allowFullscreen: false` (modal centralizado no celular) e
`countries: ['BR']`. Sem descoberta, o widget abre na seleção normal.

O que não dá para pular sem custo: a tela de termos do widget (sem
prop para isso) e o login/autorização na conta Meu Pluggy — parte do
fluxo gratuito, onde as conexões vivem e são espelhadas para a
aplicação; seleção direta de banco sem esse login é aplicação de
produção paga. O popup de OAuth nasce dentro do iframe do widget;
não há prop de "mesma janela" no SDK instalado e o pai não intercepta
`window.open` cross-origin, então no Safari do iPhone ele pode virar
outra guia — imposto pelo widget/conector. Ao concluir, o retorno é
para o modal e o app salva + sincroniza como antes.

## 11. `recurrence_rules` — regras aprendidas (camada 2)

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `descriptionKey` | `String` | Sistema — descrição normalizada (`normalizeDescription`: minúsculas, sem acento, sem números/pontuação) | Movimentações |
| `isRecurring` | `Boolean` @default(false) | Manual (marcação numa movimentação) | Movimentações |
| `isFixed` | `Boolean` @default(false) | Manual (marcação numa movimentação) | Movimentações |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

`@@unique([userId, descriptionKey])`. Toda movimentação futura com a mesma
descrição normalizada herda estes flags sozinha (`recurrenceSource =
'learned'`).

## 12. `tx_flags` — flag manual por movimentação (camada 2)

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `txId` | `String` | Sistema — id da `Transaction` (ou do lançamento gerado/sincronizado) | Movimentações |
| `isRecurring` | `Boolean?` | Manual (`POST /api/transactions/flag`) | Movimentações |
| `isFixed` | `Boolean?` | Manual | Movimentações |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

`@@unique([userId, txId])`. É a flag mais específica: vence o override e a
regra aprendida na hora de exibir a movimentação.

## 13. `tx_overrides` — lançamentos editados (espelho editável)

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `txId` | `String` @unique | Sistema — id da `Transaction` original | Movimentações |
| `description` | `String` | Manual (edição do lançamento) | Movimentações |
| `category` | `String` | Manual | Movimentações, Visão geral |
| `amount` | `Decimal(12,2)` | Manual | Todas (reflete em faturas, categorias e projeção) |
| `date` | `DateTime` | Manual | Todas (se mudar de mês, o lançamento move de mês) |
| `type` | `String` (`DEBIT` \| `CREDIT`) | Manual | Movimentações |
| `status` | `String` (`POSTED` \| `PENDING`) | Manual | Movimentações |
| `cardId` | `String?` | Manual | Movimentações, Cartões |
| `channel` | `String?` | Manual | Movimentações |
| `accountLabel` | `String?` | Manual | Movimentações |
| `isRecurring` | `Boolean` @default(false) | Manual | Movimentações |
| `isFixed` | `Boolean` @default(false) | Manual | Movimentações |
| `installmentNumber` | `Int?` | Manual | Parcelas |
| `totalInstallments` | `Int?` | Manual | Parcelas |
| `billForecast` | `String?` | Manual | Parcelas |
| `paymentType` | `String?` | Manual | Parcelas |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

O provedor mescla o override com a movimentação original (mock ou Pluggy):
o override é a versão editada completa. A edição reflete nas faturas do
ciclo, nas categorias e na projeção, porque todos derivam das movimentações.

## 14. `category_goals` — metas de gasto por categoria (segunda view)

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `category` | `String` (ex.: "Alimentação") | Manual (usuário define a meta) | Visão geral — detalhe de "Gastos por categoria" (gasto abaixo/acima da meta) |
| `targetAmount` | `Decimal(12,2)` | Manual | Visão geral — detalhe de categoria |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

`@@unique([userId, category])` — uma meta por categoria.

## 15. `physical_assets` — patrimônio físico (segunda view)

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `name` | `String` (ex.: Apartamento Casa Verde, Honda Civic) | Manual (cadastro na tela de Investimentos) | Investimentos, Visão geral (Patrimônio total) |
| `type` | `String` (`'IMOVEL'` \| `'VEICULO'` \| `'OUTRO'`) | Manual | Investimentos |
| `value` | `Decimal(12,2)` | Manual (valor atual estimado) | Investimentos, Visão geral (Patrimônio total) |
| `createdAt` / `updatedAt` | `DateTime` | Sistema | — |

O patrimônio total da segunda view é: saldos das contas (`accounts.balance`,
que virá da Pluggy) + investimentos + patrimônio físico (`physical_assets`).
O limite consumido dos cartões **não** é patrimônio e não entra aqui.

## 16. `deleted_fixed_bills` — contas do modelo excluídas

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `billId` | `String` (ex.: `'aluguel'` — id da conta do modelo) | Manual (usuário exclui uma conta do modelo) | Contas fixas |
| `createdAt` | `DateTime` | Sistema | — |

`@@unique([userId, billId])`. Contas do modelo só podem ser "excluídas" por
marcação (não voltam a aparecer); contas manuais são apagadas de fato em
`fixed_bills`. No repositório em memória isto é só um conjunto de ids
(`deletedFixedBillIds`); no banco, a tabela.

## 17. `suggestion_resolutions` — sugestões de recorrência resolvidas

| Campo | Tipo | Origem | Usa em |
| --- | --- | --- | --- |
| `id` | `String` (cuid) | Sistema | — |
| `userId` | `String` | Sistema | — |
| `suggestionId` | `String` (ex.: `'sug:tim controle\|cartao\|nubank'`) | Sistema — id estável da sugestão | Movimentações |
| `action` | `String` (`'confirm'` \| `'dismiss'`) | Manual (usuário confirma ou dispensa) | Movimentações |
| `createdAt` | `DateTime` | Sistema | — |

`@@unique([userId, suggestionId])`. Sugestões resolvidas não voltam a
aparecer. Confirmar como fixa cria também a conta em `fixed_bills` e a
regra em `recurrence_rules`.

---

## Derivados (não persistem)

Calculados em tempo de execução a partir das movimentações (e das tabelas
acima). Ficam em `src/lib/billing.ts` e `src/lib/data/mock.ts`
(`MockFinanceProvider`); o provedor de banco vai recalcular do mesmo jeito.

| Derivado | Como é calculado | Onde aparece |
| --- | --- | --- |
| **Fatura do ciclo** (`CardInvoice.invoiceTotal`) | Soma dos gastos `DEBIT` do cartão com data dentro do ciclo (`closeDay+1` do mês anterior até `closeDay`) + parcelas cuja cobrança (`chargeDay`) cai no ciclo | Visão geral, Cartões |
| **Total a pagar do mês** (`MonthSummary.totalToPay`) | Faturas cujo **vencimento** cai no mês + contas fixas fora do cartão com vencimento no mês | Visão geral (KPI "Total a pagar") |
| **Limite consumido** (`limitUsedPct`, saldo bloqueado) | `invoiceTotal / limit` por cartão; o valor bloqueado é liberado conforme as faturas são pagas | Cartões |
| **Gastos por categoria** (`CategorySpend[]`) | Movimentações do ciclo por categoria + parcelas como "Compras parceladas" | Visão geral |
| **Linha do tempo do dinheiro** (`timeline`, `paymentPeriods`) | Receita no dia 5, depois os vencimentos em ordem, com saldo acumulado após cada um; vencimentos com até 3 dias de distância formam um período de pagamento | Visão geral (Fluxo de caixa / linha do tempo) |
| **Histórico receita × despesa** (`history`, 6 meses) | Receita do mês vs. total a pagar do mês, mês a mês | Visão geral (gráfico) |
| **Projeção 60 meses** (`ProjectionMonth[]`) | Por mês: faturas por ciclo + fixas fora do cartão (+ custo anual de julho); `expectedRevenue` da receita; `actual` só para meses passados; `startsNegative` quando comprometido > receita | Projeção / Fluxo de caixa |
| **Checklist de fechamento** | Hoje estático no mock (faturas conferidas, fixas pagas, receita confirmada, reserva) — sem tabela; `fixed_bill_payments` cobre a parte de "fixas pagas" | Visão geral |
| **Sugestões de recorrência** (`RecurrenceSuggestion`) | Detecção por padrão (`recurrence.ts`): mesma descrição normalizada + valor dentro de ±15% da mediana, em 3+ meses distintos; confiança cresce com ocorrências e estabilidade do valor | Movimentações |
| **Custo recorrente do cartão** (`Card.recurringCost`) | No provedor real: soma das transações confirmadas como recorrentes naquele cartão (não é valor fixo) | Cartões |
| **Custo anual de julho** | Hoje fixo no mock (R$ 5.000, seguro + IPVA) — **sem tabela ainda**; se virar dado real, criar uma tabela de custos anuais ou uma `FixedBill` com periodicidade anual | Projeção (julho começa negativo) |
| **Gasto este mês** (segunda view) | Só lançamentos avulsos do mês — exclui parcelas e recorrentes | Visão geral (segunda view) |
| **Ritmo de gastos** (segunda view) | Gasto até aqui no mês, média diária, projeção de fim de mês e se fica acima/abaixo do previsto | Análise (segunda view) |

---

## Fluxo de dados Pluggy → banco → telas

```
Pluggy Connect (widget, frontend, só vê o connect token)
        │ onSuccess → itemId
        ▼
POST /api/pluggy/* (servidor, com CLIENT_ID/CLIENT_SECRET — nunca no frontend)
        │ GET /accounts, /transactions, /bills, /investments (apiKey, válida 2h)
        ▼
Mapper (src/lib/pluggy/mapper.ts) — Pluggy → tipos do app
        │ mapPluggyTransaction · mapPluggyAccountToCard · mapPluggyBill
        ▼
Sync → Postgres (upsert por pluggyId, para não duplicar)
        │ accounts → accounts (+ cards: closeDay/dueDay das bills)
        │ transactions → transactions (pluggyId @unique)
        │ bills → cards.closeDay/dueDay
        │ CREDIT do mês → revenues (opção A, recomendada)
        │ creditCardMetadata → installments (pluggyId @unique)
        │ investments → investment_positions (espelho por item; leitura só ACTIVE c/ saldo)
        │ atualiza pluggy_items.lastSyncAt
        ▼
Provedor de dados (lê do banco, implementa FinanceProvider)
        │ aplica tx_overrides, tx_flags e recurrence_rules
        │ calcula derivados (faturas, total a pagar, timeline, projeção)
        ▼
GET /api/dashboard → UI (Visão geral, Cartões, Parcelas,
Movimentações, Contas fixas, Projeção, Pluggy)
```

**Webhook** (`POST /api/pluggy/webhook`): a Pluggy avisa quando há dados
novos; o servidor re-faz o sync do item e atualiza `lastSyncAt`.

**Regras do sync**:

1. `pluggyId` é a chave de idempotência — o mesmo `id` da Pluggy nunca
   cria duas linhas (`@unique` em `transactions` e `installments`).
2. O sync nunca apaga edições do usuário: `tx_overrides`, `tx_flags` e
   `recurrence_rules` são camadas por cima dos dados sincronizados, não
   são tocadas pelo sync.
3. Cartão novo na Pluggy vira `Card` com `closeDay`/`dueDay` vindos da
   próxima fatura (`GET /bills`); `limit` e `gradient` são manuais.
4. Sem dados no banco, as páginas mostram estados vazios honestos
   ("nenhuma movimentação neste mês", "conecte sua conta") — nunca números
   inventados.

---

## Índices e unicidades (resumo)

| Tabela | Unicidade / índice |
| --- | --- |
| `users` | `email` @unique |
| `categories` | `@@unique([userId, name])` |
| `transactions` | `pluggyId` @unique; `@@index([userId, date])` |
| `installments` | `pluggyId` @unique |
| `fixed_bill_payments` | `@@unique([fixedBillId, month])` |
| `revenues` | `@@unique([userId, month, source])` |
| `pluggy_items` | `itemId` @unique |
| `recurrence_rules` | `@@unique([userId, descriptionKey])` |
| `tx_flags` | `@@unique([userId, txId])` |
| `tx_overrides` | `txId` @unique |
| `category_goals` | `@@unique([userId, category])` |
| `accounts` | `pluggyId` @unique |
| `deleted_fixed_bills` | `@@unique([userId, billId])` |
| `suggestion_resolutions` | `@@unique([userId, suggestionId])` |

Todas as relações usam `onDelete: Cascade` (apagar o usuário apaga tudo),
exceto `Transaction.card` e `FixedBill.card`, que usam `SetNull` (apagar o
cartão não apaga o histórico de movimentações/contas).
