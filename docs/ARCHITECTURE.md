# 系统架构与数据流说明（ARCHITECTURE）

本文档说明「宝可梦液态玻璃图鉴」的整体分层、Web 与 Electron 双端运行机制、离线数据管道以及媒体缓存/图包加载链路（已同步至 `v1.2.0`）。

---

## 一、总体分层架构

```mermaid
flowchart TB
    subgraph UI["前端界面层（React 19 + TypeScript + Tailwind CSS 4）"]
        Frame["全局壳层 PokedexFrame（3 块固定玻璃顶栏、14 项探索宫格、6 层 ⌘K 搜索、系统菜单与备份）"]
        Dialogs["四方互斥全局弹窗（特性 / 招式 / 道具 / 5×5 性格薄荷矩阵）+ 全站备份恢复弹窗"]
        CorePages["核心浏览页（HomePage / PokemonDetailPage / ComparePage）"]
        WikiPages["全量百科页（ItemsPage 双栏列表预览 / AbilitiesPage / EvolutionsPage）"]
        ToolPages["对战与培育收集工坊（BattleWorkshopPage 含冠军配队 / MovesWorkshopPage / CatchCalculatorPage / BreedingWorkshopPage / CollectionHubPage / QuizPage）"]
        Glass["液态玻璃组件层（WebGL2 折射 + 弹簧物理 + 零嵌套轻 DOM 约束）"]
    end

    subgraph State["状态、引擎与数据访问层（src/hooks & src/lib & src/config）"]
        Nav["导航与命令注册表 navigation.ts + 离线拼音/俗称引擎 pinyinMatch / pokemonAliases"]
        DataLoader["按需懒加载与缓存（dataLoader / itemsLoader / natures / breedingEngine / gameContext）"]
        Engines["核心业务引擎（pokemonSearch / moveLookup 多步遗传链 / battleEngine / teamBuilderEngine / catchRateEngine / showdownCodec / itemListHelpers）"]
        Storage["本地持久化与备份（storage 含异色形态 / teamStorage / quizStorage / gameContext / backupManager）"]
        MediaClient["双端媒体适配（mediaCache / zipBrowserImporter / MediaImage / AssetImage / ItemIcon / speech）"]
    end

    subgraph Runtime["双端运行适配层"]
        WebVite["Web 端：Vite 开发/静态托管 + 浏览器直导 ZIP"]
        ElectronMain["桌面端：Electron Main + Preload IPC"]
        MediaServer["本地 HTTP 媒体服务 electron/mediaServer.mjs（固定端口 + 静态 no-cache）"]
    end

    subgraph Shared["共享协议与离线资产"]
        SharedMedia["共享模块 shared/（mediaRegistry / mediaPackImporter / assetMedia 多清单白名单代理）"]
        StaticData["离线文本资料 public/data/（总索引 + 1025 详情 + 特性/招式/道具/TM/性格/地区/限定/进化/EV/对战/题库）"]
        LocalMedia["离线图包与缓存目录（13,155 张图，含立绘/多形态/训练家/徽章/719 道具图标）"]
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
| `src/config/` | 声明式全站导航与命令直达注册表（`navigation.ts`，统一驱动探索宫格 14 项入口、路由短名与搜索命令层） |
| `src/data/` | 结构化静态元数据：社区俗称与旧译词典（`pokemonAliases.ts`）、39 款游玩版本真理源（`gameVersions.ts`）、冠军配队模板与对战道具映射 |
| `src/components/` | 全局壳层（`PokedexFrame`）、四方互斥弹窗（`AbilityDetailDialog`、`MoveDetailDialog`、`ItemDetailDialog`、`NatureMatrixDialog`）、备份弹窗（`BackupRestoreDialog`）、双栏道具列表预览（`items/ItemListPreview`）、统一图标与媒体组件（`MediaImage`、`battle/AssetImage`、`ItemIcon`、`QuickPageScrubber`、`AudioControls`、`TypeBadge`）及液态玻璃组件库 |
| `src/components/detail/` | 详情页模块：`HeroViewport`、`ProfileTab`、`BattleTab`、`MovesTab`、`EvolutionTab`、`DistributionTab`、`LoreTab`、`GalleryTab` |
| `src/components/battle/` | 对战工坊四板块组件：克制打手、Boss 攻坚抽屉、打击面体检与 `team/` 冠军配队全链路（含 Showdown 分享导入导出） |
| `src/hooks/` | 业务 Hooks：图鉴数据加载（`usePokedexData`）、明暗主题（`useTheme`）、训练家收藏/收服/异色/形态进度（`useTrainerProgress`） |
| `src/lib/` | 引擎与底层服务：离线拼音与多形态检索（`pinyinMatch`、`pokemonSearch`、`battleRosterSearch`）、招式反查与 2–3 步跨蛋群遗传链（`moveLookup`）、对战与配队引擎（`battleEngine`、`teamBuilderEngine`、`showdownCodec`）、捕获率/培育/性格/列表预览引擎（`catchRateEngine`、`breedingEngine`、`natures`、`itemListHelpers`）、游玩版本上下文与全站备份（`gameContext`、`backupManager`）、媒体缓存与浏览器 ZIP 导入 |
| `electron/` | Electron 桌面端入口（`main.mjs`）、预加载桥接（`preload.mjs`）与内置固定端口本地 HTTP 媒体服务（`mediaServer.mjs`，挂载 `battle-media-manifest.json` 与 `item-media-manifest.json`） |
| `shared/` | Web/Node/Electron 共用的媒体索引规范（`mediaRegistry.mjs`，含 `trainer`/`badge`/`item` 三类资产）、ZIP 图包导入逻辑（`mediaPackImporter.mjs`）与受控白名单资产代理（`assetMedia.mjs`） |
| `public/data/` | 全量离线文本资料与媒体清单：总索引 `pokedex-index.json`、1,025 份详情 `pokemon/`、特性/招式/习得倒排/蛋亲本、性格薄荷（`natures.json`）、道具与招式机（`items.json`、`tm-catalog.json`）、24 份官方地区图鉴（`regional-dexes.json`）、20 组双版本限定（`version-exclusives.json`）、进化与 EV 索引（`evolution-index.json`、`ev-yields.json`）、对战典藏库、小游戏题库及双资产清单（`battle-media-manifest.json`、`item-media-manifest.json`） |
| `scripts/` | 离线数据提取、源数据修复与校验门禁（`extract_52poke.py`、`patch_exp_and_held_items.py`、`build_*.py`、`verify_data.py`、`verify_battle_data.py`）、图包构建/校验（`build-image-pack.mjs`、`verify_pack.mjs`）及 macOS 图标生成 |
| `tests/` | 44 套 / 150 项自动化单元测试（覆盖对战、冠军配队、俗称拼音检索、性格、捕获率、备份与 Showdown、道具/TM/图标清单与双端管道、地区与限定、进化/培育/多步遗传链及道具列表预览） |

---

## 三、核心数据流

### 1. 离线文本数据与状态联动流
1. **首屏轻载**：应用启动时仅加载 `public/data/pokedex-index.json` 与 `meta.json`，确保首页秒开；其余所有大型百科数据集（招式、特性、道具、招式机、地区图鉴、版本限定、进化索引、EV 索引、对战典藏）均由各模块按需懒加载并做内存单例缓存。
2. **四方百科互斥与全局游玩版本联动**：
   - 特性、招式、道具、性格矩阵四大全局弹窗通过统一窗口事件（`ENCYCLOPEDIA_ACTIVE_CHANGED_EVENT`）实现双向互斥，确保同屏弹窗数恒为 1；
   - `gameContext.ts` 维护全局「当前游玩版本」状态，基于 `useSyncExternalStore` 实时联动探索宫格、首页地区图鉴/独占徽章、详情页分布指引与收集中心。
3. **全站存档备份与事务回滚**：`backupManager.ts` 统一聚合进度/异色/形态、24 支队伍、猜谜战绩、主题与游玩版本，导入前执行严格校验预览，支持智能合并与完整覆盖，写入异常时自动全量回滚。

### 2. 双端图片、道具图标与音频媒体流
1. 前端统一通过 `MediaImage`（宝可梦与多形态）、`AssetImage`（训练家立绘与徽章）、`ItemIcon`（719 项道具高清图标 + 9 大分类矢量降级）与 `AudioControls` 发起请求，并订阅 `mediaPackVersion` 实现导入新图包后的热刷新。
2. **Electron 桌面端**：
   - 生产态由 `electron/mediaServer.mjs` 在固定优先端口提供静态页面（`/data/*.json` 使用 `no-cache` 确保升级即时生效）与 3 级媒体代理；
   - 查询严格按 **已导入离线图包（`imported-media`） → 本地磁盘缓存（`media-cache`） → 多清单白名单受控回源并魔数校验落盘** 顺序命中；
   - 图包导入、缓存统计与清理经 `preload.mjs` 暴露的最小化 IPC 通道执行。
3. **Web 浏览器端**：
   - 开发态由 `vite.config.ts` 中间件复用同套 `shared/` 逻辑；
   - 纯浏览器部署支持 `zipBrowserImporter.ts` 直接解析本地 ZIP 图包（含宝可梦、形态、`trainer`、`badge`、`item` 全白名单）写入浏览器 Cache Storage 并无网优先读取。

### 3. 离线资料与图包生产链路
- **文本与清单提取**：本机 52poke 离线归档 → `scripts/extract_52poke.py`、`build_*.py`、`patch_exp_and_held_items.py` → `public/data/*.json` → `scripts/verify_data.py` 与 `scripts/verify_battle_data.py` 执行全表完整性与 100% 跨表外键门禁。
- **离线图片包增量构建**：`forms-media-ids.json` + `battle-media-manifest.json` + `item-media-manifest.json` → `scripts/build-image-pack.mjs`（支持 `--reuse-pack` 增量复用与 macOS `.DS_Store` 过滤、原子替换）→ `packs/pokemon-all-images-gen1-9.zip`（13,155 张）→ `scripts/verify_pack.mjs` 校验 ZIP 完整性、全量覆盖率与随机魔数抽检。

---

## 四、关键安全与视觉约束边界

- **Electron 窗口与协议隔离**：`preload.mjs` 仅暴露白名单 IPC；外部链接经协议校验（`http:` / `https:` / `mailto:`）交由系统浏览器打开。
- **路径穿越与回源白名单防护**：本地媒体服务与图包导入器强制执行基准目录前缀校验（`isSafeChild`）与 manifest 级 HTTPS 域名白名单校验，并过滤 `.tmp`、`.DS_Store` 与 `__MACOSX/*`。
- **并发导入保护**：主进程维护导入锁（`isImportingPack`），防止导入过程中并发清理损坏目录。
- **液态玻璃零嵌套红线**：顶栏永久锁死 3 块固定液态玻璃，所有弹窗与浮层内容区严格采用原生轻 DOM 元素（`[data-glass-host]` 内部嵌套数为 0），杜绝 WebGL2 玻璃透视穿帮与过度 GPU 采样。
