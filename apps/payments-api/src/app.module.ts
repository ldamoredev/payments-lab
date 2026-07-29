import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { HealthModule } from './health/health.module';

@Module({
  imports: [
    // Global so feature modules can inject ConfigService without re-importing.
    // No schema validation yet: there is nothing required to validate until S2
    // introduces DATABASE_URL as a hard dependency.
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    HealthModule,
  ],
})
export class AppModule {}
