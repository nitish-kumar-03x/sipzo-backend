import { Request, Response } from 'express';
import { HealthService } from './health.service.js';

export class HealthController {
  private healthService: HealthService;

  constructor() {
    this.healthService = new HealthService();
  }

  public check = (_req: Request, res: Response): void => {
    const health = this.healthService.getHealthStatus();
    res.status(200).json(health);
  };
}
