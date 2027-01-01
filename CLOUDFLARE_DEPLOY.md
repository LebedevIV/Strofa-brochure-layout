# Деплой «Строфы» через приватный GitHub + Cloudflare Pages + Cloudflare Access

Проект уже подготовлен к публикации на Cloudflare Pages:
- `.node-version` закрепляет **Node.js 22** (нужен для Vite 8).
- `public/_headers` добавляет `X-Robots-Tag: noindex, nofollow`, базовые заголовки безопасности и правильное кэширование (`no-store` для HTML, `strofa-standalone.html` и `/llms-full.txt`, долгое кэширование для `/assets/*`). `X-Frame-Options` специально не выставлен, чтобы не сломать прямую печать PDF через скрытый iframe и предпросмотр в AI Studio.
- Отдельные переменные окружения и серверная часть не требуются: сборка полностью статическая (`dist/`).

---

## Шаг 1. Синхронизация с приватным репозиторием GitHub
1. Убедитесь, что репозиторий на GitHub **Private**.
2. Отправьте актуальный код из AI Studio в ваш репозиторий (через кнопку **GitHub** в чате или верхней панели).

---

## Шаг 2. Создание проекта Cloudflare Pages
1. Откройте [dash.cloudflare.com](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → вкладка **Pages** → **Connect to Git**.
2. Выберите ваш приватный репозиторий на GitHub и ветку (например, `main`).
3. Укажите параметры сборки:
   - **Framework preset**: `Vite` (или `None`)
   - **Build command**: `npm run build` *(если Cloudflare выберет `bun` по `bun.lock` — подойдёт и `bun run build`)*
   - **Build output directory**: `dist`
4. Нажмите **Save and Deploy**.  
   Сборка создаст `dist/index.html`, ассеты, `dist/llms-full.txt` и `dist/strofa-standalone.html` (~9.1 МБ, с запасом ниже лимита Cloudflare Pages 25 МиБ на файл).

---

## Шаг 3. Закрытие доступа через Cloudflare Access (Zero Trust)
> **Важная ловушка:** встроенный переключатель *Settings → General → Access policy* в проекте Pages защищает **только превью-ссылки** (`<hash>.<project>.pages.dev`), но **не закрывает автоматически** основной продакшен-адрес `<project>.pages.dev`.

Чтобы гарантированно закрыть и продакшен, и превью:
1. Перейдите в **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Укажите имя (например, `Строфа`), длительность сессии (например, `24 hours` или `1 week`).
3. В разделе **Application domain** добавьте:
   - основной адрес `<ваш-проект>.pages.dev` (и/или свой поддомен, например `strofa.example.com`);
   - маску превью `*.<ваш-проект>.pages.dev` (либо отключите Preview Deployments в *Pages → Settings → Builds & deployments*).
4. Создайте **Policy**:
   - **Action**: `Allow`
   - **Include → Emails**: перечислите разрешённые email (или домен / Google-группу).
5. В **Login methods** оставьте **One-time PIN** (вход по одноразовому коду на email — работает сразу без настройки OAuth) или при желании подключите Google.
6. Сохраните приложение. Проверьте в окне инкогнито, что и `<ваш-проект>.pages.dev`, и любой превью-URL требуют вход.

---

## Шаг 4. Авторизованные домены Firebase (для облака и входа через Google)
Если планируете пользоваться разделом **«Проекты»** (Google-вход и облачное хранилище Firestore):
1. Откройте [Firebase Console](https://console.firebase.google.com) → ваш проект → **Authentication** → **Settings** → **Authorized domains**.
2. Добавьте `<ваш-проект>.pages.dev` (и свой домен, если подключён).

---

## Примечания по безопасности
- `firebase-applet-config.json` содержит только публичные клиентские идентификаторы Firebase Web SDK (это не серверные секреты), а доступ к данным защищается правилами `firestore.rules`.
- Рекомендуется дополнительно ограничить веб-ключ Firebase в **Google Cloud Console → APIs & Services → Credentials** по HTTP-referrers (например, `https://<ваш-проект>.pages.dev/*` и ваш домен).
- Перед публикацией убедитесь, что правила `firestore.rules` развёрнуты в актуальной версии (см. [`security_spec.md`](./security_spec.md)).
- Если сессия Cloudflare Access истечёт прямо во время открытой вкладки, при нажатии «HTML-копия» приложение покажет понятную ошибку — просто обновите страницу для повторного входа.

См. также: [`README.md`](./README.md) · [`AGENTS.md`](./AGENTS.md) · [`security_spec.md`](./security_spec.md).
