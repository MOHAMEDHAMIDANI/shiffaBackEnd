import { Module } from '@nestjs/common';
import { BookletModule } from 'src/booklet/booklet.module';
import { ProgramService } from './program.service';
import { ProgramController } from './program.controller';

@Module({
  imports: [BookletModule],
  controllers: [ProgramController],
  providers: [ProgramService],
  exports: [ProgramService],
})
export class ProgramModule {}
