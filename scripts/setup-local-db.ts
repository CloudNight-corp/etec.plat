import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { execSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

function runAsync(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      env,
      shell: process.platform === 'win32',
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command ${command} ${args.join(' ')} exited with code ${code}`));
    });
    child.on('error', reject);
  });
}

async function main() {
  const dataDir = path.resolve(
    process.cwd(),
    process.env.LOCAL_PG_DATA_DIR || '.data/pglite'
  );
  // Start fresh local dev DB on explicit setup
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });

  console.info('[LocalSetup] Generating PostgreSQL DDL from prisma/schema.prisma...');
  const ddl = execSync(
    'npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script',
    { encoding: 'utf8' }
  );

  const db = new PGlite(dataDir);
  await db.waitReady;
  console.info('[LocalSetup] Applying schema DDL to PGlite...');
  await db.exec(ddl);

  const port = Number(process.env.LOCAL_PG_PORT || 5432);
  const server = new PGLiteSocketServer({
    db,
    port,
    host: '127.0.0.1',
    maxConnections: 32,
    idleTimeout: 0,
  });

  await server.start();
  console.info(`[LocalSetup] PGlite listening on 127.0.0.1:${port}`);

  try {
    const dbUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?pgbouncer=true&connection_limit=1&sslmode=disable`;
    console.info('[LocalSetup] Seeding database...');
    await runAsync('npx', ['tsx', 'prisma/seed.ts'], {
      ...process.env,
      DATABASE_URL: dbUrl,
    });
    console.info('[LocalSetup] Local database initialized and seeded!');
  } finally {
    await server.stop();
    await db.close();
  }
}

main().catch((err) => {
  console.error('[LocalSetup] Failed:', err);
  process.exit(1);
});
