import { IsEnum } from 'class-validator';
import { community_request_status } from 'src/common/enum/all.enum';

/** Valid terminal statuses that an owner can set. EXPIRED and MODERATION are system-only. */
const ALLOWED_OWNER_STATUSES = [
  community_request_status.FULFILLED,
  community_request_status.CANCELLED,
] as const;

export class UpdateStatusCommunityRequestDto {
  @IsEnum(community_request_status, {
    message: `status must be one of: ${ALLOWED_OWNER_STATUSES.join(', ')}`,
  })
  status: community_request_status;
}
