import { PrismaClient } from '@prisma/client';
import { checkUpcomingClosingDeadlines } from '../lib/notifications';

const prisma = new PrismaClient();

async function enforceGradeLockHours() {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: 'grade_lock_hours' },
  });
  const lockHours = Number(setting?.value || 48);
  const cutoff = new Date(Date.now() - lockHours * 60 * 60 * 1000);

  const result = await prisma.grade.updateMany({
    where: {
      isLocked: false,
      date: { lt: cutoff },
    },
    data: {
      isLocked: true,
      lockedAt: new Date(),
    },
  });

  if (result.count > 0) {
    console.info(`[Worker] Grade-Lock auto-locked ${result.count} grade cells (> ${lockHours}h).`);
  }
}

async function tick() {
  try {
    await enforceGradeLockHours();
    const sent = await checkUpcomingClosingDeadlines();
    if (sent > 0) {
      console.info(`[Worker] Sent ${sent} 24h closing deadline notifications.`);
    }
  } catch (err) {
    console.error('[Worker] Error in periodic job:', err);
  }
}

console.info('[Worker] АИС «ETEC Platonus» Node.js background worker started.');
void tick();
const interval = setInterval(() => {
  void tick();
}, 60 * 1000);

process.on('SIGINT', async () => {
  clearInterval(interval);
  await prisma.$disconnect();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  clearInterval(interval);
  await prisma.$disconnect();
  process.exit(0);
});
