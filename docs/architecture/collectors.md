# Сборщики данных: GitHub Actions → Neon → D1

## Схема

1. **Сбор.** Python-сборщик в GitHub Actions (`scripts/collect_*.py`, `.github/workflows/*.yml`) забирает публичный источник и проверяет данные.
2. **Neon** (проект `regional-watch-data`, ID `weathered-resonance-71661530`, база `regional_watch`). Источник истины для снимков. Таблица `regional_collector_snapshots` хранит атомарную пару `data` + `status` (JSONB), их SHA-256 и `checked_at`.
3. **D1 `regional-osint`.** Приватная копия для чтения, таблица `regional_collector_cache`. Её читают Monitor (binding `DB`) и Editor (`CORE_DB`). `scripts/neon_to_d1.py` делает upsert «только новее» и затем проверку чтением (данные, статус, хэш). Расхождение — отказ, ничего не перезаписывается.
4. Публичные страницы и Workers в Neon не ходят. Ключи Neon есть только у сборщиков на сервере.

## Перенос на прямую запись в D1

Владелец выбрал вариант A 18.12: сохранить частоту, использовать существующую
`regional_collector_cache` и отдельный D1-токен. Не включать платные услуги,
не трогать Pages-токен и не выполнять DDL. AirLabs и UCDP вне переноса.

- `config/collector-direct-d1.json`: один список для публикации и сверки. Пустой
  список оставляет запись через Neon. Добавлять по одному: ADS-B → аналитики →
  CENTCOM; дальше прочие. GDELT только после сверки `latest_batch`.
- До каждого включения проверить в D1 и Neon время, SHA обоих JSON и источник.
  Если Neon опережает D1, сохранить и сверить новейшую пару до переключения.
  Снять приватный экспорт; не класть снимки в Git или обычный публичный артефакт.
  Дождаться окончания уже начатых старых Actions, включая сверку; убедиться, что
  новые задачи взяли SHA с актуальным списком. Не перезапускать старый job:
  GitHub использует его исходный SHA даже после слияния. GDELT не сбрасывает курсор в Git.
- Прямой писатель обновляет пару атомарно, не перезаписывает более новую строку,
  не принимает разные хэши на одном времени и не откатывает курсор GDELT.
  Результат опроса CENTCOM и MARAD в direct-режиме обновляет дату проверки
  даже при неизменившемся тексте. Падение записи видно в Actions; Git не
  используется как выход из ошибки.
- Сверить несколько запусков и затем полный день: Actions, D1, публичные
  `/api/data`, `/api/analysts`, `/api/overview` и пульт. Проверять 15-минутный
  опрос по факту запуска, не ожидать новых данных при неизменившемся источнике.
- После десяти переключений убрать запуск старой сверки из Monitor и расписания
  workflow. Сам Neon и секрет не удалять до приёмки. Откат: восстановить
  конкретную проверенную пару/версию писателя; Neon только если доступен и
  не отстал. Весь CORE не откатывать, Git JSON не публиковать.

## Источники

- Восемь источников с JSON (`analysts`, `centcom`, `copernicus`, `gdelt`, `marad`, `satellite`, `unosat`, `news_translation`) — `graduated` (`config/collector-rollout.json`). Читаются из D1 с проверкой хэша. При пропаже или порче кэша срабатывает fallback на снимок в `data/`.
- `ucdp` (`ucdp.yml`, раз в сутки; запускает Monitor) — только JSON в `data/`, без Neon/D1 и без source gate: фон для страницы «Данные», не для индекса. Токен в заголовке `x-ucdp-access-token`, бюджет 40 запросов за запуск.
- `airlabs` (`airlabs.yml`, ежечасно; запускает Monitor) — только JSON в `data/`. Ключ идёт в адресе (`api_key`), поэтому адреса не печатаются. Счётчики запросов за сутки и месяц живут в `data/airlabs-status.json` и коммитятся после каждого запуска, даже частичного.
- `adsb` и `adsb_mil` (с 19.11) идут только через Actions → Neon → D1, JSON в git нет. Их нет в `GITHUB_JSON_SOURCES` (`scripts/neon_mirror.py`), но они есть в `MIRROR_SOURCES` Monitor и в CHECK `source_key` обеих схем. Тест `collector-cache` держит это в синхроне.
- Посетители сайта (`site-visitors.yml`): Cloudflare Web Analytics → `usage_daily`. Neon здесь не участвует.
- Отчёт использования (`usage-report.yml`, запускает Monitor): каждый час в :23 — расход текущих суток (`mode=today`, письмо только при D1 ≥80%), в 00:41 UTC — полные вчерашние сутки (тревога с 60% по D1). Пишет в `usage_daily`; /ops показывает «Квоты Cloudflare».
- Расписание GitHub (`schedule:`) для этих workflow ненадёжно; их по своему cron запускает Monitor (`backend/monitor/src/schedule/dispatch.js`, `WORKFLOW_CADENCE`), YAML-cron — запасной.

## Расписание

Сборщики запускает Monitor через `workflow_dispatch` (SYS-01), потому что cron GitHub ненадёжен. Расписание и смещения — `backend/monitor/src/schedule/`. Включение и отключение отдельного источника — `config/source-controls.json` и `source-control.yml`, без релиза.

## Правила Neon (upsert)

- Новая запись принимается.
- Более новый `checked_at` заменяет пару целиком; более старый отклоняется.
- Тот же `checked_at` и тот же хэш — без изменений.
- Тот же `checked_at`, но другой хэш — конфликт, ничего не перезаписывается.
- Документ — до 1 МиБ. Время в будущем больше чем на 20 мин — отказ.

## Добавить источник

1. Сборщик и тесты в `scripts/`, workflow с `workflow_dispatch`.
2. Схемы `storage/neon/` и `storage/cloudflare/` (CHECK `source_key`). D1 CORE — без `RENAME`.
3. `MIRROR_SOURCES` Monitor, расписание в `backend/monitor/src/schedule/`, тест `collector-cache`.
4. Без JSON в git — вне `GITHUB_JSON_SOURCES`.

## Проверка вручную

`python -m unittest discover -s scripts -p 'test_*.py'`; `scripts/audit_collector_cache.py` сверяет Neon и D1 по каждому источнику.
