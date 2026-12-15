export const STANDARD_TIPO_ANNUAL_NORM = 720;

export interface TeacherTarificationItem {
  subjectName: string;
  groupName: string;
  groupNameRaw?: string;
  subgroup: number; // 0 = full group, 1 or 2 = subgroup
  sem1Total: number;
  sem1Theory: number;
  sem1Practice: number;
  sem1Srsp: number;
  sem1Exam: number;
  sem2Total: number;
  sem2Theory: number;
  sem2Practice: number;
  sem2Srsp: number;
  sem2Exam: number;
  totalHours: number;
  isElective?: boolean;
}

export interface TeacherTarificationMeta {
  academicYear: string;
  tarificationNo?: number;
  employmentType: string;
  position: string;
  education: string;
  diplomaSpecialty: string;
  diplomaQualification: string;
  subjectProfile: string;
  experienceTotalYears: number;
  experiencePedYears: number;
  category: string;
  sem1Hours: number;
  sem2Hours: number;
  theoryHours: number;
  practiceHours: number;
  srspHours: number;
  courseworkHours: number;
  examHours: number;
  prodLearningHours: number;
  studyPracticeHours: number;
  prodPracticeHours: number;
  totalHours: number;
  electiveHours: number;
  stavka: number;
  items: TeacherTarificationItem[];
  updatedAt?: string;
}

export function computeStavka(totalHours: number): number {
  if (!Number.isFinite(totalHours) || totalHours <= 0) return 0;
  return Math.round((totalHours / STANDARD_TIPO_ANNUAL_NORM) * 100) / 100;
}

export function extractTarificationMeta(
  widgetConfigJson: unknown
): TeacherTarificationMeta | null {
  if (!widgetConfigJson || typeof widgetConfigJson !== 'object' || Array.isArray(widgetConfigJson)) {
    return null;
  }
  const obj = widgetConfigJson as Record<string, unknown>;
  const raw = obj.tarificationMeta;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const m = raw as Record<string, unknown>;
  const itemsRaw = Array.isArray(m.items) ? m.items : [];
  const items: TeacherTarificationItem[] = itemsRaw
    .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
    .map((i) => ({
      subjectName: String(i.subjectName ?? ''),
      groupName: String(i.groupName ?? ''),
      groupNameRaw: i.groupNameRaw ? String(i.groupNameRaw) : undefined,
      subgroup: Number(i.subgroup) || 0,
      sem1Total: Number(i.sem1Total) || 0,
      sem1Theory: Number(i.sem1Theory) || 0,
      sem1Practice: Number(i.sem1Practice) || 0,
      sem1Srsp: Number(i.sem1Srsp) || 0,
      sem1Exam: Number(i.sem1Exam) || 0,
      sem2Total: Number(i.sem2Total) || 0,
      sem2Theory: Number(i.sem2Theory) || 0,
      sem2Practice: Number(i.sem2Practice) || 0,
      sem2Srsp: Number(i.sem2Srsp) || 0,
      sem2Exam: Number(i.sem2Exam) || 0,
      totalHours: Number(i.totalHours) || 0,
      isElective: Boolean(i.isElective),
    }));

  const totalHours = Number(m.totalHours) || 0;
  return {
    academicYear: String(m.academicYear ?? '2026-2027'),
    tarificationNo: m.tarificationNo ? Number(m.tarificationNo) : undefined,
    employmentType: String(m.employmentType ?? 'штатный педагог'),
    position: String(m.position ?? 'педагог'),
    education: String(m.education ?? ''),
    diplomaSpecialty: String(m.diplomaSpecialty ?? ''),
    diplomaQualification: String(m.diplomaQualification ?? ''),
    subjectProfile: String(m.subjectProfile ?? ''),
    experienceTotalYears: Number(m.experienceTotalYears) || 0,
    experiencePedYears: Number(m.experiencePedYears) || 0,
    category: String(m.category ?? 'без категории'),
    sem1Hours: Number(m.sem1Hours) || 0,
    sem2Hours: Number(m.sem2Hours) || 0,
    theoryHours: Number(m.theoryHours) || 0,
    practiceHours: Number(m.practiceHours) || 0,
    srspHours: Number(m.srspHours) || 0,
    courseworkHours: Number(m.courseworkHours) || 0,
    examHours: Number(m.examHours) || 0,
    prodLearningHours: Number(m.prodLearningHours) || 0,
    studyPracticeHours: Number(m.studyPracticeHours) || 0,
    prodPracticeHours: Number(m.prodPracticeHours) || 0,
    totalHours,
    electiveHours: Number(m.electiveHours) || 0,
    stavka: Number(m.stavka) || computeStavka(totalHours),
    items,
    updatedAt: m.updatedAt ? String(m.updatedAt) : undefined,
  };
}

export function mergeWidgetConfigWithTarification(
  existing: unknown,
  meta: TeacherTarificationMeta
): Record<string, unknown> {
  if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
    return {
      ...(existing as Record<string, unknown>),
      tarificationMeta: meta,
    };
  }
  return {
    widgets: Array.isArray(existing) ? existing : [],
    tarificationMeta: meta,
  };
}
