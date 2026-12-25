import { Controller, Get } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from 'src/common/decorators';
import { DirectoryService } from './directory/directory.service';

@Controller('public')
export class PublicStatsController {
  constructor(private readonly directory: DirectoryService) {}

  /** How many doctors and facilities can be found on Shiffa (home page). */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('stats')
  stats() {
    return this.directory.stats();
  }
}
