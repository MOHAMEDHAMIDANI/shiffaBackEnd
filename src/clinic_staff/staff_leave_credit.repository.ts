import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  StaffLeaveCreditTransactionEntity,
  StaffLeaveCreditType,
} from './entity/staff_leave_credit.entity';

@Injectable()
export class StaffLeaveCreditRepository {
  constructor(
    @InjectRepository(StaffLeaveCreditTransactionEntity)
    private readonly repo: Repository<StaffLeaveCreditTransactionEntity>,
  ) {}

  /** Get the running balance (sum of all transactions) for a staff member */
  async getBalance(staffId: string): Promise<number> {
    const result = await this.repo
      .createQueryBuilder('tx')
      .select('COALESCE(SUM(tx.amount), 0)', 'balance')
      .where('tx.staffId = :staffId', { staffId })
      .getRawOne();
    return parseFloat(result?.balance ?? '0');
  }

  /** Add a credit/debit transaction */
  async addTransaction(data: {
    staffId: string;
    amount: number;
    transactionType: StaffLeaveCreditType;
    reason?: string | null;
    grantedById?: string | null;
  }): Promise<StaffLeaveCreditTransactionEntity> {
    const tx = this.repo.create({
      staffId: data.staffId,
      amount: data.amount,
      transactionType: data.transactionType,
      reason: data.reason ?? null,
      grantedById: data.grantedById ?? null,
    });
    return this.repo.save(tx);
  }

  /** Get full transaction history for a staff member */
  async getHistory(
    staffId: string,
  ): Promise<StaffLeaveCreditTransactionEntity[]> {
    return this.repo.find({
      where: { staffId },
      order: { createdAt: 'DESC' },
      relations: ['grantedBy'],
    });
  }
}
