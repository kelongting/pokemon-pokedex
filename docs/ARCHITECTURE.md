# 系统架构与数据流说明（ARCHITECTURE）

本文档说明「宝可梦液态玻璃图鉴」的整体分层、Web / Electron 桌面端 / Android（Capacitor 7）三端运行机制、离线数据管道、媒体缓存与双槽位单容器离线图包加载链路，以及三端平台隔离边界（已同步至 `v1.5.0` 三端正式版）。

---

## 一、总体分层架构

```mermaid
flowchart TB
    subgraph UI["前端界面层（React 19 + TypeScript + Tailwind CSS 4）"]
        Frame["全局壳层 PokedexFrame（Web/macOS 3 块固定玻璃顶栏、15 项探索宫格、7 层 ⌘K / / 搜索；Android 紧凑手机顶栏 + 底部 4 Tab）"]
        AndroidShell["安卓专属视图（isAndroidApp 门控：AndroidBottomNav / AndroidGlobalSearchOverlay 7 词库 / AndroidFilterSheet / /tools 工具聚合页 / /settings 双槽位离线包管理页）"]
        Dialogs["五方互斥全局浮层（特性 / 招式 / 道具 / 5×5 性格薄荷矩阵 / 地点速览抽屉 LocationPeekDrawer）+ 外观皮肤工坊 + 备份恢复弹窗（统一接入 LIFO 返回栈）"]
        CorePages["核心浏览页（HomePage 状态持久化与奇遇收服 / PokemonDetailPage 分版本招式与画廊懒挂载 / ComparePage）"]
        WikiPages["全量百科与地图页（WorldMapPage 14 地区与洗翠精细刷怪图 / ItemsPage 获取途径与双栏预览 / AbilitiesPage / EvolutionsPage）"]
        ToolPages["对战与培育收集工坊（BattleWorkshopPage 含冠军配队 / MovesWorkshopPage / CatchCalculatorPage / BreedingWorkshopPage / CollectionHubPage / QuizPage）"]
        Glass["液态玻璃与光学层（Web/macOS WebGL2 折射 + 拖拽防粘滞加固 + webglcontextrestored 恢复；Android 默认轻量 CSS 光学材质 + 实验高清开关）"]
    end

    subgraph State["状态、引擎与平台桥接层（src/hooks & src/lib & src/config）"]
        Nav["导航与命令注册表 navigation.ts + 离线拼音/俗称引擎 pinyinMatch / pokemonAliases"]
        DataLoader["按需懒加载与缓存（dataLoader / itemsLoader / itemAcquisitions / locationsLoader / hisuiMapsLoader / natures / breedingEngine / gameContext）"]
        Engines["核心业务引擎（moveTableModel / natureRecommender / scanEncounter / pokemonSearch / moveLookup / locationResolver / locationPeekHelpers / battleEngine / teamBuilderEngine / catchRateEngine / showdownCodec / itemListHelpers）"]
        Storage["本地持久化、外观与备份（skins / theme / storage 含异色形态 / teamStorage / quizStorage / gameContext / backupManager + storage 跨组件同步）"]
        PlatformBridge["三端桥接与返回栈（platform / androidNative 20 方法 6 事件 / androidPrefs / androidScroll / backHandler LIFO）"]
        MediaClient["三端媒体与语音（mediaCache / zipBrowserImporter / MediaImage / AssetImage / ItemIcon / TypeIcon / SkinPokeballBadge / speech）"]
    end

    subgraph Runtime["三端运行适配层"]
        WebVite["Web 端：Vite 开发/静态托管 + 浏览器直导 ZIP（Cache Storage）"]
        ElectronMain["桌面端：Electron Main + Preload IPC + 本地 HTTP 媒体服务 electron/mediaServer.mjs"]
        AndroidNative["Android 端：Capacitor 7（https://localhost）+ WebView≥111 守卫 + PokedexNativePlugin + PokedexMediaInterceptor"]
    end

    subgraph AndroidEngine["Android 原生媒体与存储引擎（Kotlin）"]
        PackEngine["PKIX 双槽位图包引擎（MediaPackStore core+locations + MediaPackImporter + MediaPackImportService 前台服务）"]
        LruCache["OnlineMediaCache（400 MiB 分桶 LRU + cacheEpoch 防脏回写）"]
        NativeIO["NativeTtsController + AudioFocusController + SAF 选文件/落盘 + Custom Tabs + WindowInsets"]
    end

    subgraph Shared["共享协议与离线资产"]
        SharedMedia["共享模块 shared/（mediaRegistry / mediaPackImporter / assetMedia 5 类资产白名单代理）"]
        StaticData["离线文本与底图 public/data/ & public/maps/（总索引 + 1025 详情 + 14 地区 1,268 地点与洗翠刷怪点 + 22 张地区底图 + 道具/获取途径/TM/特性/性格/地区/限定/进化/EV/对战/题库）"]
        LocalMedia["离线图包与缓存（主图包 1,974.37 MB / 15,227 张 + 独立地点扩展包 159.21 MB / 2,024 张；桌面散文件 / 浏览器 CacheStorage + 48 项地点 Blob LRU / 安卓 PKIX 双槽位）"]
    end

    UI --> State
    State --> WebVite
    State --> ElectronMain
    State --> AndroidNative
    ElectronMain --> SharedMedia
    ElectronMain --> LocalMedia
    AndroidNative --> PackEngine
    AndroidNative --> LruCache
    AndroidNative --> NativeIO
    PackEngine --> LocalMedia
    DataLoader --> StaticData
    MediaClient --> LocalMedia
```

---

## 二、目录职责速览

| 目录 / 文件 | 职责说明 |
| --- | --- |
| `src/pages/` | 13 条跨端主路由页面 + 2 条安卓专属聚合页（按需懒加载分包）：`HomePage`、`PokemonDetailPage`、`ComparePage`、`WorldMapPage`（`/maps`、`/maps/:locationId`）、`BattleWorkshopPage`、`MovesWorkshopPage`、`QuizPage`、`AbilitiesPage`、`CatchCalculatorPage`、`ItemsPage`、`CollectionHubPage`、`BreedingWorkshopPage`、`EvolutionsPage`，以及安卓专属 `AndroidToolsPage`（`/tools`）与 `AndroidSettingsPage`（`/settings`） |
| `src/config/` | 声明式全站导航与命令直达注册表（`navigation.ts`，统一驱动探索宫格 15 项入口、皮肤工坊入口、含 `/maps` `/tools` `/settings` 的路由短名与 7 层搜索命令层） |
| `src/data/` | 结构化静态元数据：社区俗称与旧译词典（`pokemonAliases.ts`）、39 款游玩版本真理源（`gameVersions.ts`）、冠军配队模板与对战道具映射 |
| `src/styles/` | 多皮肤纯 CSS/SVG 光学微肌理层（`skins.css`），与 `src/lib/skins.ts`、`src/index.css`（含 `[data-android-app="true"]` 安全区与 `[data-glass-mode="lightweight"]` 轻量材质覆写）协同实现明暗极性与外观层解耦 |
| `src/components/` | 全局壳层（`PokedexFrame`、`AndroidBottomNav`、`AndroidGlobalSearchOverlay` 7 词库全局搜索弹层、`AndroidFilterSheet` 通用底部筛选抽屉）、五方互斥弹窗与抽屉（`AbilityDetailDialog`、`MoveDetailDialog`、`ItemDetailDialog`、`NatureMatrixDialog`、`LocationPeekDrawer` 地点速览抽屉）、地区地图舞台与组件（`maps/LocationMapStage`、`maps/HisuiInteractiveMap`、`maps/LocationCompassNav`、`maps/LocationWildTable`、`maps/LocationItemsSection`、`maps/LocationRichText`）、皮肤工坊（`SkinGalleryDialog`）与备份弹窗（`BackupRestoreDialog`）、道具获取途径与双栏列表预览（`items/ItemAcquisitionPanel`、`items/ItemListPreview`、`GameVersionPillSelect`）、统一图标与动效组件（`MediaImage`、`battle/AssetImage`、`ItemIcon`、`TypeIcon`、`SkinPokeballBadge`、`PokeballCatchBadge`、`QuickPageScrubber`、`AudioControls`、`TypeBadge`）及液态玻璃组件库（含 `opening="grow"` 生长扩展、四道防粘滞指针释放加固、零尺寸画布收口、`webglcontextlost`/`webglcontextrestored` 原地重建及轻量模式回退） |
| `src/components/detail/` | 详情页模块：`HeroViewport`、`ProfileTab`、`BattleTab`（含三层推荐性格控件）、`MovesTab`（Gen 7–9 分版本隔离与去重对照）、`EvolutionTab`、`DistributionTab`（地区图鉴正序直达收集中心、获得方式接入地点锚点）、`LoreTab`、`GalleryTab`（按当前页 ±1 懒挂载卸载屏外动图） |
| `src/components/battle/` | 对战工坊四板块组件：克制打手（含已选双槽位与精简防御相性速览）、Boss 攻坚抽屉（含 `storage` 备份同步监听）、打击面体检（含素雅未选 + 实心彩底外环对勾属性矩阵）与 `team/` 冠军配队全链路（含 Showdown 分享导入导出与未保存草稿返回确认） |
| `src/hooks/` | 业务 Hooks：图鉴数据加载（`usePokedexData`）、双轴明暗主题与皮肤（`useTheme`）、训练家收藏/收服/异色/形态进度（`useTrainerProgress`） |
| `src/lib/` | 引擎与底层服务：三端平台判定与安卓原生桥接（`platform`、`androidNative`、`androidPrefs`、`androidScroll` 纯横向标签居中与进页/切宠归零、`backHandler`）、皮肤与主题（`skins`、`theme`）、地区地图与洗翠加载/解析（`locationsLoader`、`locationResolver`、`locationPeekHelpers`、`hisuiMapsLoader`）、招式分版本视图模型（`moveTableModel`）、三层推荐性格引擎（`natureRecommender`）、野外奇遇文案引擎（`scanEncounter`）、道具获取途径水合与筛选引擎（`itemAcquisitions`）、离线拼音与多形态检索（`pinyinMatch`、`pokemonSearch`、`battleRosterSearch`）、招式反查与 2–3 步跨蛋群遗传链（`moveLookup`）、对战与配队引擎（`battleEngine`、`teamBuilderEngine`、`showdownCodec`）、捕获率/培育/性格/列表预览引擎（`catchRateEngine`、`breedingEngine`、`natures`、`itemListHelpers`）、游玩版本上下文与全站备份（`gameContext`、`backupManager`）、媒体缓存/浏览器 ZIP 导入与语音控制（`mediaCache`、`zipBrowserImporter`、`speech`） |
| `electron/` | Electron 桌面端入口（`main.mjs`，含外观与底色持久化防冷启动黑闪）、预加载桥接（`preload.mjs`）与内置固定端口本地 HTTP 媒体服务（`mediaServer.mjs`，挂载 `battle-media-manifest.json`、`item-media-manifest.json` 与 `location-media-manifest.json`） |
| `android/` & `capacitor.config.ts` | Capacitor 7 安卓原生工程（永久锁死 `https://localhost` 与 `dist-android/`），包含 15 个 Kotlin 原生模块：`MainActivity`、`WebViewVersionGuard`、`PokedexNativePlugin`、`PokedexAppRuntime`、`PokedexMediaInterceptor`、`MediaRequestHandler`、`MediaSpec`（5 类资产 / 20 类图片）、`AssetManifestRepository`、`MediaPackStore`（`core` + `locations` 双槽位增量存储）、`MediaPackImporter`、`MediaPackImportManager`、`MediaPackImportService`、`OnlineMediaCache`、`AudioFocusController`、`NativeTtsController`（含 Android 11+ `<queries>` TTS 包可见性声明、多引擎自动回退与 3 秒冷却重试）以及 5 组 Kotlin 业务测试 + 1 项基线单测 |
| `shared/` | Web/Node/Electron 共用的媒体索引规范（`mediaRegistry.mjs`，含 `trainer`/`badge`/`item`/`location-map`/`location-scene` 五类资产）、ZIP 图包导入逻辑（`mediaPackImporter.mjs`）与受控白名单资产代理（`assetMedia.mjs`） |
| `public/data/` & `public/maps/` | 全量离线文本资料、底图与媒体清单：总索引 `pokedex-index.json`（严格 24 键规范地区图鉴）、1,025 份详情 `pokemon/`（含分版本 `game` 归属招式表与 16,327 行获得方式）、14 大地区 1,268 个核准地点（`locations-index.json` + 14 份 `locations/region-*.json`）、洗翠 5 主区刷怪 JSON（`hisui-maps/*.json`，3,266 点）、22 张精选地区底图（`public/maps/regions/`，含关都 LGPE 高清主图与 HGSS 边界副图）与 5 张洗翠 1024×1024 底图（`public/maps/hisui/`）、特性/招式/习得倒排/蛋亲本、性格薄荷、道具（771 项）、获取途径、招式机、24 份地区图鉴、20 组版本限定、进化与 EV 索引、对战典藏库、小游戏题库及三类资产清单（`battle-media-manifest.json`、`item-media-manifest.json`、`location-media-manifest.json`） |
| `scripts/` | 离线数据提取、地点/底图/洗翠刷怪构建与校验门禁（`extract_52poke.py`、`build_locations_data.py`、`build_region_maps.py`、`build_hisui_maps.py`、`build_location_media_manifest.py`、`extract_pixel_diff_coords.py`、`sync_regional_dex_fields.py`、`build_item_acquisitions.py`、`patch_exp_and_held_items.py`、`build_*.py`、`verify_data.py` 门禁 A–G、`verify_battle_data.py`）、图包构建/校验（`build-image-pack.mjs` 含 `--preset=locations`、`verify_pack.mjs`）、macOS 图标生成及安卓独立同步/构建脚本（`android-build.mjs`） |
| `tests/` | **78 组 / 257 项**前端与共享模块自动化单元测试（涵盖地区地图、地点解析、速览定位、洗翠刷怪、地点媒体管道、液态玻璃拖拽防粘滞、安卓桥接与滚动隔离等），另配 `android/app/src/test/` **5 组 Kotlin 业务测试（20 项，含 1 项 1.903 GB 全量包门控压测）+ 1 项基线单测**，覆盖双槽位单容器图包引擎、安全异常包、400 MiB LRU、5 类媒体路由/HTTP 206、TTS 多引擎回退与包可见性及 WebView 版本守卫 |

---

## 三、核心数据流

### 1. 离线文本数据、双轴外观与状态联动流
1. **首屏轻载与应用级兜底**：应用启动时仅加载 `public/data/pokedex-index.json` 与 `meta.json`，确保首页断网秒开；核心索引加载态与失败页（含重试、唤起备份弹窗与“重新安装前请先导出备份”提示）统一提升至 `src/App.tsx` 应用级，放行 `/settings` 避免白屏死锁。其余大型百科数据集均按需懒加载并做内存单例/`WeakMap` 缓存。
2. **双轴皮肤持久化与冷启动防闪**：`skins.ts` 与 `theme.ts` 将 `data-theme`（严格锁定 `light`/`dark`）与 `data-skin` / 唯一 `skin-*` 类名解耦；Web 首屏脚本与 Electron 主进程持久化底色联动，Android 端通过 `applySystemBarsStyle` 同步系统状态栏与导航栏明暗图标。
3. **四方百科互斥、分版本招式与全局游玩版本联动**：
   - 特性、招式、道具、性格矩阵四大全局弹窗通过统一窗口事件（`ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT`）实现双向互斥，确保同屏弹窗数恒为 1；
   - `gameContext.ts` 维护全局「当前游玩版本」状态，基于 `useSyncExternalStore` 实时联动首页、详情页、道具获取途径与收集中心。
4. **全站存档备份、跨组件同步与 SAF 落盘**：`backupManager.ts` 统一聚合进度/异色/形态、24 支队伍、头目战绩、猜谜战绩、主题/皮肤/详情氛围与游玩版本，支持校验预览、智能合并与完整覆盖双模式及异常全量回滚；`BossGuidePanel` 与 `QuizPage` 监听 `window` `storage` 事件杜绝恢复备份后旧内存态反向覆盖；Android 端全站备份 JSON 与换宠清单 TXT 均经 SAF `ACTION_CREATE_DOCUMENT` 写入用户指定位置。

### 2. 三端图片、道具图标、音频与离线图包媒体流
1. 前端统一通过 `MediaImage`（宝可梦与多形态）、`AssetImage`（训练家立绘与徽章）、`ItemIcon`（767 项清单道具高清图标 + 9 大分类矢量降级）、`TypeIcon`（18 属性纯内联矢量图标，零网络请求）与 `AudioControls` 发起展示与播放，并订阅 `mediaPackVersion` 实现切包热刷新；`GalleryTab` 仅挂载当前页及相邻 1 页，防止超大动图在低内存设备 OOM。
2. **Electron 桌面端**：
   - 生产态由 `electron/mediaServer.mjs` 在固定优先端口提供静态页面（`/data/*.json` 使用 `no-cache`）与 3 级媒体代理；
   - 查询严格按 **已导入离线图包（`imported-media`） → 本地磁盘缓存（`media-cache`） → 多清单白名单受控回源并魔数校验落盘** 顺序命中；
   - 图包导入（增量覆盖）、缓存统计、外观底色持久化与清理经 `preload.mjs` 暴露的最小化 IPC 通道执行。
3. **Web 浏览器端**：
   - 开发态由 `vite.config.ts` 中间件复用同套 `shared/` 逻辑；
   - 纯浏览器部署支持 `zipBrowserImporter.ts` 直接解析本地 ZIP 图包（含宝可梦、形态、`trainer`、`badge`、`item` 全白名单）写入浏览器 Cache Storage 并无网优先读取。
4. **Android 端（Capacitor 7 + Kotlin 原生媒体与单容器图包引擎）**：
   - **启动门禁与站点来源**：`MainActivity.kt` 在 `onCreate` 最早阶段运行 `WebViewVersionGuard` 校验系统 WebView ≥ Chromium 111（不达标直接阻断 Bridge 启动并展示原生中文更新指引）；通过后固定挂载 `https://localhost` 与继承 `BridgeWebViewClient` 的 `PokedexMediaInterceptor`。
   - **三级原生媒体拦截（零前端 Blob 泄漏）**：`PokedexMediaInterceptor` 仅拦截本源 `/api/media/*`、`/api/cache/*` 与 `/api/media-pack/*`（后两者由前端直走 `PokedexNative` 插件，原生层短路返回 404 JSON 避免 `html5mode` 误返 `index.html`）。`/api/media/*` 经 `MediaRequestHandler` 严格按 **`PKIX` 单容器图包（`PACK`） → 400 MiB LRU 在线缓存（`HIT`） → HTTPS 域名白名单受控回源并落盘（`MISS`）** 顺序响应：
     - 懒加载随包 `assets/public/data/battle-media-manifest.json` 与 `item-media-manifest.json`；
     - 在线回源限定白名单域名（`cdn.jsdelivr.net`、`raw.githubusercontent.com`、`play.pokemonshowdown.com`、`media.52poke.com`），仅对 `*.52poke.com` 注入 `Referer: https://wiki.52poke.com/`，并发同键请求通过 `inFlight` 合并去重；
     - 按真实文件头魔数放行并返回 `Content-Type`（原生兼容 `.gif` 命名实为 PNG 魔数的图片与 `.ogg` 命名实为 MP3 魔数的叫声）；
     - 通过 `FileChannelSliceInputStream` 零堆拷流式读取单容器切片，完整支持音频 HTTP `206 Partial Content` / `416` Range 播放与 seek。
   - **PKIX 单容器离线图包与前台服务保活**：用户通过 SAF 选择本地 ZIP 后，`MediaPackImporter` 优先经 `ParcelFileDescriptor` + seekable `FileChannel` 毫秒级定位读取 Central Directory 完成空间与结构预检（不可 seek 云盘 URI 返回 `UNSEEKABLE_URI` 提示先存本地）；由 `MediaPackImportService`（`FOREGROUND_SERVICE_TYPE_DATA_SYNC` + 实时进度与取消通知 + `PARTIAL_WAKE_LOCK` + 屏幕常亮）在临时目录顺序写出干净 STORE 单容器 `pack.bin` 与 Little-Endian 偏移索引 `pack.idx`（Header / Records / Footer 校验 `dataFileSize`）及 `pack.meta.json`，校验通过后 `fsync` 并原子切换 `current.ptr` 推送 `packUpdated` 事件，冷启动先验证有效指针再安全回收旧容器与中断残留（整包原子替换，绝不修改或删除用户原 ZIP）。
   - **400 MiB 分桶 LRU 在线缓存**：`OnlineMediaCache` 将在线拉取的媒体按 `blobs/<sha256前2位>/<sha256>.bin` 分桶落盘于可清理缓存目录，由 `lru-index.json` 维护 **400 MiB（`419,430,400 B`）** 上限与 LRU 淘汰；清理缓存时递增 `cacheEpoch` 阻断在途下载脏回写。
   - **原生交互、音频焦点与返回栈**：`NativeTtsController` + `AudioFocusController` 桥接离线中文 `TextToSpeech` 与系统音频焦点（切宠、退页、应用退后台 `onStop` 或来电触发 `audioFocusLost` 立即停播）；`MainActivity` 推送 `WindowInsets` CSS 像素安全区与 `hardwareBackPressed` 给前端 `backHandler.ts` 全局 LIFO 返回栈（软键盘优先收起 → 草稿确认 → 顶层浮层/抽屉 → 二级页返回 → 首页 `minimizeApp()`）。

### 3. 离线资料与图包生产链路
- **文本与清单提取**：本机 52poke 离线归档 → `scripts/extract_52poke.py`（已合入 `expAt100`、野生携带清洗与地区图鉴对齐，支持 `--moves-only`）、`build_*.py`、`build_item_acquisitions.py`、`sync_regional_dex_fields.py` → `public/data/*.json` → `scripts/verify_data.py` 与 `scripts/verify_battle_data.py` 执行全表完整性、地区图鉴零脏键、招式版本化与 100% 跨表外键门禁。
- **离线图片包增量构建**：`forms-media-ids.json` + `battle-media-manifest.json` + `item-media-manifest.json`（767 项）+ `location-media-manifest.json`（778 定位图 + 1,218 实景图）→ `scripts/build-image-pack.mjs`（支持 `--reuse-pack` 增量复用、`--preset=locations` 独立地点扩展包与 macOS `.DS_Store` 过滤、原子替换）→ `packs/pokemon-all-images-gen1-9.zip`（现行全量基线 **1,974.37 MB / 15,227 张有效图片**，100% STORE 无压缩，含 12,139 张宝可梦多形态/差分图 + 175 训练家 + 122 徽章 + 767 道具图标 + 2,024 地点图）与 `packs/pokemon-locations-pack.zip`（**159.21 MB / 2,024 张**）→ `scripts/verify_pack.mjs` 校验 ZIP 完整性、全量覆盖率与动图/实景魔数硬断言。

---

## 四、关键安全、平台隔离与视觉约束边界

- **三端平台隔离规则（PRD-002 P01–P07）**：
  - **P01 / P02（仓库与依赖隔离）**：安卓开发、依赖安装与 Gradle 构建在纯 ASCII 无空格路径独立 worktree 执行，主仓零改动；`electron/`、`electron-builder.yml` 与 `vite.config.ts` 保持原貌；`@capacitor/*` 全部位于 `devDependencies`，绝不污染生产 `dependencies` 与 macOS `.dmg`。
  - **P03（双层界面隔离）**：安卓专属外壳（底部 4 Tab、`/tools`、`/settings`、紧凑手机顶栏、≥ 48 dp 热区、安全区与轻量光学材质默认策略）严格由 `isAndroidApp()` 与 DOM 门控属性控制，绝不凭窗口宽度在 Web 或 macOS 误触发。
  - **P04（产物与压缩隔离）**：安卓独立输出 `dist-android/` 并归档至 `release-android/`（均被 `.gitignore` 忽略），不干扰 `dist/` / `release/`；`android:sync` 保持根路径 `base: '/'` 并清理 `.DS_Store`；Gradle 严禁将 `.json` 放入 `noCompress`（确保随包 1,045 份 JSON 保持约 17.3% DEFLATE 压缩率）。
  - **P05 / P06 / P07（存储、图包语义与回归）**：Web 浏览器图包索引键与安卓原生 `PKIX` 容器隔离，Web/桌面端保持原有增量覆盖语义、安卓端严格整包原子替换；原图包与离线数据库只读兼容不改动；共享代码改动需完成全仓类型检查、单测与双端回归。
- **Electron 窗口与协议隔离**：`preload.mjs` 仅暴露白名单 IPC；外部链接经协议校验（`http:` / `https:` / `mailto:`）交由系统浏览器打开。
- **路径穿越、安全硬熔断与权限最小化**：本地媒体服务与图包导入器强制执行基准目录前缀校验（`isSafeChild`）、manifest 级 HTTPS 域名白名单校验并过滤 `.tmp` / `.DS_Store` / `__MACOSX/*`；安卓端无任何存储权限、`allowBackup="false"` 阻断系统云备份扫描私有图包，导入过程按**实际写出字节**执行硬熔断（单文件 ≤ 25 MiB、manifest ≤ 2 MiB、总条目 ≤ 30,000、总写入 ≤ 4 GiB），拒绝路径穿越、绝对路径、符号链接、加密条目、损坏包与零有效条目包，重复目标规范化键跳过后续项。
- **并发导入保护**：Electron 主进程与 Android `MediaPackImportManager` 均维护互斥导入锁，防止并发导入或清理破坏有效图包。
- **液态玻璃零嵌套与 WebGL 恢复红线**：Web/macOS 顶栏锁死 3 块固定液态玻璃，所有弹窗与浮层内容区保持零玻璃嵌套；Android 默认启用轻量 CSS 光学材质避免主线程 `dom-snapshot` 与列表 `backdrop-blur` 掉帧，开启「高清液态玻璃（实验性）」后由 `engine.ts` `webglcontextlost`/`webglcontextrestored` 保障后台切回原地恢复渲染。
