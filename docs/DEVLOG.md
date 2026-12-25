# 开发日志（DEVLOG）

本日志按时间倒序记录「宝可梦液态玻璃图鉴」的研发里程碑、工程设计取舍与问题排查复盘。

> **维护约定**：每次完成阶段性功能、重要重构或解决典型疑难问题时，在顶部新增一条日期记录，聚焦「做了什么、为什么这么做、踩了什么坑/怎么解的」。

---

## 2026-12-25 — v1.0.0 正式版封版、工程文档化与 Git 基线建立

### 完成事项
- **工程化与版本基线**：初始化项目 Git 仓库，补充 Python 字节码缓存忽略规则（`__pycache__/`、`*.pyc`），避免非必要缓存文件进入版本库；完成 `v1.0.0` 首次全量提交并打上正式版本标签。
- **文档体系建设**：建立 6 份核心工程文档（`README.md`、`CHANGELOG.md`、`docs/RELEASE_NOTES_v1.0.0.md`、`docs/DEVLOG.md`、`docs/ARCHITECTURE.md`、`docs/ROADMAP.md`），让项目具备可持续迭代和交接的基础。

### v1.0.0 研发阶段回顾

#### 1. 全量离线资料管道（1–9 世代，1,025 只）
- 通过 `scripts/extract_52poke.py` 从本地 52poke 百科归档提取 1,025 只宝可梦的结构化数据，拆分为轻量索引（`pokedex-index.json`）、覆盖率元信息（`meta.json`）以及按编号切分的独立详情文件（`public/data/pokemon/`），兼顾首屏加载速度与详情完整性。
- 编写 `scripts/verify_data.py` 对核心字段覆盖率做自动化验收，确认种族值、招式、特性、图鉴描述、分布与进化节点达到 100% 覆盖。

#### 2. 液态玻璃交互与双端统一界面
- 基于 React 19 + TypeScript + Vite 6 + Tailwind CSS 4 构建前端，并集成 `bilalgursen/liquid-glass` 实现 WebGL2 折射与弹簧动效控件；针对安全控件与基础样式做了本地封装适配（`liquid-glass-safe-controls.tsx`、`liquid-glass-base.css`）。
- 首页实现网格/表格双视图与多维组合筛选；详情页按 8 个独立标签组件拆分并采用路由懒加载；对比页支持双槽位实时检索与六维数据直观对照。

#### 3. 离线图包与双端媒体服务设计
- **关键取舍**：全量 1–9 世代高清图片压缩包体积约 1.5GB，若直接放入 Git 仓库或应用安装包，会导致仓库膨胀与分发困难。因此采用「代码/文本资料随库分发 + 图片包外置按需导入」的架构：
  - 将 `packs/*.zip` 写入 `.gitignore` 和 `electron-builder.yml` 排除项；
  - 抽象出 `shared/mediaRegistry.mjs` 与 `shared/mediaPackImporter.mjs`，供 Electron 本地媒体服务（`electron/mediaServer.mjs`）和图包脚本复用；
  - Web 端同步实现 `src/lib/zipBrowserImporter.ts`，使纯浏览器环境也能直接导入离线 ZIP 图包。
- 开发态与生产态目录隔离：Electron 开发态与 Vite 共享 `.cache/imported-media`，生产态写入系统用户数据目录 `userData/imported-media`，避免污染项目工作区。

#### 4. macOS 桌面端打包与图标生成
- 通过 `scripts/generate_icons.swift` 生成桌面端应用图标资源（`build/icon.png`、`build/icon.icns`），并在 `electron-builder.yml` 中配置 macOS DMG 与 ZIP 双格式产物输出。

---

## 后续记录模板（复制使用）

```markdown
## YYYY-MM-DD — 本次变更主题

### 完成事项
- ...

### 设计取舍 / 踩坑复盘
- **问题现象**：...
- **根因分析**：...
- **解决方案**：...
```
