# Подключение своей базы Firebase (для форков и self-hosting)

**«Строфа»** полностью работает и без облака: если конфигурация Firebase не задана, студия автоматически запускается в **локальном режиме** (хранение в `IndexedDB`, офлайн-снимки, экспорт HTML/PDF/DOCX).

Если вы сделали форк проекта и хотите подключить **собственную базу Firebase** (отдельную от базы разработчика), выполните шаги ниже.

---

## 1. Создайте проект Firebase

1. Откройте [Firebase Console](https://console.firebase.google.com/) и создайте новый проект.
2. Перейдите в **Build → Firestore Database → Create database** (подойдёт бесплатный тариф **Spark**).
3. Перейдите в **Build → Authentication → Sign-in method**:
   - включите провайдер **Google**;
   - *(необязательно)* включите **Anonymous**, если хотите разрешить гостевой вход по приглашению без Google-аккаунта.
4. В разделе **Authentication → Settings → Authorized domains** добавьте домен, на котором будет размещена ваша копия (например, `<user>.github.io` или ваш домен Cloudflare Pages / Vercel).
5. В настройках проекта:
   - нажмите на шестерёнку (⚙️) рядом с **Project Overview** в левом верхнем углу и выберите **Project settings**;
   - прокрутите вниз до раздела **Your apps** (если веб-приложение ещё не зарегистрировано, нажмите иконку веба `</>` **Add app**, введите любое название и нажмите **Register app**);
   - в блоке **SDK setup and configuration** переключитесь на **Config** — появится объект `firebaseConfig` со всеми ключами.

### Сопоставление полей `VITE_FIREBASE_*` и `firebaseConfig`

| Переменная окружения | Ключ в `firebaseConfig` | Где взять и примечание |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` | Публичный ключ веб-приложения (`AIzaSy...`). |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` | Домен авторизации **без `https://`**, обычно `<projectId>.firebaseapp.com`. |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` | Идентификатор проекта Firebase. |
| `VITE_FIREBASE_STORAGE_BUCKET` | `storageBucket` | Обычно `<projectId>.firebasestorage.app` (или `.appspot.com` у старых проектов). |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` | Числовой идентификатор отправителя. |
| `VITE_FIREBASE_APP_ID` | `appId` | Идентификатор веб-приложения (`1:12345...:web:...`). |
| `VITE_FIREBASE_MEASUREMENT_ID` | `measurementId` | **Необязательно** (`G-...`, только для Google Analytics). «Строфа» Analytics не использует: можно оставить пустым или указать `-` / `none` (заглушки игнорируются). |
| `VITE_FIREBASE_FIRESTORE_DATABASE_ID` | `firestoreDatabaseId` *(только в `firebase-applet-config.json`)* | В стандартном `firebaseConfig` этого поля нет. Если база стандартная, укажите `(default)`. Если используется **именованная база** (например, `ai-studio-<uuid>`), впишите её **точное полное имя** — иначе приложение подключится к пустой `(default)` и не увидит старые проекты. |

> **Подсказка для Google AI Studio**:
> - Если в проекте уже есть рабочий `firebase-applet-config.json`, можно либо скопировать значения оттуда в окно секретов, либо просто закрыть окно (`×`) — код сам подхватит файл.
> - Если интерфейс требует, чтобы поле `VITE_FIREBASE_MEASUREMENT_ID` не было пустым для активации кнопки **Apply**, впишите туда `-` (дефис) или `none` — студия автоматически проигнорирует заглушку.

> **Ограничение HTTP referrer в Google Cloud Console**: если вы ограничиваете Web API key по доменам, обязательно добавьте **оба** шаблона:
> - `https://<ваш-домен>/*` (например, `https://<user>.github.io/*`)
> - `https://<projectId>.firebaseapp.com/*` (иначе вход через Google на GitHub Pages вернёт `"The requested action is invalid"`).

---

## 2. Опубликуйте правила безопасности (`firestore.rules`)

В репозитории уже лежат готовые правила с белым списком создателей проектов (`allowlist`). Разверните их через Firebase CLI в корне вашего форка:

```bash
npm install -g firebase-tools
firebase login
firebase use <ваш-projectId>
firebase deploy --only firestore:rules
```

*(Либо вставьте содержимое файла `firestore.rules` вручную в Firebase Console → Firestore → Rules → Publish.)*

---

## 3. Назначьте администратора и политику доступа

По умолчанию правила работают в защищённом режиме (**fail-closed**): пока не создан документ администратора в `/admins/{uid}`, создавать **новые** облачные проекты не сможет никто — включая владельца базы (кроме адресов из `/allowedCreators/{email}` и режима `open` в `/appConfig/access`).

1. Узнайте свой **UID** в **Firebase Console → Authentication → Users** (или войдите в «Строфу» через Google и скопируйте UID из карточки ограничения прав; у существующего проекта он также виден в поле `ownerId`).
2. Откройте **Firebase Console → Firestore Database** (убедитесь, что сверху/слева выбрана именно нужная база, например `(default)` или ваша именованная `ai-studio-<uuid>`).
3. Нажмите **+ Start collection** рядом с существующими коллекциями:
   - **Collection ID**: `admins` → **Next**
   - **Document ID**: `<ваш-UID>`
   - Поле: **Field** = `active`, **Type** = `boolean`, **Value** = `true` → **Save**
4. *(Необязательно)* Создайте документ политики доступа:
   - **Collection ID**: `appConfig`, **Document ID**: `access`
   - Поле: `creationMode` (`string`) = `"allowlist"` *(только администраторы и белый список)* или `"open"` *(любой подтверждённый аккаунт Google)*
   - Поле: `updatedBy` (`string`) = `<ваш-UID>`
   - Поле: `updatedAt` (`timestamp`) = текущее время
5. Обновите страницу приложения: в меню аккаунта (кнопка с вашим именем в правом верхнем углу) появится пометка **«Администратор»** и пункт **«Управление доступом»**, который открывает и подсвечивает панель **«Управление доступом к базе»** во вкладке **«Проекты»**.

> **Почему владельцев старых проектов нельзя автоматически занести в `allowedCreators`**:
> - Ради приватности email пользователей **не хранится** в документах `/projects`, а серверного Admin SDK у проекта нет.
> - Все существующие владельцы автоматически сохраняют **полный доступ** к своим уже созданным проектам, приглашениям соавторов (включая гостей) и публикации read-only снимков `#view`.
> - Чтобы разрешить кому-то из них создавать **новые** облачные проекты, просто добавьте его email вручную в панели администратора.

---

## 4. Подключите конфигурацию к сборке

«Строфа» ищет настройки Firebase в следующем порядке приоритета:

1. **Переменные окружения `VITE_FIREBASE_*`** (рекомендуется для форков, GitHub Actions, Cloudflare Pages, Vercel и локального `.env`):
   - Скопируйте `.env.example` в `.env` и заполните поля из таблицы выше.
   - `VITE_FIREBASE_MEASUREMENT_ID` (формата `G-XXXXXXXXXX`) — **необязательное** поле только для Google Analytics: если аналитика не включена, оставьте пустым или укажите `-` / `none`.
   - Если используете именованную базу Firestore (не `(default)`), обязательно укажите её точное полное имя в `VITE_FIREBASE_FIRESTORE_DATABASE_ID` (узнать его можно в левой панели Firestore Database, в меню `⋮` рядом с именем базы, в URL консоли или в поле `firestoreDatabaseId` файла `firebase-applet-config.json`).
2. **Файл `firebase-applet-config.json`** в корне проекта (удобно для AI Studio и локальных сборок):
   - Скопируйте `firebase-applet-config.example.json` в `firebase-applet-config.json` и подставьте значения своего проекта.
3. **Локальный режим**: если удалить `firebase-applet-config.json` и оставить `VITE_FIREBASE_*` пустыми, сборка всё равно пройдёт успешно и запустит студию полностью локально без облака.

> **Важное предупреждение про `docs/index.html` и `public/strofa-standalone.html`**:
> Команда `npm run build` вшивает клиентскую конфигурацию Firebase (текущий `VITE_FIREBASE_*` или `firebase-applet-config.json`) прямо в собранный однофайловый HTML-бандл (`docs/index.html` и `public/strofa-standalone.html`).
> Перед публикацией форка **обязательно пересоберите** проект (`npm run build`) со своими настройками, чтобы ваш форк не обращался к базе исходного автора.
> Никогда не публикуйте в открытых репозиториях или справке свой личный UID, идентификатор именованной базы и приватные учётные данные — используйте только шаблоны и секреты окружения.

---

## 5. Защита серверных маршрутов Gemini (`/api/ai/*`)

Если вы запускаете серверную версию (`server.ts` с `GEMINI_API_KEY`) и одновременно настроили Firebase:

- Сервер автоматически требует **подтверждённый Google-вход** (проверка подписи Firebase ID Token, анонимные гости отклоняются) и сверяет белый список (`admins` / `appConfig/access` / `allowedCreators`).
- Действует **дневной лимит запросов на пользователя** (сброс в `00:00 UTC`), настраиваемый серверными переменными окружения (без префикса `VITE_`):
  - `AI_DAILY_USER_LIMIT=30` — для пользователей из белого списка (или всех в режиме `open`);
  - `AI_ADMIN_DAILY_LIMIT=120` — для администраторов.
- Напоминание про тарифы: личная подписка **Google AI Plus** / **Pro** не делится с `GEMINI_API_KEY` напрямую (Google AI Pro даёт ежемесячные кредиты `$10` для Google Cloud / Gemini API через Google Developer Program). Обязательно задайте жёсткий лимит расходов (**spend cap**) в Google Cloud Billing.
- На статическом хостинге GitHub Pages и в локальном HTML (`file://`) серверный прокси Gemini не работает — там доступны локальный разделитель страниц и локальные голосовые команды.
