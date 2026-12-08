# Dashboard Financeiro

Dashboard pessoal de finanças — gastos por cartão **e** por categoria, faturas, parcelas em aberto, contas fixas, receita × despesa e projeção de valores já comprometidos nos próximos meses (com alerta de mês que já começa negativo).

Rebuild em Next.js do modelo visual original, já preparado para receber dados reais via **Pluggy (Open Finance)** e banco de dados (Prisma). Hoje roda com **dados fictícios** em memória — nada aqui é dado real.

> **Privacidade:** o deploy pode ser público na Vercel, mas o conteúdo é privado: toda rota exige login por senha (cookie de sessão assinado). Veja [Segurança](#segurança).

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
| `DATABASE_URL` | Postgres (para a próxima IA ligar o Prisma) |
| `FINANCE_PROVIDER` | `mock` (padrão, dados fictícios) ou `pluggy` (TODO) |

Sem `APP_PASSWORD_HASH` (ou `APP_PASSWORD`) o login responde 500 — é de propósito: sem senha configurada, ninguém entra.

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
│  page.tsx → Dashboard (client)                                      │
│    ├─ MonthSelector + ThemeToggle (header)                          │
│    ├─ KPIs, RevenueChart (recharts), categorias, cartões,           │
│    │  parcelas, contas fixas, checklist, projeção                   │
│    └─ PluggyPanel (pede connect token ao backend)                   │
└───────────────┬──────────────────────────────┬──────────────────────┘
                │ fetch /api/dashboard         │ POST /api/pluggy/*
┌───────────────▼──────────────────────────────▼──────────────────────┐
│  Next.js (App Router) — middleware.ts protege tudo, exceto /login   │
│    ├─ /api/dashboard → FinanceProvider (mock hoje)                  │
│    ├─ /api/auth/login|logout → cookie de sessão assinado (HMAC)     │
│    └─ /api/pluggy/* → cliente server-only da Pluggy                 │
└───────────────┬──────────────────────────────┬──────────────────────┘
                │                              │
        lib/data (provider)             lib/pluggy (client/mapper)
        lib/db (repository)             lib/auth (sessão HMAC)
                │
        prisma/schema.prisma  ←  Postgres (próxima IA)
```

### Camadas

- **`src/lib/types.ts`** — contrato do app. A UI só conhece estes tipos.
- **`src/lib/data/`** — `FinanceProvider` (interface) + `MockFinanceProvider` (dados fictícios). Trocar a fonte de dados não muda a tela.
- **`src/lib/pluggy/`** — cliente server-only (`import 'server-only'` quebra o build se um componente cliente importar), mapeamento Pluggy → tipos do app e `PluggyFinanceProvider` (**stub/TODO**).
- **`src/lib/db/`** — `FinanceRepository` (interface) + `MemoryRepository` (dev). O schema Prisma está em `prisma/schema.prisma` (User, Card, Category, Transaction, Installment, FixedBill, Revenue, PluggyItem).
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

**Regra de ouro:** `CLIENT_SECRET` e apiKey **nunca** vão para o frontend. O `server-only` em `src/lib/pluggy/client.ts` garante isso em build.

---

## Segurança

- [x] Login por senha única; comparação por hash SHA-256 com `timingSafeEqual`.
- [x] Sessão em cookie `httpOnly` + `Secure` (produção) + `SameSite=Lax`, assinado com HMAC-SHA256 e `SESSION_SECRET`.
- [x] `middleware.ts` protege todas as rotas, exceto `/login` e `/api/auth/*`.
- [x] Headers em `next.config.mjs`: CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- [x] `robots: noindex` (o painel não deve aparecer em buscadores).
- [x] `.gitignore` cobre todos os `.env*`; `.env.example` só tem nomes, nunca valores.
- [x] Nenhum segredo no código. Nenhum dado real — só dados fictícios no mock.
- [ ] **Antes de divulgar o link:** confirme que `APP_PASSWORD_HASH` e `SESSION_SECRET` estão definidos na Vercel (sem eles, ninguém entra — mas confira).
- [ ] Quando o webhook for ligado, confirme o header de assinatura na doc atual da Pluggy e defina `PLUGGY_WEBHOOK_SECRET` (ver TODO em `src/app/api/pluggy/webhook/route.ts`).

---

## Próximos passos para a outra IA

1. **Banco de dados:** definir `DATABASE_URL`, rodar `npx prisma migrate dev --name init`, criar `src/lib/db/prisma.ts` com o PrismaClient implementando `FinanceRepository` e trocar `getRepository()` em `src/lib/db/memory.ts`.
2. **Pluggy — terminar o sync:** ligar o widget (`react-pluggy-connect`) no `PluggyPanel` com o connect token; no `onSuccess`, salvar o `itemId` (`PluggyItem`) via API; implementar `PluggyFinanceProvider` lendo contas/transações/faturas e persistindo em `Transaction` (usar `pluggyId` para não duplicar).
3. **Webhook:** confirmar o header de assinatura na documentação atual da Pluggy, implementar o re-sync no `POST /api/pluggy/webhook` e atualizar `PluggyItem.lastSyncAt`.
4. **Dados reais no dashboard:** trocar `FINANCE_PROVIDER=mock` para `pluggy` (ou um provedor que leia do banco) depois que o sync estiver persistindo.
5. **Refinamentos:** edição de contas fixas e receitas pela UI, notificações de fatura próxima do vencimento, e projeção de até 120 meses na tela (o modelo já suporta — `getProjection(month, 120)`).

---

## Licença

MIT — ver `LICENSE`.
