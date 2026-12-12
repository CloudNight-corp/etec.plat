import assert from 'node:assert/strict';

const BASE = process.env.APP_URL || 'http://127.0.0.1:3000';

class SessionClient {
  cookie = '';

  async req(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookie) headers.set('cookie', this.cookie);
    const res = await fetch(`${BASE}${path}`, { ...init, headers });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      const pair = setCookie.split(';')[0];
      this.cookie = pair;
    }
    return res;
  }

  async login(identifier: string, password: string) {
    const res = await this.req('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    assert.equal(res.status, 200, `Login failed for ${identifier}`);
    return res.json();
  }
}

async function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/login`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`Server at ${BASE} did not respond within ${timeoutMs}ms`);
}

async function main() {
  await waitForServer();
  console.info('[E2E] Verifying АИС «ETEC Platonus» endpoints at', BASE);

  // 1. Student login via 12-digit IIN
  const student = new SessionClient();
  await student.login('060515550101', 'Etec2026!');

  const stNotif = await student.req('/api/notifications');
  assert.equal(stNotif.status, 403, 'Student must NOT access staff notifications');

  const stReg = await student.req('/api/registrar');
  assert.equal(stReg.status, 403, 'Student must NOT access registrar API');

  const stJournal = await student.req('/api/journal?academicYear=2026-2027&semester=1');
  assert.equal(stJournal.status, 200);
  const stJournalData = await stJournal.json();
  assert.ok(stJournalData.streams.length >= 2, 'Student must have seeded streams');

  const widgetSave = await student.req('/api/profile/widgets', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      widgets: [
        { id: 'todaySchedule', visible: true, order: 0 },
        { id: 'announcements', visible: true, order: 1 },
        { id: 'journalSummary', visible: true, order: 2 },
        { id: 'transcriptGpa', visible: true, order: 3 },
        { id: 'activeAssignments', visible: false, order: 4 },
      ],
    }),
  });
  assert.equal(widgetSave.status, 200);
  // Restore widgets
  await student.req('/api/profile/widgets', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      widgets: [
        { id: 'announcements', visible: true, order: 0 },
        { id: 'todaySchedule', visible: true, order: 1 },
        { id: 'journalSummary', visible: true, order: 2 },
        { id: 'transcriptGpa', visible: true, order: 3 },
        { id: 'activeAssignments', visible: true, order: 4 },
      ],
    }),
  });
  console.info('[E2E] ✓ Student login (IIN), RBAC isolation, Journal & Widgets OK');

  // 2. Teacher login, notifications, Grade-Lock 403 rejection, Unlock Request
  const teacher = new SessionClient();
  await teacher.login('teacher1', 'Etec2026!');

  const tNotif = await teacher.req('/api/notifications');
  assert.equal(tNotif.status, 200, 'Teacher must access notifications');

  const tJournalRes = await teacher.req('/api/journal?academicYear=2026-2027&semester=1');
  assert.equal(tJournalRes.status, 200);
  const tJournal = await tJournalRes.json();
  const stream = tJournal.activeStream;
  assert.ok(stream, 'Teacher must have an active stream');

  // Find a locked grade
  let lockedRow: { studentId: string; gradeId: string; weekNumber: number; gradeType: string } | null = null;
  for (const r of tJournal.rows) {
    const found = r.grades.find((g: { lockStatus: { locked: boolean } }) => g.lockStatus.locked);
    if (found) {
      lockedRow = {
        studentId: r.studentId,
        gradeId: found.id,
        weekNumber: found.weekNumber,
        gradeType: found.gradeType,
      };
      break;
    }
  }
  assert.ok(lockedRow, 'Seeded locked grade must exist');

  const directEditRes = await teacher.req('/api/journal', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'UPSERT_GRADE',
      streamId: stream.id,
      studentId: lockedRow.studentId,
      weekNumber: lockedRow.weekNumber,
      gradeType: lockedRow.gradeType,
      score: 100,
      attendance: 'PRESENT',
    }),
  });
  assert.equal(directEditRes.status, 403, 'Direct edit of locked grade MUST return 403');
  const directErr = await directEditRes.json();
  assert.equal(directErr.code, 'GRADE_LOCKED');

  const unlockCreateRes = await teacher.req('/api/unlock-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      gradeId: lockedRow.gradeId,
      newScore: 95,
      newAttendance: 'PRESENT',
      reason: 'E2E проверка регламента разблокировки оценки',
      documentRef: 'E2E-SZ-001',
    }),
  });
  assert.equal(unlockCreateRes.status, 201);
  const { request: createdReq } = await unlockCreateRes.json();
  console.info('[E2E] ✓ Grade-Lock 403 enforcement & Unlock Request submission OK');

  // 3. Dept Head approves Unlock Request -> Audit Log created
  const deptHead = new SessionClient();
  await deptHead.login('depthead', 'Etec2026!');
  const approveRes = await deptHead.req('/api/unlock-requests', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: createdReq.id,
      decision: 'APPROVED',
      reviewComment: 'Подтверждено в ходе E2E-теста',
    }),
  });
  assert.equal(approveRes.status, 200);

  const reqListRes = await deptHead.req('/api/unlock-requests');
  const reqList = await reqListRes.json();
  assert.ok(
    reqList.auditLogs.some((a: { documentRef: string }) => a.documentRef === 'E2E-SZ-001'),
    'Audit log must record approved unlock request'
  );
  console.info('[E2E] ✓ DEPT_HEAD approval & AuditLog persistence OK');

  // 4. Registrar Schedule Collision Detection + PDF/XLSX Reports
  const registrar = new SessionClient();
  await registrar.login('registrar', 'Etec2026!');

  const collisionRes = await registrar.req('/api/schedules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      streamId: stream.id,
      dayOfWeek: 1,
      pairNumber: 1,
      building: 'Главный корпус',
      room: '305',
      classType: 'LECTURE',
      weekType: 'ALL',
    }),
  });
  assert.equal(collisionRes.status, 409, 'Schedule collision MUST return 409 Conflict');

  const pdfStmt = await registrar.req(
    `/api/reports/statement?streamId=${stream.id}&format=pdf`
  );
  assert.equal(pdfStmt.status, 200);
  const pdfHeader = Buffer.from(await pdfStmt.arrayBuffer()).subarray(0, 4).toString();
  assert.equal(pdfHeader, '%PDF', 'Statement PDF must start with %PDF');

  const xlsxStmt = await registrar.req(
    `/api/reports/statement?streamId=${stream.id}&format=xlsx`
  );
  assert.equal(xlsxStmt.status, 200);
  const xlsxHeader = Buffer.from(await xlsxStmt.arrayBuffer()).subarray(0, 2).toString();
  assert.equal(xlsxHeader, 'PK', 'Statement XLSX must be valid ZIP/XLSX');

  const regDataRes = await registrar.req('/api/registrar');
  const regData = await regDataRes.json();
  const firstStudentId = regData.students[0].id;

  const trPdf = await registrar.req(
    `/api/reports/transcript?studentId=${firstStudentId}&locale=kk`
  );
  assert.equal(trPdf.status, 200);
  assert.equal(
    Buffer.from(await trPdf.arrayBuffer()).subarray(0, 4).toString(),
    '%PDF'
  );

  const certPdf = await registrar.req(
    `/api/reports/certificate?studentId=${firstStudentId}&purpose=PSC`
  );
  assert.equal(certPdf.status, 200);
  assert.equal(
    Buffer.from(await certPdf.arrayBuffer()).subarray(0, 4).toString(),
    '%PDF'
  );

  console.info('[E2E] ✓ Schedule Collision (409) & PDF/XLSX/QR Reports OK');

  // 5. Role switcher (REGISTRAR -> DISPATCHER -> REGISTRAR)
  const sw1 = await registrar.req('/api/auth/switch-role', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'DISPATCHER' }),
  });
  assert.equal(sw1.status, 200, 'Registrar must be able to switch to assigned DISPATCHER role');
  const meAfterSw = await (await registrar.req('/api/auth/me')).json();
  assert.equal(meAfterSw.user.role, 'DISPATCHER');
  await registrar.req('/api/auth/switch-role', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'REGISTRAR' }),
  });

  // 6. Director read-only overview & write block
  const director = new SessionClient();
  await director.login('director', 'Etec2026!');
  assert.equal((await director.req('/api/registrar')).status, 200);
  assert.equal((await director.req('/api/finance')).status, 200);
  const dirWrite = await director.req('/api/registrar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'SET_SUBGROUP', studentId: firstStudentId, subgroup: 2 }),
  });
  assert.equal(dirWrite.status, 403, 'Director must be read-only on registrar writes');

  // 7. Order #130 Statements, Group Summary (Scholarships + Debt > 100k) & XLSX Exports
  const stmtsRes = await registrar.req('/api/statements');
  assert.equal(stmtsRes.status, 200);
  const stmtsData = await stmtsRes.json();
  assert.ok(stmtsData.statements.length >= 2, 'Seeded Order #130 statements must exist');

  const o130Xlsx = await registrar.req(
    `/api/statements/export?statementId=${stmtsData.statements[0].id}&format=xlsx`
  );
  assert.equal(o130Xlsx.status, 200);
  assert.equal(Buffer.from(await o130Xlsx.arrayBuffer()).subarray(0, 2).toString(), 'PK');

  const is21Group = regData.groups.find((g: { name: string }) => g.name === 'ИС-21-А');
  const sumJsonRes = await registrar.req(
    `/api/statements/summary?groupId=${is21Group.id}&semester=1`
  );
  assert.equal(sumJsonRes.status, 200);
  const sumJson = await sumJsonRes.json();
  assert.ok(sumJson.stats.paidDebtCount >= 1, 'Summary must flag seeded debtor > 100,000 KZT');

  const sumXlsx = await registrar.req(
    `/api/statements/summary?groupId=${is21Group.id}&semester=1&format=xlsx`
  );
  assert.equal(sumXlsx.status, 200);
  assert.equal(Buffer.from(await sumXlsx.arrayBuffer()).subarray(0, 2).toString(), 'PK');

  // 8. Dispatcher Exam Schedules, Mail, TSOO, Applicants, Library, Calendar
  const dispatcher = new SessionClient();
  await dispatcher.login('dispatcher', 'Etec2026!');
  const exRes = await dispatcher.req('/api/exam-schedules');
  assert.equal(exRes.status, 200);
  assert.ok((await exRes.json()).exams.length >= 2);

  assert.equal((await student.req('/api/mail')).status, 200);
  assert.equal((await student.req('/api/services')).status, 200);
  assert.equal((await student.req('/api/finance')).status, 200);
  assert.equal((await student.req('/api/library')).status, 200);
  assert.equal((await student.req('/api/calendar-events')).status, 200);

  const appXlsx = await registrar.req('/api/applicants?format=xlsx');
  assert.equal(appXlsx.status, 200);
  assert.equal(Buffer.from(await appXlsx.arrayBuffer()).subarray(0, 2).toString(), 'PK');

  console.info('[E2E] ✓ Role Switcher, Director, Dispatcher, Order #130 XLSX, Summary/Scholarships, Finance, Mail, TSOO, Applicants & Library OK');
  console.info('[E2E] ALL VERIFICATION CHECKS PASSED!');
}

main().catch((err) => {
  console.error('[E2E] FAILED:', err);
  process.exit(1);
});
