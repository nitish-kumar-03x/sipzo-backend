import { Request, Response } from 'express';
import { HealthService } from './health.service.js';

export class HealthController {
  private healthService: HealthService;

  constructor() {
    this.healthService = new HealthService();
  }

  public check = async (_req: Request, res: Response): Promise<void> => {
    try {
      const dbTime = await this.healthService.getDbTime();
      res.status(200).json({
        status: 'Ok',
        dbTime,
      });
    } catch (error) {
      console.error('Health check failed:', error);
      res.status(503).json({
        status: 'Error',
        message: 'Database connection failed',
      });
    }
  };
}
