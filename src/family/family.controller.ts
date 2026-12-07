import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsEmail, IsEnum, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { FamilyPermission, FamilyRelation } from './entity/family-link.entity';
import { FamilyService } from './family.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const uuid = new ParseUUIDPipe();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

class DependentDto {
  @IsString() @MaxLength(100) firstName: string;
  @IsString() @MaxLength(100) lastName: string;
  @IsOptional() @Matches(DAY) dateOfBirth?: string;
  @IsOptional() @IsIn(['MALE', 'FEMALE']) gender?: 'MALE' | 'FEMALE';
  @IsOptional() @IsEnum(FamilyRelation) relation?: FamilyRelation;
  @IsOptional() @IsIn(BLOOD) bloodType?: string;
}

class UpdateDependentDto {
  @IsOptional() @IsString() @MaxLength(100) firstName?: string;
  @IsOptional() @IsString() @MaxLength(100) lastName?: string;
  @IsOptional() @Matches(DAY) dateOfBirth?: string;
  @IsOptional() @IsIn(['MALE', 'FEMALE']) gender?: 'MALE' | 'FEMALE';
  @IsOptional() @IsEnum(FamilyRelation) relation?: FamilyRelation;
  @IsOptional() @IsIn(BLOOD) bloodType?: string;
}

class InviteDto {
  @IsOptional() @IsUUID() patientId?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() @MaxLength(200) email?: string;
  @IsOptional() @IsEnum(FamilyRelation) relation?: FamilyRelation;
  @IsEnum(FamilyPermission) permission: FamilyPermission;
  @IsOptional() @IsBoolean() notifyCopy?: boolean;
}

class UpdateLinkDto {
  @IsOptional() @IsEnum(FamilyPermission) permission?: FamilyPermission;
  @IsOptional() @IsBoolean() notifyCopy?: boolean;
}

class AcceptDto {
  @IsOptional() @IsString() @MaxLength(100) token?: string;
  @IsOptional() @IsUUID() linkId?: string;
}

class ClaimDto {
  @IsString() @MaxLength(20) code: string;
}

/** Family members: dependents, invitations, access to my record, hand-over. */
@Controller('family')
@UseGuards(AuthGuard)
@AuthorizedInHandler('own family only: every call passes req.user.sub, links checked by managingLink / owner / grantee')
export class FamilyController {
  constructor(private readonly family: FamilyService) {}

  @Get('members')
  members(@Req() req: any) {
    return this.family.members(req.user.sub);
  }

  @Get()
  overview(@Req() req: any) {
    return this.family.overview(req.user.sub);
  }

  @Post('dependents')
  addDependent(@Req() req: any, @Body() dto: DependentDto) {
    return this.family.addDependent(req.user.sub, dto);
  }

  @Patch('dependents/:patientId')
  updateDependent(@Req() req: any, @Param('patientId', uuid) patientId: string, @Body() dto: UpdateDependentDto) {
    return this.family.updateDependent(req.user.sub, patientId, dto);
  }

  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('invitations')
  invite(@Req() req: any, @Body() dto: InviteDto) {
    return this.family.invite(req.user.sub, dto);
  }

  @Get('invitations/by-token/:token')
  invitation(@Param('token') token: string) {
    return this.family.invitationByToken(token);
  }

  @Post('invitations/accept')
  accept(@Req() req: any, @Body() dto: AcceptDto) {
    return this.family.accept(req.user.sub, dto);
  }

  @Post('invitations/:linkId/decline')
  decline(@Req() req: any, @Param('linkId', uuid) linkId: string) {
    return this.family.decline(req.user.sub, linkId);
  }

  @Patch('links/:linkId')
  updateLink(@Req() req: any, @Param('linkId', uuid) linkId: string, @Body() dto: UpdateLinkDto) {
    return this.family.updateLink(req.user.sub, linkId, dto);
  }

  @Delete('links/:linkId')
  revoke(@Req() req: any, @Param('linkId', uuid) linkId: string) {
    return this.family.revoke(req.user.sub, linkId);
  }

  @Post('dependents/:patientId/claim-code')
  claimCode(@Req() req: any, @Param('patientId', uuid) patientId: string) {
    return this.family.createClaimCode(req.user.sub, patientId);
  }

  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  @Post('claim')
  claim(@Req() req: any, @Body() dto: ClaimDto) {
    return this.family.claim(req.user.sub, dto.code);
  }
}
