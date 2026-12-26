# 系统架构与数据流说明（ARCHITECTURE）

本文档说明「宝可梦液态玻璃图鉴」的整体分层、Web 与 Electron 双端运行机制、离线数据管道以及媒体缓存/图包加载链路。

---

## 一、总体分层架构

```mermaid
flowchart TB
    subgraph UI["前端界面层（React 19 + TypeScript + Tailwind CSS 4）"]
        Frame["全局壳层 PokedexFrame（多形态/特性/招式搜索、双百科弹窗、主题、媒体管理）"]
        Home["首页 HomePage（网格/表格、双属性/普梦特性筛选、1317 形态展开）"]
        Detail["详情页 PokemonDetailPage（多形态联动、8 大标签懒加载）"]
        Compare["对比页 ComparePage（跨形态与同物种互比分析）"]
        Moves["招式工坊 MovesWorkshopPage（多招式反查、百科、孵蛋亲本）"]
        Battle["对战工坊 BattleWorkshopPage（克制与打手、Boss 攻坚、打击面体检）"]
        Quiz["小游戏中心 QuizPage（剪影、听声辨宠、冷知识猜谜）"]
        Glass["液态玻璃组件层（WebGL2 折射 + 弹簧物理）"]
    end

    subgraph State["状态、引擎与数据访问层（src/hooks & src/lib）"]
        DataLoader["数据加载器 dataLoader.ts（按需懒加载 + 内存缓存）"]
        Engines["核心引擎（pokemonSearch / moveLookup / battleEngine / encyclopediaBridge）"]
        Progress["训练家进度与战绩 useTrainerProgress / storage.ts"]
        MediaClient["媒体缓存适配 mediaCache.ts / zipBrowserImporter.ts"]
        Speech["语音播报与音频控制 speech.ts"]
    end

    subgraph Runtime["双端运行适配层"]
        WebVite["Web 端：Vite 开发/静态托管 + 浏览器直导 ZIP"]
        ElectronMain["桌面端：Electron Main + Preload IPC"]
        MediaServer["本地 HTTP 媒体服务 electron/mediaServer.mjs（固定端口 + 静态 no-cache）"]
    end

    subgraph Shared["共享协议与本地存储"]
        SharedMedia["共享模块 shared/（mediaRegistry / mediaPackImporter / assetMedia）"]
        StaticData["离线文本资料 public/data/（总索引 + 1025 详情 + 特性/招式/对战/题库）"]
        LocalMedia["离线图包与缓存目录（.cache 或 userData，含立绘与徽章）"]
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
| `src/pages/` | 六大路由页面：`HomePage`（图鉴列表）、`PokemonDetailPage`（详情页）、`ComparePage`（跨形态对比）、`MovesWorkshopPage`（招式工坊）、`BattleWorkshopPage`（对战工坊）、`QuizPage`（小游戏中心） |
| `src/components/` | 全局壳层（`PokedexFrame`）、双百科弹窗（`AbilityDetailDialog`、`MoveDetailDialog`）、对战与媒体组件（`MediaImage`、`battle/AssetImage`、`AudioControls`、`TypeBadge`）及液态玻璃组件 |
| `src/components/detail/` | 详情页 8 个独立标签板块：`HeroViewport`、`ProfileTab`、`BattleTab`、`MovesTab`、`EvolutionTab`、`DistributionTab`、`LoreTab`、`GalleryTab` |
| `src/hooks/` | 业务 Hooks：图鉴数据加载（`usePokedexData`）、明暗主题（`useTheme`）、收藏与捕获进度（`useTrainerProgress`） |
| `src/lib/` | 核心逻辑与工具：离线数据读取、多形态检索（`pokemonSearch`）、招式反查（`moveLookup`）、对战克制与打手引擎（`battleEngine`）、双百科通信桥、本地存储、语音播报、媒体缓存管理与浏览器 ZIP 导入 |
| `electron/` | Electron 桌面端入口（`main.mjs`）、预加载桥接（`preload.mjs`）与内置固定端口本地 HTTP 媒体服务（`mediaServer.mjs`） |
| `shared/` | Web/Node/Electron 共用的媒体索引规范（`mediaRegistry.mjs`）、ZIP 图包导入逻辑（`mediaPackImporter.mjs`）与对战立绘/徽章受控代理（`assetMedia.mjs`） |
| `public/data/` | 离线资料库：总索引 `pokedex-index.json`（含 224 物种 292 额外形态）、`meta.json`、1,025 份详情 `pokemon/`、特性/招式/习得倒排/蛋亲本、对战形态/Boss 典藏/立绘徽章清单与小游戏题库 |
| `scripts/` | 离线数据提取与构建（`extract_52poke.py`、`build_battle_data.py`、`build_quiz_bank.py`）、校验门禁（`verify_data.py`、`verify_battle_data.py`）、图包构建/校验（`build-image-pack.mjs`、`verify_pack.mjs`）及 macOS 图标生成 |
| `tests/` | 自动化单元测试（`battleEngine.test.ts`） |

---

## 三、核心数据流

### 1. 离线文本数据加载流
1. 应用启动时，`usePokedexIndex` 仅加载轻量的 `public/data/pokedex-index.json` 与 `meta.json`，支撑首页秒开、全局搜索与筛选排序。
2. 进入具体宝可梦详情页或对比页选中某只宝可梦时，`dataLoader.ts` 按需拉取 `public/data/pokemon/<id>.json` 并做内存缓存，避免一次性加载 55MB 全量详情。

### 2. 双端图片与音频媒体流
1. 前端统一通过 `MediaImage` / `AudioControls` 和 `mediaCache.ts` 发起媒体请求与状态查询。
2. **Electron 桌面端**：
   - 生产模式下，主进程启动 `electron/mediaServer.mjs` 提供本地静态页面与媒体代理服务；
   - 媒体查询优先命中已导入的离线图包目录（`imported-media`），其次命中本地磁盘缓存（`media-cache`），未命中时按规则拉取并校验魔数后落盘缓存；
   - 图包导入、缓存统计和清理通过 `preload.mjs` 暴露的安全 IPC 通道与主进程通信。
3. **Web 浏览器端**：
   - 开发模式下可通过 Vite 中间件复用本地缓存接口；
   - 浏览器环境支持通过 `zipBrowserImporter.ts` 直接选择本地 ZIP 图包完成解析与导入。

### 3. 离线资料与图包生产链路
- **文本资料更新**：本地百科归档 → `scripts/extract_52poke.py` → 输出 `public/data/` → `scripts/verify_data.py` 校验字段完整度。
- **离线图片包构建**：媒体清单 → `scripts/build-image-pack.mjs`（支持 `core` / `all` 预设）→ 输出 `packs/*.zip` → `scripts/verify_pack.mjs` 校验文件完整性。

---

## 四、关键安全与隔离边界

- **Electron 窗口隔离**：通过 `preload.mjs` 暴露最小化白名单 API，外部链接统一经协议白名单（`http:` / `https:` / `mailto:`）校验后交由系统浏览器打开。
- **路径穿越防护**：本地媒体服务所有文件读写均经过基准目录安全前缀校验（`isSafeChild`），并忽略未完成的 `.tmp` 临时文件。
- **并发导入保护**：主进程维护导入锁（`isImportingPack`），防止图包导入过程中并发执行清理操作导致目录损坏。
