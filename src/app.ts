import express, { Application } from 'express';
import { HealthRouter } from './modules/health/health.route.js';

export class App {
  public app: Application;
  constructor() {
    this.app = express();
    this.initialiseMiddlewares();
    this.initialiseRoutes();
  }
  initialiseMiddlewares(): void {
    this.app.use(express.json());
  }
  initialiseRoutes(): void {
    this.app.use('/', new HealthRouter().router);
  }
}
