# 安卓端可复现构建、签名与真机验收手册（ANDROID_BUILD）

本手册说明「宝可梦液态玻璃图鉴」安卓端（Capacitor 7 + Kotlin 原生层）的工具链配置、可复现构建与签名流程、调试/正式产物归档路径、测试素材包位置，以及接入物理真机后执行 PRD-002 `T01–T10` 验收的完整操作步骤。

---

## 一、支持范围与核心基线

| 项目 | 约定 / 当前基线 |
| --- | --- |
| 支持系统版本 | `minSdk 26`（Android 8.0） / `compileSdk 35` / `targetSdk 35` |
| WebView 最低版本红线 | **Android System WebView ≥ Chromium 111**（推荐 ≥ 113）；冷启动最早阶段原生拦截，低于 111 阻止启动主界面并弹出更新指引 |
| 站点来源（Origin） | `capacitor.config.ts` 永久锁死 `https://localhost`，发布后严禁变更以保障 `localStorage` 升级不丢档 |
| 应用标识与名称 | 调试包 `com.pokedex.liquidglass.debug`（`宝可梦图鉴 Debug`）；正式包 `com.pokedex.liquidglass`（`宝可梦图鉴`） |
| 版本号单一事实源 | `android/app/build.gradle`（当前 `versionName "1.0.0"`、`versionCode 1`）；**不改动**主项目 `package.json` 版本号 |
| 工作路径红线（P01） | 必须在**纯 ASCII 无空格路径**独立 worktree 执行构建（如 `/Users/mac/work/pokedex-android`），避开主仓中文路径导致的 Gradle/AAPT2 异常 |
| 权限与隐私 | 仅申请 `INTERNET`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_DATA_SYNC`、`POST_NOTIFICATIONS`、`WAKE_LOCK`（**无任何存储权限**）；`android:allowBackup="false"` 阻止系统云备份扫描私有图包 |

---

## 二、本机工具链与环境变量配置

### 1. 已验证工具链版本
- **JDK 21**：OpenJDK `21.0.13.1`（`/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`）
- **Node 22 LTS**：`v22.22.3` / npm `10.9.8`（`/opt/homebrew/opt/node@22/bin`；避免非 LTS Node 26）
- **Android SDK**：`/Users/mac/Library/Android/sdk`
  - `cmdline-tools/latest`、`platform-tools`（`adb`）、`platforms/android-35`、`build-tools/35.0.0`
- **构建栈**：Capacitor `7.6.11`（100% 位于 `devDependencies`）、Gradle `8.11.1`、AGP `8.7.2`、Kotlin `2.0.21`

### 2. 终端环境变量（建议在每次构建/测试会话开头执行）
```bash
export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:/opt/homebrew/opt/node@22/bin:$PATH"
```

### 3. 本地 SDK 指针
`scripts/android-build.mjs` 在运行 `android:debug` / `android:release` 时会自动确保生成 `android/local.properties`（已被 `.gitignore` 忽略，严禁提交）：
```properties
sdk.dir=/Users/mac/Library/Android/sdk
```

---

## 三、日常测试、同步与 APK 构建命令

以下所有命令均在纯 ASCII 工作目录 `/Users/mac/work/pokedex-android` 内执行：

### 1. 前端与数据回归校验（T11）
```bash
npm run typecheck
node --test tests/*.test.ts
python3 scripts/verify_data.py
npm run build
```

### 2. 安卓原生 Kotlin JVM 单元测试
```bash
# 日常快速单测（默认跳过 1.903 GB 全量包压测，数秒内完成）
./android/gradlew -p android testDebugUnitTest --console=plain

# 显式开启 1.903 GB 真实全量离线包只读端到端压测（需要主仓 packs/pokemon-all-images-gen1-9.zip 可读）
RUN_FULL_PACK_BENCH=1 ./android/gradlew -p android testDebugUnitTest --tests "*fullPack*" --rerun-tasks --console=plain
```

### 3. 同步网页资源与构建 APK
| 命令 | 行为与产物位置 |
| --- | --- |
| `npm run android:sync` | 运行前后端 `tsc --noEmit` → `vite build --mode android --outDir dist-android --emptyOutDir --base /` → 清理 `.DS_Store` → `cap sync android`（不触碰 `dist/`） |
| `npm run android:debug` | 执行 `android:sync` 并运行 `gradlew assembleDebug`；原始产物位于 `android/app/build/outputs/apk/debug/app-debug.apk` |
| `npm run android:release` | **先校验签名配置（缺失直接报错退出码 1）** → 执行 `android:sync` → `gradlew assembleRelease` → 自动归档签名包与 `.sha256` 至 `release-android/<versionName>/pokedex-android-v<versionName>-vc<versionCode>-release.apk` |

---

## 四、正式包签名配置（Release Signing）

签名 Keystore（`*.jks` / `*.keystore`）与配置文件（`android/keystore.properties`）均已纳入 `.gitignore`，**必须由项目负责人在仓库外独立保管与备份，严禁提交进 Git**。

### 1. 生成正式发布 Keystore（仅首次发版前执行一次）
```bash
keytool -genkeypair -v \
  -keystore "$HOME/secure-keys/pokedex-release.jks" \
  -alias pokedex-release \
  -keyalg RSA -keysize 2048 -validity 10000
```

### 2. 配置签名（任选以下两种方式之一）

- **方式 A：创建本地 `android/keystore.properties`（已被 `.gitignore` 忽略）**
```properties
storeFile=/Users/mac/secure-keys/pokedex-release.jks
storePassword=<你的仓库外Store口令>
keyAlias=pokedex-release
keyPassword=<你的仓库外Key口令>
```

- **方式 B：通过环境变量传入（优先级高于 `keystore.properties`）**
```bash
export ANDROID_KEYSTORE_PATH="$HOME/secure-keys/pokedex-release.jks"
export ANDROID_KEYSTORE_PASSWORD="<你的仓库外Store口令>"
export ANDROID_KEY_ALIAS="pokedex-release"
export ANDROID_KEY_PASSWORD="<你的仓库外Key口令>"
npm run android:release
```

### 3. 覆盖升级规则（T09）
- 发布新版本覆盖安装时，必须保持 `applicationId`（`com.pokedex.liquidglass`）、同一签名证书与 `https://localhost` 来源不变，并在 `android/app/build.gradle` 中严格递增 `versionCode`（同时按需更新 `versionName`）。

---

## 五、当前构建产物、审计基线与 1.903 GB 真包压测

### 1. 调试包归档位置与校验基线
- **归档目录（已被 `.gitignore` 忽略）**：`/Users/mac/work/pokedex-android/release-android/debug-1.0.0/`
  - APK：`pokedex-android-1.0.0-debug.apk`
  - 校验文件：`SHA256SUMS.txt`
- **当前已审计基线**：
  - 体积：`18.96 MiB`（`19,885,346 B`，`clean` 全新构建）
  - SHA-256：`b72ca72776417a25301dbce59cfdacdb40adc4217c5595a0bd876d0b7262a024`
  - 已完成真机两轮反馈打磨：① 移除 WebView `<audio>` 叫声播放前的原生音频焦点争抢、全套替换红白精灵球图标（前景占比 `0.51`、方形/圆形 `0.72`）与启动画面；② **全站 14 页安卓专属首屏紧凑化与 `AndroidFilterSheet` 底部筛选抽屉重构**；③ **详情页按键全盘瘦身 + `MovesTab` 排序溢出根治 + `BattleTab` / `DistributionTab` / `GalleryTab` / `AudioControls` / `QuizStatsDialog` 窄屏紧凑适配 + 全局溢出防御**（100% `isAndroidApp()` / `:root[data-android-app='true']` P03 隔离，Web/桌面端零变更）；
  - `aapt2` 与内部审计：`package=com.pokedex.liquidglass.debug`、`application-label='宝可梦图鉴 Debug'`、`versionCode=1`、`versionName=1.0.0`、`minSdk=26`、`targetSdk=35`、`allowBackup=false`、`configChanges=0x40000ff4`、`MediaPackImportService`（`exported=false`、`dataSync`）、`.DS_Store = 0`、`.zip = 0`、`assets/public/data/*.json` 共 **1,045 个全部 DEFLATE 压缩**（压缩率 `17.3%`）。

### 2. 1.903 GB 真实全量离线包只读压测实测记录（JVM 端到端）
- **测试用例与命令**：`MediaPackEngineTest.fullPack1903MbEndToEndBenchmark`（受环境变量 `RUN_FULL_PACK_BENCH=1` 门控，默认日常 `testDebugUnitTest` 自动 `Assume.assumeTrue` 跳过；临时目录在 `finally` 中彻底删除，零残留）
  ```bash
  RUN_FULL_PACK_BENCH=1 ./android/gradlew -p android testDebugUnitTest --tests "*fullPack*" --rerun-tasks --console=plain
  ```
- **实测结论**：**PASS**（用例总耗时 `3.049s`）
- **原包完整性（只读）**：`/Users/mac/Desktop/宝可梦图鉴/packs/pokemon-all-images-gen1-9.zip`
  - 大小：`1,903,330,160 B`（`1.773 GiB` / `1.903 GB`）
  - 完整 SHA-256：`02117031ab5203446c4169be2baaee1a97f9f084e1e095b4460a6a5ea63eecd8`（压测前后文件大小、修改时间与 SHA-256 100% 零改动）
- **核心性能与单容器产出指标（macOS 开发机 JVM 实测，实体手机耗时以真机 T05 实测为准）**：
  - 毫秒级 CD 预检耗时：**`69.4 ms`**（`validEntryCount = 13,203`，`seekable = true`，`hasSpace = true`）
  - 全量写入 `PKIX` 单容器耗时：**`950.2 ms`**（`imported = 13,203`，`skipped = 0`）
  - 冷启动 O(1) 加载索引耗时：**`5.3 ms`**（完整加载 13,203 条索引记录）
  - 单容器产出体积：`pack.bin = 1,900,994,436 B`（`1.770 GiB`）、`pack.idx = 464,930 B`（`454.0 KiB`）、`pack.meta.json = 1,717 B`
- **关键样本与 HTTP 206 切片无损抽查**：
  - 新补道具 `image/item/acro-bike`：命中、`image/png`、`479 B` 与原 ZIP 逐字节一致
  - 全部 5 张伪装 PNG `.gif`（`image/sprite-gen7/{123,212,251,488,795}`）：**5/5** 按真实文件魔数放行并返回 `image/png`
  - 14.43 MiB 大图 `image/sprite-gen8/718`（`15,131,690 B`，`image/webp`）：`FileChannelSliceInputStream` 流式全量读取 SHA-256（`0098340366fd7c53f1dcbaa2f311ea37f606a886904f165fbc66f0ebb349973c`）与原 ZIP 逐位一致；经 `MediaRequestHandler` 实测 `Range: bytes=1048576-2097151` 返回 `206 Partial Content`、`X-Pokedex-Cache: PACK`、`Content-Type: image/webp`、`Content-Length: 1048576`，1 MiB 切片逐字节无损

---

## 六、测试素材包与全量离线图包位置

### 1. 小包与安全异常包（`/Users/mac/work/test-packs/`）
| 文件 | 用途与内容说明 |
| --- | --- |
| `pokedex-mini-test-pack.zip` | **T04 / T05 音画小包**（STORE，16 个有效媒体 + `manifest.json`）：含 `#0001`/`#0025`/`#1025` 立绘、异色、多形态、训练家、徽章、道具、伪装 PNG 魔数的 `sprite-gen7/123.gif`、HOME/Showdown/Gen8 动图，以及 4 个 PokeAPI 叫声（含真实 MP3 魔数命名的 `audio/cry-latest/25.ogg` 与 3 个标准 `OggS` 叫声） |
| `bad-path-traversal.zip` | **T06 安全异常包**：含 `../` 路径穿越与绝对路径条目（整包拒入、保留旧包、目录外零写入） |
| `bad-symlink.zip` | **T06 安全异常包**：含 Unix 符号链接条目（`0120777`，整包拒入） |
| `bad-zero-valid-entries.zip` | **T06 安全异常包**：无任何白名单有效媒体条目（整包判败、保留旧包） |
| `bad-corrupt.zip` | **T06 安全异常包**：损坏 ZIP 文件（整包判败、保留旧包） |
| `bad-duplicate-target.zip` | **T06 安全异常包**：含重复规范化目标键（导入首条、跳过后续重复项并计入跳过数） |
| `bad-oversized-entry-26mb.zip` | **T06 安全异常包**：26 MiB Deflate 膨胀条目（按实际写出字节触发 25 MiB 单条硬熔断） |

### 2. 全量离线图包（只读引用，严禁移动或修改）
- **路径**：`/Users/mac/Desktop/宝可梦图鉴/packs/pokemon-all-images-gen1-9.zip`
- **基线**：`1,903,330,160 B`（`1,815.16 MiB` / `1.903 GB`），100% STORE 无压缩，共 **13,203 个有效图片文件**（宝可梦 15 变体 12,139 张 + 训练家 175 + 徽章 122 + 道具 767；不含音频，断网叫声由测试小包或在线缓存覆盖；最大单文件 `image/sprite-gen8/718.webp` 14.43 MiB）。

---

## 七、物理真机接入与 T01–T10 验收操作指引

当前本机未接入物理真机（`adb devices -l` 为空），前端/原生自动化测试（`T11`）与 APK 产物审计（`T12`）已通过，接入实体安卓手机（建议准备 1 台主力机 + 1 台低内存机并记录型号、Android 版本、RAM、WebView 版本、屏宽与可用空间）后按以下步骤逐项完成 `T01–T10` 签收。

### 1. 真机连接、安装与推入测试包
```bash
# 1) 手机开启「开发者选项 -> USB 调试」并连接电脑，确认状态为 device
adb devices -l

# 2) 安装（或覆盖安装）归档的 Debug APK
adb install -r /Users/mac/work/pokedex-android/release-android/debug-1.0.0/pokedex-android-1.0.0-debug.apk

# 3) 推送测试小包、6 个安全异常包到手机 Download 目录（方便 SAF 文件选择器直接选取）
adb shell mkdir -p /sdcard/Download/pokedex-test-packs
adb push /Users/mac/work/test-packs/*.zip /sdcard/Download/pokedex-test-packs/

# 4) 如需真机验证 1.903 GB 全量包（手机需预留 >= 4.5 GB 空间：原 ZIP 约 1.9 GB + 导入所需 >= 2.2 GB）
adb push "/Users/mac/Desktop/宝可梦图鉴/packs/pokemon-all-images-gen1-9.zip" /sdcard/Download/pokedex-test-packs/
```

### 2. 模拟低版本 WebView（< Chromium 111）拦截验证命令（T01）
`BuildConfig.DEBUG` 包支持通过 Intent Extra `debug_force_webview_major` 模拟低版本系统 WebView，**Release 包自动禁用该调试钩子**：
```bash
# 先强停进程，确保走冷启动最早阶段检测
adb shell am force-stop com.pokedex.liquidglass.debug

# 模拟 WebView 主版本 110（应立即弹出原生中文更新指引页，阻断主 WebView 启动）
adb shell am start \
  -n com.pokedex.liquidglass.debug/com.pokedex.liquidglass.MainActivity \
  --ei debug_force_webview_major 110

# 验证拦截页的「前往更新 WebView」与「退出应用」按钮后，不带 extra 重新冷启动恢复正常进入
adb shell am force-stop com.pokedex.liquidglass.debug
adb shell am start -n com.pokedex.liquidglass.debug/com.pokedex.liquidglass.MainActivity
```

### 3. T01–T10 真机逐项验收清单

| 编号 | 验收重点 | 实操步骤与预期结果 |
| --- | --- | --- |
| **T01** | 断网冷启动与 WebView < 111 拦截 | 执行 `adb shell pm clear com.pokedex.liquidglass.debug`，手机开启飞行模式冷启动：列表总数 **1,025 只**，可打开 `#0001` 与 `#1025`；运行上方 `--ei debug_force_webview_major 110` 命令确认弹出原生拦截页且不进入主界面。 |
| **T02** | 搜索筛选与往返位置还原 | 分别用「皮卡丘」、拼音 `pkq`、编号 `25` 命中目标；组合设置世代/属性/收藏/排序并翻页滚动两屏后进入详情再返回，确认关键词、全部筛选条件、页码与原卡片均保留；空结果可一键重置恢复全量列表。 |
| **T03** | 全路由、安全区、热区与硬件返回栈 | 逐项验证底部 4 Tab、`/tools`、`/settings` 及全部 13 条主路由与两大全局弹窗（性格薄荷矩阵、皮肤工坊）；检查刘海/挖孔/手势条避让、软键盘弹出自动隐藏底部 Tab、主要点击热区 ≥ 48 dp、宽表横滑与 320px 活体盒位无溢出、横屏旋转不重建 Activity、4 处百科外链由 Custom Tabs/系统浏览器打开；逐级验证系统返回键顺序：**收起软键盘 → 5 类未保存草稿二次确认 → 顶层弹窗/抽屉 → 二级页返回 → 首页退后台不强杀**。 |
| **T04** | 全类媒体与原生中文 TTS / AudioFocus | 联网抽查立绘、多形态、异色、HOME/Showdown/历代精灵、现代/怀旧叫声、训练家、徽章与道具，断网重开确认已缓存样本可读、未缓存样本保留文字；验证原生中文朗读（缺中文语音引擎时禁用并给出明确原因）；快速切 10 只宝可梦无串图串音，切页/退后台/来电立即停播。 |
| **T05** | 小包与 1.903 GB 全量包导入 | 先于 `/settings` 导入 `pokedex-mini-test-pack.zip` 验证 16/16 导入成功、重启飞行模式断网加载立绘/伪装 PNG 动图与 OGG/MP3 叫声 HTTP 206 播放；再导入 1.903 GB 全量包，核验前台服务通知进度与锁屏保活、有效导入 **13,203**、主力机导入耗时 **≤ 60 秒**、无 OOM/ANR、断网抽查 18 类图片及 14.43 MiB `718.webp` 流畅渲染。 |
| **T06** | 取消、强杀与 6 类安全异常包 | 已有有效包时依次测试：导入中途取消、导入中 `adb shell am force-stop com.pokedex.liquidglass.debug` 强杀重启、空间不足及全部 6 个 `bad-*.zip`；确认旧包完好无损、重复键包按首条导入并计跳过、未完成临时目录自动回收、手机原 ZIP 未被修改或删除。 |
| **T07** | 缓存与图包独立清理及移除确认 | 在线缓存与单容器图包同时存在时先清缓存，图包仍命中；点「移除离线包」确认弹出二次确认弹窗（点取消无变化、确认后断网退回占位且联网可重新拉取）；核对收藏、队伍、皮肤与战绩完好。 |
| **T08** | SAF 导出、双模式恢复与同步防覆盖 | 保存收藏/异色/形态/队伍/头目战绩/游玩版本/皮肤/猜谜偏好/详情氛围后强杀重开确认持久化；经 SAF 导出全站备份 JSON 与换宠清单 TXT 核验落盘成功；测试「智能合并」与「完整覆盖」双模式恢复，重点在头目攻略与猜谜页恢复后继续点击确认**不会**被旧内存态反向覆盖；坏文件与取消不改原记录。 |
| **T09** | 同签名覆盖升级 | 用同一签名证书先后构建 `versionCode 1` 与 `versionCode 2` 连续 `adb install -r` 覆盖安装（不清数据），断网冷启动确认全部进度、偏好与已导入单容器图包完整保留。 |
| **T10** | 性能与高清玻璃恢复门禁 | 主力真机测 5 次断网冷启动至可搜索（**中位数 ≤ 3.0 秒、最慢 ≤ 4.5 秒**）；默认轻量光学材质下连续滚动 60 秒、往返详情 20 次与画廊切换含 `718.webp` 动图无明显卡顿/崩溃；开启「高清液态玻璃（实验性）」后切后台/唤起 SAF 再返回，确认 `webglcontextrestored` 正常恢复渲染。 |

### 4. 真机常用诊断命令
```bash
# 查看应用与原生插件日志（含导入耗时、媒体命中、WebView 守卫与异常）
adb logcat -s PokedexNative:V MediaPackImporter:V MediaRequestHandler:V Capacitor:V chromium:W

# 观察应用与 WebView 内存占用（核验画廊切动图与导入期间无持续泄漏）
adb shell dumpsys meminfo com.pokedex.liquidglass.debug

# 导出真机当前 WebView 版本号（供签收表设备矩阵登记）
adb shell dumpsys package com.google.android.webview | grep -E "versionName|versionCode" | head -n 4
```
