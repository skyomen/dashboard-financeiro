-- Migração — perfil persistente (item 2 da rodada de finalização, 2026-12-10)
--
-- Adiciona as colunas do perfil na tabela "users" (foto + nome de exibição
-- + nome de usuário + empresa, os mesmos campos da tela de Dados pessoais).
-- A foto é guardada como data URI (TEXT, sem limite prático no Postgres);
-- o cliente comprime a imagem antes de enviar (máx. 256 px, JPEG ~0.82),
-- então o valor fica em dezenas de KB.
--
-- COMO APLICAR: rodar este arquivo no editor SQL do painel do Supabase
-- (projeto DB_SETTLE, ref iqhjesrflaapipbvktuj). É idempotente (IF NOT
-- EXISTS) e pode ser rodado mais de uma vez sem efeito.
-- Não há token de API do Supabase nesta VM e as conexões diretas de banco
-- são bloqueadas aqui — por isso a aplicação é manual, no painel.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "displayName" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "company" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "photoUrl" TEXT;
