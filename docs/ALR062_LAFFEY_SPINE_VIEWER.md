# ALR-062. Spine-анимация Лаффи в едином Viewer

## Результат

Добавлен режим Spine для Лаффи JP `skinId=131172`, `ship_group=10117`, `painting=lafei_12` в существующий Viewer. Скин остаётся в общей навигации корабля и в выборе любимого скина. Отдельный пользовательский просмотрщик не создавался.

Переключатель Animation находится на вкладке Viewer и доступен для этого скина. OFF показывает подготовленную статическую JP-иллюстрацию. ON запускает циклический `normal` на обоих Spine skeleton. Предпочтение хранится отдельно как `spineAnimationEnabled_131172`. При ошибке загрузки, отсутствии файлов, Runtime или WebGL интерфейс возвращается к статической иллюстрации.

## Архитектура и освобождение ресурсов

`js/spine-painting-adapter.js` — узкий адаптер под два слоя `lafei_12B` и `lafei_12T`. Он использует подтверждённый Spine 3.8 WebGL API напрямую и не затрагивает PIXI/Cubism. B рисуется перед T. Spine canvas располагается поверх скрытого PIXI canvas, а интерфейс и sidebar остаются частью общего Viewer.

Runtime загружается по требованию из локального пути `assets/spine-probe/runtime/spine-webgl-3.8.js`. Runtime, atlas, skeleton и PNG используются из локальных игнорируемых ресурсов. При выключении режима, выборе другого скина, открытии Live2D, переходе в Dock или потере WebGL контекста адаптер отменяет свой animation frame, освобождает AssetManager и renderer и удаляет Spine canvas.

PIXI ticker останавливается в Dock и статическом режиме. При загрузке Live2D он запускается снова. Текущие Cubism модель, японская озвучка, субтитры, favourite skin, переходы Dock и портреты не меняют своих форматов или источников.

## Проверки

| Проверка | Результат |
|---|---|
| Лаффи 131172, Animation OFF | Статическая иллюстрация видна, Spine canvas отсутствует |
| Лаффи 131172, Animation ON | Оба skeleton загружены Spine 3.8.99, `normal` зациклен, canvas виден |
| Выключение Animation | RAF отменён, адаптер и canvas удалены, статическая иллюстрация показана |
| Spine → Live2D Лаффи 101170 | Spine освобождён, Live2D модель загружена |
| 10 быстрых чередований Live2D и Spine при сохранённом ON | Остался один Spine canvas и один активный адаптер без накопления экземпляров |
| Viewer → Dock во время Spine ON | Адаптер и canvas отсутствуют, Spine выключен, Pixi ticker остановлен |
| Неудачные запросы и ошибки JS в Edge прогоне | 0 |
| Запросы за пределы локального origin | 0 |
| DPI 150%, viewport 2560×1440 CSS px | DPR 1.5, Spine canvas 3840×2160 backing pixels |

Проверка выполнена в локальном Edge через CDP. 2560×1440 при DPR 1.5 использовалось как эмуляция Windows 150% на 4K экране. Физический LG C3 не подключён к среде, поэтому результат на конкретной панели, её overscan и фактическом Windows display profile здесь не подтверждён.

Автоматические тесты `tests/spine-painting-adapter.test.cjs` и `tests/spine-viewer-integration.test.cjs` покрывают порядок слоёв, loop `normal`, точное skin mapping, настройку на skinId, отсутствие WebGL, отсутствующие файлы и очистку после потери контекста.

### Исправление жизненного цикла загрузки

После HQ review startup promise адаптера получил idempotent cancellation contract. `dispose()` завершает ожидающую инициализацию через `AbortError`, отменяет последний RAF и удаляет listener контекста и resize. Позднее завершение runtime fetch или resource polling проверяет `disposed` до создания renderer, AssetManager и animation loop. Добавлены регрессии для отмены до первого RAF, во время загрузки atlas и skeleton, во время загрузки runtime, повторного `dispose()` и отсутствия пересчёта камеры на каждом кадре.

Edge повторно проверен с очищенным localStorage. Animation OFF показывает статическую иллюстрацию, ON показывает `Spine 3.8.99 · normal loop`, выключение удаляет canvas, переходы Spine → Live2D и десять быстрых переключений не оставляют старую анимацию, возврат в Dock оставляет нулевой Spine canvas и остановленный Pixi ticker. При искусственно зависшем runtime fetch возврат в Dock также завершает текущий режим без поздней активации. В этих прогонах JavaScript ошибок и внешних запросов не было.

## Spine Runtime и лицензия

Локальный Runtime собран из официального `EsotericSoftware/spine-runtimes`, ветка `3.8`, commit `8b4844bd4b193ba9e54487ed397a777993cbad56`. Skeleton data проверены в ALR-061 как Spine 3.8.99.

Локальный файл LICENSE соответствует официальному Spine Runtimes License от 1 мая 2019. В нём интеграция разрешена на условиях Section 2 Spine Editor License Agreement. В указанном альтернативном случае каждый пользователь продукта должен иметь свою Spine Editor license, а распространяемый продукт должен содержать runtime license и copyright notice. Владелец ранее подтвердил действующую лицензию для локальной разработки. Это подтверждение покрывает локальный сценарий, оно само по себе не подтверждает условия коммерческого или публичного распространения.

Runtime, его LICENSE и игровые ресурсы не добавлены в Git. Для запуска анимации в локальной копии должны присутствовать runtime и файлы Лаффи в `assets/spine-probe/`. Если их нет, Viewer остаётся статическим. Для публичной сборки сначала следует выбрать и документировать допустимый по лицензии способ получения Runtime для каждого пользователя.

## Изменённые файлы

- `index.html` — переключатель, стили и подключение адаптера.
- `js/main.js` — распознавание точного Laffey skinId, переключение режима и остановка рендеринга в Dock.
- `js/spine-painting-adapter.js` — загрузка двух skeleton, рендеринг и очистка.
- `tests/spine-painting-adapter.test.cjs` и `tests/spine-viewer-integration.test.cjs` — проверки адаптера и выбора скина.

## Источники

- Локальный ресурсный manifest `assets/spine-probe/lafei_12/manifest.json`.
- Лицензия в локальном `assets/spine-probe/runtime/LICENSE.txt`.
- [Официальный Spine Runtimes License](https://github.com/EsotericSoftware/spine-runtimes/blob/8b4844bd4b193ba9e54487ed397a777993cbad56/LICENSE).
- [Spine Editor License Agreement](https://esotericsoftware.com/spine-editor-license).
