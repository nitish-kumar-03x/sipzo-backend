export class HealthService {
  public getHealthStatus(): { status: string; uptime: number; timestamp: string } {
    return {
      status: 'Ok',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    };
  }
}
