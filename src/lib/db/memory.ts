/**
 * Implementação em memória do repositório — só para desenvolvimento e para o
 * provedor mock. NÃO persiste nada entre restarts. A implementação real com
 * Prisma vai em src/lib/db/prisma.ts (TODO da próxima IA).
 */
import type { FinanceRepository, PluggyItemRecord } from '@/lib/db/repository';
import type { Card, FixedBill, Installment, Transaction } from '@/lib/types';
import { MOCK_CARDS } from '@/lib/data/mock';

export class MemoryRepository implements FinanceRepository {
  private cards = new Map<string, Card>();
  private transactions = new Map<string, Transaction>();
  private installments = new Map<string, Installment>();
  private fixedBills = new Map<string, FixedBill>();
  private pluggyItems = new Map<string, PluggyItemRecord>();

  constructor() {
    // Semente fictícia — os mesmos cartões do provedor mock.
    for (const c of MOCK_CARDS) this.cards.set(c.id, c);
  }

  async listCards(_userId: string): Promise<Card[]> {
    return [...this.cards.values()];
  }
  async upsertCard(_userId: string, card: Card): Promise<Card> {
    this.cards.set(card.id, card);
    return card;
  }

  async listTransactions(_userId: string, month: string): Promise<Transaction[]> {
    return [...this.transactions.values()].filter((t) => t.date.startsWith(month));
  }
  async upsertTransactions(_userId: string, txs: Transaction[]): Promise<number> {
    for (const t of txs) this.transactions.set(t.id, t);
    return txs.length;
  }

  async listInstallments(_userId: string, _month: string): Promise<Installment[]> {
    return [...this.installments.values()];
  }
  async upsertInstallment(_userId: string, inst: Installment): Promise<Installment> {
    this.installments.set(inst.id, inst);
    return inst;
  }

  async listFixedBills(_userId: string, _month: string): Promise<FixedBill[]> {
    return [...this.fixedBills.values()];
  }
  async upsertFixedBill(_userId: string, bill: FixedBill): Promise<FixedBill> {
    this.fixedBills.set(bill.id, bill);
    return bill;
  }

  async listPluggyItems(userId: string): Promise<PluggyItemRecord[]> {
    return [...this.pluggyItems.values()].filter((i) => i.userId === userId);
  }
  async savePluggyItem(item: Omit<PluggyItemRecord, 'createdAt' | 'updatedAt'>): Promise<PluggyItemRecord> {
    const now = new Date();
    const rec: PluggyItemRecord = { ...item, createdAt: now, updatedAt: now };
    this.pluggyItems.set(item.id, rec);
    return rec;
  }
  async deletePluggyItem(id: string): Promise<void> {
    this.pluggyItems.delete(id);
  }
}

// Singleton em memória (só dev). Em produção, trocar por Prisma.
let repo: MemoryRepository | null = null;
export function getRepository(): FinanceRepository {
  if (!repo) repo = new MemoryRepository();
  return repo;
}
