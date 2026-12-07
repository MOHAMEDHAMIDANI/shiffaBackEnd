import { BadRequestException, Body, Controller, Delete, Post, Req, SetMetadata } from '@nestjs/common';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { isExpoPushToken, PushService } from './push.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/** The Shiffa app registers the phone's push token after login (and removes it at logout). */
@Controller('push/devices')
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@AuthorizedInHandler('own push tokens only (req.user.sub)')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Post()
  register(@Req() req: any, @Body() body: { token?: string; platform?: string }) {
    if (!isExpoPushToken(body?.token)) throw new BadRequestException('Invalid push token');
    return this.push.register(req.user.sub, body.token, body.platform);
  }

  @Delete()
  unregister(@Req() req: any, @Body() body: { token?: string }) {
    if (!isExpoPushToken(body?.token)) throw new BadRequestException('Invalid push token');
    return this.push.unregister(req.user.sub, body.token);
  }
}
