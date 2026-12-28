# AGENTS.md — 宝可梦液态玻璃图鉴项目协作与研发规范

本文件为本项目（`pokemon-pokedex-desktop`）的 AI Agent 与开发者协作约束。凡是在本仓库进行开发、修复、重构、文档维护或 Git 提交，必须遵循以下规则。

---

## 一、项目速览与红线约束

- **项目形态**：React 19 + TypeScript + Vite 6 + Tailwind CSS 4 + Electron 45 + Capacitor 7 三端应用（Web 网页端 + macOS 桌面端 + Android 移动端），内置 1–9 世代共 1,025 只宝可梦离线资料。
- **严禁提交大文件与运行缓存**：
  - 禁止将 `packs/*.zip`（约 1.9GB 离线图包）、`node_modules/`、`dist/`、`dist-android/`、`release/`、`release-android/`、`android/app/src/main/assets/public/`、`android/.gradle/`、`android/app/build/`、`android/local.properties`、`*.jks`、`*.keystore`、`keystore.properties`、`test-artifacts/`、`.cache/`、`__pycache__/`、`.DS_Store` 纳入 Git。
  - 若新增脚本或构建产物目录，须先检查并更新 `.gitignore`。
- **三端兼容意识**：
  - 改动媒体加载、图包导入、本地缓存或存储逻辑时，必须同时兼顾 Web 浏览器端（`src/lib/zipBrowserImporter.ts`）、Electron 桌面端（`electron/main.mjs`、`electron/mediaServer.mjs`、`shared/`）与 Android 移动端（`src/lib/androidBridge.ts`、`android/app/src/main/java/...`）。
- **验证先于汇报**：
  - 涉及 TypeScript / 前端代码改动后，提交前应通过 `npm run typecheck`、`node --test tests/*.test.ts` 与 `npm run build` 验证无类型、测试与构建错误；若触及 `android/` 原生代码，还应通过 `./android/gradlew -p android :app:testDebugUnitTest`；涉及数据提取脚本改动后，应运行 `python3 scripts/verify_data.py` 校验字段覆盖率。

### 三端协作铁律（含安卓端必读）

1. **身份硬隔离，严禁按窗口宽度猜平台**：安卓专属布局、紧凑视图与样式覆写必须以 `isAndroidApp()` 或 `:root[data-android-app='true']` 为唯一门控，严禁使用媒体查询断点或窗口宽度替代，确保 Web 窄屏与桌面端外观零变动。
2. **桌面端零污染红线**：非桌面端需求严禁修改 `electron/`、`electron-builder.yml`、`vite.config.ts`；`@capacitor/*` 仅允许位于 `devDependencies`，严禁进入 `dependencies` 或打入 macOS `app.asar`。
3. **功能入口与筛选双端同步**：底层数据、算法与存储写一套三端共享；新增功能页须同步挂接桌面导航与安卓 `/tools` 工具页（或底部导航）；修改既有页面筛选或排序项须同步维护桌面区与安卓 `AndroidFilterSheet` 底部抽屉（若用户明确要求暂缓安卓适配，须在交付汇报中显式说明）。
4. **系统能力与移动端性能守则**：新弹窗或全屏抽屉必须接入 `useBackHandler` 全局返回栈；文件导出/分享走统一跨端安全导出（禁止裸用 `<a download>`）；音频与外链走既有封装（`src/lib/speech.ts` 等）；列表卡片禁止堆砌重度实时 `backdrop-blur` 或高频 WebGL 玻璃实例；宽表格与长按钮组必须包裹横向滚动容器防溢出。
5. **安卓构建环境铁律**：禁止在含中文或非 ASCII 字符的路径下执行 Android Gradle 构建（须使用纯英文项目路径或纯英文独立 worktree）；前端与安卓构建须使用 Node 22 LTS 与 JDK 21。
6. **多端回归门禁**：涉及共享页面、存储或媒体层改动时，完成代码后须核验前端全量测试、Web/桌面端无安卓组件渗漏及安卓端对应视图正常。

---

## 二、变更记录分级规则（核心）

为了避免文档被无意义的流水账淹没，同时确保每次正式发版都能直接汇总出高质量的更新说明，**严格执行“大改必记、小修不记”原则**。

### 1. 必须记录的四类变更（仅限达到“实质性影响”的改动）

| 分类标签 | 适用场景（满足任一即记） |
| --- | --- |
| **新增功能** | 新增页面、核心模块、重要筛选/分析能力、新工具脚本、新平台打包支持 |
| **优化功能** | 显著提升加载速度、渲染帧率、离线缓存体验、交互流畅度或重构核心流程 |
| **修改功能** | 调整既有功能逻辑、数据结构、界面布局方案、交互方式或配置规范 |
| **修复 Bug** | 修复功能失效、数据错误、崩溃白屏、图包导入失败、双端兼容异常等影响正常使用的大功能问题 |

### 2. 明确不记录的范围（不要写入文档）

以下“小修小补”直接留在 Git 提交记录即可，**不要**写入开发日志或变更日志：
- 单个错别字、标点修正、文案措辞微调；
- 纯代码格式化、注释整理、未改变行为的变量重命名；
- 几个像素的样式微调、无感知的零碎 CSS 调整；
- 临时调试代码、探索性尝试及随即回退的改动。

---

## 三、按季度归档与发版联动流程

每次完成**达到记录门槛**的开发或修复任务后，Agent 应主动（或在提交前）同步更新以下文档，无需等待用户反复提醒：

### 1. 开发日志（`docs/DEVLOG.md`）— 按年度与季度归档
- 按 **年度 + 季度** 倒序组织一级分组，格式统一为：`## YYYY Q1` / `## YYYY Q2` / `## YYYY Q3` / `## YYYY Q4`（例如 `## 2026 Q4`）。
- 同一季度内按日期倒序记录，每条必须标注分类标签（`[新增]` / `[优化]` / `[修改]` / `[修复]`），简明写清：
  - **改动内容**：做了什么（面向用户与产品视角）；
  - **原因 / 复盘**（可选，仅复杂改动或大 Bug 填写）：根因或设计取舍。

### 2. 版本变更日志（`CHANGELOG.md`）— 维护「待发布」缓冲池
- 在 `CHANGELOG.md` 顶部维护 `## [Unreleased]`（待发布）区块，下设固定四个小节：
  - `### 新增功能（Added）`
  - `### 优化功能（Changed / Improved）`
  - `### 修改功能（Modified）`
  - `### 修复 Bug（Fixed）`
- 日常达标改动同步提炼为 1 句精炼条目写入对应小节，**只写面向版本的最终结果，不写过程废话**。

### 3. 正式发版时的一键汇总动作
当用户明确要求发布新版本（例如 `v1.1.0`）时，按以下顺序执行：
1. 将 `CHANGELOG.md` 中 `## [Unreleased]` 里的已积累条目转为正式版本号标题（如 `## [1.1.0] - YYYY-MM-DD`），并清空 `Unreleased` 区块留作下一周期使用；
2. 基于这些条目生成对应版本的发布说明 `docs/RELEASE_NOTES_vX.Y.Z.md`；
3. 同步更新 `package.json` 版本号、`README.md` 中的当前版本标注，以及勾选 `docs/ROADMAP.md` 中已完成的规划项；
4. 若本次迭代改变了核心模块结构或数据流，同步更新 `docs/ARCHITECTURE.md`；
5. 执行 Git 提交并创建对应附注标签（`vX.Y.Z`）。

---

## 四、Git 提交规范建议

提交信息采用简洁的中文约定式格式，方便按历史回溯：
- `feat: ...`（新增功能）
- `perf: ...` / `refactor: ...`（优化功能 / 结构重构）
- `fix: ...`（修复 Bug）
- `docs: ...`（文档更新）
- `chore: ...`（构建、配置、发版等工程事务）
