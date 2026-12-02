import express, { Application } from 'express';

export class App {
  public app: Application;
  constructor() {
    this.app = express();
    this.initialiseMiddlewares();
  }
  initialiseMiddlewares(): void {
    this.app.use(express.json());
  }
}
