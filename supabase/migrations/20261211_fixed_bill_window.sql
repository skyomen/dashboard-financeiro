-- Migração — janela da fixa/recorrente: início, prazo e exceções
-- (rodada 3.13, tarefa B, 2026-12-11)
--
-- A despesa fixa/recorrente mensal ganha começo e fim: startMonth
-- (primeiro mês de ocorrência, mês de consumo 'YYYY-MM'; nulo =
-- cadastro legado, vale desde sempre), endMonth (último mês, prazo
-- final; nulo = sem prazo definido, repete até cancelar) e
-- skippedMonths (meses excluídos um a um, CSV 'YYYY-MM,...', da
-- exclusão "apagar só a deste mês"). Cancelar "deste mês em diante"
-- grava endMonth = mês anterior — meses passados não são tocados.
--
-- COMO APLICAR: rodar este arquivo no editor SQL do painel do
-- Supabase (projeto DB_SETTLE): SQL Editor → New query → colar tudo
-- → Run. Idempotente (IF NOT EXISTS), pode rodar mais de uma vez.
-- NÃO aplicar a partir da VM.
--
-- ANTES de aplicar: o app já funciona por completo — sem as colunas,
-- a janela é codificada no campo detail (marcador removido na
-- leitura) e migrada para as colunas na primeira gravação depois da
-- migração. DEPOIS de aplicar: a janela vive nas colunas próprias.
-- Nenhum dado existente é alterado (só colunas novas anuláveis).
--
-- Sem GRANT novo: colunas em tabela que o role dashboard_app já
-- acessa (fixed_bills).

ALTER TABLE "fixed_bills" ADD COLUMN IF NOT EXISTS "startMonth" TEXT;
ALTER TABLE "fixed_bills" ADD COLUMN IF NOT EXISTS "endMonth" TEXT;
ALTER TABLE "fixed_bills" ADD COLUMN IF NOT EXISTS "skippedMonths" TEXT;
