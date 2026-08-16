import http from 'node:http';
import dotenv from 'dotenv';
import { dispatchApiRequest } from './api-dispatch.mjs';

dotenv.config({ path: '.env.local' });
dotenv.config();

const PORT = Number(process.env.PORT || 4000);

http.createServer(dispatchApiRequest).listen(PORT, '0.0.0.0', () => {
  console.log(`VINNX API listening on http://localhost:${PORT}`);
});
