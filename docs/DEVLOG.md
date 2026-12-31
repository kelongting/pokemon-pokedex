# 开发日志（DEVLOG）

本日志按**年度与季度**倒序记录「宝可梦液态玻璃图鉴」的实质性研发进展、大功能更新与大功能修复复盘。

> **记录边界（详见根目录 [AGENTS.md](../AGENTS.md)）**：
> - 仅记录达标的四类变更：`[新增]`、`[优化]`、`[修改]`、`[修复]`；
> - 错别字、零碎样式微调、纯格式整理等无关紧要的小修小补不写入本日志。

---

## 2026 Q4

### 2026-12-31 — `[优化]` 知识百科三阶渐进阅读与 44 篇大白话零缩水升级

- **改动内容**：
  - **三阶渐进阅读体验**：将知识百科词条升级为“一眼秒懂（场景速例与直觉比喻）→ 看清重点（精简高亮表格与附白话总结的公式）→ 深度查证（可展开完整数据、进阶细节、世代变更与出处）”三层结构，降低新手阅读门槛的同时完整保留硬核规则信息。
  - **44 篇词条大白话零缩水重写**：重写全部 44 条词条的核心结论、关键指标与 175 条结构化要点（含 61 条速记口诀、132 条场景速例、4 个带白话总结的公式块、16 张可折叠精简对照表、7 处重点行高亮与 81 条进阶细节），清除内部编辑腔与指标徽章里的原始公式中间项，完整保留 215 条 2026-09 固定修订号出处。
  - **体积、分包与验证结果**：重建后轻量索引 **84.1 KB**（原 75.5 KB），详情包 **501.6 KB**（原 387.5 KB，均远低于 1 MB）；类型检查 **0 错误**；知识百科数据与检索单测新增三阶可读性硬断言后 **9/9** 通过，全量单测 **266** 条中 **264** 通过（其余 **2** 条为既有无关的液态玻璃全局 skill 校验差异）；生产构建成功（Vite **3.67s**），百科独立页面分包 **30.14 kB**（gzip **6.53 kB**），28 个脚本分包抽检 132 条正文独有片段 **0 处**渗漏。本次未执行真实浏览器与安卓真机交互及暗色模式实测。

### 2026-12-31 — `[新增]` 上线全新「知识百科」一级模块（44 条核心机制速查与五方互通速览）

- **改动内容**：
  - **离线知识百科数据包与构建校验门禁**：基于 52poke 2026-09 归档构建 44 条核心机制词条（基础与属性 7、能力与养成 8、招式与伤害 11、对战与场控 10、培育与捕捉 8），精选 12 条跨五类推荐词条；每条包含核心结论、3–4 枚指标徽章、结构化图解/阶梯/对比/公式/流程块、实战案例、常见误区与例外、世代变更记录及固定修订号出处。构建脚本强制校验必填字段、站内实体零断链与禁用误译词拦截，输出轻量索引 `wiki-index.json`（75.4 KB）与详情包 `wiki-articles.json`（387.4 KB）。
  - **独立百科页、全局速览抽屉与导航检索打通**：百科词典导航组扩充为 8 项偶数入口并支持直达热门词条；新增独立浏览筛选页、与招式/特性/道具/地点五方互斥且支持历史回溯的词条速览抽屉，以及支持中文、别名、英文缩写、繁体与拼音的按需联合检索；全部百科 JSON 保持独立异步加载，未静态打入主脚本包（独立页面分包 30.14 kB / gzip 6.53 kB）。
  - **验证结果与未覆盖范围**：类型检查 **0 错误**；新增知识百科数据与检索单测 **8/8** 通过；全量单测 **265** 条中 **263** 通过、**2** 条为既有无关的液态玻璃全局 skill 校验差异（范围滑块文件字节不一致及清单项数 44 对预期 40）；生产构建成功（Vite **4.12s**，主包 1,810.68 kB / gzip 578.20 kB，28 个 JS 分包 0 处百科正文渗漏）。另发现共享繁简检索映射表尚缺“個 / 屬”等个别高频繁体字，待后续统一补齐；本次未运行真实浏览器与安卓真机交互及暗色模式实测。

### 2026-12-30 — `[修复]` 修复顶栏「招式」带角标点击落错标签页并补齐桌面端「多招式反查」角标

- **改动内容**：
  - **顶栏「招式」按钮按角标智能分流（`src/components/PokedexFrame.tsx`）**：当反查草稿已选招式数大于 0 时，点击顶栏亮起黄色角标的「招式」按钮直接跳转至「多招式反查」（`/moves?tab=combo`），无角标时仍进入默认首页「全量招式百科」（`/moves`）；同步更新悬停与无障碍提示文案，并保留「探索」菜单与安卓工具页等明确「招式百科」入口的默认落点不变。
  - **桌面端「多招式反查」标签页补齐数字角标（`src/pages/MovesWorkshopPage.tsx`）**：与既有安卓端保持一致，在桌面端「多招式反查」标签上显示同色系反查草稿已选数量角标及完整无障碍读屏说明，让用户在「全量招式百科」视图也能一眼定位顶栏角标的来源与清空入口。
  - **验证结果**：`npm run typecheck` **0 错误**；`npm run build` 成功（Vite **3.17s**，`MovesWorkshopPage` 152.19 kB / gzip 35.43 kB）。本次未运行真实浏览器点击与暗色模式截图复测，建议验收时在已有反查草稿状态下分别从首页与「全量招式百科」点击顶栏「招式」确认直达「多招式反查」，并核对 `GlassTabs` 滑动透镜对角标的渲染效果。

### 2026-12-30 — `[优化]` 优化对战工坊属性选择器辨识度、补齐已选双槽位并精简防御相性速览

- **改动内容**：
  - **重构属性选择条视觉层次（`TypePickerBar.tsx` / `CoverageCheckPanel.tsx`）**：将「克制与打手」属性条、模拟太晶化属性条及「打击面体检」桌面端与安卓端 6×3 键盘矩阵的未选态统一改为素雅中性浅底 + 柔和边框 + 正文字色 + 彩色属性图标，消除 18 枚彩色底互相抢戏的问题；选中态点亮饱满实心彩色底、纯白文字图标、双层同色系清晰外环与柔光（替换原先随白色文字变白隐形的默认 ring），并追加白色小对勾（安卓 6×3 矩阵改用右上角悬浮徽章防窄屏文字溢出）。
  - **补齐「克制与打手」已选 2 槽位（`TypePickerBar.tsx`）**：在「点选对手属性」标题旁新增 2 个紧凑槽位（空槽虚线占位，已选显示对应属性小徽章与一键移除叉号），与「打击面体检」交互风格统一。
  - **精简「防御相性速览」冗余倍率条（`CounterLabPanel.tsx`）**：按方案 A 双端直接移除底部重复的全 18（或当世代）属性倍率明细条（含桌面平铺条与安卓折叠块），清理孤立的展开状态与未使用的 `getEffectivenessStyle` 导入，使核心弱点/抗性/免疫分桶与推荐打手区更紧凑突出。
  - **验证结果**：`npm run typecheck` **0 错误**；`npm run build` 成功（Vite **3.66s**，`BattleWorkshopPage` 349.81 kB / gzip 91.88 kB）；`node --test tests/*.test.ts` 共 **257** 条中 **255** 通过、**2** 条失败，失败均来自与本次改动无关的 `tests/liquidGlassDragRelease.test.ts`（全局 skill 目录 `controls/RangeSlider.tsx` 字节不一致及 `manifest.json` 实际 44 项 vs 预期 40 项）。本次未执行真实浏览器与安卓真机可视化实测，建议验收时核对浅色/深色主题与太晶化、安卓 6×3 矩阵表现。

### 2026-12-30 — `[修复]` 修复液态玻璃滑轨及拖拽控件松开鼠标左键后偶发粘滞

- **改动内容**：
  - **补齐本项目 8 个交互文件四道防粘滞防线**：针对 `src/components/liquid-glass/controls/RangeSlider.tsx`、`Switch.tsx`、`glass-slide-to-confirm.tsx`、`glass-date-reel.tsx` 四个捕获型控件及 `glass-lens.tsx`、`engine.ts`、`controls/glass/runtime.ts` 与 `src/components/QuickPageScrubber.tsx`，统一补齐鼠标左键状态自检（`pointerType === 'mouse' && (buttons & 1) === 0`）、`lostpointercapture` 监听与 `try/catch` 捕获释放、拖拽期窗口级 `pointerup`/`pointercancel`（`capture: true`）+ `blur` + `document` `visibilitychange`（`document.hidden`）兜底与卸载对称解绑、鼠标新按下对残留拖拽态自愈（触摸保持忽略），以及收尾时 `invalidate()` / `wake()` / `lightMoved()` 唤醒；`pointerup` 均先清空活跃拖拽引用再释放捕获与执行回调，防止紧随其后的 `lostpointercapture` 误回滚、误二次翻转或误取消。
  - **复核拦截并修复 `Switch.tsx` 同步释放顺序隐患**：独立审查发现 `Switch.tsx` 的 `finishPointerUp` 原在 `releasePointerCapture(d.id)` 之后才读取并清零 `s.dragPos`，同步触发 `lostpointercapture` 时可能使慢拖过半被误判为 `false`；已在项目与全局 skill 同步改为先暂存 `const dragPos = s.dragPos` 并置 `s.dragPos = null`。
  - **同步全局 skill 并新增自动化回归测试**：将 7 个液态玻璃资产文件同步至 `~/.agents/skills/liquid-glass-studio/`（5 个同源无差异控件逐字节一致，`engine.ts` 与 `runtime.ts` 保留项目既有自定义优化并做到防粘滞逻辑对等），更新 `references/manifest.json` 全部 **40/40** 条 SHA-256（`/Users/mac/.gemini/config/skills/liquid-glass-studio/` 保持未动）；新增 `tests/liquidGlassDragRelease.test.ts`（3 组 **17** 用例），覆盖项目 8 文件护栏与事件顺序契约、skill 资产同步与哈希校验、以及 4 类控件关键边界状态机模拟。
  - **验证结果与未覆盖范围**：`npm run typecheck` **0 错误**（11.19s）、`node --test tests/liquidGlassDragRelease.test.ts` **17/17 PASS**（3 组，128.36 ms）、`node --test tests/*.test.ts` **257/257 PASS**（78 组，5.49s）、`npm run build` 成功（Vite 3.24s，总耗时 13.96s）、`install.mjs copy` 与 `verify` 均通过（**40/40** 有效哈希，临时目录已清理）；本轮尚未执行真实浏览器鼠标/触控板拖拽与移动端触摸 E2E 实测，建议验收时补充手动拖动滑块、开关、透镜与切窗口失焦复测。
- **原因 / 复盘**：
  - 原有手写拖拽逻辑缺少鼠标左键按键状态自检、`lostpointercapture` 监听以及窗口失焦/切后台/捕获阶段松开的全局兜底，导致在窗口外松手、多键组合松左键或被上层中断事件时拖拽态残留、画布未唤醒，且残留态还会拦截后续新点击。

### 2026-12-30 — `[优化]` 地点速览抽屉来源定位自动置顶、完整展示与可展开预览

- **改动内容**：
  - **新增来源定位优先级与兜底匹配模块（`src/lib/locationPeekHelpers.ts`）**：抽象纯函数 `prioritizeLocationItems`、`prioritizeLocationWild` 与 `buildFullMapUrl`，按强 ID（`tmId` / `itemId` / `pokemonId`）匹配并在缺 `tmId` 的条目上按归一化编号与招式名安全兜底（防跨世代误命中）；同一实体存在多条记录时按世代与版本亲和度（含 `XY` 等连写分词）降序置顶，且命中项数量超过默认预览上限（道具 24 / 野生 20）时永不裁切。
  - **优化 `LocationPeekDrawer` 速览体验（`src/components/LocationPeekDrawer.tsx`）**：来源命中项自动置顶并挂载「定位命中」徽章、取消标题与获取条件的单行截断以完整呈现走法说明；命中区与普通区交界处增加轻量分隔线；底部纯提示文案升级为可点击「展开其余 X 条（共 Y 条）」/「收起其余条目」按钮；切换地点或抽屉内漫步时自动隔离原 `sourceContext` 并重置展开态；「在地区地图中探索」透传 `ver`、`tab=items` 与源宝可梦 `pokemon` 参数；列表 `key` 改用 `originalIndex` 保障重排稳定，零新增 `backdrop-blur` 或 WebGL 实例。
  - **补齐安卓端招式机卡片地点锚点入口（`src/pages/ItemsPage.tsx`）**：将安卓端 Tab 2 招式机卡片第 3 行纯文本改为 `LocationRichText`（外层容器改为 `<div>` 避免 `<p>` 内嵌 `<button>`），与桌面端共享完整地点速览定位体验。
  - **新增单测与全量验证（`tests/locationPeekHelpers.test.ts`）**：覆盖编号/中文名解析、卡洛斯冠军之路 `TM03 精神冲击` 黄金回归（原第 59 位默认置顶至第 0 位）、全量 **1,930 条** TM 地点超链接默认折叠态 **100%** 置顶命中、兜底与跨世代防误命中、道具/野生优先级与超上限永不裁切及 `buildFullMapUrl` 透传；通过 `npm run typecheck`（**0 错误**）、`node --test tests/*.test.ts`（**240/240 PASS**，75 suites，6,468.47 ms）与 `npm run build`（**3.97s**）。
- **原因 / 复盘**：
  - 全库 1,268 个地点中，道具超过 24 条的有 321 个、野生超过 20 条的有 404 个，2,154 条地点招式机中有 1,275 条排在第 24 条之后（如卡洛斯冠军之路 60 条中 `TM03 精神冲击` 排第 59 位），抽屉原先按原序硬截断且单行省略导致用户必须跳转全屏地图才能查到目标信息。

### 2026-12-30 — `[优化]` 关都互动总图升级 Switch LGPE 高清双画布、无坐标智能默认动图、传统子建筑坐标继承与旁支漏洞清理

- **改动内容**：
  - **关都互动总图升级 Switch LGPE 高清主图 + HGSS 边界副图（`[优化]` / `[修改]`）**：扩展 `scripts/build_region_maps.py` 支持 JPEG 原图、`crop_rect` 精确裁切及 `cropOrigin` 坐标平移，将 `kanto` 主画布由旧 NDS 像素图 `关都 HGSS Map.png`（192×145）升级为裁去右侧气泡 UI 与底部白条后的 Switch 高清图 `关都 LGPE Map.jpg`（**1106×992 / 80.5 KB WebP**，完整映射 68 处地点、44 个 `<imagemap>` 形状 0 越界）；保留 `kanto-hgss` 边界副图（`关都 HGSS Map.png`，7.5 KB）承接 LGPE 未覆盖的 **5 处**城都边界道路/瀑布（`23`/`26`/`27`/`28号道路`、`都城瀑布`）。总画布 21 → **22 张**（目录总计 **1.82 MB** ≤ 4.50 MB）。
  - **无互动坐标智能默认展示原版定位图与图幅胶囊优化（`[优化]`）**：升级 `src/components/maps/LocationMapStage.tsx`，当 `coordinateType === 'region_only'` 且具备原版定位图（非洗翠精细图）时默认自动切至原版定位图/闪烁动图视角，切回有坐标地点时自动恢复互动总图，手动切换胶囊则尊重用户偏好；互动总图底部 `region_only` 提示条内嵌「查看原版闪烁动图 →」/「打开精细刷新图 →」快捷按钮；非阿罗拉多画布切换胶囊改为语义清晰的「主图 · 关都地区」↔「关都·城都边界（HGSS）」。
  - **剔除 15 处非正作旁支/漏洞词条并同步裁剪媒体清单（`[修复]`）**：在 `scripts/build_locations_data.py` 排除清单中剔除关都 **14 处**《皮卡丘啾有精神》《宝可梦频道》及故障市漏洞词条与神奥 `神秘的地方`（经核验在 `pokemon/*.json`、`item-acquisitions.json`、`tm-catalog.json` 中均 0 引用）；同步离线裁剪 `public/data/location-media-manifest.json`（`location-map` 792 → **778**，`location-scene` 1,232 → **1,218**，581.9 KB，无需重打 1.97 GB 离线主图包）。
  - **传统 9 地区高置信父地点坐标继承（`[优化]`）**：在不触碰开放世界 5 地区、究极空间、幻之系列与地下大洞窟的前提下，通过规则 A（共用原版定位图 **5 处**：宝可梦联盟正门、卡车内部、紫堇新城、棱镜塔、精练之塔）与规则 B（同址附属子建筑 **29 处**：华蓝洞窟→华蓝市、神奥对战开拓区 6 处→对战公园、拳关市塔顶/能源工厂→拳关市、密阿雷市咖啡馆/餐馆/美发沙龙→密阿雷市），将传统 9 地区 `region_only` 由 **122 → 74 处**（关都 **17 → 2**，仅余 2 条带闪烁动图的地下通道；卡洛斯 **25 → 3**；全库 `region_only` **457 → 409**，`parent_inherited` **235 → 268**），并自动同步至父地点 `subLocations` 导览与门禁 D/单测断言。
  - **全量校验结果**：`python3 scripts/verify_data.py` 门禁 A–G 全 **PASS**（地点 **1,268**、`index` **806.2 KB**、分片 **8.29 MB**、门禁 C 例外率 **0.21%**〔479/480〕、总道具 **22,665**、繁体漏字 **0**）；`npm run typecheck` **0 错误**；`node --test tests/*.test.ts` **234/234 PASS**；主图包与独立地点扩展包 `verify_pack.mjs` 均 **100.00% PASS**。
- **原因 / 复盘**：
  - 审查发现全库 14 地区中仅关都因第一期误选 NDS 像素旧图而与 LGPE 风格闪烁动图形成巨大画质落差，且默认先开无红点总图导致 44 处有动图无多边形的地点体验割裂；裁切 `关都 LGPE Map.jpg` 纯净区域并保留 `kanto-hgss` 边界副图后兼顾了画质与 100% 地点覆盖。

### 2026-12-30 — `[修复]` 修复冠军配队「仅限本代本土新宠」在保留核心重配与 Boss 攻坚生成中失效

- **改动内容**：
  - **配队引擎透传与跨代兼容一致性（`[修复]`）**：在 `src/lib/teamBuilderEngine.ts` 的 `generateTeamFromCore` 中增加跨代兼容自动切代标记（触发切代时同步关闭 `nativeGenOnly`，核心兼容目标世代时完整保留）；升级 `generateTeamForBoss` 支持 `nativeGenOnly`（先在本土新宠池挑选攻坚核心，无可用核心时自动放宽至同世代过签池并附回退说明，再将偏好透传给后续补位逻辑并合并回退提示）。
  - **桌面与安卓双端菜单修复及交互提示（`[修复]` / `[优化]`）**：在 `src/components/battle/team/TeamBuilderPanel.tsx` 中修复 `handleRebuildForGen` 硬编码关闭 `nativeGenOnly` 与强制清空勾选的缺陷（同时补齐回退说明展示与撤销恢复）；在 `handleToggleNativeGenOnly` 支持已有阵容时弹出不破坏当前队伍的「立即重配」引导提示；同步更新桌面端与安卓端「更多配队设置」菜单（勾选时提示重配、按钮文案随状态切换为「按第 X 代本土新宠重配」），并补齐 Boss 攻坚入口的 `nativeGenOnly` 透传与队伍持久化。
  - **防回归单测与验证**：在 `tests/teamBuilderEngine.test.ts` 新增 4 项回归用例（电龙核心第 9 世代本土新宠对照、阿罗拉九尾跨代兼容切代、第 9 世代 Boss 攻坚本土新宠约束、`TeamBuilderPanel` 双端源码防回归）。通过 `npm run typecheck`（**0 错误**）、`node --test tests/*.test.ts`（**234/234 PASS**，71 suites，9,205.16 ms）与 `npm run build`（**5.40s**，`BattleWorkshopPage` 349.74 kB / gzip 91.89 kB）。
- **原因 / 复盘**：
  - 原先「按第 X 代保留核心重配」按钮内部把 `nativeGenOnly` 写死为关闭并无条件重置勾选态，且 Boss 攻坚跳转入口漏传该偏好；同时已有满员队伍下仅切换复选框不会自动改写阵容，容易造成功能未生效的误解。

### 2026-12-30 — `[修复]` 全库 1,283 地点地毯式查漏补全、6 大根因清零与门禁 G 全面升级

- **改动内容**：
  - **6 大根因全库修复（`[修复]`）**：① **世代推断与分类解析修正**：升级 `_guess_gen_from_ver`（支持中/阿数字「第X世代」并阻断 `白丘车站` 等颜色字地名误判），同时根治 `parse_generations` 用子串 `"金地点"`/`"银地点"` 误中 `"白金地点"`/`"心金/魂银地点"` 的缺陷（彻底清零神奥 **109 地 / 272 条** `gen=2` 误标，恢复 `sinnoh-battle-park`/`sinnoh-sunyshore-city` 等为 `[4, 8]`）；② **商店/兑换卡片与子标题补全**：重构 `_parse_shop_tables_from_html` 保留 `<h3>`/`<h4>` 标题及真实面板版本防去重误删、拦截 `(Lv.\d+)` 宝可梦奖品，并精准绑定 **63 张**裸数字 Mart 卡币种（玫瑰公园神秘碎片、极巨巢穴极矿石、紫堇里程点数、凯那秘密力量/双龙/超值超市/卡璞村 `₽`）；③ **章节黑名单、精确路由与平面兑换解析**：放行 `重要地点`/`宝可梦中心`（优先于 `宝可梦` 路由商店）/`奖品兑换`/`植物`/`外部`/`内部` 等漏网章节，对 `H2 游戏中` 先按 `<h3>` 切片，在 `_parse_item_tables_from_html` 拦截 Mart 外壳表与训练家对战表（清零 `other` 桶 **122 条** `招式未知`/`在对战中不会使用道具` 残渣），新增平面兑换解析（树果粉末、巨蛋双币/竞技商店、雪中溪谷 `TR00~TR99` 瓦特表、石头馆、滨海市场、碎片换树果、对战城塞函件）并拦截 Boss 支援表/详情卡/特别体验版；④ **反向聚合严格同桶与防跨子句**：100% 停用 `slot 13` 常规直挂并拦截括号条件句误挂（六处误挂全清零：闪耀洞窟 `除闪耀洞窟`、乌拉乌拉岛大考验石板、黑色摩天楼区域奖励、得文公司重复球、凯那市港口误挂、幻之场所水路/道路），取消跨桶贴价、自动展开以太乐园 **17 个**独立存储碟为 `npc` 并带格拉吉欧条件，TM 反向防跨子句解析专属价格与条件；⑤ **「信使鸟包包」精确白名单恢复**：仅放行 `信使鸟包包` 门店 `paldea-*` 分店城市（共恢复 **+88 条**全 `shop` + `₽` 标价：桌台市 **29**、玻瓶市 **30**、酿光市 **29**）；⑥ **独立 QA 打回并根治剩余 `pickup` 误归**：清零凯那市 **9 种薰香**重复无价 `pickup` 行、`unova-join-avenue` 超市/抽签店 **13 条**误归及 **7 条** `友好商店 · 宝可梦中心` NPC 赠送误留 `pickup`。
  - **全库实测前后对比（1,283 个地点，14 分片 `7.99 MB → 8.30 MB`，索引 `809.0 KB → 808.7 KB`）**：总道具 `20,856 → 22,672`（`shop` `5,054 → 6,776`、`pickup` `9,683 → 9,664`、`npc` `3,456 → 3,438`、`tm` `2,079 → 2,154`、`other` `584 → 640`）；全库 `condition` 非空率 **87.2% → 91.2%**（20,686/22,672），自有表 `condition` 非空率 **90.4% → 92.8%**（20,230/21,791）；`shop` `price` 非空率 **91.9%**（6,230/6,776，带价商店行由 `4,739 → 6,230`）；TM `condition` 非空率 **54.6% → 74.4%**（1,603/2,154），TM 缺 `moveNameZh` **200 → 1**（缺 `tmId` **200 → 30**）；`facilities` 非空地点 **306 → 307**。硬性清零：`condition` 世代不符 **685 → 0**、非 `shop`/`tm` 带价 **29+428 → 0**、`pickup` 疑似商店/NPC 误归 **234 → 0**、`other` 训练家残渣 **122 → 0**、神奥 `gen=2` 误标 **109 地 / 272 条 → 0**、精确重复 **10 → 0**、重复币种 **0**、英文 `vg` **0**、表尾误收 **0**、繁体漏字 **0**。
  - **升级门禁 G 与前端数据契约单测**：同步升级 `scripts/verify_data.py` 门禁 G 与 `tests/locationsData.test.ts`，新增全库硬性清零断言（含 `condition` 世代、跨桶贴价、`pickup` 误归、训练家残渣、`Gen3+` 误标 `Gen1/2`、精确重复与重复币种）、更高覆盖率门槛（`condition` ≥ 85%、`shop` `price` ≥ 85%、TM `condition` ≥ 70%、TM 缺招式名 ≤ 5）及 **24 个**黄金样本全量回归（既有 5 个 + 新增 19 个地点：凯那市、好奥乐市、以太乐园、可霓可市、玉虹游戏城、圣特安努号、雪中溪谷、乌拉乌拉岛、闪耀/映照洞窟、拳关市、得文公司、玻瓶/酿光市、幻之岛（第六世代）、第二岛、圣橙华花店、宝可全能竞技赛巨蛋、玫瑰公园）。通过 `python3 scripts/verify_data.py`（A–G 全 PASS，门禁 C 例外率 **0.21%**）、`npm run typecheck`（**0 错误**）、`node --test tests/*.test.ts`（**230/230 PASS**，71 suites）与 `npm run build`（**5.83s**，`WorldMapPage` 74.96 kB / gzip 16.82 kB）。
  - **已知未尽边界**：① **渍沁镇**：52poke 主页无商品表，60 条 `shop` 价格位于独立 `拍卖` 子页（`起拍单价`/`基础单价` 裸数字），本次未跨页抓取；② **上游通用采集清单**：`item-acquisitions.json` 中除 `信使鸟包包` 外的 `树果堆`/`树果的树`/`卷尘地面`/`隐藏洞穴`/`书报亭` 等清单仍仅存于 `slot 13`，待后续在 `scripts/build_item_acquisitions.py` 源头按白名单迁入 `slot 12`；③ **原页 Infobox 缺失标签**：保留 **71 条** `item.gen` 不在原页 Infobox `generations` 中的真实道具（`kalos-racine-construction` 35、`sinnoh-pokemon-league` 28、`kanto-route-23` 3、`sinnoh-the-underground` 2、`sinnoh-route-203` 2、`hoenn-mirage-island` 1），未删真道具；④ 上游超值超市 `纪念球` 1 条描述自带孤立左括号未篡改源数据；`alola-route-14` 1 条 `霸主贴纸 ×2` 存在历史分桶瑕疵待后续单独跟进。
- **原因 / 复盘**：
  - 前一轮已打通 `Itemlist` 与嵌套商店基础采集，但仍遗留 `slot 13` 条件误挂、颜色字与 `"金地点"` 子串误判世代、漏网章节与外壳表粘连、平面兑换表缺口及 `pickup` 语义混杂 6 类系统性隐患。经全库只读审计 → 根因修复 → 独立 QA 复核打回二次清零后，关键脏数据指标全部归零并固化为自动化门禁。

### 2026-12-29 — `[修复]` 根治地点道具获取条件/商店价格/版本中文化/设施清单缺失并新增门禁 G

- **改动内容**：
  - **修复道具表多列图标错位与表尾误收（`[修复]`）**：重构 `scripts/build_locations_data.py` 中 `_parse_item_tables_from_html`，兼容 `colspan=2` 双图标列（采集全部命中列索引与前 3 行表头）、提取 `<a title>` / `<img alt>` 隐藏道具/NPC 赠送图标提示、过滤合并单元格表尾说明（如「不计一次性购买……」），并将位置条件长度上限放宽至 160 字符。
  - **补齐嵌套商店价格卡片与多楼层设施解析（`[新增]` / `[修复]`）**：新增 `_parse_shop_tables_from_html` 支持嵌套 2×2 商店商品卡与多版本标签页（`內標` / `1標..6標`），同时从「重要地点 / 分区地点 / 重要建筑 / 设施 / 主要建筑 / 楼层 / 友好商店 / 瓦特商店 / 商店 / 服装一览 / 饮品列表 / 餐点 / 有用的公告牌」提取设施清单（过滤纯版本分组标题）与特色说明，并补清 `檯→台`、`齡→龄`、`迎接著→迎接着`、`连接著→连接着` 等异体漏字。
  - **升级反向道具聚合、版本中文化与分桶修正（`[优化]` / `[修复]`）**：为 `--with-reverse` 补齐内部英文版本代码全中文映射、携带 `price`/`currency`/`shopKey`/`dlcName`/`condition`、修正 `exchange→shop` 与 `minigame`/`battle_facility`/`craft`/`raid`/`npc`/`gift`/`quest`/`trade`/`reward→npc`（仅 `pickup`/`farm→pickup`）分桶规则，并对自有道具表同 `(itemId, gen)` 缺价/缺条件行做原地补全而非重复追加。
  - **数据前后对比（1,283 个地点，总道具行 18,481 → 20,856）**：自有道具表（781 地点 / 19,295 行）`condition` 非空率 **4.7% → 90.4%**（17,436/19,295）；总体 `condition` 非空率 **4.3% → 87.2%**（18,196/20,856）；商店 `price` 非空率 **0.0% → 93.8%**（4,739/5,054）；小写英文版本代码残留 **6,225（33.7%）→ 0**；表尾说明误收 **0**；`facilities` 非空地点数 **0 → 306**、`specialNotes` 非空地点数 **0 → 241**；繁体漏字 **0**；`locations-index.json` **809.0 KB**、14 份地区分片总计 **7.99 MB**（最大单分片 `region-sinnoh.json` **1,194.4 KB**）。
  - **新增永久校验门禁 G 与单测回归**：在 `scripts/verify_data.py` 新增门禁 G、在 `tests/locationsData.test.ts` 新增回归用例，锁定 ≥60% 自有表条件率、≥60% 商店价格率、零英文版本代码、零表尾误收、≥250 设施地点数及 5 个黄金样本（密阿雷市、221号道路、自然公园、玉虹百货公司、桌台市）。
- **原因 / 复盘**：
  - 密阿雷市等页面 `Itemlist` 表格因图标占位使用 `colspan=2` 导致旧解析器取错列、并将底部脚注误收为道具行；同时商店采用嵌套卡片结构、反向汇总透传了内部 `vg` 代码且将 `exchange`/`minigame` 等错误归入 `pickup`。前端 `LocationItemsSection.tsx` 已确认原样渲染 `entry.price`，无需改动前端代码。

### 2026-12-29 — `[新增]` 上线「地区地图」第三期：洗翠精细交互刷怪地图、开放世界父子层级导览、繁体漏字净化与 Android 双槽位扩展包

- **改动内容**：
  - **洗翠 5 主区 1024×1024 精细交互刷怪地图（`[新增]`）**：新建 `scripts/build_hisui_maps.py` 与 `src/lib/hisuiMapsLoader.ts`，离线化洗翠 5 张 **1024×1024** WebP 底图（总计 **1,015.5 KB**，单图 **155.9–268.8 KB**）及 5 份按主区懒加载刷怪点 JSON（引入可选 `spawnsBySpot` 去重字典，体积由 **3.35 MB → 941.0 KB**，共 **3,266** 个刷新点、零越界、全点位保留完整 `spawns[]` 且含全部 `mmo` 与同 `spotId` 多圆点）；上线 `src/components/maps/HisuiInteractiveMap.tsx`（8 大图层独立开关、按宝可梦双色脉冲定位且不误藏未开图层点位、直连 `useTrainerProgress` 精确区分 `formCaughtSet` 与 `caughtSet` 的「仅看未收服」过滤、`1×/1.5×/2×` 滚动缩放、单视口全屏灯箱及包裹 `.dex-table-scroll` 的刷新点详情表，零 `backdrop-blur`、零 WebGL 玻璃、零 SVG `tabIndex`），并在 `src/components/maps/LocationMapStage.tsx` 为洗翠主区与透传子区接入「精细刷新图」视角。
  - **开放世界父子层级导览与繁体漏字净化（`[新增]` / `[修复]`）**：重构 `scripts/build_locations_data.py` 与 `scripts/verify_data.py`（新增门禁 F），补齐开放世界双向父子层级：洗翠 **105** 个子节点（5 主区直属 **89**，`hisuiZoneId` 透传 **103**）、传说 Z-A **100** 个子节点（密阿雷市直属 **91**）、蓝莓学园 **7** 个子节点、帕底亚 **10** 个子节点（双向一致零环路，全员严守 `region_only` 零假钉）；净化 **49** 个繁体漏字（含 `蟄→蛰` 如 `冬蛰洞穴`，保护 `wikiTitle` 与日文原文），重建后 `locations-index.json` **809.0 KB**、14 份地区分片总计 **6.64 MB**；在 `src/components/maps/LocationCompassNav.tsx` 与 `src/pages/WorldMapPage.tsx` 双端同步补齐「所属大区」一键返回与可折叠「下属子区域（N 处）」导览卡。
  - **Android 原生双槽位增量存储与独立地点扩展包预设（`[新增]` / `[优化]`）**：将 `MediaPackStore.kt` 升级为 `core`（`current.ptr`）+ `locations`（`locations.ptr`）双槽位共存架构并兼容老单包，`MediaPackImporter.kt` / `PokedexNativePlugin.kt` 与 `androidNative.ts` 支持自动分流纯地点包、按槽位独立清理 `locations`（不动主包）以及导入含地点图的新版全量 `core` 时自动清理冗余旧 `locations` 槽；`scripts/build-image-pack.mjs` 新增 `--preset locations`（配合 `--reuse-pack` 零网络 **2.0s** 生成 `packs/pokemon-locations-pack.zip`，**159.21 MB / 2,024 张**，全量主包 **1,974.37 MB** 完好），`scripts/verify_pack.mjs` 同步支持满覆盖校验；`src/pages/AndroidSettingsPage.tsx` 补齐分槽统计、单独移除地点扩展包二次确认及预检防覆盖提示（检测到独立地点扩展包增量挂载至独立槽位，不覆盖现有主图包）。
  - **校验门禁与跨库遗留备注**：`python3 scripts/verify_data.py` 门禁 A–F 全 **PASS**（双向例外率 **0.21%**，地点与洗翠库繁体漏字 **0**）；`npm run typecheck` **0 错误**；`node --test tests/*.test.ts` **229/229 PASS**（含新增 `hisuiMapsData` / `hisuiMapsLoader` 与更新后的 `androidBridge` / `locationsData`）；Android Kotlin 单测 **20/20** 通过（1 项 1.9 GB 全包压测按环境变量默认跳过）；`npm run build` **4.43s** 成功；主包与独立地点包双 `verify_pack.mjs` **PASS**。另跨库预检发现 `pokemon/*.json`、`tm-catalog.json`、`item-acquisitions.json` 仍有少量历史繁体漏字（本期仅净化地点与洗翠库至零漏字），待后续统一洗库。
- **原因 / 复盘**：
  - 洗翠刷新点中同 `spotId` 多圆点（尤其 `mmo`）直接内联 `spawns[]` 会将 5 份 JSON 膨胀至 3.35 MB，引入可选 `spawnsBySpot` 去重字典并把前端单点选中态改为 `spotId@index` 实例键后，既压至 941.0 KB 又保留了全部点位完整明细、零信息丢失；Android 双槽位将独立地点扩展包与 1.93 GB 主包物理隔离，避免老用户为补充地点图集而重新导入整个主包。

### 2026-12-29 — `[新增]` 上线「地区地图」第二期：原版定位闪烁动图/实景图三态舞台、三端 5 类受控路由与全量主图包增量合入

- **改动内容**：
  - **地点原版定位动图与实景图清单及像素差分坐标补录（`[新增]`）**：新建 `scripts/build_location_media_manifest.py` 与 `scripts/extract_pixel_diff_coords.py`，产出 `public/data/location-media-manifest.json`（raw **588.8 KB** / gzip **73.1 KB**）：`location-map` 收录 **792/795** 条（`apng` **281** / `gif` **271** / `static` **240**，100% 原图直链、零 `/thumb/` URL），`location-scene` 收录 **1,232/1,235** 条（800px WebP 主链 + 原图回退），实测 **0 次 429/503** 限流（仅剔除 3 个七之岛 HTTP 403 受限条目：`sevii-tanoby-chambers`、`sevii-tanoby-key`、`sevii-tanoby-ruins`）。像素差分补录高置信新增 **`exact_point`: 3 处**（`sinnoh-seven-stars-restaurant`、`sinnoh-trophy-garden`、`unova-aspertia-city`，背景相似度 ≥ 99.89%、零越界），其余 **41 处**未达标保持 `region_only`（自动拦下 2 张 BW/B2W2 异版底图，零假钉）。重建 `public/data/locations-index.json`（**787.3 KB**，仅注入 5 个轻量标记字段、零 URL 渗入）与 14 份地区分片（总计 **6.58 MB**）；最终 `coordinateType` 分布：`exact_polygon` **585** / `parent_inherited` **238** / `region_only` **457** / `exact_point` **3**。
  - **地图舞台三态视角切换、溯源底栏与双端图包面板同步（`[新增]` / `[优化]`）**：扩展 `src/types/location.ts` 并升级 `src/components/maps/LocationMapStage.tsx` 为「**互动总图 / 原版闪烁动图或原版定位图 / 游戏实景图**」三态切换舞台；通过 `useLocationMediaSrc` 订阅图包版本热刷新，浏览器端优先异步解析离线 Blob URL 并回退受控代理；严守单视口最多挂载 **1 张**原版动图/实景图（灯箱打开时主舞台让位占位，切视角/切点立即卸载旧图，零列表动图、零 `backdrop-blur` 或 WebGL 嵌套）；支持 `onError` / 空地址零裂图平滑回退互动总图与温和提示、小尺寸定位图克制放大倍率（舞台 2x / 灯箱 3x）与低分像素锐化（≤ 280px 启用 `pixelated`）、以及切点顺滑记忆视角。同步在 `WorldMapPage.tsx` 底部核准溯源栏按需追加原版定位图（含 APNG/GIF 标记）与实景图来源文件，并在 `PokedexFrame.tsx` 与 `AndroidSettingsPage.tsx` 补齐 `location-map` / `location-scene` 变体标签、高亮徽章与数量统计（旧图包零影响）。
  - **三端受控媒体路由扩充至 5 类与内存保护（`[新增]` / `[优化]`）**：统一将 `shared/`（`mediaRegistry.mjs` / `assetMedia.mjs` / `mediaPackImporter.mjs`）、`electron/mediaServer.mjs`、`vite.config.ts`、`src/lib/mediaCache.ts`、`src/lib/zipBrowserImporter.ts` 及 Android 原生 4 文件（`MediaSpec.kt` / `AssetManifestRepository.kt` / `MediaPackImporter.kt` / `PokedexAppRuntime.kt`）扩充为 5 类受控资产（新增 `location-map` / `location-scene`，manifest 改动态分类表，空包提示更新为 `20 类图片`）；浏览器端为地点类 Blob URL 增加 **48 条 LRU 自动淘汰与回收**，防止长时巡览内存累积。
  - **打包/校验脚本升级与本地主图包安全增量合入（`[新增]` / `[优化]`）**：升级 `scripts/build-image-pack.mjs`（新增 `--no-location-assets`、地点并发上限 ≤ 5、同 URL 组单次下载原字节复用省去 129 次重复请求）与 `scripts/verify_pack.mjs`（覆盖率 ≥ 95%、manifest 一致性、4 项动图/实景魔数硬断言及 Android 容量余量校验）。安全增量合入 `packs/pokemon-all-images-gen1-9.zip`：无损复用老图 **13,203 张**，新增地点图 **2,024 张**（`location-map` **792 张 / 82.20 MB** + `location-scene` **1,232 张 / 76.60 MB** = **158.80 MB**），最终总图片 **15,227 张**、总条目 **15,249 / 30,000**、ZIP 体积 **1,974.37 MB（1.928 GiB / 2,070,277,768 B，Android 4.00 GiB 余量 2,121.63 MB，100% Stored 无压缩）**；全量动图复核零异常（281 APNG 全含 `acTL`、271 GIF 全为 `GIF8`、240 静态图），4 项必抽断言（`sinnoh-route-221` 与 `johto-national-park` 动图/实景）4/4 PASS。
  - **全量校验门禁与红线审计**：`python3 scripts/verify_data.py` 门禁 A–E 全 PASS（门禁 C 例外率 0.21%，22/22 黄金样本）；`npm run typecheck` 0 错误；`node --test tests/*.test.ts` **219/219 PASS**（68 suites，4,469.60 ms，含新增 `tests/locationMediaPipeline.test.ts`）；Android Kotlin 单测 **19/19 通过**（共 20 tests，1 项 1.9 GB 全包压测按环境变量默认跳过）；`npm run build` **3.05 s** 成功（`dist/data/location-media-manifest.json` 字节一致、首屏主包零地点数据泄漏，`WorldMapPage` 71.79 kB / gzip 16.24 kB）；`node scripts/verify_pack.mjs packs/pokemon-all-images-gen1-9.zip` PASS。
- **原因 / 复盘**：
  - 延续「离线优先、零裂图、轻量化」原则，索引文件仅注入 5 个轻量布尔/文件名标记，大体积动图与实景图全部收敛进独立清单与受控代理/离线单容器 ZIP，并严格限制单视口最多挂载 1 张动图与 48 条浏览器 Blob LRU 回收，兼顾原版地图氛围与三端流畅度。

### 2026-12-29 — `[新增]` 打通精灵/道具/招式机地点超链接，上线「地区地图」第一期（MVP）并 `[修复]` 获得方式隐藏占位格漏行缺陷

- **改动内容**：
  - **14 地区核准地点主库与 21 张精选底图（`[新增]`）**：新建 `scripts/build_region_maps.py` 与 `scripts/build_locations_data.py`，基于本地 52poke 离线归档（2026-09-27）产出 **21 张**精选地区底图（总计 **1.74 MB**，`pixelated` 像素原貌与 `smooth` 降采样双模式，含阿罗拉总图与 5 张子岛/以太乐园详图及 `manifest.json` 边界核验零越界）、`public/data/locations-index.json`（**632.9 KB**）与 14 份按地区懒加载分片（总计 **6.42 MB**）。收录正作 14 大地区 **1,283 个**核准地点（`exact_polygon` **585** / `parent_inherited` **238** / `region_only` **460**，已排除旁支/消歧与衍生噪声页）；`subPageToParent` 归属 **277** 项（276 个《剑／盾》巢穴子页 + `捕虫大赛` → `johto-national-park` 并聚合野生与奖励）；同步建立四层核准校验门禁（双向交叉核准 **477/478**，例外仅 1 处 `galar-meetup-spot` = **0.21%**）与 22 项高危黄金样本回归。
  - **修复获得方式表格隐藏占位格漏行并补齐锚点（`[修复]` / `[优化]`）**：修复 `scripts/extract_52poke.py` 在展开获得方式表格时未跳过 `td.hide` 隐藏占位格的缺陷，使 1,025 只宝可梦 `availabilityByGen` 总行数从 **7,007 → 16,327**（补回 **9,320** 行，+133.0%），同步补漏简繁映射并联动重跑 `ev-yields.json`（1,055 条 / 499.7 KB）；升级提取管线直取百科原 HTML `<a>` 锚点并经重定向归一化写入紧凑结构：精灵侧 **8,584** 行 / **23,131** 条有效锚点、`item-acquisitions.json`（**1,493.5 KB**，`locPool` 848 项，**7,916/9,700** 条带锚点）、`tm-catalog.json`（**365.4 KB**，`locPool` 439 项，**981/1,329** 条 / 1,930 处带锚点），全程零死链、零假链接（如朋友狩猎/道具打印机/★结晶均 0 误绑）。
  - **地点速览抽屉、五方百科互斥与「地区地图」全端同步（`[新增]`）**：新增 `LocationMapStage`（双色脉冲定位与动效开关、`prefers-reduced-motion` 静态降级、总览/子岛切换、诚实坐标提示与灯箱放大）、`LocationPeekDrawer`（桌面侧滑 / 安卓底部圆角抽屉、接入 `useBackHandler`、与特性/招式/性格/道具五方互斥及 `pushFrom` 返回栈）、`LocationRichText` 紧凑芯片（接入详情页分布表、道具获取面板并保留 `shopKey` 商店反查、招式机总库）以及全新一级模块 `WorldMapPage`（`/maps` 与 `/maps/:locationId`，支持 14 地区切换、东南西北漫步罗盘与 5 步纯内存足迹、`formCaught` 精确多形态补图鉴过滤、关联 Boss 跳转与核准溯源栏）。同步完成路由、导航（百科词典 6→7 项、主入口 14→15 项）、桌面 `GlassSearch` 与安卓 `AndroidGlobalSearchOverlay` 首屏零请求懒加载地点搜索、安卓工具页入口、收集中心「前往地区地图 →」互跳胶囊及 `AndroidFilterSheet` 同步。
  - **质检拦截并根治 3 项数据缺陷（`[修复]`）**：独立复检当场拦截并闭环修复：① `locSpans` 丢失星期/天气等可见 `sup` 文字（1,215 行 → 全量 1,025 只精灵去空白拼回 **0 不一致**）；② `_guess_gen_from_ver` 因「白金」含「白」字错标 `gen: 5`（713 条道具 + 10 条野生）及 354 地点 TM 重复（去重后仅保留结构化记录）；③ `kanto-silph-co` 2 处 `}}` 模板残渣（全库 14 分片 + 索引扫出 **0 处**）。三项均已固化进 `scripts/verify_data.py` 永久防回归。
  - **验证与红线审计**：`python3 scripts/verify_data.py` 四层门禁全 PASS；`npm run typecheck` 0 错误；`node --test tests/*.test.ts` **210/210 PASS**（63 suites，3,854.46 ms）；`npm run build` **3.02 s** 成功（主入口零地点数据泄漏，`WorldMapPage` 独立分包 71.40 kB / gzip 16.08 kB）；`electron/`、`electron-builder.yml`、`vite.config.ts`、`shared/`、`android/`、`packs/` 零改动，安卓专属分支均严格以 `isAndroidApp()` 门控。
- **原因 / 复盘**：
  - 放弃前端纯文本正则猜地名方案，确立「构建期 ZIM 原 HTML 锚点直取 + 紧凑字典池编码 + 前端极简核验渲染」链路，避免多义词误绑与体积失控；面对高分辨率 Switch 底图与低端安卓 WebView 解码上限，对大图做 `smooth` 适度降采样、对像素底图保持 `pixelated` 锐利原貌，并通过首屏零请求懒加载与纯原生轻 DOM 抽屉守住三端性能底线。

### 2026-12-29 — `[修复]` 修复安卓端进入宝可梦详情页停在页面中部的问题并改用纯横向标签居中滚动

- **改动内容**：
  - **新建 `src/lib/androidScroll.ts`（`[新增]`）**：封装安卓专属纯横向容器居中滚动 `centerHorizontalTabInContainer()` 与页面垂直滚动归零 `resetAndroidPageScrollTop()`（均以 `isAndroidApp()` 门控，Web 与桌面端零副作用）。
  - **详情页与对战工坊安卓分支改造（`[修复]`）**：在 `src/pages/PokemonDetailPage.tsx` 与 `src/pages/BattleWorkshopPage.tsx` 中移除安卓横向标签栏原有的 `Element.scrollIntoView()` 调用，改用仅操作标签条容器 `scrollLeft` 的纯横向居中滚动；并在详情页 `useEffect`（仅依赖 `dexId`）中于进入页面或切换宝可梦时默认将垂直滚动位置归零，避免切宠或进页停在中部，同时不干扰返回首页恢复滚动位置及同宠切标签/切形态的阅读位置。
  - **防回归单测（`[新增]`）**：在 `tests/androidBridge.test.ts` 补充几何计算、平台隔离、纯横向约束与源码防回归断言。
- **原因 / 复盘**：
  - 安卓端横向标签栏原先调用 `Element.scrollIntoView({ inline: 'center', block: 'nearest' })`，在标签栏位于首屏下方或内容高度变化时会连带拉动整页纵向滚动；同时跨路由进入详情页或切换宝可梦未重置页面垂直滚动位置，导致默认停在页面中部。

### 2026-12-28 — `[修复]` 补齐安卓 11+ 语音服务可见性声明并支持多 TTS 引擎自动回退与重试

- **改动内容**：
  - 在 `android/app/src/main/AndroidManifest.xml` 新增 `<queries>` 下的 `android.intent.action.TTS_SERVICE` 包可见性声明；
  - 重构 `NativeTtsController.kt`：使用递增 `attemptId` + `AtomicReference` 消除构造函数同步回调竞态，支持默认引擎失败或不支持中文时按 `PackageManager` 探测结果自动回退尝试设备内其他语音引擎，并增加 3 秒冷却期失败自动重试与更准确的中文故障提示；
  - 新增 `NativeTtsControllerTest.kt` 覆盖清单声明防回归、回退队列去重与冷却重试逻辑。
- **原因 / 复盘**：
  - 项目面向 `targetSdk 35` 构建，Android 11+ 默认屏蔽未在 `<queries>` 声明的外部 TTS 服务包名，导致部分未给自带引擎开白名单的安卓机型报「系统语音引擎初始化失败」；同时原实现存在同步回调时 `tts == null` 竞态及失败一次后永久锁死不再重试的缺陷。

### 2026-12-28 — `[新增]` 推出安卓专属 6 词库全能全局搜索弹层并清晰区分首页筛选框

- **改动内容**：
  - **新建 `src/components/AndroidGlobalSearchOverlay.tsx`（`[新增]`）**：仅在 `isAndroidApp()` 分支下替代顶栏原有桌面版 `<GlassSearch>`。点击右上角放大镜立即拉起全屏安全区适配搜索面板、预热招式与道具/TM 词库并自动聚焦弹出软键盘；顶部常驻 **7 枚中文分类横滑胶囊**（`全部 / 宝可梦 / 招式 / 特性 / 道具·TM / 属性 / 功能直达`，输入后实时显示各层命中数角标），彻底根除窄屏裁掉分类按钮与等待 2 秒延迟；支持 6 大离线词库并行检索分组直出、“仅看此类”切换、示例热词/分类浏览空态、递增请求防竞态以及 `useBackHandler`（priority 14）硬件返回键一键收起。
  - **分流修正与心智区分（`[修复]` / `[优化]`）**：修复 `PokedexFrame.tsx` 中 `triggerNavAction('open-media-cache')` 在安卓端误弹旧版桌面缓存窗的问题（改跳 `/settings`）；移除安卓顶栏重复的返回键注册；将 `HomePage.tsx` 安卓吸顶列表过滤框占位提示明确为「在列表中筛选宝可梦（名称 / 形态 / 编号）」，避免与顶栏全能全局搜索混淆。Web 与 Mac/Windows 桌面端 `<GlassSearch>` 保持零改动。

### 2026-12-28 — `[修复]` 调小安卓桌面精灵球图标留白、瘦身详情页按键并根治招式排序与窄屏横向溢出

- **改动内容**：
  - **调小安卓应用图标精灵球占比（`[优化]`）**：将 5 套 Adaptive Icon 前景图（`ic_launcher_foreground.png`）精灵球直径比例由 `0.64` 调至 `0.51`，传统方形/圆形图标由 `0.82` 调至 `0.72`，在手机桌面裁切窗内留出均衡白边呼吸感。
  - **根治详情页招式表排序溢出与筛选区臃肿（`[修复]`）**：在 `src/components/detail/MovesTab.tsx` 安卓专属分支（`isAndroidApp()`）中，将 9 世代与二级游戏版本改为单行横滑胶囊条，习得方式改为轻巧横滑 tab；移除高大且 `GlassButtonGroup size="lg"` 冲出屏幕右界的筛选排序大卡片，改为「单行搜索 + 筛选角标（收拢属性与分类进 `AndroidFilterSheet`）+ 单行横滑紧凑排序胶囊条」。
  - **详情页按键全盘瘦身与窄屏溢出防御（`[优化]` / `[修复]`）**：`PokemonDetailPage.tsx` 顶部切号与 4 枚快捷圆钮收紧为 `h-9 w-8` / `size-9`、7 个详情标签收紧为 `h-8 px-2.5`；`AudioControls.tsx` 安卓端改单行紧凑三键（叫声/怀旧/朗读不再折行）；`BattleTab.tsx` 与 `DistributionTab.tsx` 将高大 `GlassSelect`/`GlassInput`/世代按钮收紧为单行横滑与紧凑 `<select>`；`GalleryTab.tsx` 轮播指示条与 `QuizStatsDialog.tsx` 模式页签在安卓端补 `max-w-full overflow-x-auto`；`src/index.css` 的 `:root[data-android-app='true']` 增补 `.dex-android-main-pad { overflow-x: clip }` 与 `[data-glass-host] { max-width: 100% }` 安全网。全站其余宽表已复查均位于 `.dex-table-scroll` 内。全部改动严格隔离在安卓分支，Web/macOS/Windows 零影响。

### 2026-12-28 — `[优化]` 全站 14 页安卓专属首屏紧凑化重设计、底部筛选抽屉与 P03 零污染验证

- **改动内容**：
  - **通用底部筛选抽屉与紧凑外壳底座（`[新增]` / `[优化]`）**：新增 `src/components/AndroidFilterSheet.tsx`（Portal 渲染、`max-h-[84dvh]`、背景滚动引用计数锁定、避让安全区与软键盘底部固定操作栏 ≥ 48dp、统一接入 `useBackHandler` priority 10 硬件返回键关闭），在 `src/index.css` 的 `:root[data-android-app='true']` 内新增 `--dex-android-header-h`、`.dex-android-sticky-bar` 与 `.android-no-scrollbar`，并仅在 `PokedexFrame.tsx` 的 `isAndroid` 分支将顶栏收紧至 `h-12`、主内容区外边距收紧至 `px-2.5 pt-2 pb-2`。
  - **高频主屏与详情页首屏直达改造（`[优化]`）**：重构全国图鉴首页（`HomePage.tsx`：极简单行状态微条 + 吸顶单行搜索/筛选角标/列数切换 + 横滑已选胶囊 + 筛选与跳页底部抽屉，首屏直接呈现前排双列宝可梦卡且消除筛选按钮折行）、收集中心（`CollectionHubPage.tsx`：隐藏重复返回头、三段切换条 + 默认单行折叠游玩版本 + 双进度微条与地区图鉴/活体盒位抽屉）、宝可梦详情页（`PokemonDetailPage.tsx` + `HeroViewport.tsx`：隐藏重复返回按钮、单行合并 `< #XXXX >` 与 4 枚快捷操作钮、收紧立绘舞台并将 7 个详情标签改为单行横向自动居中胶囊条）及工具/设置页（`AndroidToolsPage.tsx`、`AndroidSettingsPage.tsx`）。
  - **5 大百科与对比页紧凑改造（`[优化]`）**：重构招式工坊（`MovesWorkshopPage.tsx`、`MoveCatalogView.tsx`、`MoveComboFinder.tsx`）、特性百科（`AbilitiesPage.tsx`）、道具与招式机总库（`ItemsPage.tsx`、`ItemListPreview.tsx`）、特殊进化总览（`EvolutionsPage.tsx`）与多维对比（`ComparePage.tsx`），全面隐藏重复返回大头，将多维筛选与排序收进 `AndroidFilterSheet`、统一对齐 `.dex-android-sticky-bar` 吸顶条与手机卡片/横向双槽选宠舞台，确保首屏直出内容项。
  - **4 大功能工坊单手交互升级（`[优化]`）**：重构对战工坊（`BattleWorkshopPage.tsx` + `BossGuidePanel.tsx` / `CounterLabPanel.tsx` / `CoverageCheckPanel.tsx` / `TeamBuilderPanel.tsx`：横向自动居中子 Tab、头目筛选抽屉、6×3 紧凑属性矩阵与两行不折行配队条）、孵蛋与养成工坊（`BreedingWorkshopPage.tsx`：横滑子 Tab、刷 EV 抽屉与前置计算结论）、捕获率计算器（`CatchCalculatorPage.tsx`：新增吸顶实时捕获率摘要条，调参即看单球概率/期望投球与最优球）与趣味猜谜（`QuizPage.tsx`：2×2 精简模式网格、世代范围抽屉且与连胜保护确认条及硬件返回键自动协同、单屏 2×2 四选一答题布局）。
  - **P03 零污染审计与终版 Debug APK 归档**：逐文件审阅全部 25 个改动文件 diff 与 Rules of Hooks 检查，确认全部重构 100% 严格门控在 `isAndroidApp()` 或 `:root[data-android-app='true']` 内，Web 与 Electron 桌面端（含窄窗）零改动；全站 13 处 `AndroidFilterSheet` 均已接入硬件返回键关闭；通过 `npm run typecheck`、57 组 193 条前端单测、`npm run build`、14/14 安卓 Kotlin 单测及全新 `npm run android:debug` 重编归档（`19.02 MiB` / `19,946,278 B`，`.DS_Store = 0`、`.zip = 0`、`1,045` 份 JSON 全量 DEFLATE 压缩）。
- **原因 / 复盘**：
  - 原先多页在手机窄屏下直接复用桌面端大头介绍卡与平铺多行筛选区，导致进入图鉴/收集/详情/工坊后需滑动一至两屏才看到正文且出现多行按钮折行；本次以 `isAndroidApp()` 双层隔离、全站统一底部筛选抽屉与吸顶摘要控制条一次性收敛 14 个核心页面，兼顾手机首屏效率与桌面/Web 零回归。

### 2026-12-28 — `[修复]` 修复安卓真机叫声音频焦点自抢断音，并将默认应用图标与启动画面替换为精灵球

- **改动内容**：
  - **修复叫声播放不足 0.1 秒中断缺陷（`[修复]`）**：在 `src/lib/speech.ts` 中移除 `playPokemonCry()` 播放前主动调用 `requestAndroidAudioFocus()` 的争抢逻辑（改为仅停止残留朗读或释放残留原生焦点，将焦点完整交给 Chromium WebView 自行管理），并将 `speech.ts` 与 `src/App.tsx` 的 `audioFocusLost` 监听收紧为仅在 `reason === 'background'` 时 `stopAllAudio()`、`loss / transient` 仅停原生 TTS 不误杀 `<audio>` 叫声；在 `tests/androidBridge.test.ts` 新增防回归单测（验证零 `requestAudioFocus` 调用、`loss/transient` 不暂停叫声、`background` 立即停播）。
  - **替换安卓默认应用图标与启动画面（`[修改]` / `[修复]`）**：基于项目 `build/icon.png` 精确裁出中心立体红白精灵球本体，重绘全套 5 密度 Adaptive Icon 前景（64% 安全区）、传统方形/圆形图标（82%）及 11 张竖/横屏启动画面（`#F8FAFC` 柔和白底 + 居中 30% 精灵球），移除未被引用的 Capacitor 默认矢量图标资源；重编归档 Debug APK（`21.01 MiB` / `22,027,654 B`），验证全部 57 组 193 项前端单测、14 项原生单测及类型检查全绿。
- **原因 / 复盘**：
  - 真机实测点击叫声时刚响起不到 0.1 秒即被截断，根因是同进程内原生 `AudioFocusController` 先申请了音频焦点，随后 WebView 播 `<audio>` 时 Chromium 再次向 `AudioManager` 申请焦点，导致 `AudioFocusController` 立刻收到 `AUDIOFOCUS_LOSS` 并广播 `audioFocusLost` 把刚刚启动的 `<audio>` 强行停播。

### 2026-12-28 — `[新增]` 安卓端 Capacitor 7 架构落地、原生媒体拦截与单容器离线图包引擎，及 `[修复]` 全端存档同步、画廊懒挂载与 WebGL 恢复

- **改动内容**：
  - **安卓工程骨架与三端隔离底座（`[新增]`）**：遵循 PRD-002 P01–P07 保护规则，在纯 ASCII 独立工作树与 `feat/android-capacitor` 分支接入 Capacitor 7（`@capacitor/core` / `cli` / `android` / `app` / `browser` 全部置于 `devDependencies`，零修改 `electron/` 与生产 `dependencies`）；新建 `capacitor.config.ts`（永久锁死 `https://localhost` 与独立输出目录 `dist-android/`）、`scripts/android-build.mjs` 与 `android:sync` / `android:debug` / `android:release` 脚本（自动过滤 `.DS_Store`、保持随包 `.json` DEFLATE 压缩、无签名构建正式包明确失败）；配置最小 5 项系统权限（零存储权限）、`allowBackup="false"`、`configChanges` 锁定旋转不重建与 `minSdk 26 / targetSdk 35`，冷启动最早阶段由 `WebViewVersionGuard` 校验 Android System WebView ≥ Chromium 111（不达标时阻断 Capacitor Bridge 并呈现原生中文更新指引页）。
  - **安卓原生媒体拦截、PKIX 单容器离线图包与离线中文 TTS（`[新增]`）**：在 `android/app/src/main/java/com/pokedex/liquidglass/` 落地 15 个 Kotlin 原生核心模块，完整实现 `PokedexNativePlugin` 20 个插件方法与 6 类原生事件；`PokedexMediaInterceptor` / `MediaRequestHandler` 原生统一拦截 `/api/media/*`（支持 HTTP 206 Range / 416 流式切片播放叫声、按真实文件魔数放行伪装 PNG 的 `.gif` 与 MP3 魔数的 `.ogg`、仅对 `*.52poke.com` 注入 `Referer`、并发 `inFlight` 去重）并短路 `/api/cache/*` 与 `/api/media-pack/*`；落地 `PKIX` Little-Endian 单容器图包引擎（`MediaPackStore` / `MediaPackImporter` / `MediaPackImportService`：`FileChannel` 毫秒级 CD 预检、实际写出字节硬熔断单条 ≤ 25 MiB / 总条目 ≤ 30,000 / 总写入 ≤ 4 GiB、`fsync` + `current.ptr` 原子切包与冷启动先验指针后清理残留、`dataSync` 前台服务保活与通知栏进度/取消/后台重连）、400 MiB 分桶 LRU 在线缓存（`OnlineMediaCache` + `cacheEpoch` 防清缓存脏回写）以及离线中文 `TextToSpeech` 与 `AudioFocus` 音频焦点管理。
  - **安卓手机外壳、轻量光学材质、全局 LIFO 返回栈与 SAF 导出（`[新增]` / `[优化]`）**：新建三端判定与原生桥接层（`src/lib/platform.ts`、`androidNative.ts`、`androidPrefs.ts`、`backHandler.ts`），严格通过 `isAndroidApp()` 与 DOM 属性隔离 Web/macOS 外观；新增安卓专属底部 4 Tab 导航（`AndroidBottomNav.tsx`）、工具聚合页（`/tools`，`AndroidToolsPage.tsx`）与设置管理页（`/settings`，`AndroidSettingsPage.tsx`，含 O(1) 图包统计、前台导入重连、移除二次确认、缓存/备份/皮肤/诊断及「高清液态玻璃（实验性）」开关）；安卓默认启用轻量 CSS 光学材质（跳过 `dom-snapshot` WebGL2 折射、`sweepPage` 与循环列表 `backdrop-blur`）；建立 `priority + LIFO` 全局硬件返回栈统一收口全仓 3 套浮层机制（`@ui-sdk` 组件、5 个手写 `createPortal` 抽屉、内联浮层）及 5 类未保存草稿二次确认；全站备份 JSON 与换宠清单 TXT 接入 SAF `ACTION_CREATE_DOCUMENT` 原生落盘，剪贴板统一收口 `copyTextSafely()`，全仓 4 处外部百科链接接入 Custom Tabs；同步提升应用级核心索引加载/故障兜底页至 `src/App.tsx`，补齐 `EdgeToEdge` + `WindowInsets` 安全区避让、首页筛选与滚动位置 `sessionStorage` 持久化、紧凑双列与 ≥ 48 dp 触控热区、点按替代 hover 信息及离线图包移除二次确认。
  - **全端正向缺陷修复（`[修复]`）**：为 `BossGuidePanel.tsx` 与 `QuizPage.tsx` 补齐 `window` `storage` 同步监听，消除恢复备份后旧内存态反向覆盖新存档的隐患；改造 `GalleryTab.tsx` 仅挂载当前页及相邻 1 页并卸载屏外动图，避免 14.43 MiB `718.webp` 等大动图引发低内存 OOM；在 `PokemonDetailPage.tsx` 切宠与卸载时立即 `stopAllAudio()`，修复 `speech.ts` 状态超时与吞错并补齐 `mediaCache.ts` 4 个叫声上游与 10 秒超时；修复 `src/components/liquid-glass/engine.ts` 的 `webglcontextlost` 阻止默认行为并在 `webglcontextrestored` 原地重建 GL 管线恢复全部视图（同步重置 `glass-layer.tsx` 就绪态）；修复 `CollectionHubPage.tsx` 活体盒位 320px 窄屏挤压并在 `BackupRestoreDialog.tsx` 预览补全 `bossDefeatedIds` / `quizPrefs` / `detailAmbient` 与未覆盖本地偏好说明。
  - **文档与测试验证**：同步更新 `docs/ARCHITECTURE.md` 并新增 `docs/ANDROID_BUILD.md`；前端 `npm run typecheck`、全量 57 套 / 192 项单元测试（新增 `tests/androidBridge.test.ts` 10 项）、`python3 scripts/verify_data.py` 与 `npm run build` 全绿；安卓 Kotlin JVM 单测（15 total / 默认 14 PASS + 1 门控跳过，含 16 文件测试小包、6 个安全异常包、400 MiB LRU、媒体路由与 HTTP 206 及 WebView 版本守卫）全绿；`RUN_FULL_PACK_BENCH=1` 实测 1.903 GB / 13,203 张真实全量包只读压测全通（CD 预检 `69.4 ms`、写单容器 `950.2 ms`、`imported = 13,203 / skipped = 0`、冷启动读索引 `5.3 ms`、5/5 伪装 PNG `.gif` 与 14.43 MiB `718.webp` HTTP 206 切片逐位无损、原 ZIP 零改动）；全功能 Debug APK 通过 `aapt2` 与压缩/权限/零 `.DS_Store` 审计，P01–P07 全部合规（物理真机 T01–T10 验收待接入设备按 `docs/ANDROID_BUILD.md` 实测签收）。
- **原因 / 复盘**：
  - 面对 1.903 GB / 13,203 张全量离线图包与中低端安卓机 WebView 渲染负载，采用「Capacitor 7 静态壳 + Kotlin 原生 `/api/media/*` 拦截 + `PKIX` STORE 单容器与偏移索引 + 默认轻量光学材质 + `isAndroidApp()` 双层平台隔离」方案，既避免散文件解压慢与 4 GB+ 双倍空间门槛、根治前端 Blob 泄漏与 WebGL 掉帧，又保证 Web 与 macOS 桌面端零侵入、零依赖污染。

### 2026-12-28 — `[优化]` 历代招式表按游戏版本隔离与智能去重，源头清洗离线招式数据

- **改动内容**：
  - **招式表纯逻辑引擎与类型扩展（`[优化]`）**：扩展 `src/types/pokemon.ts` 的招式条目可选字段 `game`，新建零 React 与路径别名依赖的 `src/lib/moveTableModel.ts` 与单元测试 `tests/moveTableModel.test.ts`（9/9 通过）；封装第 7–9 世代游戏版本规范顺位、39 款正作全局游玩版本映射、跨版本去重合并（保留多版本 TM/TR/HM 编号与目录分组映射）、`进化 -> 初始 -> 等级 -> 进化前` 升级排序以及《传说 Z-A》冷却时间提取与数值排序。
  - **详情页「历代招式全表」分版本重构与全局游玩版本联动（`[优化]` / `[修复]`）**：重构 `src/components/detail/MovesTab.tsx` 并为 `src/pages/PokemonDetailPage.tsx` 补齐 `key={detail.id}` 双保险。只读接入全局游玩版本，进入详情页或切换全局版本/宝可梦时自动定位至对应世代与游戏版本，未收录时展示可关闭的温和回退提示；世代按钮改用去重后真实计数；仅当同世代包含 2 个及以上游戏版本时展示二级「游戏版本」胶囊切换条与「全部版本（去重对照）」，并标出「当前游玩」微标签，单作世代在顶部摘要直接标明作品名；切换至《传说 阿尔宙斯》/《传说 Z-A》自动适配 `习得 / 精通`、`习得 / 加强` 表头，Z-A 视图将命中/PP 两列切换为 `发动时间` 并同步切换冷却排序按钮，混合视图下保留命中/PP 并在招式名旁轻标 `发动 Xs`；单版本视图隐藏重复游戏名，全部版本视图并排展示紧凑游戏徽标与跨版本去重合并计数；多版合并 TM 招式并排展示独立编号按钮并携带精准 `group` 跳转至招式机总库；切游戏后当前习得方式为 0 条时自动温和切至首个有数据方式；多形态一键筛选条与去重后的当前游戏范围精确对齐。
  - **离线招式数据治理与验证（`[修复]`）**：升级 `scripts/extract_52poke.py`（新增 `--moves-only` 模式、严格游戏标签白名单与 `Champions`/冠军跳过、未收录 `《...》` 游戏标题显式报错拦截、独立写入 `entry["game"]` 并纳入去重键、`levelUp` 按表头区分双语义/多版本/单等级去 `/ —`、`tutor` 仅保留彩色背景版本格或非版本纯文字格）并在 `scripts/verify_data.py` 新增招式版本化 4 项回归门禁与 7 个黄金样本断言（`#0012`、`#0025`、`#0001`、`#0015`、`#0902`、`#0810`、`#0906`）。执行 `--moves-only` 全量重抽（耗时 `215.27s`，6 workers，仅更新 1,025 份 `public/data/pokemon/*.json` 的 `movesByGen` 字段，非招式字段改动数 `0`；`move-learnsets.json` 保持 `292,071` 元组与 `38` 项 `formKeys`、未映射行 `0`，仅 5 条阿尔宙斯 `— / —` 条目如 `#63–65` 瞬间移动、`#129–130` 跃起 hint 由空变为 `—`；`egg-parents.json` 保持 `817` 物种 / `30,426` 招式键；`meta.json` 仅更新 `generatedAt`）：总招式条目 `350,109 -> 350,109`（总数据体积 `61.70 MB`）；Gen 7–9 `game` 归属覆盖率 **`100% (188,502/188,502)`**（G7 `Let's Go` `4,628` / `日月/究极日月` `56,700`，G8 `剑/盾` `40,947` / `晶灿钻石/明亮珍珠` `27,251` / `传说阿尔宙斯` `5,103`，G9 `朱/紫` `51,613` / `传说Z-A` `2,260`，Gen 1–6 无 `game` 字段，全库 `extra` 零 `game` 冗余前缀、零未收录标题、零 `Champions`/冠军残留）；`levelUp` 多余 `/ —` 或 `— /` 由 **`13,182 -> 397`**（清除 **`12,785`** 条，Gen 8 剑/盾与晶灿钻石/明亮珍珠及 Gen 9 朱/紫均为 `0` 条，保留 `397` 条均为合法双语义/多版本表）；`tutor` 白底不可学格子修复共精确清洗 **`36,743`** 条 `extra`；`python3 scripts/verify_data.py` 与前端 `npm run typecheck && npm run build`（`3.18s`）均通过。
- **原因 / 复盘**：
  - 此前第 7–9 世代多款作品（如《剑/盾》+《珍钻复刻》+《传说 阿尔宙斯》，或《朱/紫》+《传说 Z-A》）的招式平铺混排，导致世代计数虚高 2–3 倍、表头语义错位且多版本 TM 编号与冷却信息混杂；通过结构化 `game` 字段、独立去重视图模型与按需显现的二级版本切换条，在保持单世代/单作界面克制的前提下实现分版本精准查表与跨版本去重对照。

### 2026-12-27 — `[修复]` 「探索」宫格升级为液态玻璃原生生长动效，根治残影与卡顿并上线滚动后隐藏滚动条

- **改动内容**：
  - **为 `GlassPopup` / `GlassPopover` 增加 `opening="grow"`、`surfaceTone` 与 `contentBlur` 扩展能力（`[优化]` / `[修复]`）**：向后兼容地扩展 `src/components/liquid-glass/glass-popup.tsx` 与 `glass-popover.tsx`，支持复用「系统菜单」同款 iOS 26 液态玻璃原生生长动效（从按钮轮廓直接弹性生长展开并丝滑缩回，无下坠圆球中间态）；支持按当前皮肤极性显式指定浮层表面明暗（彻底修复深红顶栏导致浅色模式浮层玻璃被误判为纯黑磨砂的问题）；支持在大面板上关闭动画期间的整树 `filter: blur` 重绘以显著提升帧率。
  - **升级顶栏「探索」宫格并启用滚动后自动隐藏微滚动条（`[修复]` / `[优化]`）**：在 `src/components/PokedexFrame.tsx` 中将「探索」切换为 `opening="grow"` + `surfaceTone={isDark ? 'dark' : 'light'}` + `contentBlur={false}`，移除外层多余固定大投影 `shadow-2xl` 并将内层底板改为轻透衬底，彻底根除关闭时的矩形投影空壳与黑灰圆球残影；在 `src/index.css` 新增 `.dex-scroll-autohide` 样式，默认透明隐藏、滚动时 120ms 浮现 6px 圆角滑块、停止 850ms 后在 320ms 内柔和隐藏。
- **原因 / 复盘**：
  - 相比放弃液态玻璃生长感改为普通浮层或居中弹窗，直接复用组件库原生的 `grow` 生长模型并精准修复外层冗余投影、深红顶栏底色误判和整树逐帧模糊三大瓶颈，既完整保留了“从按钮原地弹性生长、再流回按钮”的招牌液态玻璃灵动感，又彻底消灭了视觉残影与掉帧。

### 2026-12-27 — `[优化]` 顶栏全局搜索交互全面升级：点外收起保留关键词、一键清空、全量滚动提示与 ⌘K 强唤起

- **改动内容**：
  - **搜索面板失焦自动收起与一键清空（`[优化]`）**：改进 `src/components/liquid-glass/glass-search.tsx` 展开状态机，点击搜索框外部或 `Tab` 切离焦点时下拉结果自动弹簧收起且保留已输入关键词/单层筛选，再次点击或唤起搜索时零延迟恢复展开；在搜索框右侧以轻量圆形「清空（×）」按钮替代重复图标，点击一键清空并失焦；按 `Esc` 一步直接清空关键词与单层筛选并收起面板（空框再按 `Esc` 失焦），选定结果执行完成后同步清理残留分类态。
  - **补全可搜索能力提示并升级停顿式横向滚动字幕（`[优化]`）**：在 `src/components/PokedexFrame.tsx` 中将占位提示补全为「搜精灵 / 招式 / 特性 / 属性 / 道具 / 招式机 TM / 编号与俗称 / 拼音 / 功能直达 (⌘K)」，完整呈现 6 大词库与多维匹配能力；将跑马灯升级为「开头静停 3.6 秒 → 轻柔缓起 → 匀速滑行 → 轻柔刹停归位」节奏，并优化左侧微渐隐避免静止首字发虚。
  - **修复 `⌘K` / `Ctrl+K` 触发拦截与零反馈问题并新增 `/` 唤起（`[修复]`）**：将全局监听提升至捕获阶段、兼容 `event.code === 'KeyK'` 物理键位并放开页面其他筛选控件的过度屏蔽（保留模态弹窗 `inert` 保护），新增非输入态单键 `/` 唤起；触发时自动滚回顶栏视野、点亮 680ms 柔和聚焦光环并全选已有文本，空框时跳过 2 秒等待即时弹出 4 颗分类液滴。
- **原因 / 复盘**：
  - 原 `GlassSearch` 的 `open` 仅由 `query !== '' || chosen !== null` 决定，且 `⌘K` 监听位于冒泡阶段、被页面其他输入框屏蔽且触发后缺少立即可见的视觉变化，造成结果框常驻遮挡与“快捷键不生效”体感；通过 `collapsed` 受控收起 + 外部 `pointerdown` 捕获监听 + `summonTrigger` 即时反馈一次根治。

### 2026-12-27 — `[新增]` 补齐 48 项高价值常驻功能重要物品（723→771 项）并清除全站硬编码计数

- **改动内容**：
  - **精选扩充 48 项常驻功能重要物品与掉落进化物（`[新增]`）**：在不膨胀既有 9 大分类的前提下，从重要物品与掉落物中精选补齐 **48 项** 高频实用道具——11 项常驻护符与卡娜莉玩偶（闪耀/圆形/防晃/证章/经验/晶耀护符及 5 色卡娜莉玩偶）、10 项形态转换与碧草面具、3 项进化道具（恶之挂轴、水之挂轴、索财灵的硬币）、2 项洗翠石板（净空/传说石板）、5 项对战系统手环与太晶珠、17 项经典探索与实用工具（学习装置、离洞绳、宝可追踪、对战搜寻器、钓竿与自行车等），全库由 723 项扩充至 **771 项**（`items.json` `353.9 KB`、`battleEffect` 覆盖 `746/771 = 96.76%`），同步补齐 11 项常用别称检索。
  - **双源图标与结构化获取途径全量同步，前端与测试动态化（`[新增]` / `[优化]`）**：同步生成 `item-media-manifest.json`（覆盖 `767/771 = 99.48%`，848 条唯一图标 URL 全量在线实测 HTTP 200 与魔数通过）与 `item-acquisitions.json`（覆盖 `768/771 = 99.61%`，共 `9,705` 条，48/48 均为 `available` 且有非空条目）；清除前端导航、弹窗兜底、道具页与测试套件中的写死 `723` 契约，改为随数据集动态校验并补充 48 项分类/别称/语义回归用例。
  - **两轮独立验收发现并根治多处提取与分类瑕疵（`[修复]`）**：修复球果盒误归「制球球果」、书名号内叹号误截断（学习装置/精灵球，全库 `《》` 零不平衡）、圆形护符半角逗号规范化、灯浆果抗性减伤说明漏抓（18/18 抗性果全非空）、繁体「鑲」漏字及「：；」标点撞车；修复无价非卖品误标为商店购买问题（`gracidea`/`prison-bottle`/`good-rod`/`old-rod`/`vs-seeker`/`exp-share` 全部归 0，全库 `shop` 净减 **76 条**误标且真实可购道具零误伤）。
  - **验证**：`python3 scripts/verify_data.py`、`npm run typecheck`、全量 50 套 / 173 项单元测试（3.58s）与 Vite 生产构建（3.24s）全部通过。
- **原因 / 复盘**：
  - 采用精选方案 B 而非全量倒灌 300+ 一次性剧情钥匙/票券及 186 项野餐食材/装饰，既完整覆盖玩家日常刷闪、孵蛋、形态切换、进化与机制查表需求，又避免稀释检索信噪比与破坏现有 9 大分类体系。

### 2026-12-27 — `[修复]` 全库补齐 249 项缺失道具具体作用说明并统一弹窗与预览动态标题

- **改动内容**：
  - **升级 `scripts/build_items_tm_data.py` 效果提取引擎（`[修复]`）**：扩充主线章节标题白名单至「使用效果 / 游戏中 / 对战外」，支持穿透 `<h2>` 完整合并「对战中 + 对战外」双重效果并自动去重；在 DOM 层剥离 `<sup>` 版本字母与脚注星号、跳过导语段与纯废话（“不能使用”等）、清洗标点撞车与连字错字（“变成变成”）；放开珍宝化石、其他分类与全部 18 种太晶碎块提取，为 `competitiveItems` 双重效果道具（金属膜、王者之证、锐利之爪、深海鳞片等）补全进化说明，并将进化石/进化道具摘要上限放宽至 240 字以保留全部进化对象；重生成后 `items.json` 具体作用覆盖率从 **448/723（61.96%）** 跃升至 **697/723（96.40%）**，体积从 `288.8 KB` 增至 **`331.8 KB`**（仅 +43.0 KB，远低于 440 KB 红线），剩余 26 项均为客观无额外机制的纯收藏珍宝或基础说明已完整的树果。
  - **调整弹窗顺序并按分类动态命名具体作用标题（`[优化]`）**：在 `src/components/ItemDetailDialog.tsx` 中将具体作用区移至获取途径前面（与列表预览统一）；在 `src/lib/itemsLoader.ts` 新增共享函数 `getItemEffectHeading`，并在弹窗、右侧吸顶预览卡及窄屏行内抽屉三端同步按品类呈现「对战与实战机制」「进化与使用效果」「具体作用与机制」（搭配对应语义图标）。
  - **验证**：在 `tests/itemsTmData.test.ts` 新增 ≥95% 覆盖率、零版本尾注/零标点撞车/零繁体漏字及 17 项核心黄金样本回归断言；`python3 scripts/verify_data.py`、`npm run typecheck`、全量 50 套 / 172 项单元测试（4.15s）与 Vite 生产构建（3.13s）全部通过。

### 2026-12-27 — `[新增]` 道具获取途径离线数据基座、全套交互升级与招式机截断修复（第一期）

- **改动内容**：
  - **新建道具获取途径离线数据管线 `scripts/build_item_acquisitions.py` → `public/data/item-acquisitions.json`（`[新增]`）**：从本地 52poke ZIM 归档提取全量 723 项核心道具的获取途径（页面命中 `723/723`，有效结构化覆盖 `720/723 (99.59%)`，仅 `cherish-ball`/`strange-ball` 纯文本说明与 `fairy-gem` 未实装属客观边界），严格对齐 `src/data/gameVersions.ts` 的 39 个正作版本 ID；实现 DOM 层拆条防粘连、行内 `<sup>` 版本上标精准拆分、兼容《传说 Z-A》16 个漏写 `获得方式` 标题的新超级石、旁支与活动赠送隔离、拾荒表按 29 列索引映射、双向合并 `pokemon/*.json` 野生携带（补全 Gen 2 老树果等漏项）以及「包包信息」购入价回填（严格遵守仅本版存在 `shop` 条目才关联买价的防误判铁律）；采用自描述 `compact-v1` 紧凑数组格式压至 `908.3 KB`（独立懒加载，不膨胀 `items.json`）。
  - **前端共享获取途径架构与交互全面升级（`[新增]` / `[优化]`）**：新建 `src/lib/itemAcquisitions.ts`（无损水合、`WeakMap` 派生索引、五类版本状态机、同代双版共有/独有对比、四档多货币价格升序排序）、原生轻 DOM 药丸版版本选择器 `src/components/GameVersionPillSelect.tsx` 以及双模式零玻璃嵌套面板 `src/components/items/ItemAcquisitionPanel.tsx`；升级 `ItemDetailDialog.tsx`（获取途径移至首屏主舞台、整合野生携带、支持双版对比/全世代折叠/一键复制/店名反查/珍宝卖价突出/进化路线直达）、`ItemListPreview.tsx`（列表行固定高获取微签 + 吸顶卡/窄屏抽屉紧凑速览）与 `ItemsPage.tsx`（Tab 1 接入游玩版本、收敛 4 行筛选区、`仅看本作可得`、`6 枚途径胶囊`、商店地点搜索反查、竞态防闪跳与防误空态、跨 Tab 招式机命中引导）。
  - **顺手修复野生携带脏词元、招式机 44 字截断并补齐 3 处漏接弹窗入口（`[修复]`）**：清理 `items.json` 全部 8 条 `wildHolders` 异常词元（`TM` / `PHGSS` / 孤立 `P`）；解除 `tm-catalog.json` 44 字暴力截断（体积 `265.6 KB`，《朱/紫》229 条零截断完整保留制作材料），如实标注《传说 Z-A》160 条 `obtainMissing: true`；为 `BossDetailDrawer.tsx`、`CatchCalculatorPage.tsx`（Top 3 与全量 23 球）以及 `BattleTab.tsx`（对应薄荷与 `berryHint.confusedBerry`）补齐 `openItem` 点击直达。
  - **验证**：`scripts/verify_data.py` 新增 9.8 节（外键、39 版本白名单、覆盖率、零繁体/模板/粘连、11 项黄金样本）与增强 9.1/9.2 全量 `PASS`；更新 `tests/itemsTmData.test.ts` 并新增 `tests/itemAcquisitions.test.ts`，`npm run typecheck`、全量 50 套 / 171 项单元测试（3.89s）与 Vite 生产构建（2.88s）全部通过；确认新增 `ItemAcquisitionPanel` 与 `GameVersionPillSelect` 零 WebGL2 玻璃嵌套。
- **原因 / 复盘**：
  - 将详细获取途径拆分为独立 `compact-v1` 懒加载 JSON，既守住 `items.json` 轻量红线（288.8 KB、723 项）与 `ItemIcon` 极速解析，又使原始体积从 1,787.6 KB 降至 908.3 KB（远低于 1,100 KB 门禁）；通过 `<a>` 完整文本优先匹配与正则剥离 `Let's Go` 根治了 `Let's Go！皮卡丘` 误配 Gen 1 `yellow` 的隐患。

### 2026-12-27 — `[优化]` 随机扫描升级为动画感奇遇播报、一键扔球收服与轻柔叫声，同步优化详情页浏览连贯性

- **改动内容**：
  - **随机扫描动画奇遇播报与经典精灵球收服动效（`[优化]`）**：新建 `src/lib/scanEncounter.ts`、`src/components/PokeballCatchBadge.tsx` 并接入大厅「随机扫描一只」（`HomePage.tsx`）与全局通知栏（`PokedexFrame.tsx`），按「闪光奇遇彩蛋（约 4%） / 幻之 / 传说 / 究极异兽 / 悖谬 / 地区·超进化·超极巨特殊形态 / 首次遇见 / 再次未收 / 已收服重逢」分层生成经典动画图鉴感与少量洛托姆口癖混排的动态文案，融合 18 种属性野外生态短句、出身地区与物种分类并防连抽重复；未收服目标的提示卡附带经典红白精灵球图标的「扔球收服」按钮，点击后原地演绎正统游戏同款“三段左右摇晃 + 红灯闪烁 → 咔哒微压锁定 + 球顶三颗金色星芒与光环绽放”完整收服动画并同步点亮已收服（支持撤销与减弱动态效果降级）；命中时以轻柔低音量（`0.14`）自动轻播对应宝可梦叫声。
  - **详情页同标签连续翻页与获得方式默认全览（`[修改]`）**：详情页顶部「上一只 / 下一只」翻页按钮、键盘左右方向键以及进化链内跳转均保留当前所在标签页（`?tab=...`）不再重置回基础档案；「地区分布 → 历代野生栖息地与获得方式」在未开启全局游玩版本时默认选中「全部有记录」；移除顶栏系统菜单底部冗余的性格矩阵入口（保留探索菜单、全局搜索与页面内联 4 处入口）。
  - **详情页「推荐性格」三层引擎与右侧液态玻璃自适应控件（`[新增]` / `[修改]`）**：新建 `src/lib/natureRecommender.ts`（精校表覆盖特殊机制、双形态分化与贴吧/攻略实测核查的 55+ 组核心物种 + Top 5 招式质量评估防物理 TM 偏置 + 毒疗/纯朴/高耐识别 + 完整覆盖 56～64 速段的六维通用决策树，100% 覆盖 1,025 只宝可梦及全部特殊形态）；在详情页「对战能力 → 实数能力值实时估算」（`BattleTab.tsx`）中移除与左侧/5×5 矩阵重复的「全部 25 种性格」下拉框，替换为液态玻璃「推荐性格」控件（单一推荐时呈固定液态玻璃一键套用按钮，2～3 项多推荐时呈精选液态玻璃下拉框并附定位标签与推荐理由，随形态与种族值组实时重算）。
  - **验证**：新增 `tests/scanEncounter.test.ts`（6 项）与 `tests/natureRecommender.test.ts`（5 套含全量 1,025 只回归、60 速段零空洞与贴吧/攻略 11 组复核回归），单元测试、`npm run typecheck` 与 Vite 生产构建全部通过。

### 2026-12-27 — `[新增]` 多皮肤双轴解耦架构与 6 款宝可梦专属高定液态玻璃皮肤体系

- **改动内容**：
  - **建立「明暗光学极性 × 皮肤外观层」双轴正交解耦底座（`[新增]`）**：新建单一真相皮肤注册表 `src/lib/skins.ts` 与纯 CSS/SVG 光学微肌理层 `src/styles/skins.css`，演进 `src/lib/theme.ts` 与 `src/hooks/useTheme.ts`；底层 `data-theme` 与 `html.dark` 始终严格锁定 `'light' | 'dark'`，零改动 `src/components/liquid-glass/` 原版文件，切肤时同步维护 `html[data-skin]`、唯一 `skin-*` 类名与 6 位 `#hex` `--glass-surface` 自动唤醒全部玻璃控件与折射缓存刷新。
  - **首发 6 款（3 浅 + 3 深）宝可梦专属高定皮肤与专属矢量球标（`[新增]`）**：精修收编原双主题为 **初代赤瓷**（默认浅）、**黑曜夜航**（默认深），新增 **纪念白瓷**（全系唯一浅银珠光顶栏 + 2px 朱红腰线）、**洗翠古卷**（墨松青漆器 + 洁净宣纸纹 + 印泥朱红）、**星晶第零**（矿洞深蓝黑 + 三极克制棱镜柔光 + 44px 六边形晶格）与 **豪华鎏金**（曜石黑漆 + 拉丝冷香槟金）；全部浅色屏相对亮度锁定 `L >= 0.86`、深色屏 `L <= 0.14`，全套纯矢量增量零位图负担；新建 `src/components/SkinPokeballBadge.tsx` 同步切换 6 款专属球标。
  - **上线「外观与皮肤工坊」弹窗、四色流体光浪换肤与详情页属性氛围联动（`[新增]`）**：不增加顶栏第 4 块玻璃，顶栏太阳/月亮键升级为“按极性记忆快切”（右键直开皮肤工坊），系统菜单首项与 `⌘K` 命令搜索接入 `SkinGalleryDialog`（微型硬件缩略卡实时试穿、取消自动还原、零玻璃嵌套）；引入原版 `glass-sweep` 子路径为快切与确认应用播放专属四色光浪；新增跨皮肤通用的「详情页属性氛围联动（柔和/关闭）」开关，进入详情页时 0.6 秒柔焦融入主副属性色，列表与数据矩阵不受干扰。
  - **全站视觉孤岛、双端防闪烁与存档备份向后兼容闭环（`[优化]` / `[修改]`）**：收口 6 大全局弹窗（统一接入 `useTheme().dialogOptics` 与 `--dex-dialog-*`）、顶栏探索浮层、详情页 3 大观测台（统一 `36px` 网格与 `--dex-stage-bg`）、`QuickPageScrubber` / `BattleTab` 纯画布滑块以及全站 11 个文件中的硬编码激活红；升级 `index.html` 首屏防 FOUC 映射与 Electron `electron/main.mjs` / `preload.mjs` 外观持久化 IPC（同步窗口底色与 `nativeTheme.themeSource` 消除浅色冷启动黑闪）；扩展 `src/lib/backupManager.ts` 可选字段 `skin` 与 `detailAmbient`（100% 向后兼容旧版备份）。
  - **验证**：新增 `tests/skinsTheme.test.ts`（涵盖亮度红线、唯一 `skin-*` 同步、极性记忆快切、备份恢复与异常回滚），`npm run typecheck`、全量 46 套 / 155 项单元测试、Vite 6 生产构建（3.30s）全部通过；`git diff src/components/liquid-glass/` 为空；`audit.mjs` 确认本次新增与修改文件 **0 新增 Error、0 新增 Warning**（基线历史既有 `LG003` 与 `TeamBuilderPanel.tsx` `LG108` 未触碰）。
- **原因 / 复盘**：
  - 液态玻璃纯 Canvas 运行时硬依赖 `light/dark` 二值 `data-theme` 与 6 位 `#hex` `--glass-surface`，且仅监听 `data-theme` / `html.class`；同时在 `:root` 设 `--glass-tint` 会污染浅画布+深顶栏对比度，`body` 设为深红会误伤 `glass-sweep` 极性探测。通过双轴解耦、`skin-*` 类名唤醒、作用域隔离、`--dex-page-backdrop` 与纯矢量 ≥36px 肌理设计，一次性根治代码脏乱、视觉孤岛与性能风险。

### 2026-12-27 — `[优化]` 全站 18 属性小圆点统一升级为现代官方风格内联矢量图标

- **改动内容**：
  - **新建纯单色透明镂空矢量组件 `src/components/TypeIcon.tsx`（`[优化]`）**：基于 MIT 协议开源矢量集（`partywhale/pokemon-type-icons`，对应《晶灿钻石/明亮珍珠》《传说 阿尔宙斯》《朱/紫》及 52poke 百科现行 18 属性造型），移除外圈底盘并将 8 个含内部孔洞/眼睛/铆钉的属性合并为 `fill-rule="evenodd"` 透明镂空路径，按真实边界框裁切紧致正方形 `viewBox`；全部 18 个图标直接以约 17 KB 内联源码随主包离线分发，零网络请求且无需扩充 1.5 GB 离线图包；未知属性平滑回退圆点兜底。
  - **全站 9 个文件零遗漏替换并保持原配色方案不变（`[优化]`）**：替换 `src/components/TypeBadge.tsx`（全站 30+ 处通用胶囊）以及 8 个手写属性圆点组件（`TypePickerBar`、`CoverageCheckPanel`、`CounterLabPanel`、`BossDetailDrawer`、`CounterCardGrid`、`TeamHealthDashboard` 18 属性防线红绿灯、`MoveComboFinder`、`PokedexFrame` 全局搜索）；保持原有背景/边框/文字配色不动，浅色模式沿用属性主色 `hex`、深色模式自动采用高对比 `textDark`、选中实心反白态自动反白，消除按钮选中前后宽度抖动；微调 `TypeBadge` 左侧内边距平衡视觉留白。
  - **验证**：`npm run typecheck`、全量 44 套 / 151 项单元测试与 Vite 6 生产构建（3.11s）全部通过，全站属性小圆点 0 残留。

### 2026-12-27 — `[修复]` 彻底清洗全图鉴地区图鉴历史脏键并将源数据修复合入上游主提取脚本，及 `[优化]` 详情页地区编号直达与游玩版本高亮

- **改动内容**：
  - **全图鉴地区图鉴历史字段彻底清洗同步（`[修复]`）**：新建 `scripts/sync_regional_dex_fields.py`（支持 `--dry-run` / `--apply`），以已验真的 24 份官方地区图鉴总表 `public/data/regional-dexes.json`（100% 覆盖全部 1,025 只物种、共 5,474 条连续无撞号编号）为唯一真理源，统一按第 1–9 世代正序重写 `public/data/pokedex-index.json`（变更 948 只）与全部 1,025 份 `public/data/pokemon/*.json` 的 `regionalDex` 与 `distributions.regionalDexList`（新增可选 `dexId` 字段）；总索引唯一键由 594 个收敛至严格 24 个（含阿罗拉岛屿/数字粘连的 565 个脏键全部清零），详情页地区条目由 4,905 条补全至 5,474 条（333 条粘连脏条目清零），重点图鉴计数全面还原至官方精确值（帕底亚 `663→400`、北上乡 `100→200`、蓝莓学院 `168→243`、伽勒尔 `584→400`、铠岛 `110→211`、王冠雪原 `75→210`、洗翠 `225→242`、密阿雷 `363→232`、异次元 `131→132`）。
  - **详情页地区编号卡片交互升级（`[优化]`）**：扩展 `src/types/pokemon.ts` 的 `PokemonRegionalDexEntry` 增加可选 `dexId`，更新 `src/components/detail/DistributionTab.tsx` 让每张地区图鉴卡片支持点击直达收集中心对应图鉴，并在开启全局游玩版本时自动高亮匹配当前版本的图鉴卡片（零玻璃嵌套）。
  - **上游主提取脚本 `scripts/extract_52poke.py` 永久根治防回退（`[修复]`）**：合入单特性合并行 `expAt100` 独立抽取（`_extract_exp_at_100_from_node`）、零脏行野生携带物品清洗（支持多形态 `_toggle` 地区分表如阿罗拉小拉达/拉达自动标注形态）以及信息框跳过阿罗拉四岛粘连 + 全量收尾自动对齐 `regional-dexes.json` 逻辑；对全库 1,025 只宝可梦离线 ZIM 页面做内存全量直抽回测，实测 `expAt100` 覆盖 `1,025/1,025 (100%)`、`heldItems` 脏行与繁体字残留均为 `0`。
  - **回归门禁与全量验证（`[修复]`）**：在 `scripts/verify_data.py` 新增地区图鉴零脏键、零粘连与索引/详情 100% 同步回归断言，并在 `tests/regionalExclusivesData.test.ts` 补齐绿毛虫/皮卡丘与总索引同步单测；`verify_data.py`、`verify_battle_data.py`、`npm run typecheck`、Vite 生产构建及全仓 44 套 / 151 项单元测试全部通过。
- **原因 / 复盘**：
  - 此前 v1.2.0 虽已引入干净的 `regional-dexes.json` 并用一次性补丁脚本洗净落盘 `expAt100` 与 `battle.heldItems`，但旧版 `pokedex-index.json` / `pokemon/*.json` 的地区图鉴字段仍残留 52poke 信息框阿罗拉岛屿粘连与 DLC 漏号，且上游主提取脚本 `extract_52poke.py` 尚未合入修复存在重跑回退风险；本次一次性完成数据同步、前端直达联动、上游脚本合入与自动化回归门禁四层闭环。

### 2026-12-27 — `[新增]` 招式百科与全世代招式机双向打通，`[优化]` 术语口径与当前游玩版本联动，`[修改]` 精简探索弹窗，及 `[修复]` 招式机版本筛选不同步

- **改动内容**：
  - **双向索引底座与游玩版本精确匹配（`[新增]`）**：在 `src/lib/itemsLoader.ts` 新增 `findTmsForMove`、`getTmMoveIdSet`、`findMoveForTm`、`getTmGameGroupForVersion`、`matchesTmGameVersion` 与 `GAME_VERSION_TO_TM_GROUP`，以 `WeakMap` 缓存实现 `moves.json`（935 招）与 `tm-catalog.json`（1,329 条、12 套历代编号表、覆盖 358 招，100% 精确匹配）O(1) 双向反查，并覆盖全部 39 个正统游玩版本与 7 条子版本分叉/专属秘传机精确过滤（显式识别《传说 阿尔宙斯》无招式机机制）。
  - **招式详情弹窗新增「历代招式机」反查与精准定位跳转（`[新增]`）**：在 `src/components/MoveDetailDialog.tsx` 附加效果/联动特性之后、历代变更/全量习得名单之前静默并行加载并呈现「历代招式机」区块（577 个非招式机招式零占位，`<= 4` 条全量展示，`> 4` 条默认展示前 3 条可折叠展开，内部 0 玻璃嵌套）；联动全局「当前游玩版本」置顶高亮本版招式机并提示未收录或《传说 阿尔宙斯》无招式机机制；点击单条关闭弹窗直达 `/items?tab=tm&gen=...&group=...&q=...&tmId=...` 精准定位（全量 1,329 / 1,329 条含同编号子版本分叉零漏命中），并提供「在总库查看全部 →」直达该招式历代全部记录。
  - **全世代招式机页新增「招式参数」合并列、游玩版本快捷筛选与双向互跳（`[新增]` / `[优化]`）**：在 `src/pages/ItemsPage.tsx` Tab 2 懒加载 `moves.json`，表格新增「招式参数」紧凑合并列展示属性徽标、物理/特殊/变化分类与威力（悬停提示威力/命中/PP）；支持 `tmId` 精准跨页自动翻页、柔和天蓝高亮、平滑居中滚动及筛选变更后自动清除高亮；非侵入式接入当前游玩版本（对应版本分组标点提示、「全部版本」旁新增可开关的 `仅看当前游玩（{gameGroup}）` 快捷按钮、表格版本列精确子版本「当前」标记，不劫持 G1–G9 默认顺序）；底栏新增「招式百科」互跳入口。
  - **全量招式百科新增「仅看有招式机」筛选与行内徽标（`[新增]`）**：在 `src/components/moves/MoveCatalogView.tsx` 静默懒加载招式机集合，于招式名旁新增低饱和只读 `招式机` 徽标，于统计栏右侧新增 `仅看有招式机` 筛选胶囊（纳入重置状态与加载中保护）及 `招式机总库` 互跳链接。
  - **统一老玩家友好术语与统计口径（`[优化]`）**：在 `src/pages/MovesWorkshopPage.tsx`、`src/components/moves/MoveCatalogView.tsx` 与 `src/pages/ItemsPage.tsx` 彻底停用「光盘」等生硬表述，清晰区分「全世代 935 招（独立招式，按初登场世代）」与「1,329 条历代招式机编号条目（跨 12 套版本编号表、涵盖 358 招，按作品世代）」，拆分道具与招式机独立世代下拉文案，副标题随 Tab 动态切换，并在招式机统计行实时展示去重涵盖招式数与口径轻提示。
  - **精简探索弹窗与修复招式机版本筛选交互缺陷（`[修改]` / `[修复]`）**：在 `src/components/PokedexFrame.tsx` 中移除「探索」弹窗顶部与首页筛选栏重复的当前游玩版本切换条，保持弹窗清爽；修复 `src/pages/ItemsPage.tsx` 招式机页「全部版本」胶囊按钮与右侧作品世代下拉框不联动的交互缺陷，点击「全部版本」同步重置世代与版本组并正确联动高亮态。
  - **验证与回归**：通过 `npm run typecheck`、Vite 6 生产构建（3.15s）、全量 44 套 / 150 项自动化单元测试全绿，以及全量 1,329 条单条精准直达、358 招总库查看与 6 类同页 URL 跳转竞态端到端机检验证。
- **原因 / 复盘**：
  - **口径解惑与 `group + tmId` 双重锚定**：第 7/8/9 世代各存在 2 套独立招式机编号体系（如 Gen 9《朱/紫》与《传说 Z-A》共用 `TM069`），且第 4/6 世代存在同编号子版本分叉（如 Gen 4 `HM05`、Gen 6 `TM94`）；通过清晰区隔「独立招式（初登场世代）」与「招式机编号条目（作品世代 + 实时去重招式数）」，并以 `gen + group + q + tmId` 协议精准定位、配合 `skipNextUrlWriteRef` 消除同页导航 URL 竞态，彻底解决跨版本编号冲突与口径混淆。

### 2026-12-27 — `[备注]` v1.4 规划暂缓与后续候选开发备忘

- **状态说明**：本轮迭代暂止于 v1.2/v1.3 功能闭环及全量道具图标、列表预览打磨，**v1.4 暂不立项开发**，特此沉淀至开发日志留作后续按需启动的参考清单（原第三梯队中的「特殊进化总览与条件反查 `/evolutions`」已前置落地完成，不再列入待办）。
- **后续候选清单（预计总离线数据增量约 0.38 MB，全部按需懒加载且不增宽顶栏 3 块玻璃）**：
  1. **实战伤害计算器（Damage Calc）+ 全环境速度线（Speed Tiers）**：作为对战工坊（`/battle`）第 5 标签页接入，复用现有形态/招式/体重与 399 场 Boss（含 53 只 7 星太晶战）数据，支持 16 档乱数确一/确二、太晶双倍本系、双打群体衰减、体重招式威力及顺风/围巾/麻痹/天气/戏法空间速度线；同步为冠军配队槽位扩展性格、个体值（IV）、努力值（EV）、等级与太晶属性，补齐 Pokémon Showdown 满血双向互通。
  2. **对战机制与跨世代差异口袋手册**：基于本机 52poke 归档增量提取 `battle-mechanics.json`（约 100 KB），并复用现有多世代相克、天气与场地底座，补齐异常状态、状态变化、能力变化正负六阶精确倍率、先制度阶梯（从帮助 `+5` 到戏法空间 `-7`），以及老世代与改版玩家高频查阅的「第 1–3 世代按属性分物特对照表」（入口归入「探索」宫格百科词典）。
  3. **刷闪计数器 + 《朱/紫》三明治食谱与 6 星太晶坑锦囊**：刷闪计数器零新数据（复用本地异色立绘/动图，提供 50%/90%/95% 概率里程碑与历次记录）；另可从本机 52poke 归档增量提取 `sv-guides.json`（约 280 KB，含 151 道三明治按目标食力/现有秘传调味料反查配方，以及 250+ 场帕底亚/北上/蓝莓 6 星太晶坑配招与秘传料掉落表，支持一键跳对战工坊找打手与算伤害；入口归入「探索」宫格收集与趣味）。
  4. **Mac / Electron 桌面端伴侣模式**：零新数据，扩展 `electron/main.mjs` 与 `preload.mjs` 原生 IPC，提供全局快捷键（如 `Cmd+Shift+P`）秒唤查表、一键置顶紧凑悬浮窗（Always-on-Top，方便边玩游戏边看属性弱点或点刷闪计数）及原生文件保存对话框；Web 网页端自动隐藏优雅降级（开关归入顶栏右侧系统菜单）。

### 2026-12-27 — `[新增]` 道具百科「列表预览」双栏工作台、一键展开全部 723 项与快速跳页滑块

- **改动内容**：
  - **双栏列表预览与手机端行内展开（`[新增]`）**：新建 `src/lib/itemListHelpers.ts` 与纯轻 DOM 零玻璃嵌套组件 `src/components/items/ItemListPreview.tsx`，在 `src/pages/ItemsPage.tsx` 升级「卡片 / 列表预览」双视图（同步 URL `?view=list` 与 `localStorage` 偏好）并复用快速跳页滑块 `QuickPageScrubber`（拖动浮标实时展示目标页首尾道具名，扩展 `rangeTitlePrefix` 以区分宝可梦与道具）；列表预览支持 `60/页` 与一键「全部（723 项）」流畅拉通浏览、默认分类排序下自动生成分类分组头与「仅看此分类」、表头直点排序（世代/投掷/野生/Boss 与顶部排序下拉双向同步）及宽屏 `↑`/`↓` 键盘极速切预览；宽屏右侧常驻吸顶实时预览卡，完整呈现分类径向光晕大号图标、序号切换与一键复制、完整基础与对战效果、树果口味/产量/自然之恩/半血混乱预警、野生携带宝可梦官图直达卡以及进化道具路线直达；中窄屏与 390px 手机端自动降级为行内原地展开预览抽屉，零横向溢出。
  - **验证与单测**：新增 `tests/itemListHelpers.test.ts`（4 项单测，全仓扩至 44 套 / 150 项全绿），通过 `npm run typecheck`、Vite 6 生产构建（3.68s），并在真实无头 Edge（WebGL2 + 本地 `electron/mediaServer.mjs` 真实图标回源）完成 1360 浅/暗双主题、野生排序吸顶与 390 手机端行内展开截图复核（0 裂图、0 控制台错误、0 玻璃嵌套、0 横向溢出）。

### 2026-12-27 — `[新增]` 全量 719 项道具图标清单、双端离线图包扩容至 13,155 张与全站图标视觉接入，及 `[修复]` macOS 图包构建 `.DS_Store` 缺陷

- **改动内容**：
  - **全量道具图标清单与全量并发可达性实测（`[新增]`）**：新建 `scripts/build_item_media_manifest.py` 生成与 `battle-media-manifest.json` 严格同构的 `public/data/item-media-manifest.json`（307.8 KB / gzip 25.3 KB），覆盖 **719 / 723（99.45%）** 项真实官方道具图标（其中 684 项具备 2–3 域名容灾，落盘 2,693 条候选 URL 全量实测返回 HTTP 200 与有效 PNG 魔数；4 项第 2 世代废除且官方未绘制背包图标的道具 `berserk-gene`、`pink-bow`、`polkadot-bow`、`brick-piece` 绝不写入问号占位图，留交前端优雅降级）；同步在 `scripts/verify_data.py` 新增 9.7 节外键/白名单/零占位图门禁并新增 `tests/itemMediaManifest.test.ts`（4 项单测全过）。
  - **双端离线媒体管道扩展 `item` 分类与图包扩容（`[新增]` / `[修复]`）**：扩展 `shared/mediaRegistry.mjs`、`shared/assetMedia.mjs`（支持多 manifest 合并查表与分源白名单校验）、`shared/mediaPackImporter.mjs`、`src/lib/zipBrowserImporter.ts`、`src/lib/mediaCache.ts`、`electron/mediaServer.mjs`、`vite.config.ts`、`scripts/build-image-pack.mjs` 及 `scripts/verify_pack.mjs` 全面纳入 `item` 道具资产（新增 `tests/itemMediaPipeline.test.ts` 5 套 / 10 项全链路单测全过）；增量复用原有 12,436 张宝可梦/多形态/对战原图并下载全部 719/719 张道具图标，安全原子重建 `packs/pokemon-all-images-gen1-9.zip` 至 **13,155 张**（增量 +7.81 MB / +0.43%，总 1,814.58 MB，`verify_pack.mjs` 全项 PASS）；顺带修复 `build-image-pack.mjs` 在 macOS 下 `/usr/bin/zip` 混入 `.DS_Store` 导致白名单校验失败以及收尾删除暂存目录偶发 `ENOTEMPTY` 报错两处缺陷。
  - **统一高颜值零玻璃嵌套 `ItemIcon` 与全站 10 处界面全面接入（`[新增]` / `[优化]`）**：新建 `src/components/ItemIcon.tsx`（纯轻 DOM 零玻璃嵌套，支持 `itemId` 零查表直渲与 `itemName` 模块级按需查表缓存、双端离线包 blob 优先与 `mediaPackVersion` 热刷新、32×32 小像素原图放大自动 `pixelated` 锐利渲染及 9 大分类配色矢量降级防裂图）；全面接入道具百科卡片（`ItemsPage.tsx`）、全局道具弹窗大号头图（`ItemDetailDialog.tsx`）、顶栏第 6 层道具搜索与离线图包管理弹窗中文资产统计（`PokedexFrame.tsx`，补齐 `item: 道具图标`、`trainer: 训练家立绘`、`badge: 道馆徽章` 及全部变体统计与新版说明文案）、特殊进化页与详情页进化链（`EvolutionsPage.tsx`、`EvolutionTab.tsx`）、培育工作台四件套/预算/遗传规则（`BreedingWorkshopPage.tsx`）、详情页野生携带（`BattleTab.tsx`）以及冠军配队全链路（`TeamRosterStage.tsx`、`TeamMemberDrawer.tsx`、`TeamTemplateGallery.tsx`）。
- **原因 / 复盘**：
  - **画质与离线容灾兼顾**：719 项道具中 709 项采用 100–160px 官方高清背包/梦世界图标，10 项 Gen 2 经典旧果实采用 32×32 官方像素图，4 项废除道具官方无图；通过在 `ItemIcon` 中依据 `naturalWidth/Height <= 40` 自适应切换像素锐化与高清平滑插值，并以 9 大分类矢量图标兜底缺图与离线无包场景，实现零裂图且大小屏均清晰通透。

### 2026-12-27 — `[新增]` 道具与全世代招式机百科、地区图鉴/版本限定/30 格活体盒位、培育 EV/IV 工作台与特殊进化反查，`[优化]` 全局游玩版本联动与数据外键门禁，及 `[修复]` 满级经验与野生携带历史脏数据

- **改动内容**：
  - **道具、树果、精灵球与全世代招式机百科（`/items`）及全局道具弹窗（`[新增]`）**：新建 `scripts/build_items_tm_data.py` 提取 `public/data/items.json`（723 项、288.7 KB，含 126 项野生可刷反查 / 609 条外键、94 项 Boss 常用、73 种树果详解与 171 项进化相关）及 `public/data/tm-catalog.json`（1,329 条 / 12 组版本分组、253.4 KB，覆盖 Gen 1–9 TM/TR/HM）；新建 `src/lib/itemsLoader.ts`（补充 89 个道具专有缺字拼音代理表，实现 100% 拼音首字母与全拼检索）、`src/components/ItemDetailDialog.tsx`（与特性/招式/性格四方双向互斥且内部 0 玻璃嵌套，完整展示对战机制、树果参数、Boss 频次与野生携带者跳转）与 `src/pages/ItemsPage.tsx` 双视图；同步打通详情页野生携带（`BattleTab.tsx`）、招式表 TM/TR/HM 编号跳转（`MovesTab.tsx`）、冠军配队（`TeamRosterStage.tsx`、`TeamMemberDrawer.tsx`、`TeamTemplateGallery.tsx`）、进化链与培育工作台道具直达。
  - **分地区图鉴追踪、双版本限定换宠清单、30 格活体盒位（`/collection`）与全局游玩版本联动（`[新增]` / `[优化]`）**：新建 `scripts/build_regional_exclusives_data.py` 绕开旧索引脏键，直接从本机 52poke 官方总表与原始归档抽取 `public/data/regional-dexes.json`（24 份官方地区图鉴 / 5,474 条连续编号、183.7 KB）与 `public/data/version-exclusives.json`（20 组双版本及 DLC 对照 / 1,031 条、54.4 KB）；新建 39 个游玩版本元数据（`src/data/gameVersions.ts`）与全局游玩版本状态上下文（`src/lib/gameContext.ts`），扩展本地进度存储（`src/lib/storage.ts`、`src/hooks/useTrainerProgress.ts`）纳入异色（`shinyCaught`）与形态（`formCaught`）收服；落地 `src/pages/CollectionHubPage.tsx` 三板块（24 份地区图鉴分卷追踪、双版本限定对照与一键复制/导出 `.txt` 缺漏换宠清单、6×5 30 格常规/异色活体图鉴盒位打卡）；全局游玩版本切换落位于探索宫格顶部、首页筛选栏与收集中心（不增宽顶栏 3 块玻璃），首页（`HomePage.tsx`）新增游玩版本轻提示条、「仅看本版地区图鉴 vs 浏览全部 1,025 只」切换、本版独占/对版需交换徽章与「异色已收服」筛选，详情页「分布」标签（`DistributionTab.tsx`）新增当前版本获取指引与匹配行高亮。
  - **培育与 EV/IV 一站式工作台（`/breeding`）+ 招式工坊 2–3 步跨蛋群遗传链（`[新增]`）**：新建 `scripts/build_evolution_and_breeding_data.py` 生成 `public/data/ev-yields.json`（1,055 条，覆盖全部 1,025 基础物种与 30 形态，含 965 条纯单维产出、386.1 KB），配套纯 TS 计算引擎（`src/lib/breedingEngine.ts`）与 `src/pages/BreedingWorkshopPage.tsx` 四板块——六维纯产刷 EV 地点反查（联动 4 件套道具弹窗）、营养饮料+羽毛/力量护具+宝可病毒战次/降努力值树果洗点三栏预算、联动 5×5 性格矩阵回填的个体值（IV）实数逆推（含总 EV ≤ 510 校验、脱壳忍者 HP=1 特例与一键填入 31V 参考值），以及 Gen 2–9 孵蛋步数对照与 8 条官方遗传规则速查；招式工坊（`MoveComboFinder.tsx`）「找亲本」新增第 8 世代及以前 2–3 步跨蛋群遗传链可视化路径（保留并升级第 9 世代野餐「模仿香草」弹窗直达），详情页「取得基础点数」旁（`ProfileTab.tsx`）新增「同项刷点」直达。
  - **特殊进化总览与条件反查专题页（`/evolutions`）（`[新增]`）**：聚合生成 `public/data/evolution-index.json`（527 条进化边含 206 条特殊进化、142.1 KB），新建 `src/pages/EvolutionsPage.tsx` 支持默认仅看特殊进化/全部切换、13 类进化条件彩色胶囊、单机免通讯开关、中/英/日/俗称/拼音多词检索及道具/招式胶囊直开弹窗，并同步接入详情页进化链（`EvolutionTab.tsx`，全量精准命中 226 处道具胶囊、41 处招式胶囊与 36 处单机免通讯标注）。
  - **全站路由集成、全局道具/TM 搜索与存档备份扩展（`[优化]`）**：在 `src/App.tsx` 同层挂载 `ItemDialogProvider` 并按需懒加载 4 条新路由独立分包；`src/config/navigation.ts` 与 `src/components/PokedexFrame.tsx` 将探索宫格扩充为 14 项并在顶部内置游玩版本快选条（0 玻璃嵌套），顶栏全局搜索静默按需接入第 6 层「道具 / TM」与 9 条子视图中/拼音直达命令；全站存档备份（`src/lib/backupManager.ts`、`src/components/BackupRestoreDialog.tsx`）同步纳入 `shinyCaught`、`formCaught` 与 `selectedVersionId`（支持智能合并、完整覆盖与异常回滚，100% 向后兼容旧版 v1.2 备份）。
  - **源数据批量清洗修复与全表自动化外键门禁（`[修复]` / `[优化]`）**：执行 `scripts/patch_exp_and_held_items.py --apply` 落盘修复 720 / 1,025 个宝可梦详情 JSON，将全库满级经验（`expAt100`）覆盖率由 `83.71%`（858/1,025）拉升至 `100.00%`（1,025/1,025，补齐全部 167 物种与 239 形态缺漏），彻底清零 `battle.heldItems` 中 1,659 条历史脏行与错位行（免责声明、活动赠送、传说阿尔宙斯掉落、5%/50% 双列与 rowspan 错位、Gen 1 时空胶囊与旁支条目，清洗为 403 物种 / 1,913 条干净记录，残余脏行与繁体残渣归零）；同步升级 `scripts/verify_data.py` 对源数据修复及全部 6 份新增离线数据集执行完整性、7 大核心地区图鉴计数与 100% 跨表外键回归门禁。
- **原因 / 复盘**：
  - **源数据清洗与绕开旧索引脏键**：早期提取数据在野生携带表和地区图鉴键位上存在免责声明混入、表格错位及 `expAt100` 缺漏；本次统一回溯本机 52poke 官方总表与原始归档，并在 `scripts/verify_data.py` 固化 6 份新数据集的 100% 外键断言（`items` / `tm-catalog` / `regional-dexes` / `version-exclusives` / `evolution-index` / `ev-yields`），保障后续迭代零坏链回流。
  - **顶栏玻璃预算与弹窗互斥一致性**：为严守顶栏右侧 3 块液态玻璃与桌面端充裕拖拽留白（1360px 窗口留白 119px），游玩版本选择器未独立占用顶栏而是收敛进探索宫格顶部、首页筛选栏与收集中心；四方百科弹窗（道具/特性/招式/性格）共用统一互斥事件确保同屏恒为 1，全部弹窗与探索浮层内部保持 0 嵌套玻璃。
  - **真机 WebGL2 验收闭环修复 5 项 UI 与移动端越界问题**：本轮除 `npm run typecheck`、Vite 6 生产构建、`python3 scripts/verify_data.py` 与 37 套 / 132 项自动化单元测试全部通过外，在真实无头 Chromium（WebGL2 激活）三视口（`1360×880`、`960×680`、`390×844`）× 浅/暗双主题全链路验收中拦截并闭环复验修复了 5 项问题（零控制台报错、零 React 警告、零本地资源 404）：
    1. 浅色主题「探索」14 项宫格（`PokedexFrame.tsx`）文字与衬底对比度穿帮 → 修复后全视口浅色模式均呈现高对比深色文字与亮白衬底，暗色无回归且 0 嵌套玻璃；
    2. 390px 移动端首页（`HomePage.tsx`）5 项收集筛选分段条向右越界 `+43px` → 调整自适应布局后完整容纳卡片内，越界 0px；
    3. 390px 移动端 `/items`（`ItemsPage.tsx`）顶部双视图 Tab 越界 `+16px` → 收口容器布局后浅/暗双主题越界 0px；
    4. 390px 移动端 `/collection`（`CollectionHubPage.tsx`）顶部 3 板块 Tab 越界 `+93px` 且地区图鉴下拉框（`#regional-dex-selector`）越界 → 优化窄屏排布后 3 项完整可点、下拉框贴合卡片宽度，越界 0px；
    5. 390px 移动端 `/breeding`（`BreedingWorkshopPage.tsx`）顶部 4 项 Tab「孵蛋」半字截断 → 调整为四等分完整居中展示且无裁切。

### 2026-12-26 — `[修改]` 顶栏减负重构与全局导航升级，`[新增]` 俗称拼音秒搜、25 性格矩阵、捕获率模拟器、特性百科页与存档备份/Showdown 互通

- **改动内容**：
  - **顶栏架构减负重构与全局导航升级（`[修改]` / `[优化]`）**：新建声明式导航与命令注册表（`src/config/navigation.ts`），重构 `PokedexFrame.tsx` 顶栏右侧，将原本 6 枚散落按钮收敛为 3 块固定 48px 液态玻璃（`对战 | 招式` 双键胶囊、「探索」三大分组 10 项功能液态玻璃宫格启动器及 `系统菜单 | 主题切换` 双图标胶囊），非首页左侧动态提示当前模块位置，Mac 1360px 窗口恢复 237px 充裕拖拽留白，手机端（390×844）收敛为两行 132px 零溢出；顶栏搜索框新增 `⌘K`/`Ctrl+K` 快捷聚焦、`Esc` 收起与「功能直达」命令层（支持中/拼音一键跳页或唤出弹窗，不挤压原 4 颗搜索液滴），并移除离线图包缓存弹窗中重复的夜间模式开关。
  - **全站中文俗称、旧译名与拼音首字母秒搜（`[新增]` / `[修复]`）**：新建零依赖离线拼音引擎（`src/lib/pinyinMatch.ts`，2,452 字 100% 覆盖全站名称与别名用字，内置 45 组宝可梦语境多音字消歧与常见宽容读音）及 692 条高频社区俗称与港台旧译词典（`src/data/pokemonAliases.ts`，精准区分物种、默认形态与非默认形态，如水熊/恶熊、老喷X/Y、洗衣机/微波炉），全面接入 `pokemonSearch.ts`、`battleRosterSearch.ts`、顶栏全局搜索与特性百科页；顺带修复英文物种名检索（如 `Pikachu`/`Charizard`/`Garchomp`）前缀匹配导致子形态吞掉默认形态的隐藏 Bug。
  - **真 25 性格 + 21 种薄荷离线数据与 5×5 反查矩阵（`[新增]`）**：新增 `scripts/build_natures_data.py` 从本地 52poke 百科归档提取 `public/data/natures.json`（12.07 KB，已纳入 `scripts/verify_data.py` 回归校验），配套 `src/lib/natures.ts` 同步首帧兜底与缓存加载；升级详情页对战标签（`BattleTab.tsx`）为真实 25 性格与 9 组实战预设、六维红蓝 ±10% 实时高亮及对应薄荷/混乱半血果提示；新增全局挂载的「5×5 性格与薄荷矩阵」弹窗（`NatureMatrixDialog.tsx`），支持性格矩阵与 21 种薄荷速查双视图、搜索高亮与选择回填，并与特性/招式弹窗双向互斥。
  - **全世代精准捕获率与最优球种模拟器（`[新增]`）**：新建纯 TS 捕获率引擎（`src/lib/catchRateEngine.ts`）与懒加载页面 `/catch`（`src/pages/CatchCalculatorPage.tsx`），完整支持 Gen 1–9 五档官方捕获公式、Gen 5–9 图鉴档位暴击捕获与捕获护符、23 种主流精灵球条件倍率排行（含究极异兽抗性、沉重球体重加减修正、月之石进化链识别与无性别甜蜜球防护）及 50%/90%/95% 与期望耗球数计算；支持全形态搜索、1 HP 刀背打/异常状态/回合/昼夜/水域调节、本地图鉴进度自动同步、详情页「测捕获率」一键携带物种与形态直达，并底部直连招式工坊 3 套抓宠预设。
  - **318 项全量特性总览百科页（`[新增]`）**：新建懒加载页面 `/abilities`（`src/pages/AbilitiesPage.tsx`），补齐与招式百科对等的浏览与筛选能力，支持全部 318 项特性的中/英/日/编号/对战与对战外效果及拼音实时检索、第 3–9 世代筛选、4 组实时计数特征胶囊（对战外效果 9 / 联动招式 66 / 历代变更 127 / 稀有专属 137）、4 种排序、URL 参数双向同步与每页 36 卡分页及代表持有者立绘预览，点击直开特性详情弹窗。
  - **全站存档一键备份与恢复 + 冠军配队 Showdown 文本双向互通（`[新增]`）**：新建 `src/lib/backupManager.ts` 与 `BackupRestoreDialog.tsx`，统一覆盖训练家进度、最多 24 支自定义队伍、猜谜战绩与主题设置，支持 JSON 一键导出/复制、导入结构化校验预览、智能合并/完整覆盖双模式及写入异常全量回滚；新建 `src/lib/showdownCodec.ts` 并在冠军配队分享弹窗（`TeamShareDialog.tsx`）接入中/英文 Showdown Paste 双向导入导出（完整映射常用对战道具、抗性果与多形态，温和提示未知项不中断整队导入）。
- **原因 / 复盘**：
  - **顶栏减负与长期扩展性**：随特性百科、捕获率模拟器、性格矩阵与存档备份等入口增加，顶栏平铺 6 枚独立按钮会严重挤压搜索框与桌面端无边框窗口拖拽区；重构为「高频双键 + 宫格启动器 + 系统菜单/主题」三块固定玻璃后，在保证高频功能一击直达的同时，为后续模块扩展留足空间。
  - **真机 WebGL2 验收堵住 4 类运行期与视觉隐患**：本轮除通过类型检查、生产构建、数据回归校验与 20 套 / 81 项单元测试全绿外，在真实无头浏览器（Edge WebGL2）四视口×双主题全链路实测中拦截并闭环修复了 4 项关键问题：
    1. 系统菜单内标签组件缺少外层 `GlassMenuGroup` 包裹导致点击直接触发运行期异常白屏；
    2. `BackupRestoreDialog` 内 6 处嵌套液态玻璃按钮（含 4 处 `clear` 材质）在 WebGL2 下透视出底层图鉴立绘形成视觉穿帮，统一改用原生轻 DOM 按钮后弹窗内玻璃嵌套归零；
    3. 手机端（390×844）顶栏三行折高（180px）收敛为两行 132px，1360px 探索浮层内高增至 640px 实现 10 张功能卡片免滚一屏全览；
    4. 补齐 `NatureMatrixDialog` 主动派发互斥事件，确保性格、特性与招式三类百科弹窗双向自动收起完全对称。

### 2026-12-26 — `[修改]` 对战工坊「克制与打手」世代过签池改为直选下拉框

- **改动内容**：在 `src/components/battle/CounterLabPanel.tsx` 中将原「世代过签池」开关按钮与二级下拉合并为单一胶囊下拉框（`genFilter: number | null`），默认「全部世代」，支持一步切换第 9～1 世代（选中特定世代时呈现琥珀高亮），并与推荐打手及可学实招筛选保持联动。

### 2026-12-26 — `[修复]` 招式工坊「附加限定」三个下拉窗口被下方卡片遮挡

- **改动内容**：为 `src/components/moves/MoveComboFinder.tsx` 的招式组合面板（含 `backdrop-blur-md` 层叠上下文）补充 `relative z-20`，低于顶栏（`z-30` / 搜索 `z-40`）且高于下方图图犬备选卡与命中结果卡片，解决「特性」「属性」「蛋群」下拉菜单展开后被遮挡的问题。

### 2026-12-26 — `[修改]` 招式工坊双标签对调顺序且顶栏「招式」默认进入全量招式百科

- **改动内容**：
  - 将招式工坊（`src/pages/MovesWorkshopPage.tsx`）顶部标签页顺序对调为「全量招式百科」在左、「多招式反查」在右，并同步调整副标题表述。
  - 更新招式工坊参数解析与生成规则（`src/lib/moveWorkshopState.ts`）：无参数访问 `/moves`（含点击顶部导航栏「招式」按钮）默认进入「全量招式百科」且保持地址栏干净（反查草稿仍由 `sessionStorage` 保留）；仅当显式指定 `tab=combo`、或携带 `mode=egg` / 任意反查筛选参数时自动进入「多招式反查」。
  - 同步更新首页「多招式反查 →」按钮（`src/pages/HomePage.tsx`）及招式详情弹窗两处加入反查后的跳转目标（`src/components/MoveDetailDialog.tsx`），显式指向 `/moves?tab=combo`。

### 2026-12-26 — `[新增]` 首页筛选栏新增轻量液态玻璃快速跳页滑块与编号范围展示

- **改动内容**：
  - 在首页筛选面板底部的命中统计行紧跟页数信息新增紧凑微胶囊跳页滑块（`src/components/QuickPageScrubber.tsx`），基于原版液态玻璃滑块安全封装（无 WebGL2 环境自动降级为原生滑块），支持指针拖拽、点击轨道及键盘方向键 / `Home` / `End` 快速跳页。
  - 右侧常驻展示目标页宝可梦编号范围（如升序 `#0001–0048`、降序 `#1025–0978`，非编号排序或关键词重排时取页内最小/最大编号），拖动时下方浮现迷你定位气泡并同步预览页码；采用 90ms 轻量防抖提交与松手即刻落页策略，避免横扫多页时瞬间并发加载大量图片，且在单页结果时自动隐藏。
  - 明暗双主题分别同步玻璃采样底色（浅色 `#faf8f5` / 深色 `#232a38`），外层不设裁剪以防遮挡按住膨开的液态玻璃透镜与浮标。

### 2026-12-26 — `[修复]` 冠军配队本命搜索下拉遮挡与 Boss 迎战模拟未展示我方阵容 & `[优化]` 全链路世代智能配队

- **改动内容**：
  - **修复本命搜索下拉层被空槽遮挡（`[修复]`）**：重构 `TeamBuilderPanel.tsx` 与 `TeamRosterStage.tsx` 的层叠上下文层级（顶栏 `z-30`、空队引导区与搜索左卡 `z-20`、下拉层 `z-40`、下方 6 格阵容舞台 `z-0`），杜绝毛玻璃容器压盖搜索结果，并补齐点击外部与 `Esc` 键收起下拉交互。
  - **修复 Boss 迎战模拟未展示我方阵容导致误看成 Boss 阵容（`[修复]`）**：重构 `BossDetailDrawer.tsx` 顶部「我方当前配队迎战模拟」卡片，新增我方 6 只出战阵容展示条（标注各自负责应对几只对手），并将逐只对位卡改为「我方推荐出战者（立绘 + 克制属性倍率） → Boss 对手（头像 + 名称）」。
  - **升级全链路世代智能配队（`[优化]` / `[新增]`）**：将「当前游玩世代」提升至工作台顶栏与空队引导卡前排（支持 `智能跟随本命世代` / 第 1～9 世代附代表作品名 / `全世代自由混搭`），新增「仅限本代新宠」开关与按世代动态切换的 10 只招牌本命头像（覆盖全部 9 代 90 个代表）；在 `teamBuilderEngine.ts` 新增 `getEntryFirstGen`、`getEraForGen`、`resolveEraTypes`，精确识别阿罗拉九尾等地区/特殊形态真正登场世代，打通成队、智能补位、一键修复、推荐配招以及旧世代相克规则体检（Gen 1 为 15 属性且关闭特性修正，Gen 2–5 为 17 属性无妖精并兼容纯妖精老宠回退），并在 `teamStorage.ts` 持久化记住每套队伍所属世代；同步在 `tests/teamBuilderEngine.test.ts` 补充 5 项世代回归测试（全套 36 项测试全过）。

### 2026-12-26 — `[新增]` 对战工坊新增「冠军配队」标签页与全站双向配队联动

- **改动内容**：
  - **15 套经真数据机检的冠军配队模板与轻量精编道具字典（`[新增]`）**：新增 `src/data/teamTemplates.ts` 与 `src/data/competitiveItems.ts`（~48 种常用对战道具及白话说明，无外部依赖），收录新手通关铁三角、全世代情怀梦之队、朱紫开荒答案、对战塔三幻神、雨晴沙雪天气、戏法空间、顺风速攻、威吓火水草、硬核三盾消耗及单打五皇 / 2024 世锦赛密勒顿 / 白马重空间共 15 套真实构筑（含 2 步开局打法口诀与应对策略），全部 90 只形态、90 个特性、360 个招式均通过本地全形态与第九世代可学性回归机检，并修复原单打五皇队赛富豪围巾锁招冲突与 6 套排位/双打模板的重复道具。
  - **纯离线配队计算引擎与多队伍本地存储（`[新增]`）**：扩展 `src/lib/battleEngine.ts`（导出内部复用函数与 `analyzeOffensiveCoverage` 的 `maxAttackTypes` 参数，默认保持 4 兼容旧调用），新建 `src/lib/teamBuilderEngine.ts`、`src/types/team.ts` 与 `src/lib/teamStorage.ts`（`pokedex-custom-teams-v1`，支持最多 24 套队伍、中文分享文本及 `PKT1:` 紧凑短码/JSON 双向导入导出）；实现 18 属性防线红绿灯（含特性免疫与气球提示）、全队无截断打击面（含厄诡椪三面具「棘藤棒」动态属性特判）、物特/速线均衡、体系识别与冲突告警、4 维复合评分（特化体系减轻常见共弱误判）、围绕本命一键成队、不改锁定核心的安全预览修复、Boss 迎战评估及针对 Boss 一键配队。
  - **「冠军配队」界面与移动端 4 Tab 防挤爆（`[新增]` / `[优化]`）**：在 `BattleWorkshopPage.tsx` 接入第 4 个标签页 `冠军配队`（`?tab=team`，移动端 `< sm` 缩短为「配队」，其余 3 项同步响应式短标签以保障窄屏零溢出），严控同屏 WebGL2 实例预算，落地空队双入口引导卡、6 格主属性柔光阵容舞台、综合评分滚轮卡片、18 属性防线热力格、就地盲点名单、模板打法抽屉、单只精调抽屉与智能补位抽屉。
  - **全站四大联动闭环与 8 项新增自动化测试（`[新增]`）**：打通宝可梦详情页「以它为核心配队」、配队台「带队测 Boss 攻坚」与 `BossDetailDrawer` 顶部迎战模拟卡片、`BossDetailDrawer` 反向「针对此 Boss 一键配队」以及 `CounterCardGrid` 列表「`+ 入队`」快捷按钮；新增 `tests/teamBuilderEngine.test.ts`，连同既有 `tests/battleEngine.test.ts` 共 31 项单测全部通过。

### 2026-12-26 — `[新增]` 离线图片包纳入全部 297 张对战训练家立绘与徽章原图，并打通双端导入与浏览器离线渲染

- **改动内容**：
  - **离线包构建与校验升级（`[新增]`）**：扩展 `scripts/build-image-pack.mjs` 与 `scripts/verify_pack.mjs`，支持从 `public/data/battle-media-manifest.json` 拉取全部 175 张训练家立绘（`image/trainer/`）与 122 张徽章原图（`image/badge/`），按真实二进制魔数落盘并写入 `manifest.json` 统计字段；基于旧包增量重打生成最新离线包 `packs/pokemon-all-images-gen1-9.zip`（总计 12,436 张图，约 1,806.77 MB，含 175/175 训练家立绘、122/122 徽章及 1,559 张多形态原图）。
  - **双端离线包导入器与浏览器离线读取打通（`[优化]`）**：扩展桌面端 `shared/mediaPackImporter.mjs` 与浏览器端 `src/lib/zipBrowserImporter.ts` 白名单及魔数校验（新增支持 `image/(trainer|badge)/<slug>` 与 JPEG 魔数）；`src/lib/mediaCache.ts` 与 `src/components/battle/AssetImage.tsx` 接入浏览器离线包优先读取通道，使 Electron 桌面端与纯浏览器离线环境均可零网络直接展示训练家立绘与徽章。

### 2026-12-25 — `[新增]` 图鉴总索引多形态独立数值、特性普/梦解耦与全局形态搜索，`[优化]` 大厅/对比页/招式/对战全站形态联动，及 `[修复]` 源数据错配与缓存问题

- **改动内容**：
  - **图鉴总索引多形态结构升级与源数据根治（`[修改]` / `[修复]`）**：保持 `public/data/pokedex-index.json` 1,025 只全国图鉴顶层结构不变（明确不加入最终进化标记），为 224 只多形态物种内嵌全部 292 个额外形态的独立属性、独立种族值、独立普通/隐藏特性及英文 `slug`，同时将顶层 `abilities` 收敛为仅默认形态简体特性并新增 `abilitiesDetail`（区分普通/隐藏）与 `defaultFormName`；在源头提取脚本（`scripts/extract_52poke.py`）一次性根治 13 处多形态种族值索引错配、27 处防御相克表索引错配、`#0408 头盖龙` 相克表缺失、19 处繁体特性与 10 处繁体/全角形态名残留（恢复 `#219 鲜艳之躯` 与 `#313 鳗鳗高升` 特性持有者）、9 个 Z-A 新 Mega 的 `"未知"` 占位特性污染以及 `#382/#383` 误标「有超级进化」标签，并同步重建全量详情、特性、对战与小游戏题库数据集及回归门禁断言。
  - **全局统一形态检索与顶栏直达（`[新增]` / `[优化]`）**：新增统一形态检索模块（`src/lib/pokemonSearch.ts`），支持 NFKC 全角转半角、去空白与标点、繁简归一、简称映射（`Mega`/`M`↔`超级`、`超极巨`↔`超极巨化`、`原始`↔`原始回归`）、物种与形态名双向组合及英文 `slug` 词序重排（如搜「超级喷火龙 X」「Mega喷火龙」「阿罗拉六尾」「洗翠索罗亚克」「10%形态」「charizard-mega-x」均排首命中）；顶栏搜索同步索引全部 1,317 个形态并携带 `?form=` 直达对应形态详情，特性联想改按真实形态数统计并与特性弹窗口径完全对齐。
  - **首页大厅多形态智能呈现与筛选/排序升级（`[新增]` / `[优化]`）**：实现「默认 1,025 只物种聚合 + 筛选/搜索智能形态聚焦与展开 + 手动一键展开全部 1,317 形态」三态体验；新增主/副双属性组合筛选（如「火 + 龙」精准命中超级喷火龙X）、特性名筛选与「全部 / 仅普通 / 仅隐藏」三态过滤、特殊分类补充「原始回归」；画廊与表格视图共用按卡片当前形态独立种族值的排序控件；画廊卡片与表格视图均按命中形态展示专属立绘、形态名、独立属性/种族值与普通/隐藏特性标签，并支持从大厅直接携带具体形态加入对比。
  - **全站跨页形态联动与桌面端缓存修正（`[优化]` / `[修复]`）**：
    1. 对比页与本地存储升级支持形态选择与**同物种不同形态左右互比**（如超级喷火龙X vs 超级喷火龙Y），100% 向后兼容旧版 `localStorage` 对比记录，详情页对比按钮同步携带当前形态；
    2. 招式弹窗与招式工坊（`moveLookup.ts`）改用总索引全量形态数据替代硬编码兜底，修复形态种族值排序与特性筛选串台（如筛「降雪」不再误命普通火系六尾）；
    3. 补齐对战工坊打手/盲点卡片与详情页进化链（100% 匹配地区/多形态节点立绘）的 `?form=` 跳转，修复 9 个未知特性 Z-A 新 Mega 详情页误继承默认形态特性、首页 URL 参数双向同步竞态、卡片传说/形态角标互斥遮蔽及普/梦同名特性高亮误判；
    4. 将 Electron 本地服务（`electron/mediaServer.mjs`）对 `/data/*.json` 的响应头由 `max-age=3600` 调整为 `no-cache`，防止数据重建升级后命中陈旧缓存。
- **原因 / 复盘**：
  - 总索引原先把多形态特性拍平去重并仅保留默认形态数值，导致大厅、对比页与招式反查多处失真且各自打补丁漂移；本次将全部数据清洗下沉到唯一数据源头，并采用「物种内嵌自包含形态摘要」设计（gzip 增量仅约 18 KB），兼顾 1,025 只全国图鉴计数兼容与全站形态级精准检索。

### 2026-12-25 — `[新增]` 对战工坊（`/battle`：克制与打手、全世代 Boss 攻坚典藏库与打击面体检），及 `[修复]` 多项官方世界观数据与跨形态推荐偏差

- **改动内容**：
  - **全世代对战数据底座与校验门禁（`[新增]`）**：新增 `scripts/build_battle_data.py` 与 `scripts/verify_battle_data.py`，基于既有离线档案与本地 52poke 百科归档（2026-09-27 快照）产出 3 份按需懒加载数据集：
    1. `public/data/battle-roster.json`（1,317 条独立形态，覆盖 1,025/1,025 物种，原始 501.4 KB / gzip 61.3 KB）：分离每形态独立属性/种族值/普通与隐藏特性（修复 134 只串台与 7 处 `baseStatsIndex` 错配，如原始盖欧卡/固拉多 770），修复 6 只特殊进化 `isFinalEvo` 判定；
    2. `public/data/boss-battles.json`（方案 B 典藏库：238 位训练家/Boss、399 场招牌战，原始 659.4 KB / gzip 81.6 KB）：覆盖全世代 17 冠军/前冠军、36 四天王（含蓝莓）、77 道馆馆主（补全丰缘亚当、帕底亚阿枫）、14 核心反派、24 劲敌终战、12 阿罗拉岛屿之王/队长、6 天星队老大、5 宝主（含朱/紫土震分支）、9 固定队开拓头脑、5 洗翠狂暴王/望罗 `6+1` 连战及全 53 只 7 星最强太晶团体战（含常规 4 招、额外招式与血线行动要点）；徽章与官方信物严格按场次身份归属；
    3. `public/data/battle-media-manifest.json`（175 张人物立绘 `280px` + 122 枚徽章/信物/石板/太晶图标/最强之证 `120px`，原始 55.3 KB / gzip 6.5 KB）。
  - **双端受控自动下载预览与离线降级（`[新增]`）**：新增 `shared/assetMedia.mjs` 并在 `electron/mediaServer.mjs` 与 `vite.config.ts` 接入 `/api/media/(trainer|badge)/:slug` 受控代理（仅查白名单 manifest，禁 `?url=` 开放代理，对 `media.52poke.com` 固定注入 Referer 拉取轻量化 WebP 缩略图，按字节魔数落盘并独立隔离于 `{cacheDir}/image/{trainer|badge}`，预留 `importedDir` 未来并入离线包且不改动既有 1.5GB 图包规范）；新增 `src/components/battle/AssetImage.tsx`，无网/失败时平滑降级为王牌宝可梦离线立绘与 13 种纯离线 SVG 世界观徽记。
  - **对战引擎与 19 项单测（`[新增]`）**：新增 `src/types/battle.ts`、`src/lib/battleEngine.ts` 与 `tests/battleEngine.test.ts`，完整实现 `gen1` / `gen2-5` / `gen6+` / `inverse` 四套官方相克表、23 项真实中文特性防线修正、11 条属性隐性避坑提示、18 种抗性果字典、11 组百科极值预设、天气/场地修正、攻防分离「真·太晶化」打手推荐（默认最终进化、排除神兽、排除跨游戏 Mega/极巨/原始形态）、1–4 招打击面体检与 Boss 整队热力/一穿多推荐。
  - **顶栏「对战」入口与三板块简洁界面（`[新增]` / `[优化]`）**：顶栏新增 `/battle`（「对战」，`Shield` 图标），并将 4 个主导航按钮文字展开断点统一收口至 `xl`（1280px）以保障 960px 窄屏搜索框空间；懒加载交付 `BattleWorkshopPage`（独立 chunk gzip ~40 KB）及三大轻 DOM 磨砂面板（「克制与打手」「Boss 攻坚」「打击面体检」），并与详情页防御相性、招式/特性弹窗、对比页及招式工坊双向打通。
  - **双轮独立审计拦截与官方世界观 Bug 修复（`[修复]`）**：补回 7 星最强多龙巴鲁托缺失特性 `诅咒之躯`；清除 23 条 7 星太晶 `gimmickNotes` 混入的伴生 ★5 幸福蛋/悖谬公告；修正 `锦汇道馆`/`茵郁道馆` 3 处繁体混入；补收库库伊博士阿罗拉冠军战（Lv56–58 / Lv68–69 全 6 只）与马士德完全体战（Lv73–75 全 6 只）；补齐弗拉达利《传说 Z-A》元数据与无特性说明；清零 13 组重复战役标题及天星队二战 `isRematch` 错标；引擎默认隔离 48 只 Z-A 新增 Mega 防止屠榜朱紫池，修复破格类打手 `matchedAbility` 回写与洛托姆家电形态通用招合并防串招，并修复 URL 双向同步竞态与外部导航重置太晶面板问题。
- **原因 / 复盘**：
  - 52poke CDN 对无 Referer 与外域 Referer 均返 403 且原图动辄 1.8–6.0 MB，统一由本地代理注入 Referer 拉取动态缩略图并按真实魔数落盘，整套约 200 人 + 90 枚徽章缓存仅 ~5–6 MB，兼顾离线可用与极速预览。
  - 全部列表与热力条严格规避循环挂载重型 WebGL2 `GlassCard`/`GlassButton`，并采用按需懒加载与分批渲染。

### 2026-12-25 — `[优化]` 招式工坊「多招式反查」交互布局与选招式体验

- **改动内容**：将中间条件构建区重构为更符合玩家直觉的并排「配招格」网格（1–3 列响应式排布 + 末尾虚线幽灵加格卡），去除「且 / 或 / 槽位」等术语改用「必备 / 任选其一」人话提示；新增实时大白话条件预览条；将习得途径切换收简至每张卡左下角并默认降噪；统一「特性 / 属性 / 蛋群」附加限定胶囊外观并将结果排序移至结果标题栏右侧；将招式选择器改为固定展开在网格正下方的全宽双列抽屉，空搜索时默认优先推荐 30 个高频抓宠与对战实用招式。

### 2026-12-25 — `[新增]` 招式百科弹窗与招式工坊多招式反查，`[优化]` 离线招式与蛋亲代数据体系，及 `[修复]` 招式历史数据偏差与联动去噪

- **改动内容**：
  - **全量招式百科与倒排/蛋亲代数据底座（`[新增]` / `[优化]`）**：扩展数据提取与校验管线，新增 935 条全量招式百科（`public/data/moves.json`，原始 1,180.5 KB / gzip 213.5 KB，含 1,402 条旧译/繁简别名、运行时映射 5,193 个检索键）、全量习得倒排索引（`public/data/move-learnsets.json`，841 招式键 / 36 形态键 / 292,015 元组 / 未映射行 0，gzip 865.8 KB）与蛋招式亲代索引（`public/data/egg-parents.json`，817 物种 / 30,426 招式键，gzip 142.7 KB）；`pokedex-index.json` 100% 补齐蛋群与性别比；特性百科含 `affectedMoves` 的联动特性由 15 条扩至 **66 条**。
  - **招式百科弹窗与全链路互通（`[新增]` / `[优化]`）**：新增 `MoveDetailDialog` 与轻量通信桥（`src/lib/encyclopediaBridge.ts`），支持属性微光头部、战斗参数仪表盘、打击面速览、联动特性互跳（特性 ↔ 招式互斥切换，最多 10 条历史返回栈）、历代变更以及懒加载「全量习得名单」（支持世代/方式分桶统计、6 维快排、本系 1.5× 与橙色 `进化前` 避坑标、带状态返回详情页后原地唤回）；顶栏搜索扩展第 4 层「招式」（兼容旧译别名）并新增「招式工坊」入口角标，详情页招式表支持点击开招式弹窗与蛋招式「找亲本」直达。
  - **招式工坊（`/moves`）与多招式组合反查（`[新增]`）**：提供「多招式反查」与「全量招式百科」双视图，核心支持 1–6 个战术槽位 **AND-of-ORs** 组合反查（槽间「且」、槽内「或」、单槽习得方式 3 态过滤）、6 个高频场景预设与 7 组机制招式包、默认第 9 代严格同代口径与单世代 0 结果跨世代提示、特性/属性/蛋群/已收服叠加筛选、图图犬写生万能备选卡、0 结果差一招近邻兜底与「放宽该槽」、卡片对比联动，以及 `mode=egg` 孵蛋遗传亲本定位（区分官方直系与同蛋群候选，附第 9 世代「模仿香草」野餐直传贴士与一键反查万能父本）。
  - **历史招式数据老坑根治与噪音清理（`[修复]`）**：
    1. 清零幽灵招式名（将混入招式名的版本徽章拆分至 `extra`）；
    2. 统一新旧译与繁简别名映射（如 `鬼火→磷火`、`空气斩→空气之刃`、`诅咒→咒术`、`地狱突刺→深渊突刺`、`鬼面→可怕面孔`、`冻风→冰冻之风`、`看破→识破`）；
    3. 独立拆出 `preEvo` 进化前习得桶（全库 3,644 条，如斗笠菇第 3–7 世代蘑菇孢子归入 `preEvo`），消除升级表误导；
    4. 结构化 `formKey` 与蛋亲代计数 `eggParentCount`；并清理联动特性噪音边 598 条（移除全库 595 处 `无防守` 误关联，修正 `深渊突刺` 误标「声音」标签），修复详情页打开百科弹窗时左右方向键切精灵的键盘监听冲突。
- **原因 / 复盘**：
  - **性能与玻璃材质取舍**：935 条招式与近 30 万条习得关系体量较大，若首屏全量加载或循环渲染重型 `GlassCard`/`GlassButton` 会明显掉帧。本次采用倒排紧凑元组 + 蛋亲代/习得名单按需懒加载 + 结果列表轻量化与分批渲染（选择器 40 条、反查结果 48 条、百科表格 80 条），兼顾秒开与交互质感。
  - **草稿与分享一致性**：弹窗与工坊页通过 `sessionStorage` 草稿与自定义更新事件联动，并与 URL 查询参数双向同步，确保从招式弹窗顺手加招后进入工坊立即可查，同时保留可刷新、可分享的筛选链接。
  - **严格数据校验**：针对 52poke 原始页面中 `深渊突刺` 误挂声音分类、`无防守` 批量匹配伤害技等偏差，在提取脚本中固化例外过滤规则并在 `scripts/verify_data.py` 加入回归断言，防止后续重抽复发。

### 2026-12-25 — `[新增]` 「我是谁？」内置小游戏中心，及 `[修复]` Electron 生产态端口持久化与怀旧叫声越界问题

- **改动内容**：
  - **新增顶部独立入口「我是谁？」内置小游戏中心（`/quiz`）**：包含剪影猜宝可梦（含 1/64 异色邂逅亮灯彩蛋与明暗自适应聚光背光）、听声辨宠（支持现代音效与第 1–5 世代严格经典怀旧音效及揭晓后双版本对比试听）、图鉴文案/冷知识猜谜（机密打码胶囊、三线索递进翻牌与退雾显字）；全玩法支持四选一与大师手打联想双模式、自由世代筛选、本地分层最高连胜与无提示完美战绩统计，并新增预处理清洗脚本（`scripts/build_quiz_bank.py`）生成轻量题库 `public/data/quiz-bank.json`。
  - **修复桌面端本地存储重启丢失与怀旧叫声边界问题**：将 Electron 生产态本地服务由随机端口改为优先绑定固定本地端口并支持端口占用顺延，解决重启后同源隔离导致训练家进度与小游戏战绩丢失的问题；修复经典怀旧叫声（`cry-legacy`）越界时静默回退现代音的边界问题。
- **原因 / 复盘**：
  - Electron 生产态此前以端口 `0` 分配随机端口，重启后源地址变化导致浏览器 `localStorage` 与缓存隔离失效；改为首选固定端口叠加 `EADDRINUSE` 自动顺延后稳定保留本地持久化状态。
  - 经典怀旧叫声仅覆盖第 1–5 世代（`#0001–#0649`），在严格怀旧挑战下若静默降级为现代音会破坏难度公平性，遂在媒体注册与播放层统一强制编号边界与严格模式约束。

### 2026-12-25 — `[新增]` 多形态全量联动、特性百科弹窗、招式表与首页交互增强，及 `[修复]` 缓存立绘与搜索框文字显示

- **改动内容**：
  - **多形态与特性百科**：扩展数据提取与校验链路，生成 318 项特性百科（`abilities.json`）与 277 个多形态独立媒体映射（`forms-media-ids.json`），详情页支持多形态切换联动与特性详情弹窗。
  - **招式表与首页体验增强**：招式表新增「全部招式」汇总页签（标明来源/等级）及「属性」「分类」排序；首页表格右侧 3 个操作按钮增加 80ms 低延时状态气泡说明，底部分页胶囊支持点击页码展开 5 列选页浮层直达目标页。
  - **核心显示 Bug 修复**：修复详情页切换宝可梦时命中浏览器缓存的官图卡在透明占位框的问题；修复顶部液态玻璃搜索框在切换浅/深色主题后占位文字反色与底色融合的问题，并在 `src/index.css` 补充全局防复发兜底样式。
- **原因 / 复盘**：
  - 官图不立即显示的根因是 `MediaImage` 挂载后的 `useEffect` 在 `src` 未变化时无条件执行了 `setLoaded(false)`，覆盖了缓存图片瞬间触发的 `onLoad`；改为基于 `requestKey` 变化按需重置 + `img.complete && img.naturalWidth > 0` 兜底后彻底解决。
  - 搜索框占位文字融色的根因是 Tailwind v4 将 `text-current/50` 编译为 `color-mix(in oklab, currentcolor 50%, transparent)`，Chromium 切换主题时未重算该混色缓存；改为直接继承 `color` 加透明度控制并在主样式层加兜底后，即使原版组件同步覆盖也不会复发。

### 2026-12-25 — `[新增]` v1.0.0 正式版封版、工程文档化与 Git 基线建立

#### 完成事项
- **工程化与版本基线**：初始化项目 Git 仓库，补充 Python 字节码缓存忽略规则（`__pycache__/`、`*.pyc`），避免非必要缓存文件进入版本库；完成 `v1.0.0` 首次全量提交并打上正式版本标签。
- **文档与规则体系建设**：建立 6 份核心工程文档与根目录 `AGENTS.md` 项目协作规则，明确季度归档与“大改必记、小修不记”的记录门槛。

#### v1.0.0 研发阶段回顾

- **1. 全量离线资料管道（1–9 世代，1,025 只）**：通过 `scripts/extract_52poke.py` 从本地 52poke 百科归档提取 1,025 只宝可梦结构化数据，拆分为轻量索引（`pokedex-index.json`）、覆盖率元信息（`meta.json`）以及按编号切分的独立详情文件（`public/data/pokemon/`），并配套 `scripts/verify_data.py` 自动化校验核心字段 100% 覆盖。
- **2. 液态玻璃交互与双端统一界面**：基于 React 19 + TypeScript + Vite 6 + Tailwind CSS 4 构建前端，集成 `bilalgursen/liquid-glass` 实现 WebGL2 折射与弹簧动效控件；首页提供网格/表格双视图与多维筛选，详情页拆分为 8 个懒加载模块，对比页支持双槽位实时检索对比。
- **3. 离线图包与双端媒体服务设计**：鉴于全量高清图包约 1.5GB，采用「代码/文本资料随库分发 + 图片包外置按需导入」方案，抽象 `shared/mediaRegistry.mjs` 与 `shared/mediaPackImporter.mjs` 供桌面端本地媒体服务与图包脚本复用，并在 Web 端同步实现 `src/lib/zipBrowserImporter.ts` 浏览器直导；开发态与生产态目录隔离（`.cache/imported-media` vs `userData/imported-media`）。
- **4. macOS 桌面端打包与图标生成**：通过 `scripts/generate_icons.swift` 生成应用图标资源，并在 `electron-builder.yml` 中配置 macOS DMG 与 ZIP 双格式输出。

---

## 后续记录模板（按季度归档，复制使用）

```markdown
## YYYY Q1  <!-- 如新跨季度，先新建季度标题 -->

### YYYY-MM-DD — `[新增|优化|修改|修复]` 变更主题

- **改动内容**：简明说明面向用户或核心流程的实质变化
- **原因 / 复盘**（可选，复杂改动或大 Bug 填写）：根因、设计取舍或避坑要点
```
