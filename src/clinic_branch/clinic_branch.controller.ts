import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Req, UseGuards } from '@nestjs/common';
import { ClinicBranchService } from './clinic_branch.service';
import { PublicBranchProfileDto } from './dto/public-branch.dto';
import { Request } from 'express';
import { role_type } from 'src/common/enum/all.enum';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RatingRepository } from '../rating/rating.repository';

@Controller()
export class ClinicBranchController {
        constructor(
            private readonly service: ClinicBranchService,
            private readonly ratingRepository: RatingRepository,
        ) { }
    @UseGuards(RolesGuard)
    @Roles(role_type.PATIENT) 
    @Put('branch/:id/rate')
    async rateBranch(
        @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
        @Body('rating') rating: number,
        @Req() req: Request,
    ) {
        const userId = req.user?.sub;
        return this.service.rateBranch(id , userId, rating);
    }
    /** Public — no auth required. Returns branch portfolio page data. */
    @Get('public/branch/:id')
    getPublicBranch(
        @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    ): Promise<PublicBranchProfileDto> {
        return this.service.getPublicBranchProfile(id);
    }
}
