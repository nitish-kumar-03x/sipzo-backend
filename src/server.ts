import dotenv from 'dotenv';
import { App } from './app.js';
dotenv.config();

class Server {
  private appObj: App;
  private host: String;
  private port: String;
  constructor() {
    this.appObj = new App();
    this.host = process.env.HOST || 'localhost';
    this.port = process.env.PORT || '8000';
  }
  start(): void {
    this.appObj.app.listen(this.port, () => {
      console.log(`Server is running on port http://${this.host}:${this.port}`);
    });
  }
}

const server = new Server();
server.start();
