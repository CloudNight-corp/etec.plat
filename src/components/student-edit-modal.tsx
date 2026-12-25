'use client';

import {
  AlertTriangle,
  ExternalLink,
  Save,
  UserCog,
  X,
} from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface EditableStudentItem {
  id: string;
  course: number;
  subgroup: number;
  fundingType: string;
  fundingSource: string;
  studyLanguage: string;
  studyForm: string;
  status: string;
  isDualEducation: boolean;
  scholarshipAssigned: boolean;
  scholarshipAmount: number;
  tuitionFee: number;
  tuitionPaid: number;
  tuitionDebt: number;
  academicLeaveReason: string | null;
  user: { fullName: string; iin: string; email: string; login: string; phone?: string | null };
  group: { id: string; name: string };
  specialty: { id: string; code: string; nameRu: string };
}

export interface GroupForEdit {
  id: string;
  name: string;
  course: number;
  language: string;
  specialty: { code: string; nameRu: string };
}

export function StudentEditModal({
  student,
  groups,
  role,
  onClose,
  onSaved,
}: {
  student: EditableStudentItem | null;
  groups: GroupForEdit[];
  role: string;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [fullName, setFullName] = React.useState('');
  const [iin, setIin] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [groupId, setGroupId] = React.useState('');
  const [confirmGroupCorrection, setConfirmGroupCorrection] = React.useState(false);
  const [course, setCourse] = React.useState(1);
  const [subgroup, setSubgroup] = React.useState(1);
  const [studyLanguage, setStudyLanguage] = React.useState<'ru' | 'kk' | 'en'>('ru');
  const [fundingType, setFundingType] = React.useState<'STATE_GRANT' | 'PAID'>('STATE_GRANT');
  const [fundingSource, setFundingSource] = React.useState<'MB' | 'RB' | 'PAID'>('MB');
  const [isDualEducation, setIsDualEducation] = React.useState(false);
  const [scholarshipAssigned, setScholarshipAssigned] = React.useState(false);
  const [scholarshipAmount, setScholarshipAmount] = React.useState('0');
  const [tuitionFee, setTuitionFee] = React.useState('0');
  const [tuitionPaid, setTuitionPaid] = React.useState('0');
  const [tuitionDebt, setTuitionDebt] = React.useState('0');
  const [status, setStatus] = React.useState<'ACTIVE' | 'ACADEMIC_LEAVE' | 'EXPELLED' | 'GRADUATED'>('ACTIVE');
  const [academicLeaveReason, setAcademicLeaveReason] = React.useState('');
  const [correctionNote, setCorrectionNote] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    if (!student) return;
    setFullName(student.user.fullName);
    setIin(student.user.iin);
    setPhone(student.user.phone || '');
    setEmail(student.user.email);
    setGroupId(student.group.id);
    setConfirmGroupCorrection(false);
    setCourse(student.course);
    setSubgroup(student.subgroup || 1);
    setStudyLanguage(
      student.studyLanguage === 'kk' || student.studyLanguage === 'en'
        ? student.studyLanguage
        : 'ru'
    );
    const fType = student.fundingType === 'PAID' ? 'PAID' : 'STATE_GRANT';
    setFundingType(fType);
    setFundingSource(
      fType === 'PAID' ? 'PAID' : student.fundingSource === 'RB' ? 'RB' : 'MB'
    );
    setIsDualEducation(Boolean(student.isDualEducation));
    setScholarshipAssigned(Boolean(student.scholarshipAssigned));
    setScholarshipAmount(String(student.scholarshipAmount || 0));
    setTuitionFee(String(student.tuitionFee || 0));
    setTuitionPaid(String(student.tuitionPaid || 0));
    setTuitionDebt(String(student.tuitionDebt || 0));
    setStatus(
      (['ACTIVE', 'ACADEMIC_LEAVE', 'EXPELLED', 'GRADUATED'].includes(student.status)
        ? student.status
        : 'ACTIVE') as 'ACTIVE' | 'ACADEMIC_LEAVE' | 'EXPELLED' | 'GRADUATED'
    );
    setAcademicLeaveReason(student.academicLeaveReason || '');
    setCorrectionNote('');
    setError('');
  }, [student]);

  if (!student) return null;

  const groupChanged = groupId !== student.group.id;
  const targetGroup = groups.find((g) => g.id === groupId);
  const canOpenOrders = role === 'REGISTRAR' || role === 'ADMIN';

  function handleGroupChange(nextGroupId: string) {
    setGroupId(nextGroupId);
    setConfirmGroupCorrection(false);
    const nextGroup = groups.find((g) => g.id === nextGroupId);
    if (nextGroup) {
      setCourse(nextGroup.course);
    }
  }

  function handleFundingChange(next: 'MB' | 'RB' | 'PAID') {
    setFundingSource(next);
    if (next === 'PAID') {
      setFundingType('PAID');
      setScholarshipAssigned(false);
    } else {
      setFundingType('STATE_GRANT');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!student) return;
    setError('');

    if (groupChanged && !confirmGroupCorrection) {
      setError(
        'Подтвердите галочкой, что смена группы — это исправление ошибки ввода (для официального перевода оформляется приказ).'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/registrar', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: student.id,
          fullName: fullName.trim(),
          iin: iin.trim(),
          phone: phone.trim() || null,
          email: email.trim(),
          groupId,
          confirmGroupCorrection,
          course,
          subgroup,
          studyLanguage,
          fundingType,
          fundingSource,
          isDualEducation,
          scholarshipAssigned,
          scholarshipAmount: Number(scholarshipAmount) || 0,
          tuitionFee: Number(tuitionFee) || 0,
          tuitionPaid: Number(tuitionPaid) || 0,
          tuitionDebt: Number(tuitionDebt) || 0,
          status,
          academicLeaveReason: academicLeaveReason.trim() || null,
          correctionNote: correctionNote.trim() || undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось сохранить изменения');
        return;
      }
      const msg = j.groupChanged
        ? `Данные студента ${fullName.trim()} сохранены (группа исправлена: ${j.previousGroupName} → ${j.newGroupName}, запись добавлена в журнал аудита).`
        : `Карточка студента ${fullName.trim()} успешно обновлена.`;
      onClose();
      await onSaved(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <UserCog className="h-5 w-5 text-etec-600" />
              Редактирование данных студента
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Логин: <span className="font-mono font-semibold">{student.user.login}</span> • Все изменения фиксируются в журнале аудита
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Закрыть"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* Personal details */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ФИО полностью
              </label>
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="h-10 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                ИИН (12 цифр)
              </label>
              <Input
                value={iin}
                onChange={(e) => setIin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                required
                className="h-10 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Телефон
              </label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+7 (7xx) xxx-xx-xx"
                className="h-10 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email
              </label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-10 text-sm"
              />
            </div>
          </div>

          {/* Group, Course, Subgroup, Language */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Учебная группа
                </label>
                <select
                  value={groupId}
                  onChange={(e) => handleGroupChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-bold"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.course} курс • {g.specialty.code})
                    </option>
                  ))}
                </select>
                {targetGroup && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Специальность: {targetGroup.specialty.code} {targetGroup.specialty.nameRu}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Курс / Подгруппа
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={course}
                    onChange={(e) => setCourse(Number(e.target.value))}
                    className="h-10 rounded-lg border border-input bg-white px-2 text-xs font-semibold"
                  >
                    <option value={1}>1 к.</option>
                    <option value={2}>2 к.</option>
                    <option value={3}>3 к.</option>
                    <option value={4}>4 к.</option>
                  </select>
                  <select
                    value={subgroup}
                    onChange={(e) => setSubgroup(Number(e.target.value))}
                    className="h-10 rounded-lg border border-input bg-white px-2 text-xs font-semibold"
                  >
                    <option value={1}>П1</option>
                    <option value={2}>П2</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Smart Warning when changing Group */}
            {groupChanged && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-xs text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-extrabold">
                      Внимание при смене группы: {student.group.name} → {targetGroup?.name}
                    </p>
                    <p className="leading-relaxed">
                      • Если это <strong>официальный перевод студента</strong> в другую группу — оформите его через{' '}
                      <strong>Приказ на перевод</strong> в разделе «Приказы по движению контингента», чтобы в личном деле сохранился номер и дата приказа.
                    </p>
                    <p className="leading-relaxed">
                      • Если студент попал в эту группу <strong>по ошибке при вводе или импорте</strong> — подтвердите исправление ниже и нажмите «Сохранить изменения».
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer font-semibold text-amber-950">
                    <input
                      type="checkbox"
                      checked={confirmGroupCorrection}
                      onChange={(e) => setConfirmGroupCorrection(e.target.checked)}
                      className="h-4 w-4 rounded border-amber-400 text-etec-600"
                    />
                    <span>Подтверждаю: это исправление ошибки, а не официальный перевод</span>
                  </label>

                  {canOpenOrders && (
                    <a
                      href="/orders"
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 transition"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Оформить приказ на перевод
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Status, Language, Funding */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Статус обучения
              </label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(
                    e.target.value as 'ACTIVE' | 'ACADEMIC_LEAVE' | 'EXPELLED' | 'GRADUATED'
                  )
                }
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-semibold"
              >
                <option value="ACTIVE">Обучается</option>
                <option value="ACADEMIC_LEAVE">Академ. отпуск</option>
                <option value="EXPELLED">Отчислен</option>
                <option value="GRADUATED">Выпускник</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Финансирование
              </label>
              <select
                value={fundingSource}
                onChange={(e) =>
                  handleFundingChange(e.target.value as 'MB' | 'RB' | 'PAID')
                }
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-semibold"
              >
                <option value="MB">Грант (МБ — местный бюджет)</option>
                <option value="RB">Грант (РБ — респ. бюджет)</option>
                <option value="PAID">Платное обучение</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Язык обучения
              </label>
              <select
                value={studyLanguage}
                onChange={(e) =>
                  setStudyLanguage(e.target.value as 'ru' | 'kk' | 'en')
                }
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm font-semibold"
              >
                <option value="ru">Русский (RU)</option>
                <option value="kk">Қазақша (KK)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>
          </div>

          {status === 'ACADEMIC_LEAVE' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Причина академического отпуска
              </label>
              <Input
                value={academicLeaveReason}
                onChange={(e) => setAcademicLeaveReason(e.target.value)}
                placeholder="Например: по состоянию здоровья / служба в армии"
                className="h-10 text-sm"
              />
            </div>
          )}

          {/* Scholarship or Tuition */}
          {fundingType === 'STATE_GRANT' ? (
            <div className="grid gap-3 sm:grid-cols-2 items-center rounded-xl border border-slate-200 p-3.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={scholarshipAssigned}
                  onChange={(e) => setScholarshipAssigned(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Стипендия назначена
              </label>
              {scholarshipAssigned && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Размер стипендии (₸)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={scholarshipAmount}
                    onChange={(e) => setScholarshipAmount(e.target.value)}
                    className="h-9 text-sm"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3 rounded-xl border border-slate-200 p-3.5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Стоимость обучения (₸)
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={tuitionFee}
                  onChange={(e) => setTuitionFee(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Оплачено (₸)
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={tuitionPaid}
                  onChange={(e) => setTuitionPaid(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Задолженность (₸)
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={tuitionDebt}
                  onChange={(e) => setTuitionDebt(e.target.value)}
                  className="h-9 text-sm"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isDualEducation}
                onChange={(e) => setIsDualEducation(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Дуальное обучение
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Комментарий к правке (для журнала аудита, необязательно)
            </label>
            <Input
              value={correctionNote}
              onChange={(e) => setCorrectionNote(e.target.value)}
              placeholder="Например: Исправлена опечатка в группе / обновлен номер телефона"
              className="h-9 text-xs"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={saving || (groupChanged && !confirmGroupCorrection)}
              className="bg-etec-600 hover:bg-etec-700 text-white"
            >
              <Save className="h-4 w-4 mr-1.5" />
              {saving ? 'Сохранение...' : 'Сохранить изменения'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
