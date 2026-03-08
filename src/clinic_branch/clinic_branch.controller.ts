import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ClinicBranchService } from './clinic_branch.service';
import { PublicBranchProfileDto } from './dto/public-branch.dto';

@Controller()
export class ClinicBranchController {
    constructor(private readonly service: ClinicBranchService) { }

    /** Public — no auth required. Returns branch portfolio page data. */
    @Get('public/branch/:id')
    getPublicBranch(
        @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    ): Promise<PublicBranchProfileDto> {
        return this.service.getPublicBranchProfile(id);
    }
}
