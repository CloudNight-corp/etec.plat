'use client';

import { Calculator, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ResponsiveTable } from '@/components/ui/responsive-table';
import { calculateCumulativeGpa, scoreToGradeMeta } from '@/lib/grading';

interface CalcRow {
  id: string;
  name: string;
  credits: number;
  score: number;
}

export default function GpaCalculatorPage() {
  const [rows, setRows] = React.useState<CalcRow[]>([]);
  const [loadedOwn, setLoadedOwn] = React.useState(false);

  // Stage 6.1 #6: Load the logged-in student's real courses & scores instead of hardcoded fake examples
  React.useEffect(() => {
    fetch('/api/journal', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.mode === 'STUDENT' && Array.isArray(j.streams) && j.streams.length > 0) {
          const own: CalcRow[] = j.streams.map(
            (s: {
              id: string;
              subject?: { nameRu?: string; credits?: number };
              summary?: { finalScore?: number | null };
            }) => ({
              id: s.id,
              name: s.subject?.nameRu || 'Дисциплина',
              credits: s.subject?.credits || 3,
              score:
                s.summary?.finalScore !== null && s.summary?.finalScore !== undefined
                  ? Math.round(s.summary.finalScore)
                  : 85,
            })
          );
          setRows(own);
          setLoadedOwn(true);
        } else {
          setRows([{ id: '1', name: 'Дисциплина 1', credits: 4, score: 85 }]);
        }
      })
      .catch(() => {
        setRows([{ id: '1', name: 'Дисциплина 1', credits: 4, score: 85 }]);
      });
  }, []);

  function addRow() {
    setRows((prev) => [
      ...prev,
      { id: String(Date.now()), name: `Дисциплина ${prev.length + 1}`, credits: 4, score: 85 },
    ]);
  }

  function updateRow(id: string, patch: Partial<CalcRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  const evaluated = rows.map((r) => ({
    ...r,
    meta: scoreToGradeMeta(r.score),
  }));

  const totalCredits = evaluated.reduce((acc, r) => acc + (r.credits || 0), 0);
  const gpa = calculateCumulativeGpa(
    evaluated.map((r) => ({ gpa: r.meta.gpa, credits: r.credits }))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Calculator className="h-6 w-6 text-etec-600" />
            GPA калькулятор (ТиПО РК)
          </h1>
          <p className="text-sm text-slate-600">
            Расчёт средневзвешенного балла GPA по официальной 100-балльной шкале МОН РК
          </p>
        </div>
        <Button onClick={addRow}>
          <Plus className="h-4 w-4 mr-1" />
          Добавить дисциплину
        </Button>
      </div>

      {/* Mobile compact summary (1 block); Desktop 3 cards */}
      <Card className="sm:hidden border-etec-200 bg-[#1B2A41] text-white">
        <CardContent className="p-4 grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-[11px] text-slate-300">GPA</p>
            <p className="text-2xl font-extrabold text-[#FDBA74] tabular-nums">{gpa.toFixed(2)}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-300">Кредиты</p>
            <p className="text-2xl font-extrabold tabular-nums">{totalCredits}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-300">Предметы</p>
            <p className="text-2xl font-extrabold tabular-nums">{rows.length}</p>
          </div>
        </CardContent>
      </Card>

      <div className="hidden sm:grid gap-4 sm:grid-cols-3">
        <Card className="border-etec-200 bg-etec-50/40">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-etec-800">Расчётный GPA</p>
            <p className="text-4xl font-extrabold text-etec-700 mt-1">{gpa.toFixed(2)}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Всего кредитов</p>
            <p className="text-3xl font-extrabold text-slate-900 mt-1">{totalCredits}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Дисциплин в расчёте</p>
            <p className="text-3xl font-extrabold text-slate-900 mt-1">{rows.length}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="border-slate-200 overflow-hidden">
        <ResponsiveTable
          items={evaluated}
          getKey={(r) => r.id}
          renderMobileCard={(r) => (
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="flex items-start gap-2">
                <Input
                  value={r.name}
                  onChange={(e) => updateRow(r.id, { name: e.target.value })}
                  className="min-h-[44px] flex-1 min-w-0 text-base font-semibold"
                  placeholder="Название дисциплины"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-[44px] min-w-[44px] p-0 text-red-600 shrink-0"
                  aria-label="Удалить дисциплину"
                  onClick={() => removeRow(r.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <div className="flex items-end justify-between gap-3">
                <div className="grid grid-cols-2 gap-2 flex-1">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500">Кредиты</label>
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={r.credits}
                      onChange={(e) =>
                        updateRow(r.id, {
                          credits: Math.max(0, Number(e.target.value.replace(/[^\d]/g, '')) || 0),
                        })
                      }
                      className="min-h-[44px] w-full text-center text-base tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500">Балл (%)</label>
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={r.score}
                      onChange={(e) =>
                        updateRow(r.id, {
                          score: Math.max(
                            0,
                            Math.min(100, Number(e.target.value.replace(/[^\d]/g, '')) || 0)
                          ),
                        })
                      }
                      className="min-h-[44px] w-full text-center text-base font-bold tabular-nums"
                    />
                  </div>
                </div>
                <div className="text-right shrink-0 pb-1">
                  <Badge variant={r.meta.passed ? 'default' : 'destructive'} className="text-xs">
                    {r.meta.letter}
                  </Badge>
                  <p className="text-sm font-extrabold text-etec-700 mt-1 tabular-nums">
                    {r.meta.gpa.toFixed(2)}
                  </p>
                </div>
              </div>
            </div>
          )}
          renderDesktopTable={() => (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="p-3 text-left">№</th>
                <th className="p-3 text-left">Дисциплина</th>
                <th className="p-3 text-center">Кредиты</th>
                <th className="p-3 text-center">Оценка (%)</th>
                <th className="p-3 text-center">Буква</th>
                <th className="p-3 text-center">Цифровой эквивалент</th>
                <th className="p-3 text-left">Традиционная</th>
                <th className="p-3 text-center">Удалить</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {evaluated.map((r, idx) => (
                <tr key={r.id}>
                  <td className="p-3 text-xs text-slate-500">{idx + 1}</td>
                  <td className="p-3">
                    <Input
                      value={r.name}
                      onChange={(e) => updateRow(r.id, { name: e.target.value })}
                      className="h-9 text-sm"
                    />
                  </td>
                  <td className="p-3 text-center">
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={r.credits}
                      onChange={(e) =>
                        updateRow(r.id, { credits: Math.max(0, Number(e.target.value.replace(/[^\d]/g, '')) || 0) })
                      }
                      className="h-9 w-20 mx-auto text-center tabular-nums"
                    />
                  </td>
                  <td className="p-3 text-center">
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={r.score}
                      onChange={(e) =>
                        updateRow(r.id, {
                          score: Math.max(0, Math.min(100, Number(e.target.value.replace(/[^\d]/g, '')) || 0)),
                        })
                      }
                      className="h-9 w-24 mx-auto text-center font-bold tabular-nums"
                    />
                  </td>
                  <td className="p-3 text-center">
                    <Badge variant={r.meta.passed ? 'default' : 'destructive'}>
                      {r.meta.letter}
                    </Badge>
                  </td>
                  <td className="p-3 text-center font-extrabold text-etec-700">
                    {r.meta.gpa.toFixed(2)}
                  </td>
                  <td className="p-3 text-xs text-slate-600">{r.meta.traditionalRu}</td>
                  <td className="p-3 text-center">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      onClick={() => removeRow(r.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
        />
      </Card>

      <Card className="border-slate-200">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Формула расчёта GPA</CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-slate-600 space-y-1">
          <p className="font-mono font-semibold text-slate-800">
            GPA = Σ (Цифровой эквивалент × Кредиты) / Σ Кредитов
          </p>
          <p>
            95–100: A (4.00) • 90–94: A− (3.67) • 85–89: B+ (3.33) • 80–84: B (3.00) • 75–79: B− (2.67) • 70–74: C+ (2.33) • 65–69: C (2.00) • 60–64: C− (1.67) • 55–59: D+ (1.33) • 50–54: D (1.00) • 25–49: FX (0.50) • 0–24: F (0.00).
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
