import express, { Router } from 'express';
import { HealthController } from './health.controller.js';

export class HealthRouter {
  public router: Router;
  constructor() {
    this.router = express.Router();
    this.initializeController();
  }

  initializeController(): void {
    this.router.get('/', new HealthController().check);
  }
}
