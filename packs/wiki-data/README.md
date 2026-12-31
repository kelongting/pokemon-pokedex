# 神奇宝贝百科（52poke）离线数据包目录

本目录用于存放本项目数据抽取脚本所需的 **神奇宝贝百科（52poke）官方离线归档数据包**。目录内的大体积数据文件（`*.zim`、`*.xml.gz`、`*.db`、`*.zip`）已加入 `.gitignore`，不会提交到 Git，也不会被 Electron / Android 打包进应用产物。

## 官方发布与许可链接

- **官方归档发布页（每周更新）**：https://github.com/52poke/mwarchiver/releases
- **官方离线归档说明与版权许可**：https://wiki.52poke.com/wiki/神奇宝贝百科:离线归档
- **官方机器读取守则**：https://wiki.52poke.com/wiki/神奇宝贝百科:机器读取守则

> 数据内容归神奇宝贝百科所有，仅限个人非商业使用，衍生使用须遵守官方署名与许可要求。

## 目录内应包含的文件

项目内的全部数据构建脚本（`scripts/`）会优先读取本目录，并**自动选择文件名日期最新的归档**，无需修改脚本中的文件名：

1. **ZIM 无图版全站归档**（`wiki-52poke-privileged_zh_all_nopic_YYYY-MM.zim`）：来自发布页中标签带 `-zim` 的 `mwoffliner-YYYY.MM.DD-zim.zip`
2. **XML 维基原始归档**（`52poke-YYYY.MM.DD.xml.gz`）：来自发布页中纯日期标签的 `mwarchiver-YYYY.MM.DD.zip`
3. **页面标题索引库**（`pages.db`）：由 `52poke-wiki` 工具根据最新 XML 归档构建生成（用于部分地图与图片清单脚本快速核验文件重定向）

## 以后如何更新离线数据包

1. 打开官方发布页 https://github.com/52poke/mwarchiver/releases ，下载最新一期带 `-zim` 的 ZIP 包和最新一期纯日期的 XML ZIP 包。
2. 解压两个 ZIP 包（官方公开解压密码：`52P0KEW1K1`，如官方变更请以上方「离线归档说明」页面为准），将得到的 `.zim` 和 `.xml.gz` 放入本目录，并删除旧日期文件。
3. 若本机同时维护了 `52poke-wiki` 知识库项目，可在其目录运行以下命令重建 `pages.db` 后复制到本目录：
   ```sh
   sh "/Users/mac/Documents/my github/52poke-wiki/skill/52poke-wiki/scripts/run.sh" build
   cp "/Users/mac/Documents/my github/52poke-wiki/data/pages.db" "packs/wiki-data/pages.db"
   ```
4. 也可通过环境变量 `POKE_WIKI_DATA_DIR` 临时指定其他离线数据包目录，覆盖默认路径。
