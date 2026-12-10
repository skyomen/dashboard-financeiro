-- Migração — auth por usuário (Tarefa 2 da rodada de correção, 2026-12-10)
--
-- Troca o perfil antigo (displayName/username/company, do item 2 da
-- finalização) pelo login por usuário: nome + sobrenome + e-mail + senha
-- (hash bcryptjs em passwordHash). A foto (photoUrl) continua.
--
-- DECISÃO SOBRE A LINHA 'default' (documentada no plano §8, Tarefa 2):
-- o onboarding do PRIMEIRO usuário ATUALIZA a linha 'default' existente
-- (id = 'default', email atual 'local@dashboard'), NÃO cria linha nova.
-- Todos os dados financeiros (cartões, lançamentos, parcelas, contas
-- fixas, contas, metas, bens, conexões Pluggy...) têm userId = 'default'
-- e continuam acessíveis depois da migração — nada é movido nem apagado.
-- Os dados financeiros continuam sendo os dados compartilhados da casa
-- (uma única casa, NÃO multi-tenant): a identidade de login não separa
-- os dados financeiros; ela só diz QUEM entrou.
--
-- COMO APLICAR: rodar este arquivo no editor SQL do painel do Supabase
-- (projeto DB_SETTLE, ref iqhjesrflaapipbvktuj). É idempotente (IF NOT
-- EXISTS / IF EXISTS) e pode ser rodado mais de uma vez sem efeito.
-- NÃO aplicar a partir da VM (conexões diretas de banco são bloqueadas
-- lá). NÃO rodar DELETE nem UPDATE manual na linha 'default'.
-- Depois de aplicar, o primeiro acesso do usuário é o fluxo de
-- configuração na tela de login (nome, sobrenome, e-mail, foto e senha);
-- a senha compartilhada antiga (APP_PASSWORD_HASH) deixa de valer.
--
-- email já existe (NOT NULL, UNIQUE — índice users_email_key); nenhum
-- índice novo é criado. A comparação de e-mail/nome no login é
-- case-insensitive na aplicação (a aplicação normaliza para minúsculas),
-- não no banco.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "firstName" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastName" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT;
ALTER TABLE "users" DROP COLUMN IF EXISTS "displayName";
ALTER TABLE "users" DROP COLUMN IF EXISTS "username";
ALTER TABLE "users" DROP COLUMN IF EXISTS "company";
