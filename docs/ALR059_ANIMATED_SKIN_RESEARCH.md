# ALR-059 Исследование анимационных скинов Azur Lane JP

Дата проверки: 21 декабря 2026. Ветка исследования начинается от `origin/main` (`78f4999`).

## Краткий вывод

В JP данные смешивают несколько уровней описания. `Live2D`, `Live2D+`, `Dynamic`, `TwoPose`, `Ani+` и `Ani push` являются названиями продуктов или категорий в разных таблицах и интерфейсах. Для Viewer технически важны фактический handoff и файлы.

Подтверждены два технических семейства.

1. **Cubism Live2D** использует `model3.json`, MOC3, PNG textures, physics3 и motion3. В браузере его уже загружает `PIXI.live2d.Live2DModel` с Cubism Core.
2. **Spine partner / alternate form** выбирается через `changeSkin.partner.viewer: "spine"` и отдельный partner key. Это отдельная сцена. В проверенных открытых JP/Nagami индексах partner bundle не опубликован, поэтому формат Spine и runtime version не установлены.

`Live2D+` у Napoli не означает автоматически другой рендерер. Для Napoli `699022` локальный пакет содержит обычный Cubism MOC3/model3/motion3 набор, но расширенное состояние `states.json` с 102 motion groups и 61 drag/idle rule. Это L2D+ по метаданным/контенту, а не доказательство нового формата.

## Источники и воспроизводимость

Проверены:

- JP `ship_skin_template.json` в `AzurLaneTools/AzurLaneData`, commit `4cca5c2437007b62d30a6235fcfc0c0203231378`.
- `https://data.nagami.moe/live2d/JP/l2d_mapping.json`, загруженный 2026-12-21.
- `https://data.nagami.moe/live2d/JP/index.json`.
- локальные файлы `assets/nabulesi_3` в рабочем репозитории.
- Viewer `js/main.js`, `js/l2d.js`, `js/local-bridge.js` и предыдущие ALR-044/045/057 отчёты.

Прямые запросы к файлам CDN во время этой проверки получили `403` или `404`. Поэтому наличие конкретного CDN URL не объявляется доказательством доступности. Локальные файлы считаются доступными только там, где они реально находятся в ignored `assets/` каталоге.

## Исправление идентификатора Laffey

В постановке задачи смешаны два разных skinId.

| Skin | Точный JP skinId | JP name | painting/prefab | Вывод |
|---|---:|---|---|---|
| Указанный `lafei_3` | **101172** | 雪うさぎとりんご飴 | `lafei_3` | Обычный skin row, `l2d_animations` пустой |
| レイジー・デイタイム | **131172** | レイジー・デイタイム | `lafei_12` | Отдельный skin row, `l2d_animations` пустой |

Следовательно, `101172` нельзя называть レイジー・デイタイム по актуальной JP таблице. Для реализации сначала требуется выбрать один из этих двух ID и найти его реальный клиентский пакет.

## Napoli

| Skin | skinId | painting/prefab | Nagami category | JP table |
|---|---:|---|---|---|
| ドリーミィナイト | **699021** | `nabulesi_2` | `live2d` | row присутствует, `l2d_animations` содержит 13 actions, `shop_dynamic_hx=1` |
| 純白の迷い鳥 / Lost White Bird | **699022** | `nabulesi_3` | **`live2d_plus`** | row отсутствует в выгруженной версии `ship_skin_template.json`, но подтверждён Nagami mapping и локальным `meta.json` |

Локальный `assets/nabulesi_3/meta.json` содержит `skinId: 699022`, `skinCode: nabulesi_3`. Его `model3.json` имеет Cubism `Version: 3`, MOC3, три PNG textures, physics3 и **102** motion groups. `states.json` содержит 13 high-level actions, 61 drag/idle rule и дополнительные `touch_idle*`/`touch_drag*` состояния. Это подтверждает, что Napoli L2D+ расширяет state machine и интерактивность внутри Cubism-пакета.

## Категории и технические признаки

| Маркетинговая/metadata категория | Пример | Технический признак | Формат в проверенных данных |
|---|---|---|---|
| `live2d` | Laffey `101173`, Napoli `699021` | `tags: [live2d]`, `l2d_animations` | Cubism model3/MOC3/motion3 |
| `live2d_plus` / L2D+ | Napoli `699022` | `tags: [live2d_plus]` | В локальном Napoli всё ещё Cubism, но больше motions и state rules |
| Dynamic / `shop_dynamic_hx` | Napoli `699021`, Kashino `319013`, Bismarck `405013` | `shop_dynamic_hx=1` | Это флаг dynamic shop/content, сам по себе не формат файла |
| Dual-Form / TwoPose | Allen M. Sumner `101452`, `ailunsamuna_3` | Nagami `tags: [spine]`, JP `spine_use_live2d=1` | Handoff к partner/alternate form, Spine package не доступен |
| `change` | Yorktown II `107102` → `107103` | `changeSkin.partner.viewer=spine`, `next` и transition | Две сцены/формы, partner ID отдельный |
| Ani+ / Ani push | В текущем проверенном JP mapping отдельный технический tag не найден | Нужна конкретная строка client metadata и package inventory | Не следует приравнивать к `live2d_plus` без файлов |

В `l2d_mapping.json` на дату проверки были теги `live2d`, `live2d_plus`, `change`, `spine`, `bg`, `dtbg`, `bgm`. Отдельных `dynamic`, `ani_plus`, `ani_push` или `twopose` тегов там нет. Поэтому эти названия нельзя использовать как имена формата.

## Как игра хранит анимационные данные

Для проверенного Cubism skin локальный экспорт показывает следующую схему.

- `*.moc3` содержит модель и drawable/parameter definitions.
- `*.model3.json` связывает MOC3, textures, physics, display info и motion groups.
- `motions/*.motion3.json` содержат циклические и одноразовые клипы. `idle` и `idle1..idle32` образуют длительный idle набор Napoli.
- `physics3.json` содержит физическую цепочку.
- `states.json` хранит game-level actions, drag bindings, trigger conditions, idle switching, ignore lists и guide flags. Это не стандарт Cubism-файл, а слой state machine игры/экспортера.
- JP `l2d_animations` перечисляет разрешённые high-level actions. Наличие action list не доказывает наличие CDN package.

Циклы задаются motion metadata и выбором idle group. Дополнительные интерактивные состояния Napoli выражены `touch_idle*`, `touch_drag*`, parameter ranges, timers, conditions и переходами. Браузерный Viewer может воспроизвести motion3 и часть state machine, если эти JSON и MOC3 локально доступны. Он не знает клиентскую маршрутизацию событий автоматически, пока rules не преобразованы в controller bindings.

Для Spine/change skin игра хранит handoff metadata и отдельного partner key. В проверенных наборах нет skeleton JSON/binary, atlas, textures или версии Spine runtime для partner. Нельзя заключать, что Cubism viewer сможет открыть partner сцену, только по transition animation `change_in`/`change_out`.

## Доступность ресурсов

| Объект | Metadata | Локальные файлы | CDN в точечной проверке | Статус |
|---|---|---|---|---|
| Laffey `101172` / `lafei_3` | JP row есть | модели нет в этом checkout | 403/404 | Не готов для воспроизведения |
| Laffey `131172` / `lafei_12` | JP row есть | модели нет | 403/404 | Не готов для воспроизведения |
| Napoli `699021` / `nabulesi_2` | JP + Nagami metadata | модели нет в этом checkout | 403/404 | Нужен owner-authorized export |
| Napoli `699022` / `nabulesi_3` | Nagami mapping + local meta | полный локальный Cubism package есть | CDN не считать доступным | Готов для offline Cubism probe |
| Spine partner examples | mapping/handoff | partner files отсутствуют | JSON endpoints 404/403 | Не готов для рендера |

Полная коллекция не скачивалась. Игровые ресурсы и SDK в Git не добавлялись.

## Можно ли использовать существующий Viewer

**Да, для Cubism L2D/L2D+.** Viewer уже имеет Cubism Core, PIXI Live2D loader, ticker, model teardown, motion tabs, touch controller и local bridge. Napoli `nabulesi_3` уже запускается через этот путь. Для L2D+ потребуется отдельная адаптация `states.json` и безопасное сопоставление `touch_idle`/`touch_drag` rules, без изменения базового рендера.

**Нет, для Spine partner без нового runtime.** Нужны skeleton/atlas/textures, точная версия Spine data и совместимый лицензированный Web runtime. Подмена Spine сцены на Cubism transition clips будет неверной.

Дополнительная библиотека для Cubism не нужна. Для Spine потребуется отдельный renderer/runtime и loader. Его нельзя выбрать до получения одного реального partner package.

## Рекомендация по архитектуре

Сохранить существующий Cubism renderer и добавить тонкий `AnimationSource`/`StateGraph` слой над ним.

1. `source.kind = cubism` загружает существующий model3 path.
2. `source.kind = cubism-stateful` читает локальный `states.json`, валидирует action/drag references и переводит только подтверждённые rules в controller.
3. `source.kind = spine-partner` создаётся только при наличии manifest с skeleton, atlas, textures и runtime version. До этого UI показывает unsupported handoff.
4. Metadata ingestion должен сохранять source URL, commit/date и confidence, потому что JP skin table и Nagami mapping могут расходиться, как для Napoli `699022`.

Не следует кодировать маркетинговые категории как enum формата. Сначала определяются фактические файлы и handoff metadata.

## Небольшое следующее задание

**ALR-060 candidate:** сделать offline Cubism state probe только для уже доступного `assets/nabulesi_3`.

- не менять renderer;
- прочитать `states.json` и построить read-only diagnostic report для 13 actions, 61 drag/idle rules и 102 motion groups;
- проверить, что каждое referenced motion имя существует;
- вручную подключить один подтверждённый `touch_drag` и один `touch_idle` через текущий controller;
- проверить loop, teardown и отсутствие внешних запросов;
- не добавлять новые игровые ресурсы.

После этого отдельным bounded task можно исследовать `lafei_12` или `lafei_3`, если владелец предоставит author­ized package.

## Ограничения и проверяемое продолжение

Если файлы Laffey или partner Spine недоступны, владелец может экспортировать только один skin package из установленного JP клиента в отдельный локальный путь. Для продолжения достаточно manifest с размерами/SHA-256 и следующими типами файлов: `model3.json`, `moc3`, textures, motion3, physics3, либо Spine skeleton/atlas/textures. Затем повторить точечный offline inventory. Не публиковать сами игровые файлы и не коммитить их.
