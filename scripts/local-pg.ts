import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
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
  console.info(
    `[Local PostgreSQL (PGlite)] Listening on 127.0.0.1:${port} (data: ${dataDir})`
  );

  const shutdown = async () => {
    console.info('[Local PostgreSQL] Shutting down...');
    await server.stop();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[Local PostgreSQL] Failed to start:', err);
  process.exit(1);
});
