import crypto from 'node:crypto';
import { prisma } from './prisma';

export const STATEMENT_EDIT_REQUESTS_KEY = 'statement_edit_requests_json';

export interface StatementEditRequest {
  id: string;
  statementId: string;
  statementNumber: string;
  statementType: 'CREDIT' | 'EXAM';
  groupName: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  scope: 'FULL' | 'INDIVIDUAL';
  studentIds: string[];
  studentNames: string[];
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED';
  createdAt: string;
  decidedAt?: string | null;
  decidedByName?: string | null;
  decisionNote?: string | null;
}

export async function getStatementEditRequests(): Promise<StatementEditRequest[]> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: STATEMENT_EDIT_REQUESTS_KEY },
  });
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? (parsed as StatementEditRequest[]) : [];
  } catch {
    return [];
  }
}

export async function saveStatementEditRequests(
  list: StatementEditRequest[]
): Promise<void> {
  await prisma.systemSetting.upsert({
    where: { key: STATEMENT_EDIT_REQUESTS_KEY },
    update: {
      value: JSON.stringify(list),
      description: 'Онлайн-заявления преподавателей к зав. отделению на редактирование утверждённых ведомостей и индивидуальные ведомости (1-2 студента)',
    },
    create: {
      key: STATEMENT_EDIT_REQUESTS_KEY,
      value: JSON.stringify(list),
      description: 'Онлайн-заявления преподавателей к зав. отделению на редактирование утверждённых ведомостей и индивидуальные ведомости (1-2 студента)',
    },
  });
}

export function createEditRequestId(): string {
  return `ser_${crypto.randomBytes(6).toString('hex')}`;
}

export async function getActiveIndividualGrant(
  statementId: string,
  teacherId: string
): Promise<StatementEditRequest | null> {
  const all = await getStatementEditRequests();
  return (
    all.find(
      (r) =>
        r.statementId === statementId &&
        r.teacherId === teacherId &&
        r.scope === 'INDIVIDUAL' &&
        r.status === 'APPROVED' &&
        r.studentIds.length > 0
    ) || null
  );
}
