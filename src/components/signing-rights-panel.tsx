'use client';

import { AlertTriangle, CheckCircle2, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  SIGNABLE_DOC_LABELS,
  type SignableDocCategory,
  type SigningRightRecord,
} from '@/lib/signing-rights';

interface StaffOption {
  id: string;
  fullName: string;
  login: string;
  role: string;
  positionRu: string;
  positionKk: string;
}

const ALL_DOC_CATEGORIES: SignableDocCategory[] = [
  'CERTIFICATE_STUDY',
  'CERTIFICATE_MILITARY',
  'CERTIFICATE_SOCIAL',
  'PROFILE_FIO',
  'DUPLICATE_CARD',
];

/**
 * Б-58: Переиспользуемый блок «Право подписи» (Настройки колледжа → Право подписи).
 */
export function SigningRightsPanel() {
  const [rights, setRights] = React.useState<SigningRightRecord[]>([]);
  const [staff, setStaff] = React.useState<StaffOption[]>([]);
  const [canEdit, setCanEdit] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/signing-rights', { cache: 'no-store' });
      if (res.ok) {
        const j = await res.json();
        setRights(j.rights || []);
        setStaff(j.staff || []);
        setCanEdit(Boolean(j.canEdit));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  function addRow() {
    const first = staff[0];
    if (!first) return;
    setRights((prev) => [
      ...prev,
      {
        id: `sr_new_${Date.now()}`,
        userId: first.id,
        fullName: first.fullName,
        positionRu: first.positionRu || (first.role === 'REGISTRAR' ? 'Офис-регистратор' : 'Заместитель директора по IT'),
        positionKk: first.positionKk || '',
        role: first.role as SigningRightRecord['role'],
        documentTypes: ['CERTIFICATE_STUDY', 'CERTIFICATE_MILITARY', 'CERTIFICATE_SOCIAL'],
        orderNumber: '',
        orderDate: '',
        validUntil: null,
        isActive: true,
      },
    ]);
  }

  function updateRow(idx: number, patch: Partial<SigningRightRecord>) {
    setRights((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  function toggleDocType(idx: number, cat: SignableDocCategory) {
    setRights((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const has = r.documentTypes.includes(cat);
        return {
          ...r,
          documentTypes: has
            ? r.documentTypes.filter((d) => d !== cat)
            : [...r.documentTypes, cat],
        };
      })
    );
  }

  async function saveAll() {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/signing-rights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rights }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка сохранения прав подписи');
        return;
      }
      setRights(j.rights || []);
      setNotice('Права подписи сохранены и применяются на сервере.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-[#182840] flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#EA580C]" />
            Право подписи документов (Б-58)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Кто и какие документы может подписывать или одобрять. Право проверяется на сервере.
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={addRow}>
              <Plus className="h-4 w-4" />
              Добавить подписанта
            </Button>
            <Button type="button" size="sm" disabled={saving} onClick={() => void saveAll()}>
              <Save className="h-4 w-4" />
              {saving ? 'Сохранение...' : 'Сохранить'}
            </Button>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-slate-500 py-4">Загрузка прав подписи...</p>
      ) : rights.length === 0 ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            Действуют базовые права по ролям: справки — Офис-регистратор или Администратор; смена ФИО — Администратор;
            дубликат билета — Офис-регистратор. Нажмите «Добавить подписанта», чтобы указать номер и дату приказа и срок действия.
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {rights.map((row, idx) => (
            <div
              key={row.id}
              className="rounded-lg border border-slate-200 bg-slate-50/60 p-3.5 space-y-3"
            >
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Сотрудник
                  </label>
                  <select
                    disabled={!canEdit}
                    value={row.userId}
                    onChange={(e) => {
                      const emp = staff.find((s) => s.id === e.target.value);
                      updateRow(idx, {
                        userId: e.target.value,
                        fullName: emp?.fullName || row.fullName,
                        positionRu: emp?.positionRu || row.positionRu,
                        role: (emp?.role || row.role) as SigningRightRecord['role'],
                      });
                    }}
                    className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-medium"
                  >
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.fullName} ({s.login})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Должность в документе
                  </label>
                  <Input
                    disabled={!canEdit}
                    value={row.positionRu}
                    onChange={(e) => updateRow(idx, { positionRu: e.target.value })}
                    placeholder="Заместитель директора по IT"
                    className="h-9 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    № и дата приказа
                  </label>
                  <div className="flex gap-1.5">
                    <Input
                      disabled={!canEdit}
                      value={row.orderNumber}
                      onChange={(e) => updateRow(idx, { orderNumber: e.target.value })}
                      placeholder="№ 15-П"
                      className="h-9 text-xs"
                    />
                    <Input
                      disabled={!canEdit}
                      type="date"
                      value={row.orderDate}
                      onChange={(e) => updateRow(idx, { orderDate: e.target.value })}
                      className="h-9 text-xs w-[132px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Действует до (пусто = бессрочно)
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      disabled={!canEdit}
                      type="date"
                      value={row.validUntil || ''}
                      onChange={(e) => updateRow(idx, { validUntil: e.target.value || null })}
                      className="h-9 text-xs"
                    />
                    {canEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-red-600 hover:bg-red-50 px-2"
                        onClick={() => setRights((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  {ALL_DOC_CATEGORIES.map((cat) => {
                    const checked = row.documentTypes.includes(cat);
                    return (
                      <label
                        key={cat}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs cursor-pointer ${
                          checked
                            ? 'border-[#182840] bg-[#182840] text-white font-semibold'
                            : 'border-slate-300 bg-white text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={checked}
                          onChange={() => toggleDocType(idx, cat)}
                          className="sr-only"
                        />
                        {SIGNABLE_DOC_LABELS[cat]}
                      </label>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  {!row.orderNumber && (
                    <Badge variant="warning" className="text-[10px]">
                      Не указан № приказа
                    </Badge>
                  )}
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={row.isActive}
                      onChange={(e) => updateRow(idx, { isActive: e.target.checked })}
                    />
                    Активно
                  </label>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
