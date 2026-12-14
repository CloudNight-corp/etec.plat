import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { calculateStreamSummary } from '@/lib/grading';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['TEACHER', 'CURATOR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const groups = await prisma.group.findMany({
    where:
      user.role === 'TEACHER' || user.role === 'CURATOR'
        ? {
            OR: [
              { curatorId: user.id },
              { streams: { some: { teacherId: user.id } } },
            ],
          }
        : undefined,
    include: {
      specialty: true,
      students: {
        include: {
          user: { select: { id: true, fullName: true, iin: true, phone: true, email: true } },
          parentLinks: {
            include: {
              parent: {
                select: { id: true, fullName: true, phone: true, email: true },
              },
            },
          },
          grades: {
            include: { stream: { include: { subject: true } } },
          },
        },
        orderBy: { user: { fullName: 'asc' } },
      },
      announcements: {
        include: { author: { select: { fullName: true } } },
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  const formatted = groups.map((g) => ({
    id: g.id,
    name: g.name,
    course: g.course,
    specialtyName: g.specialty.nameRu,
    announcements: g.announcements,
    students: g.students.map((st) => {
      const nuCount = st.grades.filter((gr) => gr.attendance === 'NU').length;
      const npCount = st.grades.filter((gr) => gr.attendance === 'NP').length;
      const byStream = new Map<string, typeof st.grades>();
      for (const gr of st.grades) {
        const arr = byStream.get(gr.streamId) ?? [];
        arr.push(gr);
        byStream.set(gr.streamId, arr);
      }
      const streamSummaries = Array.from(byStream.values()).map((entries) => ({
        subject: entries[0].stream.subject.nameRu,
        summary: calculateStreamSummary(entries, entries[0].stream.subject.controlForm),
      }));

      return {
        id: st.id,
        fullName: st.user.fullName,
        iin: st.user.iin,
        phone: st.user.phone,
        email: st.user.email,
        gpa: st.gpa,
        status: st.status,
        nuCount,
        npCount,
        streamSummaries,
        parents: st.parentLinks.map((pl) => ({
          relation: pl.relation,
          fullName: pl.parent.fullName,
          phone: pl.parent.phone,
          email: pl.parent.email,
        })),
      };
    }),
  }));

  return NextResponse.json({ groups: formatted });
}

const announcementSchema = z.object({
  groupId: z.string().nullable(),
  title: z.string().trim().min(3),
  body: z.string().trim().min(5),
  isPinned: z.boolean().default(false),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['TEACHER', 'CURATOR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const data = announcementSchema.parse(await req.json());
    const item = await prisma.announcement.create({
      data: {
        groupId: data.groupId || null,
        authorId: user.id,
        title: data.title,
        body: data.body,
        isPinned: data.isPinned,
      },
    });
    return NextResponse.json({ announcement: item }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Неверные данные объявления' }, { status: 400 });
  }
}
