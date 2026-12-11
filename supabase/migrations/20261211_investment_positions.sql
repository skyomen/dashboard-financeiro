-- Migração — posições de investimento (rodada 3.7, tarefa 11, 2026-12-11)
--
-- Cria a tabela `investment_positions`: cada posição individual da
-- conexão com o banco (CDB, LCI, fundo...) no padrão da API de
-- investimentos — nome, tipo/subtipo, saldo atual (balance), bruto
-- (amount), aplicado (amountOriginal), rendimento (amountProfit),
-- líquido de saque (amountWithdrawal), impostos (taxes/taxes2), taxa
-- (rate/rateType/ratePeriodicity/fixedAnnualRate), emissor, datas e
-- status (ACTIVE / TOTAL_WITHDRAWAL). Antes, investimento era só o
-- saldo da conta INVESTMENT; posição individual não tinha onde morar.
--
-- COMO APLICAR: rodar este arquivo no editor SQL do painel do Supabase
-- (projeto DB_SETTLE): SQL Editor → New query → colar tudo → Run.
-- Idempotente (IF NOT EXISTS), pode rodar mais de uma vez. NÃO aplicar
-- a partir da VM.
--
-- ANTES de aplicar: o app novo já funciona — a leitura de posições
-- devolve vazio e o sync simplesmente não grava posições (contas,
-- cartões e transações sincronizam como antes; investimentos seguem
-- sendo as contas INVESTMENT). DEPOIS de aplicar: o próximo sync
-- (botão Sincronizar em Cartões, ou reconectar) grava as posições e a
-- tela de Patrimônio/Investimentos passa a listar cada posição ativa
-- com saldo, aplicado, rendimento, taxa e vencimento. Posição
-- resgatada/zerada (TOTAL_WITHDRAWAL) fica gravada como histórico,
-- mas nunca aparece na lista nem entra em total nenhum. Nenhum dado
-- existente é alterado por esta migração (só tabela nova).
--
-- O GRANT é explícito porque o app roda com o role restrito
-- `dashboard_app`, que só enxerga as tabelas liberadas uma a uma
-- (ver supabase/least-privilege-role.sql).

CREATE TABLE IF NOT EXISTS "investment_positions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "subtype" TEXT,
    "currencyCode" TEXT NOT NULL DEFAULT 'BRL',
    "balance" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(14,2),
    "amountOriginal" DECIMAL(14,2),
    "amountProfit" DECIMAL(14,2),
    "amountWithdrawal" DECIMAL(14,2),
    "taxes" DECIMAL(14,2),
    "taxes2" DECIMAL(14,2),
    "value" DECIMAL(18,6),
    "quantity" DECIMAL(18,6),
    "rate" DECIMAL(10,4),
    "rateType" TEXT,
    "ratePeriodicity" TEXT,
    "fixedAnnualRate" DECIMAL(10,4),
    "taxExempt" BOOLEAN,
    "code" TEXT,
    "isin" TEXT,
    "issuer" TEXT,
    "issuerCNPJ" TEXT,
    "issueDate" TIMESTAMP(3),
    "purchaseDate" TIMESTAMP(3),
    "gracePeriodDate" TIMESTAMP(3),
    "dueDate" TIMESTAMP(3),
    "status" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "investment_positions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "investment_positions_userId_status_idx"
    ON "investment_positions"("userId", "status");
CREATE INDEX IF NOT EXISTS "investment_positions_itemId_idx"
    ON "investment_positions"("itemId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'investment_positions_userId_fkey'
    ) THEN
        ALTER TABLE "investment_positions"
            ADD CONSTRAINT "investment_positions_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "investment_positions" TO dashboard_app;
