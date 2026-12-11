-- Migração — cartão conectado: banco identificado + limites (rodada 3.7,
-- tarefas 4–5, 2026-12-11)
--
-- A primeira conexão Open Finance (Nubank Ultravioleta) mostrou que o
-- app não guardava: banco identificado (cor/logo), limite total
-- (creditLimit), "Limite ajustado" (customizedLimitAmount), consumido,
-- disponível, pagamento mínimo, finais adicionais e se o fechamento
-- foi informado pelo banco. Sem estas colunas o detalhe não consegue
-- mostrar os dois limites nem fechar consumido+disponível=ajustado.
--
-- COMO APLICAR: rodar este arquivo no editor SQL do painel do Supabase
-- (projeto DB_SETTLE): SQL Editor → New query → colar tudo → Run.
-- Idempotente (IF NOT EXISTS), pode rodar mais de uma vez. NÃO aplicar
-- a partir da VM.
--
-- ANTES de aplicar: o app novo já funciona — o repositório detecta as
-- colunas ausentes e usa só as colunas antigas (nome, cor do banco,
-- limite efetivo e ciclo já gravam; o detalhe mostra o limite efetivo
-- sem a linha do total/ajustado). DEPOIS de aplicar: o próximo sync
-- (botão Sincronizar no cartão, ou a atualização automática ao abrir
-- Cartões) grava os dois limites e o detalhe passa a mostrar
-- "Limite total" e "Limite ajustado". Nenhum dado existente é alterado
-- por esta migração (só colunas novas, todas anuláveis/com padrão).
--
-- Sem GRANT novo: são colunas em tabelas que o role dashboard_app já
-- acessa (cards/accounts); privilégio de tabela cobre colunas novas.

ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "bankKey" TEXT;
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "bankName" TEXT;
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "totalLimit" DECIMAL(12,2);
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "adjustedLimit" DECIMAL(12,2);
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "usedLimit" DECIMAL(12,2);
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "availableLimit" DECIMAL(12,2);
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "minimumPayment" DECIMAL(12,2);
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "additionalLast4" TEXT;
ALTER TABLE "cards" ADD COLUMN IF NOT EXISTS "closeDayKnown" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "bankKey" TEXT;
ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "bankName" TEXT;
ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "bankCode" TEXT;
