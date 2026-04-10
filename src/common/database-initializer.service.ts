import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class DatabaseInitializerService implements OnModuleInit {
  private readonly logger = new Logger(DatabaseInitializerService.name);

  constructor(private dataSource: DataSource) {}

  async onModuleInit() {
    this.logger.log('Initializing database extensions...');
    try {
      await this.dataSource.query('CREATE EXTENSION IF NOT EXISTS postgis;');
      this.logger.log('PostGIS extension ensured.');
    } catch (error) {
      this.logger.error('Failed to ensure PostGIS extension:', error.message);
      this.logger.warn(
        'Make sure your PostgreSQL user has superuser privileges or the extension is pre-installed.',
      );
    }
  }
}
