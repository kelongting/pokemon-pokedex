# 系统架构与数据流说明（ARCHITECTURE）

本文档说明「宝可梦液态玻璃图鉴」的整体分层、Web 与 Electron 双端运行机制、离线数据管道以及媒体缓存/图包加载链路（已同步至 `v1.3.0`）。

---

## 一、总体分层架构

```mermaid
flowchart TB
    subgraph UI["前端界面层（React 19 + TypeScript + Tailwind CSS 4）"]
        Frame["全局壳层 PokedexFrame（3 块固定玻璃顶栏、14 项原生生长探索宫格、6 层 ⌘K / / 搜索、皮肤与备份）"]
        Dialogs["四方互斥全局弹窗（特性 / 招式 / 道具 / 5×5 性格薄荷矩阵）+ 外观皮肤工坊 + 备份恢复弹窗"]
        CorePages["核心浏览页（HomePage 奇遇收服 / PokemonDetailPage 分版本招式与推荐性格 / ComparePage）"]
        WikiPages["全量百科页（ItemsPage 获取途径与双栏预览 / AbilitiesPage / EvolutionsPage）"]
        ToolPages["对战与培育收集工坊（BattleWorkshopPage 含冠军配队 / MovesWorkshopPage / CatchCalculatorPage / BreedingWorkshopPage / CollectionHubPage / QuizPage）"]
        Glass["液态玻璃组件层（WebGL2 折射 + 弹簧物理 + opening=grow 生长动效 + 零嵌套轻 DOM 约束）"]
    end

    subgraph State["状态、引擎与数据访问层（src/hooks & src/lib & src/config）"]
        Nav["导航与命令注册表 navigation.ts + 离线拼音/俗称引擎 pinyinMatch / pokemonAliases"]
        DataLoader["按需懒加载与缓存（dataLoader / itemsLoader / itemAcquisitions / natures / breedingEngine / gameContext）"]
        Engines["核心业务引擎（moveTableModel / natureRecommender / scanEncounter / pokemonSearch / moveLookup / battleEngine / teamBuilderEngine / catchRateEngine / showdownCodec / itemListHelpers）"]
        Storage["本地持久化、外观与备份（skins / theme / storage 含异色形态 / teamStorage / quizStorage / gameContext / backupManager）"]
        MediaClient["双端媒体与纯矢量图标（mediaCache / zipBrowserImporter / MediaImage / AssetImage / ItemIcon / TypeIcon / SkinPokeballBadge / speech）"]
    end

    subgraph Runtime["双端运行适配层"]
        WebVite["Web 端：Vite 开发/静态托管 + 浏览器直导 ZIP"]
        ElectronMain["桌面端：Electron Main + Preload IPC（含冷启动底色持久化）"]
        MediaServer["本地 HTTP 媒体服务 electron/mediaServer.mjs（固定端口 + 静态 no-cache）"]
    end

    subgraph Shared["共享协议与离线资产"]
        SharedMedia["共享模块 shared/（mediaRegistry / mediaPackImporter / assetMedia 多清单白名单代理）"]
        StaticData["离线文本资料 public/data/（总索引 + 1025 分版本招式详情 + 道具/获取途径/TM/特性/性格/地区/限定/进化/EV/对战/题库）"]
        LocalMedia["离线图包与缓存目录（基础包 13,155 张，含立绘/多形态/训练家/徽章/道具图标，可增量扩至 13,203 张）"]
    end

    UI --> State
    State --> WebVite
    State --> ElectronMain
    ElectronMain --> MediaServer
    MediaServer --> SharedMedia
    MediaServer --> LocalMedia
    DataLoader --> StaticData
    MediaClient --> LocalMedia
```

---

## 二、目录职责速览

| 目录 / 文件 | 职责说明 |
| --- | --- |
| `src/pages/` | 12 条主路由页面（含按需懒加载分包）：`HomePage`、`PokemonDetailPage`、`ComparePage`、`BattleWorkshopPage`、`MovesWorkshopPage`、`QuizPage`、`AbilitiesPage`、`CatchCalculatorPage`、`ItemsPage`、`CollectionHubPage`、`BreedingWorkshopPage`、`EvolutionsPage` |
| `src/config/` | 声明式全站导航与命令直达注册表（`navigation.ts`，统一驱动探索宫格 14 项入口、皮肤工坊入口、路由短名与搜索命令层） |
| `src/data/` | 结构化静态元数据：社区俗称与旧译词典（`pokemonAliases.ts`）、39 款游玩版本真理源（`gameVersions.ts`）、冠军配队模板与对战道具映射 |
| `src/styles/` | 多皮肤纯 CSS/SVG 光学微肌理层（`skins.css`），与 `src/lib/skins.ts` 协同实现明暗极性与外观层双轴解耦 |
| `src/components/` | 全局壳层（`PokedexFrame`）、四方互斥弹窗（`AbilityDetailDialog`、`MoveDetailDialog`、`ItemDetailDialog`、`NatureMatrixDialog`）、皮肤工坊（`SkinGalleryDialog`）与备份弹窗（`BackupRestoreDialog`）、道具获取途径与双栏列表预览（`items/ItemAcquisitionPanel`、`items/ItemListPreview`、`GameVersionPillSelect`）、统一图标与动效组件（`MediaImage`、`battle/AssetImage`、`ItemIcon`、`TypeIcon`、`SkinPokeballBadge`、`PokeballCatchBadge`、`QuickPageScrubber`、`AudioControls`、`TypeBadge`）及液态玻璃组件库（含 `GlassPopup` / `GlassPopover` 原生 `grow` 生长扩展与零尺寸画布收口） |
| `src/components/detail/` | 详情页模块：`HeroViewport`、`ProfileTab`、`BattleTab`（含三层推荐性格控件）、`MovesTab`（Gen 7–9 分版本隔离与去重对照）、`EvolutionTab`、`DistributionTab`（地区图鉴正序直达收集中心）、`LoreTab`、`GalleryTab` |
| `src/components/battle/` | 对战工坊四板块组件：克制打手、Boss 攻坚抽屉、打击面体检与 `team/` 冠军配队全链路（含 Showdown 分享导入导出） |
| `src/hooks/` | 业务 Hooks：图鉴数据加载（`usePokedexData`）、双轴明暗主题与皮肤（`useTheme`）、训练家收藏/收服/异色/形态进度（`useTrainerProgress`） |
| `src/lib/` | 引擎与底层服务：皮肤与主题（`skins`、`theme`）、招式分版本视图模型（`moveTableModel`）、三层推荐性格引擎（`natureRecommender`）、野外奇遇文案引擎（`scanEncounter`）、道具获取途径水合与筛选引擎（`itemAcquisitions`）、离线拼音与多形态检索（`pinyinMatch`、`pokemonSearch`、`battleRosterSearch`）、招式反查与 2–3 步跨蛋群遗传链（`moveLookup`）、对战与配队引擎（`battleEngine`、`teamBuilderEngine`、`showdownCodec`）、捕获率/培育/性格/列表预览引擎（`catchRateEngine`、`breedingEngine`、`natures`、`itemListHelpers`）、游玩版本上下文与全站备份（`gameContext`、`backupManager`）、媒体缓存与浏览器 ZIP 导入 |
| `electron/` | Electron 桌面端入口（`main.mjs`，含外观与底色持久化防冷启动黑闪）、预加载桥接（`preload.mjs`）与内置固定端口本地 HTTP 媒体服务（`mediaServer.mjs`，挂载 `battle-media-manifest.json` 与 `item-media-manifest.json`） |
| `shared/` | Web/Node/Electron 共用的媒体索引规范（`mediaRegistry.mjs`，含 `trainer`/`badge`/`item` 三类资产）、ZIP 图包导入逻辑（`mediaPackImporter.mjs`）与受控白名单资产代理（`assetMedia.mjs`） |
| `public/data/` | 全量离线文本资料与媒体清单：总索引 `pokedex-index.json`（严格 24 键规范地区图鉴）、1,025 份详情 `pokemon/`（含分版本 `game` 归属招式表）、特性/招式/习得倒排/蛋亲本、性格薄荷（`natures.json`）、道具（`items.json`，771 项）、获取途径（`item-acquisitions.json`，771 项 / 934.2 KB）、招式机（`tm-catalog.json`）、24 份官方地区图鉴（`regional-dexes.json`）、20 组双版本限定（`version-exclusives.json`）、进化与 EV 索引（`evolution-index.json`、`ev-yields.json`）、对战典藏库、小游戏题库及双资产清单（`battle-media-manifest.json`、`item-media-manifest.json` 767 项） |
| `scripts/` | 离线数据提取、源数据修复与校验门禁（`extract_52poke.py` 含 `--moves-only` 模式、`sync_regional_dex_fields.py`、`build_item_acquisitions.py`、`patch_exp_and_held_items.py`、`build_*.py`、`verify_data.py`、`verify_battle_data.py`）、图包构建/校验（`build-image-pack.mjs`、`verify_pack.mjs`）及 macOS 图标生成 |
| `tests/` | **51 套 / 182 项**自动化单元测试（新增 `moveTableModel`、`itemAcquisitions`、`natureRecommender`、`scanEncounter`、`skinsTheme`，并覆盖对战、冠军配队、俗称拼音检索、性格、捕获率、备份与 Showdown、道具/TM/图标清单与双端管道、地区与限定、进化/培育/多步遗传链及道具列表预览） |

---

## 三、核心数据流

### 1. 离线文本数据、双轴外观与状态联动流
1. **首屏轻载**：应用启动时仅加载 `public/data/pokedex-index.json` 与 `meta.json`，确保首页秒开；其余所有大型百科数据集（招式、特性、道具、独立获取途径 `item-acquisitions.json`、招式机、地区图鉴、版本限定、进化索引、EV 索引、对战典藏）均由各模块按需懒加载并做内存单例/WeakMap 缓存。
2. **双轴皮肤持久化与冷启动防闪**：`skins.ts` 与 `theme.ts` 将 `data-theme`（严格锁定 `light`/`dark`）与 `data-skin` / 唯一 `skin-*` 类名解耦；Web 首屏脚本与 Electron 主进程持久化底色联动，消除浅色模式冷启动黑闪。
3. **四方百科互斥、分版本招式与全局游玩版本联动**：
   - 特性、招式、道具、性格矩阵四大全局弹窗通过统一窗口事件（`ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT`）实现双向互斥，确保同屏弹窗数恒为 1；
   - `gameContext.ts` 维护全局「当前游玩版本」状态，基于 `useSyncExternalStore` 实时联动首页地区图鉴/独占徽章、详情页分布指引与地区编号高亮、详情页 `moveTableModel.ts` 分版本招式定位、道具获取途径版本聚焦以及收集中心。
4. **全站存档备份与事务回滚**：`backupManager.ts` 统一聚合进度/异色/形态、24 支队伍、猜谜战绩、主题/皮肤/详情页属性氛围联动与游玩版本，导入前执行严格校验预览，支持智能合并与完整覆盖，写入异常时自动全量回滚（向后兼容旧版备份）。

### 2. 双端图片、道具图标与音频媒体流
1. 前端统一通过 `MediaImage`（宝可梦与多形态）、`AssetImage`（训练家立绘与徽章）、`ItemIcon`（767 项清单道具高清图标 + 9 大分类矢量降级）、`TypeIcon`（18 属性纯内联矢量图标，零网络请求）与 `AudioControls` 发起展示与播放，并订阅 `mediaPackVersion` 实现导入新图包后的热刷新。
2. **Electron 桌面端**：
   - 生产态由 `electron/mediaServer.mjs` 在固定优先端口提供静态页面（`/data/*.json` 使用 `no-cache` 确保升级即时生效）与 3 级媒体代理；
   - 查询严格按 **已导入离线图包（`imported-media`） → 本地磁盘缓存（`media-cache`） → 多清单白名单受控回源并魔数校验落盘** 顺序命中；
   - 图包导入、缓存统计、外观底色持久化与清理经 `preload.mjs` 暴露的最小化 IPC 通道执行。
3. **Web 浏览器端**：
   - 开发态由 `vite.config.ts` 中间件复用同套 `shared/` 逻辑；
   - 纯浏览器部署支持 `zipBrowserImporter.ts` 直接解析本地 ZIP 图包（含宝可梦、形态、`trainer`、`badge`、`item` 全白名单）写入浏览器 Cache Storage 并无网优先读取。

### 3. 离线资料与图包生产链路
- **文本与清单提取**：本机 52poke 离线归档 → `scripts/extract_52poke.py`（已合入 `expAt100`、野生携带清洗与地区图鉴对齐，支持 `--moves-only`）、`build_*.py`、`build_item_acquisitions.py`、`sync_regional_dex_fields.py` → `public/data/*.json` → `scripts/verify_data.py` 与 `scripts/verify_battle_data.py` 执行全表完整性、地区图鉴零脏键、招式版本化与 100% 跨表外键门禁。
- **离线图片包增量构建**：`forms-media-ids.json` + `battle-media-manifest.json` + `item-media-manifest.json`（767 项） → `scripts/build-image-pack.mjs`（支持 `--reuse-pack` 增量复用与 macOS `.DS_Store` 过滤、原子替换）→ `packs/pokemon-all-images-gen1-9.zip`（既有基础包 13,155 张含 719 项道具图标，按需重打可增量补齐新增 48 项至 **13,203 张**）→ `scripts/verify_pack.mjs` 校验 ZIP 完整性、全量覆盖率与随机魔数抽检。

---

## 四、关键安全与视觉约束边界

- **Electron 窗口与协议隔离**：`preload.mjs` 仅暴露白名单 IPC；外部链接经协议校验（`http:` / `https:` / `mailto:`）交由系统浏览器打开。
- **路径穿越与回源白名单防护**：本地媒体服务与图包导入器强制执行基准目录前缀校验（`isSafeChild`）与 manifest 级 HTTPS 域名白名单校验，并过滤 `.tmp`、`.DS_Store` 与 `__MACOSX/*`。
- **并发导入保护**：主进程维护导入锁（`isImportingPack`），防止导入过程中并发清理损坏目录。
- **液态玻璃零嵌套红线**：顶栏永久锁死 3 块固定液态玻璃，所有弹窗与浮层内容区严格采用原生轻 DOM 元素（`[data-glass-host]` 内部嵌套数为 0），杜绝 WebGL2 玻璃透视穿帮与过度 GPU 采样。
