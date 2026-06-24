# Особистий фінансовий куратор

Offline-first PWA для локального обліку особистого та сімейного бюджету.

Застосунок працює без сервера, реєстрації, аналітики, реклами, банківських
інтеграцій і зовнішніх API для основної функціональності. Особисті фінансові
дані зберігаються на пристрої користувача.

## Можливості MVP

- два ізольовані budget spaces: особистий і сімейний;
- локальні члени сім’ї для сімейного простору;
- рахунки/гаманці з cash/electronic breakdown;
- операції: витрата, дохід, переказ, коригування, внесок у ціль, повернення;
- фото чеків як Blob в IndexedDB;
- регулярні платежі з календарем 28/29/30/31 числа;
- цілі заощаджень без подвійного підрахунку активів;
- базові звіти;
- ручні курси валют;
- повний backup/restore JSON-пакетом із вкладеннями;
- CSV export операцій;
- локалізація українською, англійською та російською;
- PWA manifest, app-shell cache, offline navigation fallback, update prompt.

## Запуск

```bash
npm run check
python3 -m http.server 8765
```

Після старту відкрийте `http://localhost:8765/`.

## Команди

```bash
npm run lint
npm test
npm run test:i18n
npm run check
npm run build
```

Проєкт статичний, тому `build` є перевірочним gate без окремого bundle output.

## Структура

- `index.html` - PWA shell.
- `src/css/app.css` - дизайн-токени, responsive layout, теми.
- `src/js/db.js` - IndexedDB repository layer.
- `src/js/finance.js` - чисті фінансові розрахунки.
- `src/js/recurrence.js` - календар регулярних платежів.
- `src/js/i18n.js` - runtime локалізації.
- `src/js/backup.js` - backup/restore і CSV export.
- `src/js/app.js` - application state, UI, onboarding, workflows.
- `src/i18n/locales/` - JSON словники.
- `DATA_MODEL.md` - правила даних і розрахунків.
- `IMPLEMENTATION_PLAN.md` - короткий план реалізації.
- `sw.js` - service worker.
- `manifest.webmanifest` - PWA manifest.

## Локальні дані

`localStorage` використовується тільки для дрібних UI-налаштувань: мова,
тема, активний workspace, onboarding state, приховування сум.

Основні дані живуть в IndexedDB:

- workspaces;
- family members;
- accounts;
- categories;
- transactions;
- attachments;
- savings goals and movements;
- recurring payments and payment history;
- manual exchange rates.

Браузер може очистити локальні дані, тому backup є обов’язковим робочим
сценарієм, а не додатковою опцією.

## Ліцензія

Ліцензія попереднього GoldGuard/NA-KONTROLI проєкту збережена без зміни змісту
у `LICENSE`. Framework7 зберігає власну MIT-ліцензію у
`vendor/framework7/LICENSE`.
