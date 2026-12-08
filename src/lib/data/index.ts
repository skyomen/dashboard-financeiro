import type { FinanceProvider } from '@/lib/data/provider';
import { MockFinanceProvider } from '@/lib/data/mock';

/**
 * Escolhe o provedor de dados pela env FINANCE_PROVIDER.
 * - "mock" (padrão): dados FICTÍCIOS em memória — seguro para deploy público.
 * - "pluggy": TODO — ver src/lib/pluggy/provider.ts (a próxima IA precisa
 *   ligar o PluggyItem salvo no banco antes de ativar este modo).
 */
export function getFinanceProvider(): FinanceProvider {
  const which = (process.env.FINANCE_PROVIDER || 'mock').toLowerCase();
  if (which === 'pluggy') {
    // Import dinâmico para não puxar o cliente da Pluggy quando não for usado.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PluggyFinanceProvider } = require('@/lib/pluggy/provider') as typeof import('@/lib/pluggy/provider');
    return new PluggyFinanceProvider();
  }
  return new MockFinanceProvider();
}
