import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

async function main() {
  const dataDir = path.resolve(
    process.cwd(),
    process.env.LOCAL_PG_DATA_DIR || '.data/pglite'
  );
  fs.mkdirSync(dataDir, { recursive: true });

  const db = new PGlite(dataDir);
  await db.waitReady;

  const port = Number(process.env.LOCAL_PG_PORT || 5432);
  const server = new PGLiteSocketServer({
    db,
    port,
    host: '127.0.0.1',
    maxConnections: 32,
    idleTimeout: 0,
  });

  await server.start();
  console.info(`[DevLocal] PGlite PostgreSQL ready at 127.0.0.1:${port}`);

  const appPort = process.env.PORT || '3000';
  const isProd = process.argv.includes('--start');
  const nextCmd = isProd ? 'start' : 'dev';

  const nextProc = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['next', nextCmd, '-p', appPort],
    {
      stdio: 'inherit',
      env: process.env,
      shell: process.platform === 'win32',
    }
  );

  const shutdown = async () => {
    nextProc.kill('SIGTERM');
    await server.stop();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  nextProc.on('exit', async (code) => {
    await server.stop();
    await db.close();
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[DevLocal] Error:', err);
  process.exit(1);
});
