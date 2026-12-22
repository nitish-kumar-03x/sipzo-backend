import express, { Application } from 'express';
import { HealthRouter } from './modules/health/health.route.js';

const app: Application = express();

app.use(express.json());
app.use('/', new HealthRouter().router);

export default app;
