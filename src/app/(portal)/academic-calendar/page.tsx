'use client';

import { CalendarRange, Printer } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface CalItem {
  id: string;
  title: string;
  description: string | null;
  eventType: string;
  startDate: string;
  endDate: string | null;
  academicYear: string;
  semester: number | null;
}

export default function AcademicCalendarPage() {
  const [events, setEvents] = React.useState<CalItem[]>([]);

  React.useEffect(() => {
    void (async () => {
      const res = await fetch('/api/calendar-events?academicOnly=1', { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        setEvents(j.events || []);
      }
    })();
  }, []);

  const sem1 = events.filter((e) => e.semester === 1);
  const sem2 = events.filter((e) => e.semester === 2);

  const renderSemester = (title: string, items: CalItem[]) => (
    <Card className="border-slate-200">
      <CardHeader className="border-b pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 border-b text-xs text-slate-600">
            <tr>
              <th className="p-3 text-left">Этап учебного процесса</th>
              <th className="p-3 text-center">Тип</th>
              <th className="p-3 text-center">Начало</th>
              <th className="p-3 text-center">Окончание</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {items.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-5 text-center text-xs text-slate-500">
                  Данные по семестру не заполнены.
                </td>
              </tr>
            ) : (
              items.map((ev) => (
                <tr key={ev.id}>
                  <td className="p-3">
                    <p className="font-bold text-slate-900">{ev.title}</p>
                    {ev.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{ev.description}</p>
                    )}
                  </td>
                  <td className="p-3 text-center">
                    <Badge
                      variant={
                        ev.eventType === 'EXAM'
                          ? 'destructive'
                          : ev.eventType === 'PK'
                          ? 'default'
                          : 'secondary'
                      }
                    >
                      {ev.eventType === 'EXAM'
                        ? 'Сессия'
                        : ev.eventType === 'PK'
                        ? 'Рубеж. контроль'
                        : 'Учебный период'}
                    </Badge>
                  </td>
                  <td className="p-3 text-center font-semibold text-xs">
                    {new Date(ev.startDate).toLocaleDateString('ru-RU')}
                  </td>
                  <td className="p-3 text-center font-semibold text-xs">
                    {ev.endDate ? new Date(ev.endDate).toLocaleDateString('ru-RU') : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <CalendarRange className="h-6 w-6 text-etec-600" />
            Академический календарь (2026–2027 уч. год)
          </h1>
          <p className="text-sm text-slate-600">
            Сроки теоретического обучения, рубежных контролей РК1/РК2, экзаменационных сессий и каникул ЕТЭК
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4 mr-1" />
          Печать
        </Button>
      </div>

      <div className="grid gap-6">
        {renderSemester('1 семестр (Осенне-зимний, 15 недель)', sem1)}
        {renderSemester('2 семестр (Весенне-летний, 15 недель)', sem2)}
      </div>
    </div>
  );
}
