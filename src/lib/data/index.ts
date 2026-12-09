import type { FinanceProvider } from '@/lib/data/provider';
import { DbFinanceProvider } from '@/lib/data/db';
import { MockFinanceProvider } from '@/lib/data/mock';

/**
 * Escolhe o provedor de dados pela env FINANCE_PROVIDER.
 * - "db" (padrão): lê do banco (Prisma + Postgres quando `DATABASE_URL`
 *   está definida, senão do repositório em memória, vazio). Sem dados no
 *   banco, o dashboard mostra estados vazios honestos — nunca números
 *   inventados.
 * - "mock": dados FICTÍCIOS em memória — só para desenvolvimento explícito.
 * - "pluggy": alias do provedor de banco. A Pluggy é fonte de sincronização
 *   (o sync grava no banco), não um provedor de dados: o dashboard sempre
 *   lê do banco, seja o dado vindo da Pluggy ou cadastrado manualmente.
 */
export function getFinanceProvider(): FinanceProvider {
  const which = (process.env.FINANCE_PROVIDER || 'db').toLowerCase();
  if (which === 'mock') {
    return new MockFinanceProvider();
  }
  return new DbFinanceProvider();
}

/** 'mock' quando o provedor é o fictício; 'db' nos demais casos. */
export function getFinanceProviderKind(): 'mock' | 'db' {
  return (process.env.FINANCE_PROVIDER || 'db').toLowerCase() === 'mock' ? 'mock' : 'db';
}
