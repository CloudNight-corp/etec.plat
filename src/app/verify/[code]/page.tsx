import { CheckCircle2, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { EtecSpaceLogo } from '@/components/etecspace-logo';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { prisma } from '@/lib/prisma';

export default async function VerifyDocumentPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  const doc = await prisma.documentVerification.findUnique({
    where: { code },
    include: {
      student: {
        include: {
          user: { select: { fullName: true, iin: true } },
          group: true,
          specialty: true,
        },
      },
      issuer: { select: { fullName: true } },
    },
  });

  return (
    <div className="min-h-screen bg-[#F3F5F8] flex items-center justify-center p-4">
      <Card className="w-full max-w-lg border-slate-200/90 overflow-hidden">
        <CardHeader className="bg-[#182840] text-white">
          <div className="flex items-center justify-between gap-3">
            <EtecSpaceLogo
              variant="dark"
              subtitle="QR-верификация документов · ЕТЭК, г. Алматы"
            />
          </div>
        </CardHeader>
        <CardContent className="p-6 space-y-4">
          {doc ? (
            <>
              <div className="flex items-center gap-3 rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-emerald-800">
                <CheckCircle2 className="h-7 w-7 shrink-0" />
                <div>
                  <p className="font-extrabold">Документ подлинный</p>
                  <p className="text-xs">
                    Код верификации: <strong>{doc.code}</strong>
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-sm border rounded-xl p-4 bg-white">
                <div className="flex justify-between">
                  <span className="text-slate-500">Тип документа:</span>
                  <Badge variant="secondary">{doc.docType}</Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Обучающийся:</span>
                  <strong>{doc.student.user.fullName}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">ИИН:</span>
                  <span>{doc.student.user.iin}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Группа / Спец.:</span>
                  <span>
                    {doc.student.group.name} ({doc.student.specialty.code})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Дата выдачи:</span>
                  <span>{doc.issuedAt.toLocaleString('ru-RU')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Сформировал:</span>
                  <span>{doc.issuer.fullName}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3 rounded-xl bg-red-50 border border-red-200 p-4 text-red-700">
              <ShieldAlert className="h-7 w-7 shrink-0" />
              <div>
                <p className="font-bold">Документ не найден в реестре ЕТЭК</p>
                <p className="text-xs">Код {code} недействителен или был отозван.</p>
              </div>
            </div>
          )}

          <Link
            href="/login"
            className="block text-center text-xs font-semibold text-etec-600 hover:underline pt-2"
          >
            Перейти в портал etecSpace
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
