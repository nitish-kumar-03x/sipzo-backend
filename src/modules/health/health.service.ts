import { prisma } from '../../config/prisma.js';

export class HealthService {
  public async getDbTime(): Promise<Date> {
    const [row] = await prisma.$queryRaw<{ dbTime: Date }[]>`SELECT NOW() AS dbTime`;
    return row.dbTime;
  }
}
