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
5. В настройках проекта (**Project Settings → General → Your apps**) зарегистрируйте Web-приложение и скопируйте публичные параметры `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.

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

По умолчанию правила работают в защищённом режиме (**fail-closed**): пока документ `/appConfig/access` не создан, создавать **новые** облачные проекты могут только администраторы из `/admins/{uid}` и email из `/allowedCreators/{email}`.

1. Войдите в приложение через Google (вкладка **«Проекты»**).
2. Скопируйте свой **UID** из карточки «Нет прав на сохранение новых проектов…» (или из Firebase Console → **Authentication → Users**).
3. В Firebase Console → **Firestore Database → Start collection**:
   - Коллекция: **`admins`**
   - Document ID: **ваш UID**
   - Поле: `active` (boolean) = `true`
4. *(Необязательно)* Создайте документ политики доступа:
   - Коллекция: **`appConfig`**
   - Document ID: **`access`**
   - Поле: `creationMode` (string) = `"allowlist"` *(только вы и белый список)* или `"open"` *(любой пользователь с подтверждённым Google)*
   - Поле: `updatedBy` (string) = ваш UID
   - Поле: `updatedAt` (timestamp) = текущее время

После этого обновите страницу приложения — во вкладке **«Проекты»** появится панель **«Управление доступом к базе»**, где можно переключать режим (`allowlist` / `open`) и добавлять/приостанавливать/удалять email-адреса.

> **Важно про соавторов и публичные снимки**:
> - Белый список ограничивает только **создание новых проектов** в вашей базе (`/projects` `create`).
> - Уже существующие владельцы сохраняют доступ к своим проектам, могут приглашать любых соавторов (в том числе гостей) и публиковать read-only снимки `#view`.

---

## 4. Подключите конфигурацию к сборке

«Строфа» ищет настройки Firebase в следующем порядке приоритета:

1. **Переменные окружения `VITE_FIREBASE_*`** (рекомендуется для форков, GitHub Actions, Cloudflare Pages, Vercel и локального `.env`):
   - Скопируйте `.env.example` в `.env` и заполните поля `VITE_FIREBASE_*`.
   - `VITE_FIREBASE_MEASUREMENT_ID` (формата `G-XXXXXXXXXX`) — **необязательное** поле только для Google Analytics: если аналитика не включена, оставьте его пустым («Строфа» Analytics не использует).
   - Если используете именованную базу Firestore (не `(default)`), укажите `VITE_FIREBASE_FIRESTORE_DATABASE_ID`.
2. **Файл `firebase-applet-config.json`** в корне проекта (удобно для AI Studio и локальных сборок):
   - Скопируйте `firebase-applet-config.example.json` в `firebase-applet-config.json` и подставьте значения своего проекта.
3. **Локальный режим**: если удалить `firebase-applet-config.json` и оставить `VITE_FIREBASE_*` пустыми, сборка всё равно пройдёт успешно и запустит студию полностью локально без облака.

> **Важное предупреждение про `docs/index.html` и `public/strofa-standalone.html`**:
> Команда `npm run build` вшивает клиентскую конфигурацию Firebase (текущий `VITE_FIREBASE_*` или `firebase-applet-config.json`) прямо в собранный однофайловый HTML-бандл (`docs/index.html` и `public/strofa-standalone.html`).
> Перед публикацией форка **обязательно пересоберите** проект (`npm run build`) со своими настройками, чтобы ваш форк не обращался к базе исходного автора.
