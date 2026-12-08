import type { FinanceProvider } from '@/lib/data/provider';
import type {
  Card,
  ClosingChecklistItem,
  FixedBill,
  Installment,
  MonthKey,
  MonthSummary,
  ProjectionMonth,
} from '@/lib/types';

/**
 * Provedor Pluggy — STUB / TODO para a próxima IA.
 *
 * O que falta para ativar (nada disto está pronto — é trabalho de propósito):
 *   1. Salvar os ItemIds no banco quando o usuário conecta um banco no
 *      widget (modelo PluggyItem em prisma/schema.prisma + rota de callback).
 *   2. Implementar getMonthSummary/getInstallments/getFixedBills lendo de
 *      fato a API da Pluggy (listAccounts/listTransactions/listBills em
 *      src/lib/pluggy/client.ts) e convertendo com src/lib/pluggy/mapper.ts.
 *   3. Persistir as transações sincronizadas no banco (tabela Transaction)
 *      para o dashboard não depender de chamar a Pluggy a cada acesso.
 *   4. Ligar o webhook (src/app/api/pluggy/webhook/route.ts) para
 *      re-sincronizar quando houver transação nova.
 *
 * Enquanto isso não existe, qualquer chamada lança um erro claro em vez de
 * devolver dados inventados — e o app continua no provedor mock.
 */
export class PluggyFinanceProvider implements FinanceProvider {
  private todo(method: string): Error {
    return new Error(
      `PluggyFinanceProvider.${method} ainda não implementado (TODO). ` +
        'Ligue os ItemIds no banco e a sincronização — ver o cabeçalho de src/lib/pluggy/provider.ts.',
    );
  }

  async getMonthSummary(_month: MonthKey): Promise<MonthSummary> {
    throw this.todo('getMonthSummary');
  }
  async getCards(): Promise<Card[]> {
    throw this.todo('getCards');
  }
  async getInstallments(_month: MonthKey): Promise<Installment[]> {
    throw this.todo('getInstallments');
  }
  async getFixedBills(_month: MonthKey): Promise<FixedBill[]> {
    throw this.todo('getFixedBills');
  }
  async getProjection(_fromMonth: MonthKey, _months: number): Promise<ProjectionMonth[]> {
    throw this.todo('getProjection');
  }
  async getClosingChecklist(_month: MonthKey): Promise<ClosingChecklistItem[]> {
    throw this.todo('getClosingChecklist');
  }
}
