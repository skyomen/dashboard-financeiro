-- Migração — índice de performance (rodada §8.17, 2026-12-11)
--
-- O saldo de conta manual é derivado de todos os lançamentos dela
-- (listTransactionsForAccountLabels: WHERE "userId" = ? AND
-- "accountLabel" IN (...), qualquer data). Sem índice, é seq scan na
-- tabela que mais cresce, a cada bootstrap de quem tem conta manual.
--
-- COMO APLICAR: rodar este arquivo no editor SQL do painel do Supabase
-- (projeto DB_SETTLE): SQL Editor → New query → colar tudo → Run.
-- Idempotente (IF NOT EXISTS), pode rodar mais de uma vez. NÃO aplicar
-- a partir da VM.
--
-- ANTES de aplicar: o app funciona igual, só mais lento nesse caminho.
-- Nenhum dado é alterado (só índice novo).

CREATE INDEX IF NOT EXISTS "transactions_userId_accountLabel_idx"
  ON "transactions"("userId", "accountLabel");
