# ALR-060. Инвентаризация анимационных ресурсов MuMu

Проверка выполнена 21 декабря 2026 на свежем `origin/main` `ff029dd`. Источник данных — запущенный MuMu Player 12.0 с установленным `com.YoStarJP.AzurLane`. Исследование ограничено метаданными и выбранными bundles нескольких скинов.

## MuMu и ADB

MuMu Manager `mumu-cli info --vmindex all` показал один экземпляр с индексом `0`, Android запущен. Команда указала ADB port `5555`. MuMu CLI выполнил read-only `shell getprop` для этого экземпляра. ADB показал одно устройство с `product=dm1q`, `model=SM_S9110`, `device=dm1q`, Android 12. Эти сведения и PID из MuMu Manager однозначно связали serial с виртуальным устройством MuMu. Другие физические устройства в `adb devices -l` отсутствовали.

Пакет JP-клиента подтверждён через `pm path com.YoStarJP.AzurLane` и `pm list packages -3`. APK не копировался и не открывался. Доступ к `/sdcard/Android/data/com.YoStarJP.AzurLane/files` разрешён обычному ADB shell. Root и `su` не использовались. Учётная запись не использовалась, экран игры не открывался.

Проверенная структура включала `AssetBundles/live2d`, `AssetBundles/spinepainting`, `AssetBundles/painting`, `hashes.csv`, `hashes-live2d.csv`, `hashes-painting.csv` и `version-live2d.txt`. Версия live2d-манифеста была `0.0.1418`. Во временную папку вне Git попадали только bundles Napoli `nabulesi_2` и `nabulesi_3`, Laffey `lafei_12`, а также контрольные `jianye_4`, `bisimai_4`, `ailunsamuna_3`, `kewei_5` и `geliqiya_3`. Их MD5 совпали со значениями клиентского `hashes.csv`.

## Подтверждённые идентификаторы

| Скин | skinId | ship_group | JP name | painting/prefab | Признак JP таблицы | Файлы клиента |
|---|---:|---:|---|---|---|---|
| Laffey, レイジー・デイタイム | **131172** | **10117** | レイジー・デイタイム | `lafei_12` | `l2d_animations` пустой, `skin_type=0`, `shop_dynamic_hx=0` | `spinepainting/lafei_12` и `lafei_12_res` |
| Napoli, ドリーミィナイト | **699021** | **69902** | ドリーミィナイト | `nabulesi_2` | 13 `l2d_animations`, `shop_dynamic_hx=1` | `live2d/nabulesi_2` |
| Napoli, 純白の迷い鳥 / Lost White Bird | **699022** | **69902** | 純白の迷い鳥 | `nabulesi_3` | В текущем скачанном `ship_skin_template.json` строка отсутствует | `live2d/nabulesi_3`, подтверждён mapping Nagami и локальным `meta.json` |
| Kashino, 花咲くラブリーストレイン | **319013** | **31901** | 花咲くラブリーストレイン | `jianye_4` | 13 `l2d_animations`, `shop_dynamic_hx=1` | `live2d/jianye_4` |
| Kewei, ロックン・アンコール | **207054** | **20705** | ロックン・アンコール | `kewei_5` | `shop_dynamic_hx=1` | `spinepainting/kewei_5` и `kewei_5_res` |
| Gorizia, ディフィーテッド・スパイ | **603062** | **60306** | ディフィーテッド・スパイ | `geliqiya_3` | `shop_dynamic_hx=1` | `spinepainting/geliqiya_3` и `geliqiya_3_res` |
| Bismarck, アンパックド・サプライズ | **405013** | **40501** | アンパックド・サプライズ | `bisimai_4` | 12 `l2d_animations`, `shop_dynamic_hx=1` | `live2d/bisimai_4` |

Laffey ID из задачи подтверждён актуальной JP строкой. Для Napoli стандартный skin с animation metadata — `699021` `ドリーミィナイト`. `699022` является отдельным L2D+ скином. `l2d_mapping.json` содержит его prefab, ID и tag `live2d_plus`, а локальный клиент содержит bundle `nabulesi_3` с совпавшим MD5 `9274027c637fc8f934e7b78f681700bf`.

## Что содержит клиент

### Laffey `131172` и SpinePainting

В `hashes.csv` есть записи `spinepainting/lafei_12` размером 5,520 байт и `spinepainting/lafei_12_res` размером 10,080,305 байт. Файла `live2d/lafei_12` в локальном кэше и `hashes-live2d.csv` нет. Painting entries `painting/lafei_12`, `painting/lafei_12_tex` и `painting/lafei_12_rw_tex` присутствуют в соответствующем manifest.

Оба SpinePainting файла имеют UnityFS header. Prefab bundle содержит `Assets/Prefab/SpinePainting/lafei_12.prefab`, компонент `Spine.Unity.SkeletonGraphic` из assembly `spine-unity` и Canvas-компоненты. У двух `SkeletonGraphic` задано `startingAnimation=normal`, `startingLoop=1`, `timeScale=1.0`.

Resource bundle содержит `SkeletonDataAsset`, `SpineAtlasAsset`, материалы, два atlas text asset, две текстуры 4096×4096 и два binary TextAsset `lafei_12B.skel.bytes` размером 80,259 байт и `lafei_12T.skel.bytes` размером 328,868 байт. Это две слоёные Spine skeleton сцены. Atlas-текст ссылается на `lafei_12B.png` и `lafei_12T.png`.

UnityFS header у этих файлов сообщает Unity `2022.3.51f1`. Файл `.skel.bytes` находится как бинарный TextAsset. Номер Spine runtime из него или из asset metadata в этой проверке не установлен. Содержимое скелетов и дополнительные имена анимаций не декодировались. Подтверждённое циклическое состояние prefab — только `normal`.

### Napoli `699021` и соседние Live2D ресурсы

Клиентский bundle `live2d/nabulesi_2` имеет размер 13,852,179 байт и MD5 `d57ba6cfd108b6cc907491d963a32207`. Его UnityFS header сообщает Unity `2022.3.51f1`. В контейнере находится prefab `Assets/ArtResource/Live2d/nabulesi_2/nabulesi_2.prefab`. UnityPy увидел Animator, AnimatorController, 60 Unity `AnimationClip`, TextAsset `nabulesi_2.physics3` и Texture2D `texture_00` 4096×4096. В MonoBehaviour находится MOC3 с сигнатурой `MOC3`, байт версии формата `04`.

Bundle `nabulesi_3` для Napoli `699022` имеет 102 AnimationClip, один MOC3 с версией `05`, три Texture2D по 4096×4096 и `nabulesi_3.physics3`. Это расширенный Cubism пакет, в котором больше idle, touch-idle и touch-drag clips. Эти цифры подтверждают состав пакета. Полная игровая state routing из одного Unity bundle не восстанавливается.

### Другие примеры

`kewei_5` и `kewei_5_res` являются двумя UnityFS bundle с Unity `2022.3.51f1`. Prefab содержит `SkeletonGraphic` с циклическим `normal`. Resource bundle имеет два `.skel.bytes`, два atlas text assets и три Texture2D 4096×4096. Оба bundle присутствуют в MuMu manifest.

`geliqiya_3` и `geliqiya_3_res` являются UnityFS bundle с Unity `2022.3.62f3`. Prefab содержит `SkeletonGraphic` с `normal` loop. Resource bundle содержит один `.skel.bytes`, один atlas и текстуру 4096×2048. Оба bundle присутствуют в MuMu manifest.

Для сравнения, `jianye_4` и `bisimai_4` с `shop_dynamic_hx=1` лежат в `live2d/` и содержат MOC3, Unity Animator и `AnimationClip`. Сам флаг `shop_dynamic_hx` не определяет формат. У Laffey он равен нулю, но её prefab использует Spine. Технический тип определяется содержимым и ссылками в bundle.

## Подтверждённые механизмы

В проверенных ресурсах существуют два формата.

- **Live2D/Cubism через Unity AssetBundle.** Bundle содержит prefab, MOC3, текстуры, Unity AnimationClip и physics TextAsset. Для независимого браузерного Viewer требуется экспортировать MOC3 и texture, декодировать кривые Unity AnimationClip в доступный браузеру формат вроде `motion3.json`, затем создать `model3.json` и передать состояния контроллеру.
- **SpinePainting через Unity AssetBundle.** Отдельный prefab bundle описывает Unity Canvas и SkeletonGraphic. Парный `_res` bundle содержит Spine `SkeletonDataAsset`, binary `.skel.bytes`, atlas text, atlas/texture и материалы. Скин может иметь несколько наложенных skeleton. Prefab задаёт стартовую анимацию и loop.

`Ani`, `Dynamic`, `Live2D+` и `shop_dynamic_hx` употребляются в каталогах и интерфейсах на разных уровнях. Они не дают достаточной информации о файловом формате. Например, Laffey `131172` имеет пустой `l2d_animations`, но его игровой prefab и ресурсы явно используют `Spine.Unity.SkeletonGraphic`. Napoli `699021` использует Cubism. Napoli `699022` тоже использует Cubism и имеет более широкий motion set.

## Браузерный Viewer

В текущем Viewer есть Cubism Core и PIXI Live2D loader. `js/main.js` загружает `*.model3.json` через `PIXI.live2d.Live2DModel.from`. В `lib/` и JS-коде Spine Web runtime или Spine loader не найден.

Napoli можно показать после подготовки экспортированных Cubism файлов. Существующий Viewer уже знает такой тип ресурсов, хотя bundle `nabulesi_2` пока не собран как отдельный пакет Viewer.

Для Laffey потребуется Spine Web runtime с форматом, совместимым с этим `spine-unity` bundle, atlas loader, слойная композиция двух skeleton и замена Canvas/prefab layout средствами WebGL. Номер версии runtime не подтверждён. Нужна проверка версии на одном локальном `.skel.bytes` и лицензии runtime до добавления зависимости. Игровые callbacks для дополнительных жестов в выбранных prefabs не установлены.

## Следующая небольшая задача

**ALR-061 candidate.** Выполнить локальную совместимость-проверку Laffey `131172` без изменения игрового клиента. Определить версию Spine binary и совместимый лицензированный Web runtime по `lafei_12_res`. Затем воспроизвести только prefab animation `normal` с loop в отдельной тестовой странице Viewer. Использовать две skeleton и atlas текстуры из пары `lafei_12` / `lafei_12_res`. После проверки зафиксировать скриншот локально и диагностический результат. Игровые файлы и runtime binaries держать вне Git.

Если совместимый runtime нельзя выбрать по файлам, следующий шаг должен ограничиться уточнением версии и формата через локальные сборочные метаданные MuMu/клиента. Перебор конвертеров и попытки обхода упаковки в него не входят.

## Источники

- JP skin rows из AzurLaneData commit `4cca5c2437007b62d30a6235fcfc0c0203231378` в [ship_skin_template.json](https://github.com/AzurLaneTools/AzurLaneData/blob/4cca5c2437007b62d30a6235fcfc0c0203231378/JP/ShareCfg/ship_skin_template.json).
- Сопоставление Nagami prefab, ID и tags в [l2d_mapping.json](https://data.nagami.moe/live2d/JP/l2d_mapping.json) и ресурсный index в [index.json](https://data.nagami.moe/live2d/JP/index.json).
- Проверенные локальные ресурсы получены read-only из `/sdcard/Android/data/com.YoStarJP.AzurLane/files/AssetBundles/` в MuMu instance `0`. MuMu metadata находится в `hashes.csv`, `hashes-live2d.csv` и `hashes-painting.csv`.
- Архитектура Viewer проверена в `js/main.js`, `js/local-bridge.js`, `lib/` и [ALR-059 report](ALR059_ANIMATED_SKIN_RESEARCH.md).

Все итоги описывают только выбранные ресурсы, доступные на этой установке на дату проверки. Полная коллекция не загружалась. Merge не выполнялся.
