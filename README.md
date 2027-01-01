<div align="center">

<img src="build/icon.png" width="96" height="96" alt="宝可梦液态玻璃图鉴" />

# 宝可梦液态玻璃图鉴

**融合 Apple 风格液态玻璃交互（WebGL2 折射与弹簧物理）与 1–9 世代全量离线资料库的三端宝可梦图鉴**

[![Version](https://img.shields.io/badge/Version-v1.6.0-e11d48?style=flat-square)](https://github.com/kelongting/pokemon-pokedex/releases/latest)
[![Bilibili](https://img.shields.io/badge/Video-Bilibili%204K-fb7299?style=flat-square)](https://www.bilibili.com/video/BV12F2bzZEuA/)
[![Pokédex](https://img.shields.io/badge/Pok%C3%A9dex-Gen%201%E2%80%939%20%C2%B7%201%2C025%20%E5%8F%AA%20%2F%201%2C317%20%E5%BD%A2%E6%80%81-2563eb?style=flat-square)](#%E6%A0%B8%E5%BF%83%E4%BA%AE%E7%82%B9)
[![Platform](https://img.shields.io/badge/Platform-Web%20%C2%B7%20macOS%20%C2%B7%20Windows%20%C2%B7%20Android-0f766e?style=flat-square)](#-%E8%BD%AF%E4%BB%B6%E4%B8%8E%E8%B5%84%E6%BA%90%E4%B8%8B%E8%BD%BD)
[![Data Source](https://img.shields.io/badge/Data%20Source-52poke%20Wiki-f59e0b?style=flat-square)](https://wiki.52poke.com/wiki/%E4%B8%BB%E9%A1%B5)
[![License](https://img.shields.io/badge/License-MIT-16a34a?style=flat-square)](LICENSE)

[立即下载](#-软件与资源下载) · [演示视频](#-演示视频) · [核心亮点](#-核心亮点) · [界面预览](#-界面预览) · [快速开始](#-快速开始) · [离线图包](#-离线高清图包与数据更新) · [项目文档](#-项目文档) · [致谢与声明](#-特别致谢与版权声明)

<br />

<img src="docs/assets/01-home-gallery.webp" alt="宝可梦液态玻璃图鉴全国图鉴大厅" width="920" />

<br />

<sub>🙏 本项目大部分离线资料与百科内容引用整理自 <a href="https://wiki.52poke.com/wiki/%E4%B8%BB%E9%A1%B5"><b>神奇宝贝百科，关于宝可梦的百科全书</b></a>（52poke Wiki），衷心感谢全体百科编者与社区维护者的长期贡献！</sub>

</div>

---

## 🎬 演示视频

<div align="center">

[![观看《我做了一款宝可梦图鉴》B 站 90 秒 4K 完整演示](docs/assets/demo-video-placeholder.webp)](https://www.bilibili.com/video/BV12F2bzZEuA/)

<sub>▶ 点击上方封面或 **[前往 B 站观看《我做了一款宝可梦图鉴》90 秒 4K 完整演示](https://www.bilibili.com/video/BV12F2bzZEuA/)**</sub>

</div>

---

## ⬇️ 软件与资源下载

| 下载方式 | 适用内容与说明 | 直达入口 |
| --- | --- | --- |
| **GitHub Releases（官方直连）** | 提供 **macOS 通用版 DMG**（Apple Silicon + Intel，约 236 MB）、**Windows x64 安装包**（约 129 MB）与 **Android 正式版 APK**（Android 8.0+，约 20 MB）及 SHA-256 校验文件 | [前往最新正式版（v1.6.0）](https://github.com/kelongting/pokemon-pokedex/releases/latest) |
| **夸克网盘（国内高速分流）** | 适合国内高速下载客户端安装包与大容量离线资源 | [打开夸克网盘下载](https://pan.quark.cn/s/88bf826a5fc6) |
| **Web 网页端（本地运行）** | 无需安装客户端，克隆仓库后 `npm install && npm run dev` 即可体验 | [查看快速开始](#-快速开始) |

> [!TIP]
> - **macOS 首次打开**：开源项目未购买苹果开发者签名，若提示“无法验证开发者”，请在「系统设置 → 隐私与安全性」点击“仍要打开”，或在终端执行 `xattr -cr "/Applications/宝可梦液态玻璃图鉴.app"` 后打开。
> - **Windows 首次安装**：开源项目未购买商业代码签名证书，若触发 Windows Defender SmartScreen 提示“Windows 已保护你的电脑”，点击「更多信息 → 仍要运行」即可正常安装。
> - **Android 环境要求**：需 Android 8.0+ 且系统 WebView ≥ Chromium 111。
> - **联网即用与完全离线**：安装后默认联网按需加载图片与叫声；如需 100% 离线高清体验，可在应用内导入离线高清图包。

---

## ✨ 核心亮点

| 维度 | 亮点说明 |
| --- | --- |
| **📚 全世代全量离线档案** | 收录第 1–9 世代 **1,025** 只宝可梦 / **1,317** 个形态、**318** 项特性、**935** 条招式、**771** 项道具、**1,329** 条全世代招式机与 **24** 份官方地区图鉴；核心字段与第 7–9 世代招式版本归属率达 **100.00%**。 |
| **🫧 液态玻璃皮肤与秒搜** | 内置 **6 款纯矢量高定皮肤**（3 浅 + 3 深：初代赤瓷、黑曜夜航、纪念白瓷、洗翠古卷、星晶第零、豪华鎏金）与 **18 属性镂空矢量图标**；顶栏锁定 3 块固定液态玻璃，配合 **16 项全站探索宫格**与 **8 层按需全局秒搜**（内置 2,452 字离线拼音引擎与 692 条俗称/港台旧译词典）。 |
| **🗺️ 地区地图与洗翠刷怪图** | 覆盖正作 14 大地区 **1,268 个**核准地点与 **22 张**精选高清/像素底图（含关都 Switch LGPE 双画布），支持「互动总图 / 原版定位闪烁动图 / 游戏实景图」三态舞台、**洗翠 5 主区 1024×1024 精细刷怪地图**（3,266 刷新点），并与精灵分布、道具获取、招式机全面打通零死链速览抽屉。 |
| **📖 知识百科（三阶渐进阅读）** | 收录 **44 条**核心机制词条（基础与属性、能力与养成、招式与伤害、对战与场控、培育与捕捉），采用“一眼秒懂 → 看清重点 → 深度查证”三阶大白话阅读层次，含 215 条固定修订出处与五方互斥速览抽屉。 |
| **⚔️ 对战工坊与冠军配队** | 集成「克制与打手」「Boss 攻坚（**238** 训练家 / **399** 场招牌战与 7 星太晶）」「打击面体检」「冠军配队（**15** 套机检模板与中英文 Showdown 双向导入导出）」，配套多招式反查、跨蛋群遗传链寻路与双精灵跨形态对比。 |
| **🎒 收集培育与真三端离线** | 提供 24 份地区图鉴与 30 格活体盒位、Gen 1–9 官方捕获率模拟、EV/IV 培育工作台、特殊进化反查、「我是谁？」三合一猜谜与全站 JSON 备份恢复；**Web + macOS Electron + Android Capacitor 7** 三端共享一套核心代码，安卓端内置 15 个 Kotlin 原生模块与 `core + locations` 双槽位 `PKIX` 单容器离线图包引擎。 |

---

## 📸 界面预览

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/02-pokemon-detail.webp" alt="宝可梦详细档案与推荐性格" /><br />
      <b>详细档案 · 种族值与三层离线推荐性格</b><br />
      <sub>支持多形态/异色/雌性/叫声切换、薄荷矩阵反查与分版本隔离招式表</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/03-champion-team.webp" alt="冠军配队与 18 属性防线体检" /><br />
      <b>对战工坊 · 冠军配队与防线红绿灯</b><br />
      <sub>15 套模板与智能配队，实时评估 18 属性联防、打击面与攻速曲线</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/04-boss-challenge.webp" alt="历代 Boss 攻坚与 7 星太晶" /><br />
      <b>Boss 攻坚 · 238 位训练家与 399 场招牌战</b><br />
      <sub>覆盖道馆馆主、四天王、冠军、洗翠强敌与 7 星最强太晶团战</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/05-form-compare.webp" alt="双精灵跨形态对比" /><br />
      <b>双精灵对比 · 超级喷火龙 X vs Y</b><br />
      <sub>任意跨形态并排对照种族值差值条、18 属性防御倍率与特性差异</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/06-items-encyclopedia.webp" alt="道具与招式机百科" /><br />
      <b>道具与招式机百科 · 771 道具与吸顶预览</b><br />
      <sub>支持双视图、游玩版本聚焦、多货币排序与 1,329 条全世代招式机反查</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/07-legendary-cards.webp" alt="全国图鉴属性氛围卡片画廊" /><br />
      <b>全国图鉴画廊 · 属性氛围卡片美学</b><br />
      <sub>18 属性柔和光晕背景、形态徽章、特性标签与快捷收集操作</sub>
    </td>
  </tr>
</table>

<div align="center">
  <br />
  <img src="docs/assets/08-explore-hub.webp" alt="探索全站 16 项功能面板" width="440" /><br />
  <b>全站 16 项功能总览面板</b><br />
  <sub>百科词典、对战与培育工坊、收集与趣味三大分组一站直达（支持 ⌘K / Ctrl+K 全局秒搜）</sub>
</div>

---

<details>
<summary><b>📊 展开查看完整离线数据覆盖率与三端技术明细</b></summary>

<br />

### 1. 宝可梦与百科离线数据基线

- **数据源**：大部分离线数据整理引用自 [神奇宝贝百科，关于宝可梦的百科全书](https://wiki.52poke.com/wiki/%E4%B8%BB%E9%A1%B5)（52poke Wiki）公开离线归档，并经自动化门禁校验（`scripts/verify_data.py`）。
- **核心体量**：
  - 1,025 只宝可梦 / 1,317 个形态（224 物种共 292 个额外形态独立属性/种族值/普梦特性）；
  - 318 项特性、935 条招式、`292,071` 条习得倒排（总计 `350,109` 条招式条目，第 7–9 世代 `game` 归属率 **100.00%**）；
  - 817 物种蛋亲本、25 性格与 21 薄荷、771 项道具（作用覆盖率 `96.76%`，独立获取库 `768/771` / `99.61%`，覆盖 39 个正作版本）、1,329 条全世代招式机（TM/TR/HM）；
  - 24 份官方地区图鉴（严格 24 键零脏键）、20 组双版本限定、527 条进化索引、1,055 条努力值产出。
- **字段覆盖率**：种族值、属性相克、满级经验、招式、特性、进化链、图鉴描述、地区图鉴、蛋群/性别比、捕获率、努力值产出与名称考据均达 **100.00%**；来源考据 **99.71%**，衍生作品 **97.56%**，动画登场 **89.07%**，冷知识 **49.17%**。
- **知识百科（`/wiki`）**：44 条核心机制词条（轻量索引 `84.1 KB`、详情包 `501.6 KB`，独立按需分包），含 61 条速记口诀、132 条场景速例、4 个白话公式块、16 张可折叠对照表、81 条进阶细节与 215 条固定修订出处。

### 2. 地区地图与地点治理（门禁 A–G 全绿）

- **地点主库**：正作 14 大地区 **1,268 个**核准地点（分片总计 `8.29 MB`，总道具 `22,665` 条，全库条件非空率 `91.3%`，商店标价率 `91.9%`，设施地点 `303` 处）。
- **底图与精细刷新图**：22 张精选地区底图（`1.82 MB`，含关都 Switch LGPE 高清主图 + HGSS 边界副图），洗翠 5 主区 **1024×1024** WebP 底图（`1,015.5 KB`）与去重刷怪点（`941.0 KB` / `3,266` 点）。
- **全站地点锚点**：宝可梦分布 `23,131` 条（获得方式总行数 `16,327` 行）、道具获取 `7,916` 条、招式机总库 `981` 条（1,930 处），全量零死链。

### 3. 三端工程与离线媒体架构

- **严格三端硬隔离**：`@capacitor/*` 全部置于 `devDependencies`，安卓专属紧凑布局与 `AndroidFilterSheet` 底部抽屉仅经 `isAndroidApp()` / `:root[data-android-app='true']` 门控，确保 Web 窄屏与 macOS 桌面端零变动。
- **Android 原生层（15 个 Kotlin 模块）**：支持 Android 8.0+ / System WebView ≥ Chromium 111 原生冷启动拦截；`/api/media/*` 5 类资产三级原生拦截（支持 HTTP 206 Range 叫声播放与真实魔数识别）；SAF + 前台服务流式导入 `PKIX` 双槽位（`core` + `locations`）单容器图包（`fsync` 原子切包、实际字节硬熔断）；400 MiB 分桶 LRU 在线缓存；离线中文 TTS 多引擎自动回退与音频焦点管理。
- **离线高清图包体量**：
  - 全量主图包（`packs/pokemon-all-images-gen1-9.zip`）：**15,227 张有效图片 / 1,974.37 MB**（100% STORE 无压缩，含 12,139 张宝可梦立绘/像素/动图与形态官图、175 训练家立绘、122 官方徽章、767 道具图标及 2,024 张地点定位动图与游戏实景图）；
  - 独立地点扩展包（`packs/pokemon-locations-pack.zip`）：**2,024 张 / 159.21 MB**。
  - Web 端支持浏览器直导（含 48 条地点 Blob URL LRU 回收），桌面端散文件增量覆盖，安卓端支持双槽位单容器复用。

</details>

---

## 🚀 快速开始

### 环境要求

- **Node.js 22 LTS** 与 npm（安卓同步与构建还需 JDK 21 + Android SDK，详见 [docs/ANDROID_BUILD.md](docs/ANDROID_BUILD.md)）
- **Python 3.10+**（仅在重新运行百科提取或数据校验脚本时需要）

### 克隆并启动

```bash
git clone https://github.com/kelongting/pokemon-pokedex.git
cd pokemon-pokedex
npm install

# 方式一：启动 Web 网页端（默认 http://localhost:5173）
npm run dev

# 方式二：同时启动 Web 开发服务与 Electron 桌面窗口
# 终端 1
npm run dev
# 终端 2
npm run electron:dev
```

### 校验、构建与三端打包

```bash
# 类型检查与前端构建（输出到 dist/）
npm run typecheck
npm run build

# 运行前端测试
node --test tests/*.test.ts

# 以生产模式启动 Electron 桌面端（需先执行 npm run build）
npm run electron:start

# 打包 macOS 安装包（DMG + ZIP，输出到 release/）
npm run dist:mac

# 安卓端同步与构建（须在纯 ASCII 路径下使用 Node 22 LTS + JDK 21）
npm run android:sync
npm run android:debug
npm run android:release
```

---

## 📦 离线高清图包与数据更新

为保持代码仓库轻量（仅约 30 MB），体积约 **1.97 GB** 的离线高清图包（`packs/*.zip`）与百科原始归档不提交至 Git：

- **默认联网即用**：无需下载图包即可直接运行，图片与叫声会按需在线加载并自动缓存。
- **一键导入实现完全离线**：在应用顶部导航的媒体/图包管理入口（安卓端为设置页）选择本地 ZIP 图包即可导入；Electron 生产态存于应用用户数据目录，开发态与 Vite 共用 `.cache/imported-media`。
- **自行构建与校验图包**：
  ```bash
  npm run pack:images                                   # 全量图片包（preset=all，含地点图）
  npm run pack:images:core                              # 核心图片包（preset=core）
  node scripts/build-image-pack.mjs --preset=locations  # 独立地点扩展包（159.21 MB / 2,024 张）
  node scripts/verify_pack.mjs                          # 校验图包完整性
  ```
- **数据提取与校验**：
  - 百科离线归档目录：`packs/wiki-data/`（不提交到 Git），官方每周归档发布页为 https://github.com/52poke/mwarchiver/releases ，更新步骤见 [packs/wiki-data/README.md](packs/wiki-data/README.md)。
  - `python3 scripts/extract_52poke.py`：从本地百科归档提取 1,025 只宝可梦结构化数据。
  - `python3 scripts/verify_data.py`：校验 `public/data/` 下所有字段覆盖率与门禁一致性。

---

## 📚 项目文档

| 文档 | 说明 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 项目协作规范、三端硬隔离铁律与季度分级记录规则 |
| [CHANGELOG.md](CHANGELOG.md) | 遵循 Keep a Changelog 规范的版本变更总记录（已更新至 `v1.6.0`） |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 系统架构、三端运行机制与数据流说明 |
| [docs/ANDROID_BUILD.md](docs/ANDROID_BUILD.md) | 安卓端可复现构建、签名与真机 T01–T10 验收手册 |
| [docs/DEVLOG.md](docs/DEVLOG.md) | 研发历程与关键问题复盘日志 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 后续版本迭代规划 |
| [docs/RELEASE_NOTES_v1.6.0.md](docs/RELEASE_NOTES_v1.6.0.md) | 正式版本 `v1.6.0` 发布说明（另有 [v1.5.0](docs/RELEASE_NOTES_v1.5.0.md) · [v1.4.0](docs/RELEASE_NOTES_v1.4.0.md) · [v1.3.0](docs/RELEASE_NOTES_v1.3.0.md) · [v1.2.0](docs/RELEASE_NOTES_v1.2.0.md) · [v1.1.0](docs/RELEASE_NOTES_v1.1.0.md) · [v1.0.0](docs/RELEASE_NOTES_v1.0.0.md)） |
| [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) | 第三方开源组件许可声明 |
| [LICENSE](LICENSE) | 本项目 MIT 开源协议 |

---

## 🙏 特别致谢与版权声明

### 数据来源与特别感谢

本项目的大部分离线资料与百科内容——包括第 1–9 世代宝可梦档案与形态数据、特性、招式与习得表、道具与招式机、地区地图与地点数据、进化与培育资料以及知识百科词条等——均整理引用自 **[神奇宝贝百科，关于宝可梦的百科全书](https://wiki.52poke.com/wiki/%E4%B8%BB%E9%A1%B5)**（52poke Wiki）公开离线归档。

衷心感谢 **52poke Wiki** 站方以及历年来所有参与条目编写、翻译、校对、图片整理与离线归档维护的社区贡献者！没有各位的长期积累与无私分享，本项目无法呈现如此详尽的中文宝可梦离线资料库。

- **百科主页**：[神奇宝贝百科，关于宝可梦的百科全书](https://wiki.52poke.com/wiki/%E4%B8%BB%E9%A1%B5)
- **离线归档发布页**：https://github.com/52poke/mwarchiver/releases
- **离线归档说明与版权许可**：[神奇宝贝百科:离线归档](https://wiki.52poke.com/wiki/%E7%A5%9E%E5%A5%87%E5%AE%9D%E8%B4%9D%E7%99%BE%E7%A7%91:%E7%A6%BB%E7%BA%BF%E5%BD%92%E6%A1%A3)

### 开源协议与第三方致谢

- 本项目源代码基于 [MIT License](LICENSE) 免费开源，欢迎学习、交流与改进。
- 液态玻璃组件基于 `bilalgursen/liquid-glass`（MIT License），详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 18 属性内联矢量图标剪影源自 `partywhale/pokemon-type-icons`（MIT License）。

> [!NOTE]
> **版权免责声明**：宝可梦相关名称、图像、音频与设定版权归 The Pokémon Company / Nintendo / Creatures / GAME FREAK 所有；百科文本与衍生数据版权归 [神奇宝贝百科，关于宝可梦的百科全书](https://wiki.52poke.com/wiki/%E4%B8%BB%E9%A1%B5) 及对应贡献者所有。本项目完全免费开源，仅用于个人学习、资料检索与技术研究，请勿用于任何商业用途。
