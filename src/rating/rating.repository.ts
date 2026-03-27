import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Rating } from './rating.entity';

@Injectable()
export class RatingRepository {
    constructor(
        @InjectRepository(Rating)
        private readonly repo: Repository<Rating>,
    ) { }

    async findOne(options: any) {
        return await this.repo.findOne(options);
    }

    create(data: Partial<Rating>) {
        return this.repo.create(data);
    }

    async save(rating: Rating | Partial<Rating>) {
        return await this.repo.save(rating);
    }

    // ─── Aggregate avg + count for one target ────────────────────────────────
    async getAggregates(
        type: 'doctor' | 'branch',
        targetId: string,
    ): Promise<{ avg: number; count: number }> {
        const result = await this.repo
            .createQueryBuilder('r')
            .select('AVG(r.rating)', 'avg')
            .addSelect('COUNT(r.id)', 'count')
            .where(
                type === 'doctor'
                    ? 'r.doctor_id = :targetId'
                    : 'r.branch_id = :targetId',
                { targetId },
            )
            .getRawOne();

        return {
            avg: parseFloat(result?.avg ?? '0'),
            count: parseInt(result?.count ?? '0', 10),
        };
    }

    // ─── Paginated public reviews ─────────────────────────────────────────────
    async findPaginated(
        type: 'doctor' | 'branch',
        targetId: string,
        page: number,
        limit: number,
    ) {
        const [rows, total] = await this.repo.findAndCount({
            where:
                type === 'doctor'
                    ? { doctor: { id: targetId } }
                    : { branch: { id: targetId } },
            relations: ['user'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });

        const reviews = rows.map(r => ({
            rating: r.rating,
            comment: r.comment ?? null,
            createdAt: r.createdAt,
            user: {
                name: `${r.user.firstName} ${r.user.lastName}`,
                profileImageUrl: r.user.profileImageUrl ?? null,
            },
        }));

        return { reviews, total };
    }

    // ─── Kept for backward compatibility ─────────────────────────────────────
    async findByDoctor(doctorId: string) {
        const { reviews } = await this.findPaginated('doctor', doctorId, 1, 50);
        return reviews;
    }

    async findByBranch(branchId: string) {
        return await this.repo.find({
            where: { branch: { id: branchId } },
            relations: ['user'],
            order: { createdAt: 'DESC' },
        });
    }

    async findByUser(userId: string) {
        return await this.repo.find({
            where: { user: { id: userId } },
            relations: ['user'],
            order: { createdAt: 'DESC' },
        });
    }
}