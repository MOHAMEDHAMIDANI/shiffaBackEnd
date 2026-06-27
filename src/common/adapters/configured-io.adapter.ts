import { IoAdapter } from '@nestjs/platform-socket.io';
import { INestApplicationContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ServerOptions } from 'socket.io';

export class ConfiguredIoAdapter extends IoAdapter {
  private readonly corsOrigins: string[];

  constructor(app: INestApplicationContext) {
    super(app);
    const configService = app.get(ConfigService);
    const origin = configService.get<string>(
      'CORS_ORIGIN',
      'http://localhost:3001',
    );
    this.corsOrigins = origin.split(',').map((o) => o.trim());
  }

  createIOServer(port: number, options?: Partial<ServerOptions>): any {
    const serverOptions: Partial<ServerOptions> = {
      ...options,
      cors: {
        origin: this.corsOrigins,
        credentials: true,
      },
    };
    return super.createIOServer(port, serverOptions);
  }
}
