import { Controller, Get } from '@nestjs/common';

export interface HealthResponse {
  readonly status: 'ok';
  readonly service: string;
  readonly uptimeSeconds: number;
}

/**
 * Liveness only: "this process is up and the event loop is turning".
 *
 * It deliberately checks no dependency. In S11 this splits into /health/live and
 * /health/ready, and the distinction is the whole point — a consumer that is
 * healthy but lagging must fail readiness and stay out of the load balancer,
 * not fail liveness and get killed by Kubernetes mid-payment. Wiring a database
 * ping in here now would bake in exactly the confusion that slice exists to
 * undo.
 */
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return {
      status: 'ok',
      service: 'payments-api',
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}
