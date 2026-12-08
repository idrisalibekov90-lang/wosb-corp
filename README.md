# WOSB CORP

Мобильное приложение-приёмник отчётов, логов и diff-изменений от десктопного
ИИ-агента **WOSB Code** через облачный сервер [ai.wosb-chat.us.ci](https://ai.wosb-chat.us.ci).

Приложение не запускает модель на телефоне: WOSB Code на ПК выполняет задачи и
отправляет готовые отчёты в ленту WOSB CORP, а телефон просто принимает и красиво
показывает их.

## Возможности
- подключение по URL сервера и персональному API-ключу `wosb-api//...`
  (ключ создаётся в профиле на ai.wosb-chat.us.ci);
- лента отчётов: статус (Готово / Ошибка / В работе), заголовок задачи, модель,
  рабочая папка, время и понятный мини-отчёт;
- раскрывающиеся шаги с подсветкой diff (`+` зелёным, `-` красным);
- автообновление раз в 5 секунд (можно выключить), ручное обновление,
  очистка ленты;
- полностью локальные стили и скрипты (без CDN), тёмная тема WOSB.

## Технологии
Чистый HTML5 + CSS3 + Vanilla JavaScript в `www/`, упакованные в нативное
Android-приложение через **Capacitor 6** (`@capacitor/core`, `@capacitor/android`).
Без React/Vue/React Native.

```
www/index.html      интерфейс
www/style.css       тёмная тема WOSB
www/app.js          логика: настройки, опрос ленты, рендер отчётов
android/            сгенерированный Capacitor Android-проект (Gradle Wrapper)
capacitor.config.json
.github/workflows/build_apk.yml
```

## Установка APK
1. Скачайте `wosb-corp.apk` из Artifacts последней сборки Actions или из
   Release `android-latest`.
2. Разрешите установку из неизвестных источников и установите файл.
3. Откройте приложение, введите сервер `https://ai.wosb-chat.us.ci` и свой
   API-ключ `wosb-api//...`, нажмите «Сохранить и проверить связь».

## Сборка
APK собирается автоматически в GitHub Actions
(`.github/workflows/build_apk.yml`): Java 17 + Node 20 + Android SDK,
`npx cap sync android`, затем `./gradlew assembleDebug`.

Локально (нужны Node.js, JDK 17 и Android SDK):
```bash
npm install
npx cap sync android
cd android
./gradlew assembleDebug
```
Готовый файл: `android/app/build/outputs/apk/debug/app-debug.apk`.

## Связка с WOSB Code
В WOSB Code на ПК укажите тот же API-ключ и включите
«Транслировать отчёты в WOSB CORP» в настройках. После завершения каждой задачи
отчёт появится в ленте телефона.

## Лицензия
MIT.
