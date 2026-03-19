import {
    Controller,
    Get,
    Put,
    Param,
    Body,
    UseGuards,
    Request,
    HttpCode,
    HttpStatus,
    BadRequestException,
    Query,
    Patch,
} from '@nestjs/common';
import { IsInt, Min, Max, IsOptional, IsString } from 'class-validator';
import { RatingRepository } from './rating.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { AuthGuard } from 'src/auth/auth.guard';
import { EventEmitter2 } from '@nestjs/event-emitter';

class RateDto {
    @IsInt()
    @Min(1)
    @Max(5)
    rating: number;

    @IsOptional()
    @IsString()
    comment?: string;
}

@Controller('ratings')
export class RatingController {
    constructor(
        private readonly ratingRepo: RatingRepository,
        private readonly doctorRepo: DoctorRepository,
        private readonly branchRepo: ClinicBranchRepository,
        private readonly eventEmitter: EventEmitter2,
    ) { }

    // ─── GET my existing rating for a target ─────────────────────────────────
    // GET /doctor/:id/my-rating
    // GET /branch/:id/my-rating
    @UseGuards(AuthGuard)
    @Get('/:type/:id/my-rating')
    async getMyRating(
        @Param('type') type: 'doctor' | 'branch',
        @Param('id') targetId: string,
        @Request() req: any,
    ) {
        const userId = req.user?.sub || req.user?.id;
        const where =
            type === 'doctor'
                ? { user: { id: userId }, doctor: { id: targetId } }
                : { user: { id: userId }, branch: { id: targetId } };

        const existing = await this.ratingRepo.findOne({ where, relations: ['user'] });

        if (!existing) return { hasRated: false };

        return {
            hasRated: true,
            rating: existing.rating,
            comment: existing.comment ?? '',
            createdAt: existing.createdAt,
        };
    }

    // ─── PUT upsert rating ────────────────────────────────────────────────────
    // PUT /doctor/:id/rate
    // PUT /branch/:id/rate
    @UseGuards(AuthGuard)
    @Patch(':type/:id/rate')
    @HttpCode(HttpStatus.OK)
    async upsertRating(
        @Param('type') type: 'doctor' | 'branch',
        @Param('id') targetId: string,
        @Body() dto: RateDto,
        @Request() req: any,
    ) {
        const userId = req.user?.sub || req.user?.id;

        // Check target exists
        if (type === 'doctor') {
            const doctor = await this.doctorRepo.findOne(targetId);
            console.log('Doctor found for rating:', doctor)
            if (!doctor) throw new BadRequestException('Médecin introuvable.');
        } else {
            const branch = await this.branchRepo.findById(targetId);
            console.log('Branch found for rating:', branch)
            if (!branch) throw new BadRequestException('Clinique introuvable.');
        }

        // Find existing rating (upsert)
        const where =
            type === 'doctor'
                ? { user: { id: userId }, doctor: { id: targetId } }
                : { user: { id: userId }, branch: { id: targetId } };

        let ratingRecord = await this.ratingRepo.findOne({ where });
        const isUpdate = !!ratingRecord;

        if (ratingRecord) {
            // Update existing
            ratingRecord.rating = dto.rating;
            ratingRecord.comment = dto.comment ?? ratingRecord.comment;
        } else {
            // Create new
            ratingRecord = this.ratingRepo.create({
                userId,
                user: { id: userId } as any,
                rating: dto.rating,
                comment: dto.comment,
                ...(type === 'doctor'
                    ? { doctor: { id: targetId } as any }
                    : { branch: { id: targetId } as any }),
            });
        }

        await this.ratingRepo.save(ratingRecord);

        // Recalculate aggregate on the target entity
        const { avg, count } = await this.ratingRepo.getAggregates(type, targetId);

        if (type === 'doctor') {
            const doctor = await this.doctorRepo.findOne(targetId);
            doctor.rating = avg;
            doctor.ratingCount = count;
            console.log(doctor)
            await this.doctorRepo.save(doctor);
            // Reindex doctor via event
            this.eventEmitter.emit('doctor.updated', { doctorId: targetId });
        } else {
            await this.branchRepo.updateBranch(targetId, { rating: avg, ratingCount: count });
            // Reindex branch via event
            this.eventEmitter.emit('branch.updated', { branchId: targetId });
        }

        return {
            isUpdate,
            rating: avg,
            ratingCount: count,
        };
    }

    // ─── GET paginated reviews ────────────────────────────────────────────────
    // GET /doctor/:id/reviews?page=1&limit=10
    // GET /branch/:id/reviews?page=1&limit=10
    @Get(':type/:id/reviews')
    async getReviews(
        @Param('type') type: 'doctor' | 'branch',
        @Param('id') targetId: string,
        @Query('page') page = 1,
        @Query('limit') limit = 10,
    ) {
        const { reviews, total } = await this.ratingRepo.findPaginated(
            type,
            targetId,
            Number(page),
            Number(limit),
        );

        return {
            reviews,
            total,
            page: Number(page),
            limit: Number(limit),
            totalPages: Math.ceil(total / Number(limit)),
        };
    }
}