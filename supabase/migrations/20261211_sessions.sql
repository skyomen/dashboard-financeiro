-- Migração — sessões por aparelho (rodada 3, entrega 4, 2026-12-11)
--
-- Cria a tabela `sessions`: um registro por login/aparelho, para a tela
-- Segurança listar onde o app foi acessado (celular/computador/tablet)
-- e desconectar outros aparelhos de verdade (revogar = marcar
-- revokedAt; a próxima chamada de API daquele aparelho recebe 401 e
-- volta para o login). Trocar a senha também revoga as outras sessões.
--
-- O `id` é o hash SHA-256 do id de sessão que vai no cookie assinado —
-- nunca o id puro. Quem lê esta tabela não consegue forjar um cookie.
--
-- COMO APLICAR: rodar este arquivo no editor SQL do painel do Supabase
-- (projeto DB_SETTLE, ref iqhjesrflaapipbvktuj): SQL Editor → New query
-- → colar tudo → Run. É idempotente (IF NOT EXISTS) e pode ser rodado
-- mais de uma vez sem efeito. NÃO aplicar a partir da VM.
--
-- ANTES de aplicar: o app já está no ar com o código novo e continua
-- funcionando como antes (cookie assinado, sem registro por aparelho);
-- a tela de sessões mostra que o registro por aparelho ainda será
-- ativado — nenhuma lista fingida. DEPOIS de aplicar: cada login novo
-- cria um registro, quem já estava logado ganha o registro no próximo
-- carregamento (upgrade transparente, sem precisar entrar de novo) e a
-- lista/desconectar passam a valer. Para conferir: entrar em dois
-- aparelhos, abrir Perfil → Segurança nos dois e desconectar um deles
-- pelo outro — o desconectado volta para a tela de login ao recarregar.
--
-- O GRANT é explícito porque o app roda com o role restrito
-- `dashboard_app` (limite de 10 conexões), que só enxerga as tabelas
-- liberadas uma a uma (ver supabase/least-privilege-role.sql).

CREATE TABLE IF NOT EXISTS "sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceLabel" TEXT NOT NULL,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "sessions_userId_idx" ON "sessions"("userId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'sessions_userId_fkey'
    ) THEN
        ALTER TABLE "sessions"
            ADD CONSTRAINT "sessions_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "sessions" TO dashboard_app;
