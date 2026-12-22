import 'dotenv/config';
import app from './app.js';

const host = process.env.HOST || 'localhost';
const port = Number(process.env.PORT) || 8000;

app.listen(port, () => {
  console.log(`Server is running on http://${host}:${port}`);
});
