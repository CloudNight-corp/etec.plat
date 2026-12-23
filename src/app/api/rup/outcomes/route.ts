import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import type { RupCohort, RupPlan } from '@/lib/rup-outcomes';
import { getRupOutcomesCatalog, saveRupOutcomesCatalog } from '@/lib/rup-outcomes-db';
import { parseRupDocxBuffer, parseRupWorkbookBuffer } from '@/lib/rup-outcomes-parser';

const VIEW_ROLES = [
  'TEACHER',
  'CURATOR',
  'DISPATCHER',
  'REGISTRAR',
  'DEPT_HEAD',
  'DIRECTOR',
  'ADMIN',
];

const MANAGE_ROLES = ['ADMIN', 'REGISTRAR', 'DEPT_HEAD'];

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!VIEW_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const catalog = await getRupOutcomesCatalog();
  const plans = catalog?.plans || [];
  const modulesCount = plans.reduce((acc, p) => acc + p.modules.length, 0);
  const outcomesCount = plans.reduce(
    (acc, p) => acc + p.modules.reduce((mAcc, m) => mAcc + m.outcomes.length, 0),
    0
  );

  return NextResponse.json({
    canManage: MANAGE_ROLES.includes(user.role),
    updatedAt: catalog?.updatedAt || null,
    summary: {
      plansCount: plans.length,
      modulesCount,
      outcomesCount,
      cohorts: Array.from(new Set(plans.map((p) => p.cohort))).sort(),
    },
    plans,
  });
}

const jsonImportSchema = z.object({
  mode: z.enum(['MERGE', 'REPLACE']).default('MERGE'),
  plans: z.array(z.any()).min(1),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!MANAGE_ROLES.includes(user.role)) {
    return NextResponse.json(
      { error: 'Импорт РУП доступен только администратору, офис-регистратору и зав. отделением' },
      { status: 403 }
    );
  }

  try {
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const fd = await req.formData();
      const file = fd.get('file');
      const cohortRaw = String(fd.get('cohort') || '2025-2026');
      const isDual = String(fd.get('isDual') || 'false') === 'true';
      const mode = String(fd.get('mode') || 'MERGE') === 'REPLACE' ? 'REPLACE' : 'MERGE';

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: 'Прикрепите файл РУП (.xlsx или .docx)' },
          { status: 400 }
        );
      }
      const cohort: RupCohort =
        cohortRaw === '2023-2024'
          ? '2023-2024'
          : cohortRaw === '2024-2025'
          ? '2024-2025'
          : '2025-2026';
      const buffer = Buffer.from(await file.arrayBuffer());
      const customLabel = String(fd.get('fileName') || file.name || 'rup');
      const isDocx = /\.docx$/i.test(file.name) || /\.docx$/i.test(customLabel);
      const parsedPlans = isDocx
        ? await parseRupDocxBuffer({ buffer, fileName: customLabel, cohort, isDual })
        : await parseRupWorkbookBuffer({ buffer, cohort, isDual });

      if (parsedPlans.length === 0) {
        return NextResponse.json(
          { error: 'Не удалось распознать модули (ООМ/КМ) и РО в загруженном файле РУП' },
          { status: 400 }
        );
      }

      const catalog = await saveRupOutcomesCatalog(parsedPlans, mode);
      const parsedModules = parsedPlans.reduce((a, p) => a + p.modules.length, 0);
      const parsedOutcomes = parsedPlans.reduce(
        (a, p) => a + p.modules.reduce((b, m) => b + m.outcomes.length, 0),
        0
      );

      return NextResponse.json({
        ok: true,
        importedPlans: parsedPlans.length,
        importedModules: parsedModules,
        importedOutcomes: parsedOutcomes,
        totalPlans: catalog.plans.length,
      });
    }

    const parsed = jsonImportSchema.parse(await req.json());
    const plans = parsed.plans as RupPlan[];
    const catalog = await saveRupOutcomesCatalog(plans, parsed.mode);
    const totalModules = catalog.plans.reduce((a, p) => a + p.modules.length, 0);
    const totalOutcomes = catalog.plans.reduce(
      (a, p) => a + p.modules.reduce((b, m) => b + m.outcomes.length, 0),
      0
    );

    return NextResponse.json({
      ok: true,
      totalPlans: catalog.plans.length,
      totalModules,
      totalOutcomes,
    });
  } catch (err) {
    console.error('[RUP Outcomes POST]', err);
    return NextResponse.json(
      { error: 'Ошибка импорта каталога модулей и РО из РУП' },
      { status: 400 }
    );
  }
}
