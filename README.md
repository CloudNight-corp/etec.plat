# АИС «ETEC Platonus»

Автоматизированная информационная система управления учебным процессом технического и профессионального образования (ТиПО) для **Евразийского технико-экономического колледжа (ЕТЭК)**, г. Алматы, Республика Казахстан.

## Технологический стек
- **Frontend & BFF:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Radix / Shadcn/UI
- **PWA:** Web Manifest, Service Worker (`public/sw.js`), Web Push (`web-push`), быстрый вход по 4-значному PIN и WebAuthn (Face ID / Touch ID)
- **Локализация:** Казахский (`kk`), Русский (`ru`), Английский (`en`)
- **База данных:** PostgreSQL 16 + Prisma ORM (`prisma/schema.prisma`)
- **Кэш и очереди:** Redis 7 (с автоматическим in-memory fallback для локальной разработки)
- **Файловое хранилище:** MinIO S3-compatible (лимит до 25 МБ; с локальным файловым драйвером для dev)
- **Отчетность:** PDFKit (с внедренным шрифтом Noto Sans для кириллицы/казахского алфавита), ExcelJS (`.xlsx`), QRCode (`/verify/[code]`)
- **Деплой:** Docker Compose (`postgres`, `redis`, `minio`, `app`, `worker`, `nginx`) + скрипт резервного копирования `pg_dump`

## Локальный запуск (без Docker)
1. Установка зависимостей и генерация Prisma Client:
   ```bash
   npm install
   npx prisma generate
   ```
2. Инициализация локальной встроенной PostgreSQL БД (PGlite) и загрузка тестовых данных:
   ```bash
   npx tsx scripts/setup-local-db.ts
   ```
3. Запуск локального сервера (PostgreSQL PGlite + Next.js 15):
   ```bash
   npm run dev:local
   ```
4. Запуск тестов:
   ```bash
   npm test
   npm run typecheck
   ```

## Демо-аккаунты (пароль: `Etec2026!`)
| Роль | Логин | ИИН |
|---|---|---|
| `ADMIN` | `admin` | `850101300111` |
| `REGISTRAR` | `registrar` | `880314400222` |
| `DEPT_HEAD` | `depthead` | `820720400333` |
| `TEACHER` | `teacher1` | `900511400444` |
| `CURATOR` | `curator` | `920815400666` |
| `STUDENT` | `student1` | `060515550101` |
| `PARENT` | `parent1` | `790312300777` |

## Развертывание на VPS (Ubuntu 24.04 LTS, IP `93.115.14.92`)
```bash
docker compose up -d --build
docker exec etec_app npx prisma db push
docker exec etec_app npx tsx prisma/seed.ts
```
Настройка ежедневного cron-бэкапа БД:
```cron
0 2 * * * /opt/etec-platonus/scripts/backup-pg.sh >> /var/log/etec-backup.log 2>&1
```
