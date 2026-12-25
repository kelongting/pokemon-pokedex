# 宝可梦液态玻璃图鉴（Pokemon Pokedex Desktop）

> **当前版本**：`v1.0.0`（正式版）  
> **覆盖范围**：全国图鉴 第 1–9 世代，全量 **1,025** 只宝可梦离线资料  
> **运行形态**：Web 网页端 + Electron 桌面端（已配置 macOS DMG / ZIP 打包）

一套融合 **Apple 风格液态玻璃交互（WebGL2 折射与弹簧物理）** 与 **全量离线图鉴资料库** 的宝可梦图鉴应用。支持全世代高速检索、多维度筛选、详细档案查阅、双宝可梦深度对比、训练家收集进度记录，以及离线高清图包与本地媒体缓存管理。

---

## 核心特性

- **1–9 世代全量离线资料（1,025 只）**
  - 内置从 52poke 百科归档（2026-09-27）提取并校验的结构化离线数据，涵盖全国/地区编号、中英日名称、属性、种族值、属性相克、特性、招式表、分布/获取方式、图鉴描述、进化链与设定考据。
  - 核心字段覆盖率：种族值、招式、特性、进化链、图鉴描述、地区图鉴与名称考据均达 **100%**；属性相克 **99.90%**，来源考据 **99.71%**，衍生作品 **97.56%**，动画登场 **89.07%**，冷知识 **49.17%**。
- **液态玻璃视觉与多模式浏览**
  - 集成 `bilalgursen/liquid-glass` 液态玻璃组件体系，支持明/暗主题无缝切换。
  - 首页支持网格卡片与数据表格双视图切换、分页浏览（每页 48 只），支持按世代、属性、特殊标签、收集进度筛选，以及按编号、总种族值与六维单项排序。
  - 全局多语言搜索（中文、英文、日文、全国编号）。
- **八大模块详细档案页**
  - **视觉主屏（Hero）**：立绘/形态展示、语音播报（叫声/朗读）与状态灯效。
  - **基础档案（Profile）**、**对战数据（Battle）**、**招式列表（Moves）**、**进化链（Evolution）**、**分布与获取（Distribution）**、**设定与考据（Lore）**、**图鉴画廊（Gallery）**。
- **宝可梦深度对比页**
  - 支持任意选择两只宝可梦进行六维种族值、属性相克、基础信息与语音播放的并排对比。
- **训练家收集进度**
  - 本地持久化记录收藏（喜爱）与已捕获状态，支持在首页快速筛选已捕获/未捕获/收藏目标。
- **离线图包与本地媒体服务**
  - 桌面端内置本地 HTTP 媒体服务，Web 端支持浏览器直导 ZIP 图包；支持离线图包导入、体积统计与缓存一键清理，无需将 1.5GB 图片包塞入代码仓库。

---

## 快速开始

### 环境要求

- Node.js 20+（推荐 LTS）与 npm
- Python 3.10+（仅在重新运行百科提取或数据校验脚本时需要）

### 安装依赖

```bash
npm install
```

### 启动开发模式

```bash
# 方式一：仅启动 Web 网页端（默认 http://localhost:5173）
npm run dev

# 方式二：同时启动 Web 开发服务与 Electron 桌面窗口
# 终端 1
npm run dev
# 终端 2
npm run electron:dev
```

### 构建与桌面端打包

```bash
# 类型检查
npm run typecheck

# 构建 Web 生产产物（输出到 dist/）
npm run build

# 以生产模式运行 Electron 桌面端（需先执行 npm run build）
npm run electron:start

# 打包 macOS 安装包（DMG + ZIP，输出到 release/）
npm run dist:mac
```

---

## 离线图片包与数据脚本

为保持代码仓库轻量，体积约 1.5GB 的离线高清图片包（`packs/*.zip`）默认不提交到 Git 仓库。

- **在应用中导入图包**：点击顶部导航栏的媒体/图包管理入口，选择本地 ZIP 图包即可导入；Electron 生产态会存入应用用户数据目录，开发态与 Vite 共用 `.cache/imported-media`。
- **重新构建或校验图包**：
  - `npm run pack:images`：构建全量图片包（preset=all）
  - `npm run pack:images:core`：构建核心图片包（preset=core）
  - `node scripts/verify_pack.mjs`：校验生成的图包完整性
- **数据提取与校验**：
  - `python3 scripts/extract_52poke.py`：从本地百科归档提取 1,025 只宝可梦结构化数据
  - `python3 scripts/verify_data.py`：校验 `public/data/` 下所有数据字段覆盖率与一致性

---

## 项目文档索引

| 文档 | 说明 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 项目协作规范、季度分级记录门槛与发版联动流程 |
| [CHANGELOG.md](CHANGELOG.md) | 遵循 Keep a Changelog 规范的版本变更总记录 |
| [docs/RELEASE_NOTES_v1.0.0.md](docs/RELEASE_NOTES_v1.0.0.md) | 正式版本 v1.0.0 发布说明与验收清单 |
| [docs/DEVLOG.md](docs/DEVLOG.md) | 研发历程与关键问题复盘日志 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 系统架构、双端运行机制与数据流说明 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | v1.1 及后续版本迭代规划 |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | 第三方开源组件许可声明 |

---

## 开源致谢与版权声明

- 液态玻璃组件基于 `bilalgursen/liquid-glass`（MIT License），详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 宝可梦相关名称、图像与设定版权归 The Pokémon Company / Nintendo / Creatures / GAME FREAK 所有，本项目仅用于个人学习、资料检索与技术研究。
