# OpenCode Panel для VS Code

[![ci](https://github.com/impala-tape/vscode-opencode-panel/actions/workflows/ci.yml/badge.svg)](https://github.com/impala-tape/vscode-opencode-panel/actions/workflows/ci.yml)

Официальное приложение [OpenCode](https://opencode.ai) — тот самый веб-UI, на
котором построено десктоп-приложение OpenCode — встроенное в панель VS Code и
открытое сразу в папке вашего проекта.

[English README](README.md)

![OpenCode web UI inside VS Code](docs/screenshot.jpg)

## Зачем

Большинство редакторных интеграций для агентов пересобирают UI агента с нуля:
свой чат, свой список сессий, свои диалоги разрешений, свой клиент протокола.
Это второй продукт, который нужно поддерживать, и он вечно отстаёт от
настоящего приложения.

Это расширение делает наоборот: **оно встраивает сам OpenCode**. Веб-приложение,
которое отдаёт `opencode serve` (то самое, которое оборачивает десктоп-приложение
OpenCode), рендерится внутри webview VS Code. Здесь нет своего чата, своей
реализации протокола и никаких патчей OpenCode — поэтому когда OpenCode
обновляется, панель обновляется вместе с ним, в тот же день.

## Возможности

- **Сразу в нужной папке.** Панель находит (или создаёт) сессию для папки
  workspace и даёт веб-UI прямую ссылку на неё. Вы оказываетесь в своём проекте,
  а не в выборе сервера.
- **Всё, что уже знает OpenCode.** Сессии, история, провайдеры, модели, агенты,
  скиллы, разрешения, плагины и **MCP-серверы** берутся из вашей существующей
  конфигурации OpenCode (`~/.config/opencode`, проектный `opencode.jsonc`).
  Расширение ничего не дублирует и не объявляет заново.
- **Общее состояние с десктоп-приложением и TUI.** По умолчанию панель
  подключается к тому же фоновому сервису (`opencode service`), который используют
  десктоп-приложение и TUI `opencode`. Начали сессию в VS Code — она появилась в
  десктоп-приложении, и наоборот, вживую.
- **Два размещения.** Вкладка редактора (полноценное окно рядом с кодом, можно
  утащить на второй монитор) или view в боковой панели. Этот view, как любой
  view VS Code, можно перетащить во вторичную боковую панель.
- **Ноль своего UI.** Один iframe под жёстким CSP. В собственном документе
  webview скриптов нет вообще; код выполняет только first-party приложение
  OpenCode внутри iframe — своё, под своим CSP.

## Требования

- VS Code 1.96 или новее.
- Установленный и настроенный OpenCode v2 (`opencode auth login`, провайдеры,
  MCP…). Расширение только *запускает* уже имеющийся у вас CLI и никогда не
  bundled и не модифицирует OpenCode.

## Установка

Возьмите `.vsix` из [последнего релиза](https://github.com/impala-tape/vscode-opencode-panel/releases)
и установите:

```sh
code --install-extension opencode-panel-0.1.0.vsix
```

или соберите сами:

```sh
git clone https://github.com/impala-tape/vscode-opencode-panel
cd vscode-opencode-panel
npm ci
npm run package          # получаем opencode-panel-<version>.vsix
code --install-extension opencode-panel-*.vsix
```

## Использование

| Команда | Что делает |
| --- | --- |
| `OpenCode: Open Panel` | Открывает веб-UI во вкладке редактора в папке workspace (также кнопка в заголовке редактора и пункт в статус-баре) |
| `OpenCode: Open in Side Bar` | Тот же UI в view боковой панели OpenCode |
| `OpenCode: Open Project Home` | Домашний экран веб-UI (все проекты / поиск сессий) вместо сессии workspace |
| `OpenCode: Refresh Panel` | Заново определяет сервер/сессию и перезагружает webview |
| `OpenCode: Restart Server` | Перезапускает выделенный сервер, либо `opencode service restart` в режиме сервиса |

Горячих клавиш по умолчанию нет — повесьте на `opencodePanel.open` что удобно.

## Настройки

| Настройка | По умолчанию | Смысл |
| --- | --- | --- |
| `opencodePanel.executable` | `opencode` | Имя CLI в PATH или абсолютный путь |
| `opencodePanel.serverMode` | `auto` | `auto`: общий фоновый сервис, если он уже запущен, иначе личный `opencode serve` для этого окна. `service`: всегда общий сервис (при необходимости запускается через `opencode service start`). `dedicated`: всегда личный сервер с корнем в папке workspace, останавливается вместе с VS Code |
| `opencodePanel.defaultLocation` | `editor` | Где открываться при старте: вкладка `editor` или `sidebar` |
| `opencodePanel.editorViewColumn` | `beside` | Колонка вкладки: `beside` или `active` |
| `opencodePanel.openLastSession` | `true` | Открывать последнюю сессию папки workspace; при `false` — домашний экран веб-UI |
| `opencodePanel.dedicatedPort` | `0` | Порт выделенного сервера (`0` — случайный свободный) |
| `opencodePanel.openOnStartup` | `false` | Открывать панель автоматически при открытии папки |

## Как это работает

OpenCode v2 — это сервер плюс клиенты: TUI, десктоп-приложение и веб-приложение
говорят по одному HTTP API, который отдают `opencode serve` / фоновый сервис.
Расширение использует только публичные швы этой архитектуры:

1. **Найти сервер.** `opencode service status` сообщает URL общего сервиса;
   пароль берётся из `<config dir>/service.json`, а запасной вариант — разовая
   ссылка `opencode pair`. В режимах `dedicated` / авто-фолбэк расширение
   запускает `opencode serve --port …` с `cwd` = папка workspace и читает строки
   `server listening on …` / `server password …` из stdout.
2. **Выбрать сессию.** `GET /api/session` (тот же запрос, что делает веб-UI)
   фильтруется по папке workspace; побеждает самая свежая. Если сессии нет —
   `POST /api/session {"location":{"directory": …}}` создаёт её: ровно тот
   payload, который отправляет веб-UI, когда вы выбираете проект и жмёте отправить.
3. **Дать прямую ссылку.** iframe в webview загружает
   `http://127.0.0.1:<port>/server/<serverKey>/session/<id>?auth_token=…`,
   где `serverKey` — base64url от origin сервера (собственная схема роутинга
   веб-UI), а `auth_token` — base64-креденшел `opencode:<password>`, который
   веб-UI съедает при первой загрузке и сразу убирает из URL.
4. **Отрендерить.** Документ webview — один `<iframe>` под CSP
   `default-src 'none'`, разрешающим в `frame-src` только этот origin.
   Приложение OpenCode внутри нетронуто, first-party, same-origin для себя:
   его SSE-поток событий, буфер обмена, темы и всё остальное работают как задумано.

В remote/SSH-окнах URL сервера проходит через `vscode.env.asExternalUri`,
поэтому VS Code туннелирует порт на клиент и iframe продолжает работать.

Поскольку сессии, конфигурация и MCP-серверы живут на стороне сервера,
«дружить с вашим MCP» — не фича этого расширения, а просто OpenCode, делающий
свою обычную работу.

## MCP-серверы

MCP — не забота расширения: серверы объявляются в конфигурации OpenCode и
подключаются самим сервером OpenCode, по директории, в момент появления в ней
активной сессии — одинаково для TUI, десктоп-приложения и этой панели.

Два нюанса v2, которые стоит знать:

- Серверы живут в `mcp.servers.<name>` в `opencode.json(c)`. Старый
  верхнеуровневый формат `mcp.<name>` помечен deprecated и молча игнорируется:

  ```json
  {
    "mcp": {
      "servers": {
        "my_server": { "type": "local", "command": ["my-mcp"], "enabled": true }
      }
    }
  }
  ```

- Подключение ленивое: сервер становится `connected`, только когда какая-нибудь
  сессия использует эту директорию. Панель всегда открывает (или создаёт)
  сессию для папки workspace, поэтому ваши MCP-инструменты живы в панели с
  первого сообщения. Проверить: `opencode mcp list` внутри папки проекта.

В интеграционный тест положен крошечный stdio MCP-сервер
(`test/fixtures/mcp_echo_server.py`), и тест утверждает, что он доходит до
статуса `connected` через ту же цепочку, которую использует панель.

## Безопасность

- Панель говорит только с `127.0.0.1`; пароль сервера не покидает машину и
  используется лишь для `auth_token` iframe и Basic-авторизации API.
- В документе webview не выполняется никаких скриптов; встроенное приложение
  работает под своим собственным first-party CSP.
- В dedicated-режиме расширение порождает не более одного дочернего процесса
  (`opencode serve`) и убивает его при закрытии окна. Service-режим не трогает
  ничего: переиспользуется уже запущенный вами демон.

## Разработка

```sh
npm ci
npm run check-types     # tsc --noEmit
npm test                # юнит-тесты + end-to-end тест против настоящего opencode serve
npm run watch           # esbuild watch
# F5 в VS Code, либо:
code --extensionDevelopmentPath=$PWD /path/to/some/project
```

Раскладка тестов:

- `test/urls.test.ts`, `test/parsers.test.ts`, `test/html.test.ts` — чистая
  логика: ключи сервера, auth-токены, разбор вывода CLI, выбор сессии, HTML/CSP webview.
- `test/server-manager.test.ts` — машина состояний поиска/запуска сервера против
  фейкового раннера процессов (сервис запущен/остановлен, fallback через pair,
  таймауты, ранний выход, рестарт, dispose).
- `test/integration.test.ts` — поднимает настоящий `opencode serve` во временной
  папке и проверяет всю цепочку: разбор stdout → авторизация API → создание
  сессии → deep-link URL отдаёт авторизованное веб-приложение. Сам пропускается,
  если в PATH нет бинарника `opencode`.

## Ограничения

- В multi-root workspace используется первая папка.
- View боковой панели — обычный view VS Code: его можно перетащить во вторичную
  боковую панель, но напрямую контрибьютить туда расширения не могут.
- Если OpenCode когда-нибудь сломает совместимость маршрутов веб-UI или
  параметра авторизации, единственное место для правки — deep-link в `src/urls.ts`.

## Лицензия

MIT
