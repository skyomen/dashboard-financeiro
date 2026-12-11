-- =====================================================================
-- Dashboard Financeiro — role de menor privilégio para o runtime
-- P0 (auditoria de segurança 2026-12-09, achado A2)
--
-- PROBLEMA: o .env.example orientava usar a connection string do Supabase
-- em modo "Session", que autentica como `postgres` — role administrador,
-- que IGNORA RLS e pode até dar DROP TABLE. Se a DATABASE_URL vazar (log,
-- erro, backup, Vercel), é compromisso total do banco.
--
-- SOLUÇÃO: o app em runtime usa este role `dashboard_app`, que só tem
-- SELECT/INSERT/UPDATE/DELETE nas 17 tabelas do app — sem DDL (não cria,
-- não altera, não apaga tabelas), sem acesso a outros schemas e sem ler
-- tabelas de sistema. A senha `postgres` fica reservada para migrations.
--
-- COMO APLICAR (depois de criar o projeto no Supabase):
--   1. No Supabase: SQL Editor → cole este arquivo INTEIRO e execute
--      conectado como `postgres` (o botão "Run" do SQL Editor já usa
--      o role postgres).
--   2. Troque a senha gerada abaixo por uma forte ANTES de executar
--      (ex.: openssl rand -base64 32). Guarde-a no gerenciador de senhas.
--   3. Troque a DATABASE_URL de runtime (local .env.local e Vercel →
--      Environment Variables) para o novo role:
--        postgresql://dashboard_app:<senha>@<host>:5432/postgres
--      (mesmo host/porta da string antiga, só muda usuário e senha).
--   4. As MIGRATIONS continuam com a string do `postgres`
--      (ex.: rode `npx prisma migrate deploy` localmente com a
--      DATABASE_URL antiga, ou com DATABASE_URL_MIGRATIONS se preferir).
--   5. Teste: conecte como dashboard_app e confirme que DROP falha.
--
-- NOTA SOBRE RLS: este role NÃO ignora RLS (só o postgres ignora), mas o
-- projeto ainda não tem policies — o controle real hoje é o filtro por
-- userId em todas as queries do Prisma (src/lib/db/prisma.ts). RLS com
-- policies é um passo futuro (P2), não é pré-requisito deste role.
-- =====================================================================

-- 1) Cria o role (idempotente: roda de novo sem erro se já existir).
--    Todos os atributos vão no CREATE ROLE: a sessão do SQL Editor do
--    Supabase não consegue rodar ALTER ROLE neste projeto (erro 42501,
--    "permission denied to alter role" em 2026-12-09), então nada de
--    ALTER depois.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'dashboard_app') THEN
    CREATE ROLE dashboard_app LOGIN PASSWORD 'TROQUE-ESTA-SENHA-ANTES-DE-EXECUTAR' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 10;
  END IF;
END
$$;

-- O role pode logar, mas não é superusuário nem cria bancos/roles,
-- não herda privilégios de outros roles, e tem no máximo 10 conexões
-- simultâneas (o app usa pool; 10 é folga para 1 instância).

-- 2) Acesso ao schema public (só para enxergar as tabelas; sem CREATE).
GRANT USAGE ON SCHEMA public TO dashboard_app;

-- 3) DML nas 18 tabelas do app — e NADA além disso.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public."users",
  public."cards",
  public."categories",
  public."transactions",
  public."installments",
  public."fixed_bills",
  public."fixed_bill_payments",
  public."revenues",
  public."pluggy_items",
  public."recurrence_rules",
  public."tx_flags",
  public."tx_overrides",
  public."category_goals",
  public."physical_assets",
  public."accounts",
  public."deleted_fixed_bills",
  public."suggestion_resolutions",
  public."sessions"
TO dashboard_app;

-- 4) Sequences (caso alguma tabela use serial/identity no futuro).
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO dashboard_app;

-- 5) Tabelas criadas depois (futuras migrations) já nascem com o mesmo
--    acesso — sem precisar rodar este arquivo de novo.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO dashboard_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO dashboard_app;

-- 6) Garantia explícita: sem DDL e sem acesso fora do public.
--    (REVOKE é defesa em profundidade; por padrão o role não tem esses
--    privilégios, mas a revogação deixa a intenção registrada.)
REVOKE CREATE ON SCHEMA public FROM dashboard_app;
REVOKE ALL ON TABLE public."_prisma_migrations" FROM dashboard_app;

-- =====================================================================
-- VERIFICAÇÃO (rode conectado como dashboard_app, após trocar a senha):
--   DROP TABLE public."transactions";  -- deve FALHAR (permissão negada)
--   SELECT * FROM public."transactions" LIMIT 1;  -- deve FUNCIONAR
--   CREATE TABLE public."teste" (id int);  -- deve FALHAR
-- =====================================================================
