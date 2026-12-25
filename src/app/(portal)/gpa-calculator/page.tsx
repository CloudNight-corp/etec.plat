'use client';

import { Calculator, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { calculateCumulativeGpa, scoreToGradeMeta } from '@/lib/grading';

interface CalcRow {
  id: string;
  name: string;
  credits: number;
  score: number;
}

export default function GpaCalculatorPage() {
  const [rows, setRows] = React.useState<CalcRow[]>([
    { id: '1', name: 'Web-программирование', credits: 5, score: 94 },
    { id: '2', name: 'Алгоритмы и структуры данных', credits: 4, score: 86 },
    { id: '3', name: 'Базы данных PostgreSQL', credits: 4, score: 91 },
    { id: '4', name: 'Компьютерные сети', credits: 3, score: 78 },
  ]);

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

      <div className="grid gap-4 sm:grid-cols-3">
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
        <div className="overflow-x-auto">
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
        </div>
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
