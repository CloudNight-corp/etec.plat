"""
Безопасный скрипт обновления учётной записи admin и связи с ramazanov.e на проде (93.115.14.92).
ЗАПУСКАТЬ ТОЛЬКО ПОСЛЕ ОДОБРЕНИЯ ЕСИМА / ДАНИЛЫ!

Правила:
- Меняет строго по ID учётной записи (admin: cmxkep6mg0000inxkp9hy2ht9, ramazanov.e: cmxkep73e0003inxkscytqagx).
- НЕ меняет логин и пароль admin.
- НЕ трогает оценки, ведомости, справку ЦОО-2026-0001 (ETEC-CERT-2026-2D354D95EE) и студентов (в т.ч. Калиева Артура).
- Очищает вымышленные ИИН и телефон у admin.
- Записывает запись в audit_logs: «ФИО учётной записи исправлено, было …, стало …».
"""
import paramiko

ADMIN_ID = 'cmxkep6mg0000inxkp9hy2ht9'
TEACHER_ID = 'cmxkep73e0003inxkscytqagx'

SQL = f"""
BEGIN;

-- 1. Update admin user strictly by ID (keep login & password untouched, clear fictional phone & IIN)
UPDATE users
SET
  full_name = 'Рамазанов Есімхан Ермекұлы',
  phone = NULL,
  iin = '',
  widget_config_json = COALESCE(widget_config_json::jsonb, '{{}}'::jsonb) || jsonb_build_object(
    'personIdentity', jsonb_build_object(
      'personGroupId', 'person:ramazanov-esimkhan',
      'isPrimaryStaffRecord', false,
      'fullNameKk', 'Рамазанов Есімхан Ермекұлы',
      'positionRu', 'заместитель директора по IT',
      'positionKk', 'директордың IT жөніндегі орынбасары',
      'accountRoleTag', 'администратор'
    )
  )
WHERE id = '{ADMIN_ID}';

-- 2. Link ramazanov.e to the same person (keep all streams, tarification, login, password untouched)
UPDATE users
SET
  widget_config_json = COALESCE(widget_config_json::jsonb, '{{}}'::jsonb) || jsonb_build_object(
    'personIdentity', jsonb_build_object(
      'personGroupId', 'person:ramazanov-esimkhan',
      'isPrimaryStaffRecord', true,
      'fullNameKk', 'Рамазанов Есімхан Ермекұлы',
      'accountRoleTag', 'преподаватель'
    )
  )
WHERE id = '{TEACHER_ID}';

-- 3. Write audit log entry
INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, old_value_json, new_value_json, created_at)
VALUES (
  'aud_fix_admin_fio_20261229',
  '{ADMIN_ID}',
  'User',
  '{ADMIN_ID}',
  'ФИО учётной записи исправлено, было «Калиев Ерлан Маратович», стало «Рамазанов Есімхан Ермекұлы»',
  '{{"fullName": "Калиев Ерлан Маратович", "iin": "850101300111", "phone": "+7 (727) 292-10-01"}}'::jsonb,
  '{{"fullName": "Рамазанов Есімхан Ермекұлы", "positionRu": "заместитель директора по IT", "positionKk": "директордың IT жөніндегі орынбасары", "iin": "", "phone": null}}'::jsonb,
  NOW()
)
ON CONFLICT (id) DO NOTHING;

COMMIT;
"""

if __name__ == '__main__':
    print("This script is READY for production apply after Esim's approval.")
    print(SQL)
