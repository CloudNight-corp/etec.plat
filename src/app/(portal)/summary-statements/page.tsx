'use client';

import { Table2 } from 'lucide-react';
import * as React from 'react';
import { CourseGroupPicker } from '@/components/course-group-picker';
import {
  SummaryStatementView,
  type SummaryPeriod,
  type SummaryStatementPayload,
} from '@/components/summary-statement-view';
import { Card, CardContent } from '@/components/ui/card';

export default function SummaryStatementsPage() {
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string; course?: number }>>([]);
  const [groupId, setGroupId] = React.useState('');
  const [period, setPeriod] = React.useState<SummaryPeriod>('SEM1');
  const [summary, setSummary] = React.useState<SummaryStatementPayload | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    void (async () => {
      const res = await fetch('/api/statements', { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        const gList = j.groups || [];
        setGroups(gList);
        if (gList[0]) setGroupId(gList[0].id);
      }
    })();
  }, []);

  const loadSummary = React.useCallback(async (gId: string, per: SummaryPeriod) => {
    if (!gId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(
        `/api/statements/summary?groupId=${encodeURIComponent(gId)}&period=${encodeURIComponent(per)}`,
        { cache: 'no-store' }
      );
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось сформировать сводную ведомость');
        setSummary(null);
        return;
      }
      setSummary(j);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (groupId) void loadSummary(groupId, period);
  }, [groupId, period, loadSummary]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-[#1B2A41] flex items-center gap-2">
          <Table2 className="h-6 w-6 text-[#C9511B]" />
          Сводные ведомости групп
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
          Выберите курс и группу — бюджет и платное отделение разделены для точного контроля стипендий
        </p>
      </div>

      {/* Course -> Group Picker */}
      <CourseGroupPicker groups={groups} value={groupId} onChange={setGroupId} />

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-xs text-slate-500">
            Формирование сводной ведомости...
          </CardContent>
        </Card>
      ) : summary ? (
        <SummaryStatementView
          summary={summary}
          downloadUrl={`/api/statements/summary?groupId=${encodeURIComponent(
            summary.group.id
          )}&period=${encodeURIComponent(summary.period)}&format=xlsx`}
          groups={groups}
          selectedGroupId={groupId}
          onChangeGroup={setGroupId}
          selectedPeriod={period}
          onChangePeriod={setPeriod}
        />
      ) : null}
    </div>
  );
}
