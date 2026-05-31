import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CommunityRequestEntity } from './entity/community-request.entity';
import { CommunityResponseEntity } from './entity/community-response.entity';
import { CommunityRequestController } from './community-request.controller';
import { CommunityRequestService } from './community-request.service';
import { UserEntity } from 'src/user/entity/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CommunityRequestEntity,
      CommunityResponseEntity,
      UserEntity,
    ]),
  ],
  controllers: [CommunityRequestController],
  providers: [CommunityRequestService],
  exports: [CommunityRequestService],
})
export class CommunityRequestModule {}
