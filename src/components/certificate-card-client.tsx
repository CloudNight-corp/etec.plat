'use client';

import { Download, Eye, FileCheck } from 'lucide-react';
import * as React from 'react';
import {
  CertificatePreviewModal,
  CertificatePurpose,
} from '@/components/certificate-preview-modal';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function CertificateCardClient({
  title,
  students,
}: {
  title: string;
  students: Array<{ id: string; fullName: string; groupName: string; iin: string }>;
}) {
  const [studentId, setStudentId] = React.useState(students[0]?.id || '');
  const [purpose, setPurpose] = React.useState<CertificatePurpose>('PSC');
  const [previewOpen, setPreviewOpen] = React.useState(false);

  return (
    <>
      <Card className="border-etec-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <FileCheck className="h-5 w-5 text-etec-600" />
            {title}
          </CardTitle>
          <CardDescription>
            Официальная справка с полноценным предпросмотром бланка и уникальным QR-кодом ЕТЭК
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {students.length > 0 && (
              <select
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.groupName} • {st.iin})
                  </option>
                ))}
              </select>
            )}

            <select
              value={purpose}
              onChange={(e) => setPurpose(e.target.value as CertificatePurpose)}
              className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
            >
              <option value="PSC">В ЦОН (Правительство для граждан)</option>
              <option value="MILITARY">В военкомат (органы военного управления)</option>
              <option value="SOCIAL">В органы социальной защиты</option>
              <option value="GENERAL">По месту требования</option>
            </select>

            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                className="w-full"
                disabled={!studentId}
                onClick={() => setPreviewOpen(true)}
              >
                <Eye className="h-4 w-4" />
                Предпросмотр справки
              </Button>
              <Button type="button" variant="outline" className="w-full" asChild>
                <a
                  href={`/api/reports/certificate?studentId=${encodeURIComponent(
                    studentId
                  )}&purpose=${encodeURIComponent(purpose)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Download className="h-4 w-4 text-etec-600" />
                  Скачать PDF (QR)
                </a>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <CertificatePreviewModal
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        studentId={studentId || null}
        purpose={purpose}
        onPurposeChange={setPurpose}
        allowPurposeSelect
      />
    </>
  );
}
