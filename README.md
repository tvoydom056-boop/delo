# Личное дело — цели, день и история

Простое локальное приложение для личного тайм-менеджмента, трекинга целей и истории результатов с прямой работой через любую ИИ из чата.

## Запуск

```powershell
cd sites/personal-rpg
node serve.mjs
```

Открой `http://127.0.0.1:4173/`. Данные хранятся локально в `data/tracker.json` (папка `data/` в `.gitignore`, перед каждой записью обновляется `data/tracker.backup.json`).

## Как устроен интерфейс

- **Сегодня (`#today`)** — план задач на день, быстрый фокус-таймер, карточки активных целей со счётчиком дней работы (`N-й день`) и сегодняшние записи/итоги.
- **Цели (`#goals`)** — активные, отложенные и завершённые цели, шаги по каждой цели и полная хронология результатов.
- **История (`#history`)** — сетка активности за 12 недель, поиск и фильтры по типам (`Результат`, `Итог дня`, `Заметка / ИИ`, `Решение`), экспорт и импорт JSON.

## Прямая работа через ИИ (`cli.mjs`)

Любой локальный агент (Antigravity, Codex и др.) читает и обновляет ту же базу `data/tracker.json`, а открытый в браузере сайт подхватывает изменения автоматически через `/api/events`.

```powershell
# Посмотреть активные цели, дни работы и задачи на сегодня
node sites/personal-rpg/cli.mjs status

# Добавить цель или задачу
node sites/personal-rpg/cli.mjs goal add --title "Освоить React и TypeScript" --target "Уверенно писать компоненты к новому проекту"
node sites/personal-rpg/cli.mjs task add --title "Добавить поиск в ProductsPractice" --goal "React" --day today --minutes 25
node sites/personal-rpg/cli.mjs task done "поиск"

# Записать итог дня / результат / заметку / решение
node sites/personal-rpg/cli.mjs log --kind summary --title "Итог дня" --body "Разобрал map и return..." --decision "Писать без подсказок" --next "Сделать filter"

# Длинный текст через UTF-8 JSON в stdin (без проблем с кавычками в PowerShell)
node sites/personal-rpg/cli.mjs log --stdin-json
```

## Проверки

```powershell
npm.cmd test
```

Предыдущая расширенная RPG-версия сохранена в `sites/personal-rpg-artifacts/pre-simplify-backup-2026-12-04.zip`.
