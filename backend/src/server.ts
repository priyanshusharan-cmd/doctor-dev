import { existsSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createApp } from './app';
import { openArchive } from './models/analysisArchive';
import { useArchive } from './models/analysisStore';

dotenv.config();

const frontendDirectory = path.resolve(__dirname, '../../frontend/dist');
if (process.env.NODE_ENV === 'production' && !existsSync(path.join(frontendDirectory, 'index.html'))) {
  throw new Error('Frontend build missing. Run npm run build from the repository root before starting.');
}

// Reports are kept in .doctor-dev/ at the project root unless DOCTOR_DEV_DATA_DIR says otherwise
const dataDirectory = process.env.DOCTOR_DEV_DATA_DIR ?? path.resolve(__dirname, '../../.doctor-dev');
if (dataDirectory !== 'off') {
  try {
    useArchive(openArchive(path.resolve(dataDirectory)));
  } catch (err: unknown) {
    process.stderr.write(`${JSON.stringify({ service: 'doctor-dev', event: 'history_disabled', error: err instanceof Error ? err.message : String(err) })}\n`);
  }
}

const app = createApp(frontendDirectory);
const port = parseInt(process.env.PORT ?? '3001', 10);
// The API reads local folders and can run their tests, so only a deployment listens on every interface
const host = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
app.listen(port, host, () => {
  process.stdout.write(`${JSON.stringify({ service: 'doctor-dev', event: 'listening', host, port })}\n`);
});

export default app;
