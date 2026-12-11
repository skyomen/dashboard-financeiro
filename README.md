# Dashboard Financeiro — Settle

Dashboard pessoal de finanças — gastos por cartão **e** por categoria, faturas, parcelas em aberto, contas fixas, receita × despesa e projeção de valores já comprometidos nos próximos meses (com alerta de mês que já começa negativo).

O app se chama **Settle** ("Suas contas, resolvidas.") e usa a interface da **versão 2**: telas inspiradas no Revolut — Home com carrossel de valores e tira de meses, Movimentações, Análise em 6 capítulos, Cartões com mini-mapa de ATMs, Parcelas, Contas fixas, Fluxo de Caixa, Categorias com metas e Patrimônio — com splash e login na identidade Settle (tipografia Sora, logotipo do kit `brand/`). Os dados são sempre reais: tudo vem do banco via API, ou é derivado dela; sem dados, o app mostra estados vazios honestos, nunca números inventados.

Rebuild em Next.js do modelo visual original, já preparado para receber dados reais via **Pluggy (Open Finance)** e banco de dados (Prisma). Por padrão roda com o **provedor de banco** (`FINANCE_PROVIDER=db`): lê do Postgres (Supabase) quando `DATABASE_URL` está definida, senão do repositório em memória (vazio — estados vazios honestos, nada inventado). O provedor com dados fictícios só vale com `FINANCE_PROVIDER=mock` explícito, para desenvolvimento.

> **Privacidade:** o deploy pode ser público na Vercel, mas o conteúdo é privado: toda rota exige login por senha (cookie de sessão assinado). Veja [Segurança](#segurança).

---

## Quero usar o app com meus dados (guia completo, do zero)

Este guia é para quem recebeu o link deste repositório e quer rodar o app com os **próprios** dados. Cada pessoa roda a **sua própria cópia**: seu GitHub, seu Supabase, sua Vercel e sua Pluggy. Ninguém vê os dados bancários de ninguém e ninguém guarda a senha de banco de ninguém — esse é o modelo recomendado (cada instância isolada), em vez de todo mundo usar um único app com as credenciais dos outros.

Tempo estimado: 30–45 minutos. Tudo abaixo usa plano gratuito. Você vai precisar de: conta no GitHub, conta no Supabase, conta na Vercel e conta na Pluggy.

### Passo 0 — Criar as contas (todas gratuitas)

1. **GitHub:** https://github.com/signup — crie a conta e confirme o e-mail.
2. **Supabase:** https://supabase.com — entre com a conta do GitHub ("Continue with GitHub").
3. **Vercel:** https://vercel.com — entre com a conta do GitHub.
4. **Pluggy:** https://meu.pluggy.ai — crie a conta (é nela que você conecta seus bancos). O painel da aplicação é https://dashboard.pluggy.ai, com o **mesmo e-mail**.

### Passo 1 — Copiar o projeto (fork)

1. Abra https://github.com/skyomen/dashboard-financeiro e clique em **Fork** (canto superior direito) para copiar o repositório para a sua conta.
2. Se o repositório estiver privado, o fork só funciona para quem tem acesso: peça um convite de colaborador ao dono, ou o repositório precisa estar público.
3. Opcional, para rodar no seu computador: `git clone https://github.com/SEU-USUARIO/dashboard-financeiro.git` e depois `npm install`.

### Passo 2 — Banco de dados no Supabase

1. No Supabase, crie um projeto: nome à escolha (ex.: `dashboard-financeiro`), região **São Paulo (sa-east-1)** e uma senha para o banco — **anote essa senha**, ela é a senha do role `postgres`, usada só para migrations.
   - Atenção: o plano gratuito permite **2 projetos ativos** por conta. Projetos pausados não contam — se atingir o limite, pause um projeto que não usa.
2. Aguarde o projeto ficar **Healthy**. Abra o **SQL Editor** → **New query**.
3. Cole o conteúdo de `supabase/schema.sql` (está no repositório) e clique em **Run**. Se aparecer um aviso sobre Row Level Security (RLS), escolha **Run without RLS** — o schema já vem exatamente como deve ser executado.
4. Confirme no **Table Editor**: devem existir **17 tabelas** (`users`, `cards`, `categories`, `transactions`, `installments`, `fixed_bills`, `fixed_bill_payments`, `revenues`, `pluggy_items`, `recurrence_rules`, `tx_flags`, `tx_overrides`, `category_goals`, `physical_assets`, `accounts`, `deleted_fixed_bills`, `suggestion_resolutions`).
5. Crie o usuário restrito do app: gere uma senha forte com `openssl rand -hex 24` (ou qualquer gerador de senhas), abra `supabase/least-privilege-role.sql`, substitua `TROQUE-ESTA-SENHA-ANTES-DE-EXECUTAR` pela senha gerada e rode o arquivo inteiro no SQL Editor.
6. Confirme com esta query (deve retornar 1 linha): `SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_app';`
7. Monte a **DATABASE_URL** de runtime com o role restrito (não use o `postgres` aqui):
   `postgresql://dashboard_app:<senha-que-você-gerou>@db.<ref-do-projeto>.supabase.co:5432/postgres`
   O host está em **Settings → Database → Connection string**. Guarde essa string no seu gerenciador de senhas — ela vai na Vercel no Passo 5.

### Passo 3 — Pluggy (conectar seus bancos)

1. Em https://meu.pluggy.ai, conecte seus bancos e cartões. O plano gratuito **Meu Pluggy** permite até **5 conexões**, só de contas no seu nome.
2. Em https://dashboard.pluggy.ai (mesmo e-mail), vá em **Customização** e ative o conector **MeuPluggy**.
3. Crie uma **aplicação** e copie o `CLIENT_ID` e o `CLIENT_SECRET`. O secret aparece **uma única vez** — guarde com segurança.
4. Gere o segredo do webhook com `openssl rand -hex 32` e guarde como `PLUGGY_WEBHOOK_SECRET` — ele vai na Vercel e no painel da Pluggy (Passo 6).

### Passo 4 — Senhas do app

1. Escolha uma **passphrase de login** (6 ou mais palavras, ex.: `casa-verde-café-manhã-...`) e gere o hash:
   `printf 'sua-passphrase' | shasum -a 256` → esse valor é o `APP_PASSWORD_HASH`.
2. Gere o segredo da sessão com `openssl rand -hex 32` → `SESSION_SECRET`. Ele é **obrigatório**: sem ele o app nem inicia a sessão.

### Passo 5 — Deploy na Vercel

1. Na Vercel: **Add New → Project → importe o seu fork** do repositório.
2. Em **Environment Variables**, defina (marque **Production, Preview e Development**):
   - `DATABASE_URL` — a string montada no Passo 2 (role `dashboard_app`)
   - `APP_PASSWORD_HASH` — o hash do Passo 4
   - `SESSION_SECRET` — o segredo do Passo 4
   - `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET` — do Passo 3
   - `PLUGGY_WEBHOOK_SECRET` — do Passo 3
   - `FINANCE_PROVIDER=db`
3. Clique em **Deploy**. O domínio `https://<seu-projeto>.vercel.app` já serve o app — faça login com a sua passphrase.
4. Recomendado: ative a **Proteção de Deploy** da Vercel (Settings → Deployment Protection) e o **2FA** no GitHub, Supabase, Vercel e Pluggy.

### Passo 6 — Webhook da Pluggy (para os dados atualizarem sozinhos)

1. No painel da Pluggy (aplicação → **Webhooks**), cadastre `https://<seu-domínio>/api/pluggy/webhook` com o mesmo `PLUGGY_WEBHOOK_SECRET` do Passo 3.
2. No app, abra a **tela de Cartões** (ícone no topo da Home) e toque em **Adicionar via OpenFinance**: o widget já abre direto no conector **MeuPluggy** (o servidor descobre o conector e pula a lista de instituições; banco direto não entra no plano gratuito). Aceite os termos e autorize na sua conta Meu Pluggy — esse login é parte do fluxo gratuito e não dá para pular sem plano pago; no iPhone, a autorização pode abrir em outra guia do Safari e voltar ao app ao concluir. Pronto: contas, cartões, transações e posições de investimento passam a sincronizar e o dashboard lê do banco.

### Passo 7 — Conferir se deu tudo certo

- O login funciona com a sua passphrase.
- Depois do primeiro sync, o dashboard mostra suas contas, cartões e movimentações.
- Sem dados ainda, o app mostra estados vazios honestos ("Nenhum dado ainda") — é normal, não é erro.

### Atalho: peça para a sua IA fazer tudo

Copie o bloco abaixo e cole na sua IA (Muse, ChatGPT ou outra). Ela faz os passos por você — só vai pedir o que você precisa digitar nos painéis:

```
Quero usar o app de finanças do repositório https://github.com/skyomen/dashboard-financeiro com os MEUS dados, na MINHA própria conta (cada pessoa tem sua instância isolada — nada de multiusuário).
Faça por mim, passo a passo, pedindo só o que eu preciso digitar:
1. Fork/clone do repositório para a minha conta do GitHub.
2. Criar meu projeto no Supabase (região São Paulo), rodar supabase/schema.sql e depois supabase/least-privilege-role.sql com uma senha forte gerada para o role dashboard_app, e montar minha DATABASE_URL com esse role.
3. Me guiar na Pluggy (Meu Pluggy): conectar meus bancos em meu.pluggy.ai, criar a aplicação em dashboard.pluggy.ai e pegar CLIENT_ID, CLIENT_SECRET e o segredo do webhook.
4. Gerar APP_PASSWORD_HASH (da minha passphrase de 6+ palavras) e SESSION_SECRET.
5. Importar o repositório na Vercel, configurar as variáveis de ambiente (DATABASE_URL, APP_PASSWORD_HASH, SESSION_SECRET, PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, PLUGGY_WEBHOOK_SECRET, FINANCE_PROVIDER=db) e fazer o deploy.
6. Cadastrar o webhook https://<meu-domínio>/api/pluggy/webhook no painel da Pluggy.
7. Conferir o login e o primeiro sync.
Regras: nunca coloque senhas ou segredos no código nem no git; .env.local fica só local; a senha do banco do Supabase e os segredos da Pluggy eu digito nos painéis.
```

---

## Como rodar localmente

```bash
npm install
cp .env.example .env.local   # preencha as variáveis (abaixo)
npm run dev                  # http://localhost:3000
```

Outros comandos:

```bash
npm run build    # build de produção (o que a Vercel roda)
npm run start    # serve o build
npm run typecheck
npm run lint
```

### Variáveis de ambiente

| Variável | Para quê |
| --- | --- |
| `APP_PASSWORD_HASH` | SHA-256 da senha de login. Gere com: `printf 'sua-senha-forte' \| shasum -a 256` |
| `APP_PASSWORD` | Alternativa **somente dev local** (texto puro). Nunca use na Vercel. |
| `SESSION_SECRET` | Segredo do cookie de sessão (mín. 32 caracteres). Gere com: `openssl rand -hex 32` |
| `PLUGGY_CLIENT_ID` / `PLUGGY_CLIENT_SECRET` | Credenciais da aplicação no painel da Pluggy |
| `PLUGGY_WEBHOOK_SECRET` | Segredo do webhook da Pluggy (opcional por enquanto) |
| `DATABASE_URL` | Postgres (Supabase, Neon, Vercel Postgres…) — liga o Prisma. Sem ela, o app usa o repositório em memória (vazio, sem persistência) |
| `FINANCE_PROVIDER` | `db` (padrão, lê do banco) ou `mock` (só dev explícito, dados fictícios). `pluggy` é alias de `db`: a Pluggy é fonte de sync, não provedor |

Sem `APP_PASSWORD_HASH` (ou `APP_PASSWORD`) o login responde 500 — é de propósito: sem senha configurada, ninguém entra.

### Como rodar com banco (Supabase)

1. Crie o projeto no [Supabase](https://supabase.com) (ou outro Postgres) e copie a **connection string** (aba Settings → Database → Connection string, modo *Session* / porta 5432).
2. Em `.env.local`, defina `DATABASE_URL=postgresql://...` (sem commitar o arquivo).
3. Rode as migrations e gere o cliente Prisma:
   ```bash
   npx prisma migrate deploy   # ou: npx prisma migrate dev --name init (dev local)
   npx prisma generate
   ```
   O DDL também existe pronto em `supabase/schema.sql` (mesmo conteúdo da migration `prisma/migrations/20261209_init/migration.sql`).
4. `npm run dev` — o app passa a ler e gravar no banco (`getRepository()` devolve o `PrismaFinanceRepository` quando `DATABASE_URL` está definida). O usuário é único: `id = 'default'`, `email = 'local@dashboard'`, criado automaticamente na primeira operação.

Sem `DATABASE_URL`, o app continua funcionando com o repositório em memória — vazio e sem persistência entre restarts (edições, flags e contas criadas somem ao reiniciar). Com o banco, tudo persiste.

> Sem dados no banco, o dashboard mostra estados vazios honestos ("Nenhum dado ainda — conecte sua conta via Pluggy ou cadastre manualmente") e projeta zero: a receita é 0 quando não há receita registrada, não há custo anual fictício de julho nem variação inventada de receita. O checklist de fechamento deriva só do que existe de fato (faturas do mês, fixas pagas, receita registrada, conexão Pluggy ativa).

---

## Deploy na Vercel

1. Suba este repositório para o GitHub (privado ou público — o código não contém segredos).
2. Na Vercel: **Add New → Project → importe o repositório**.
3. Em **Environment Variables**, defina: `APP_PASSWORD_HASH`, `SESSION_SECRET`, `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` (e `DATABASE_URL` quando houver banco).
4. Deploy. O domínio `*.vercel.app` já serve o app; o middleware protege todas as rotas.

---

## Arquitetura

```
┌───────────────────────────── navegador ─────────────────────────────┐
│  page.tsx → V2Shell (client, src/components/v2/)                    │
│    ├─ HomeV2 (carrossel, tira de meses, cartões, vencimentos,       │
│    │  categorias, patrimônio) + pull-to-refresh                     │
│    ├─ MovesV2 (lista, filtros em sheet, busca, edição em sheet)    │
│    ├─ AnalysisV2 + AnalysisDeck (6 capítulos) + CashFlowV2          │
│    ├─ CardsV2 (skins, sync, add manual/OpenFinance) + AtmMap       │
│    ├─ ParcelsV2, FixedV2 (+ FixedBillSheet), CategoriesV2,          │
│    │  WealthV2, ProfileV2, SearchV2                                 │
│    └─ PluggyConnectLauncher (widget Pluggy, na tela de Cartões)     │
└───────────────┬──────────────────────────────┬──────────────────────┘
                │ fetch /api/dashboard         │ POST /api/pluggy/*
┌───────────────▼──────────────────────────────▼──────────────────────┐
│  Next.js (App Router) — middleware.ts protege tudo, exceto /login   │
│    ├─ /api/dashboard → FinanceProvider (db por padrão, mock só com FINANCE_PROVIDER=mock)                  │
│    ├─ /api/auth/login|logout → cookie de sessão assinado (HMAC)     │
│    └─ /api/pluggy/* → cliente server-only da Pluggy                 │
└───────────────┬──────────────────────────────┬──────────────────────┘
                │                              │
        lib/data (provider)             lib/pluggy (client/mapper)
        lib/db (repository)             lib/auth (sessão HMAC)
                │
        prisma/schema.prisma  ←  Postgres (Supabase) — ligado via PrismaFinanceRepository
```

### Camadas

- **`src/lib/types.ts`** — contrato do app. A UI só conhece estes tipos.
- **`src/lib/data/`** — `FinanceProvider` (interface) + `DbFinanceProvider` (lê do repositório: cartões, transações, parcelas, fixas, receitas e categorias do banco; deriva faturas, linha do tempo, projeção e checklist com a mesma matemática do mock, sem inventar dados) e `MockFinanceProvider` (dados fictícios, só com `FINANCE_PROVIDER=mock`). Trocar a fonte de dados não muda a tela.
- **`src/lib/pluggy/`** — cliente server-only (`import 'server-only'` quebra o build se um componente cliente importar), mapeamento Pluggy → tipos do app e `PluggyFinanceProvider` (**stub/TODO** — a Pluggy é fonte de sync, não provedor: o sync grava no banco e o dashboard lê do banco).
- **`src/lib/db/`** — `FinanceRepository` (interface) + `PrismaFinanceRepository` (Postgres, via Prisma Client) + `MemoryRepository` (dev, sem `DATABASE_URL`). O schema Prisma está em `prisma/schema.prisma` (User, Card, Category, Transaction, Installment, FixedBill, Revenue, PluggyItem, Account, RecurrenceRule, TxFlag, TxOverride e demais tabelas — ver `docs/data-model.md`).
- **`src/lib/auth/`** — sessão por cookie assinado HMAC-SHA256 (WebCrypto, funciona no Edge Runtime do middleware).
- **`middleware.ts`** — exige sessão em todas as rotas, exceto `/login` e `/api/auth/*`.

---

## Pluggy — como funciona e o que falta

Fluxo oficial (docs: https://mcp.pluggy.ai/en/docs/quickstart):

1. Crie a conta e uma **aplicação** no painel da Pluggy (https://dashboard.pluggy.ai). O `CLIENT_SECRET` aparece uma única vez — guarde com segurança. Aplicações novas já têm acesso ao **Sandbox** (instituições falsas) para testar.
2. O servidor troca `CLIENT_ID`/`CLIENT_SECRET` por uma **apiKey** (`POST /auth`, válida 2h) — `POST /api/pluggy/auth`.
3. O servidor cria um **connect token** (`POST /connect_token`, válido 30 min) — `POST /api/pluggy/connect-token`. É o único token que o frontend vê.
4. O frontend abre o **Pluggy Connect widget** com o token; o widget faz o login no banco e cria o **Item**. O `itemId` volta no `onSuccess`.
5. O servidor lê os dados com a apiKey: `GET /api/pluggy/accounts`, `GET /api/pluggy/transactions` (já mapeadas, com `installmentNumber`, `totalInstallments`, `billForecastDate`, `paymentType`), e recebe eventos em `POST /api/pluggy/webhook`.

O que a Pluggy entrega e o dashboard usa: contas/saldos, transações por categoria, faturas (fechamento/vencimento), parcelas (`creditCardMetadata`) e investimentos. O que continua sendo lógica do app: projeção de faturas futuras, mês que já começa negativo e o modelo de custos fixos/recorrentes.

**Fluxo Pluggy → banco → telas:** o sync (a implementar) grava contas, transações, faturas, parcelas e receitas no Postgres (upsert por `pluggyId`, para não duplicar) e atualiza `pluggy_items.lastSyncAt`; o dashboard lê sempre do banco, via `DbFinanceProvider` (`FINANCE_PROVIDER=db`, padrão) — a Pluggy nunca alimenta a tela diretamente. Edições do usuário (`tx_overrides`, `tx_flags`, `recurrence_rules`) são camadas por cima dos dados sincronizados e o sync nunca as apaga. Ver `docs/data-model.md` (seção "Fluxo de dados Pluggy → banco → telas").

## Contas fixas e recorrentes — modelo em 3 camadas

As movimentações são o coração do app: quase tudo deriva delas.

1. **Detecção por padrão** (`src/lib/data/recurrence.ts`): mesma descrição normalizada + valor dentro de ±15% da mediana, em 3+ meses distintos, vira sugestão na página de Movimentações. O usuário confirma como **fixa e recorrente** (cria a conta fixa, ex.: TIM) ou **só recorrente** (ex.: Netflix), ou dispensa. Parcelas e receitas não entram na detecção.
2. **Marcação manual**: em qualquer movimentação dá para sinalizar recorrente e/ou fixa (`POST /api/transactions/flag`). A marcação é salva no repositório e vira **regra aprendida** (`RecurrenceRule`, chave = descrição normalizada): as próximas com a mesma descrição já chegam classificadas sozinhas.
3. **Tabela de movimentações**: a página de Movimentações é uma tabela ordenada por **data de lançamento decrescente** (a ordem em que os lançamentos chegam da Pluggy), com filtros que combinam entre si — busca por descrição, período (de/até), cartão ou conta, categoria e tipo (receita/despesa) — e clique na linha abre a **edição do lançamento** (descrição, valor, data, categoria, cartão/conta, tipo e marcadores), salva via `PATCH /api/transactions/[id]` como override no repositório (`TxOverride`, persistido no banco quando há `DATABASE_URL`). Se a data mudar de mês, o lançamento move de mês. A edição reflete nas faturas do ciclo, nas categorias e na projeção, porque todos derivam das movimentações.
3. **Cadastro manual**: a página de Contas Fixas tem CRUD completo (`GET/POST /api/fixed-bills`, `PUT/DELETE /api/fixed-bills/[id]`), com nome, valor, dia de vencimento, forma de pagamento (cartão, Pix, boleto, débito) e os marcadores fixa/recorrente — uma conta pode ser os dois, como a TIM e o aluguel via Pix. A página mostra só as fixas; recorrentes sem valor fixo (Netflix, Spotify) ficam numa seção separada.

**Derivação:** o total de fixas do resumo e a projeção leem `getFixedBills()` (só `isFixed`), então contas criadas/editadas/excluídas refletem neles automaticamente. O custo recorrente do cartão (`Card.recurringCost`) é derivado das transações confirmadas como recorrentes naquele cartão, para não contar duas vezes com as contas fixas criadas a partir de sugestões.

**Persistência:** com `DATABASE_URL` definida, marcações, regras, sugestões resolvidas, contas criadas e edições de lançamentos (`TxOverride`) persistem no Postgres. Sem ela, o repositório em memória não persiste entre restarts — tudo some ao reiniciar o servidor.

**Regra de ouro:** `CLIENT_SECRET` e apiKey **nunca** vão para o frontend. O `server-only` em `src/lib/pluggy/client.ts` garante isso em build.

---

## Ciclo de faturamento — como o mês é calculado

Tudo que o usuário gasta num mês, ele paga no mês seguinte. O mês do dashboard **não** é o mês corrido: é o ciclo de cada cartão (`src/lib/billing.ts`).

1. **Fatura do mês M** de um cartão = gastos do dia (closeDay + 1) do mês M-1 até o dia closeDay do mês M. Ex.: cartão que fecha no dia 1 — gastos de 02/dez a 01/jan pertencem à fatura de janeiro, paga em janeiro. O dia de fechamento pode não existir no mês (dia 31 em fevereiro): vale o último dia do mês.
2. **Atribuição por data**: cada movimentação com data cai na fatura do ciclo que contém a data (`invoiceMonthForDate`). Parcelas também: cada cobrança mensal cai no dia `chargeDay` do parcelamento, e o valor entra na fatura do ciclo daquele dia. A fatura exibida no mês é a soma dos gastos do ciclo — não há mais valor fixo por mês.
3. **"A pagar" do mês** = faturas cujo **vencimento** cai no mês + contas fixas com vencimento no mês. O vencimento é o dueDay: se dueDay > closeDay, vence no mesmo mês; senão, no mês seguinte (ex.: fecha dia 28, vence dia 5 → a fatura de dezembro vence em 05/jan). Por isso a fatura do ciclo de dezembro pode ser paga em janeiro — é o modelo do usuário.
4. **Linha do tempo do dinheiro** (Próximos vencimentos, na Home): a receita chega no dia 5 e depois vêm os vencimentos em ordem, com o saldo acumulado depois de cada um. Vencimentos com até 3 dias de distância formam um período de pagamento. O painel diz se a receita cobre tudo que vence no mês e quanto falta quando não cobre.
5. **Fechamento e vencimento são editáveis por cartão** (botão no card da página de Cartões, `PATCH /api/cards/[id]`, persistido no repositório — no banco quando há `DATABASE_URL`, senão em memória). O ciclo é recalculado a partir dos novos dias.
6. **Contas fixas pagas no cartão** já estão dentro da fatura (a cobrança aparece como movimentação do ciclo) e **não** somam no total de fixas, para não contar duas vezes — na página de Contas elas levam o selo "Na fatura". A projeção de 60 meses usa as faturas por ciclo + fixas fora do cartão. (No provedor mock, julho ainda soma um custo anual fictício de R$ 5.000 e receita menor — no provedor de banco não há custo anual fictício: sem dados, o mês projeta 0.)

**Exemplo (fictício):** Nubank fecha dia 28 e vence dia 5. Um gasto de R$ 200 em 15/dez cai na fatura de dezembro (ciclo 29/nov–28/dez), que vence em 05/jan — então aparece no "A pagar" de **janeiro**, não de dezembro. Já o BTG (fecha dia 15, vence dia 22) tem a fatura de dezembro vencendo em 22/dez, dentro do próprio mês.

**Limite conhecido:** no provedor real, o `recurringCost` estático do cartão não é mais usado para compor faturas ou projeção — as recorrências já entram via movimentações. Ele continua no tipo `Card` por compatibilidade com o mapper da Pluggy.

---

## Segurança

- [x] Login por senha única; comparação por hash SHA-256 com `timingSafeEqual`.
- [x] Rate limiting no login (P0 — auditoria 2026-12-09): 5 falhas por IP em 15 minutos → 429 com `Retry-After` (`src/lib/auth/rate-limit.ts`). Com `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` o limite é durável (Redis); sem eles, usa memória local (paliativo em serverless).
- [x] Sessão em cookie `httpOnly` + `Secure` (produção) + `SameSite=Lax`, assinado com HMAC-SHA256 e `SESSION_SECRET`.
- [x] `middleware.ts` protege todas as rotas, exceto `/login`, `/api/auth/*` e `/api/pluggy/webhook` (o webhook se autentica pela assinatura HMAC, não por cookie).
- [x] Webhook da Pluggy com verificação de assinatura (`X-Pluggy-Signature`, anti-replay de 5 min) e **fail-closed em produção**: sem `PLUGGY_WEBHOOK_SECRET` definida, a rota responde 500 e não aceita nenhum evento.
- [x] Headers em `next.config.mjs`: CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- [x] `robots: noindex` (o painel não deve aparecer em buscadores).
- [x] `.gitignore` cobre todos os `.env*`; `.env.example` só tem nomes, nunca valores.
- [x] Nenhum segredo no código. Sem `DATABASE_URL`, nenhum dado real — só dados fictícios no mock (`FINANCE_PROVIDER=mock`).
- [x] Banco de dados ligado: `PrismaFinanceRepository` implementa `FinanceRepository` (ver `src/lib/db/prisma.ts`); `getRepository()` usa o Prisma quando `DATABASE_URL` está definida. O provedor padrão é o de banco (`FINANCE_PROVIDER=db`).
- [x] Role de menor privilégio para o runtime (P0 — auditoria 2026-12-09): `supabase/least-privilege-role.sql` cria o role `dashboard_app` com só SELECT/INSERT/UPDATE/DELETE nas 17 tabelas (sem DDL). A `DATABASE_URL` de runtime deve usar esse role; a string do `postgres` fica SÓ para migrations.
- [ ] **Antes de usar com dados reais:** use uma passphrase longa (6+ palavras) como senha de login; ative a **Proteção de Deploy da Vercel** (segundo portão além do login) e o **2FA** nas contas Supabase, GitHub, Vercel e Pluggy; revise quem tem acesso ao projeto Supabase e ao Vercel.
- [ ] **Antes de divulgar o link:** confirme que `APP_PASSWORD_HASH` e `SESSION_SECRET` estão definidos na Vercel (sem eles, ninguém entra — mas confira).
- [ ] Cadastre o webhook no painel da Pluggy apontando para `https://<seu-domínio>/api/pluggy/webhook` e defina o mesmo `PLUGGY_WEBHOOK_SECRET` no `.env.local` e na Vercel (ver `src/app/api/pluggy/webhook/route.ts`).
- [ ] Crie o role `dashboard_app` com `supabase/least-privilege-role.sql` (SQL Editor, como `postgres`) e troque a `DATABASE_URL` de runtime para ele.

---

## Próximos passos

1. **Pluggy — terminar o sync:** ligar o widget (`react-pluggy-connect`, via `PluggyConnectLauncher`) na tela de Cartões com o connect token; no `onSuccess`, salvar o `itemId` (`PluggyItem`) via API; implementar o sync lendo contas/transações/faturas da API da Pluggy e persistindo em `Transaction`/`Account`/`Installment`/`Revenue` (usar `pluggyId` para não duplicar) e atualizando `pluggy_items.lastSyncAt`. O dashboard já lê do banco (`DbFinanceProvider`, padrão) — nada mais precisa mudar na tela.
2. **Webhook:** confirmar o header de assinatura na documentação atual da Pluggy, implementar o re-sync no `POST /api/pluggy/webhook` e atualizar `PluggyItem.lastSyncAt`.
3. **Refinamentos:** criação manual de lançamentos novos pela UI (o botão Adicionar da Home ainda é um aviso — a edição de lançamentos já existe, ver seção acima), notificações de fatura próxima do vencimento, e projeção de até 120 meses na tela (o modelo já suporta — `getProjection(month, 120)`).

---

## Licença

MIT — ver `LICENSE`.
