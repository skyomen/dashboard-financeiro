/**
 * Camada de persistência — interface do repositório.
 *
 * A próxima IA liga o banco real (Prisma + Postgres/Supabase) implementando
 * esta interface com o Prisma Client, sem mudar nenhuma outra parte do app:
 * basta trocar a implementação devolvida por `getRepository()` em
 * src/lib/db/index.ts (TODO) e rodar as migrations do prisma/schema.prisma.
 */
import type { Card, FixedBill, Installment, Transaction } from '@/lib/types';

export interface PluggyItemRecord {
  id: string;
  userId: string;
  itemId: string; // id da conexão na Pluggy
  connectorName?: string;
  status: string; // ACTIVE | LOGIN_ERROR | OUTDATED ...
  createdAt: Date;
  updatedAt: Date;
}

export interface FinanceRepository {
  // Cartões
  listCards(userId: string): Promise<Card[]>;
  upsertCard(userId: string, card: Card): Promise<Card>;
  // Transações
  listTransactions(userId: string, month: string): Promise<Transaction[]>;
  upsertTransactions(userId: string, txs: Transaction[]): Promise<number>;
  // Parcelas
  listInstallments(userId: string, month: string): Promise<Installment[]>;
  upsertInstallment(userId: string, inst: Installment): Promise<Installment>;
  // Contas fixas
  listFixedBills(userId: string, month: string): Promise<FixedBill[]>;
  upsertFixedBill(userId: string, bill: FixedBill): Promise<FixedBill>;
  // Conexões Pluggy
  listPluggyItems(userId: string): Promise<PluggyItemRecord[]>;
  savePluggyItem(item: Omit<PluggyItemRecord, 'createdAt' | 'updatedAt'>): Promise<PluggyItemRecord>;
  deletePluggyItem(id: string): Promise<void>;
}
