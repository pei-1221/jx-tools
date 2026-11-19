# JX TOOLS 发布候选许可证核查

2026-11-19。基线为 2f99c1f，腾讯云静态上传包 jx-tools-web-2f99c1f-help.zip 的 SHA-256 为 fbf13574476c8fa517c825481745bb6bea5c9426cdb7d32ea4b8019b76f31995。原 ZIP 仅有 index.html、CSS、JS，缺少可独立读取的完整依赖声明。候选补入声明并在打包阶段校验。

## 核查范围

主程序锁文件 297 个安装位置，含运行依赖 89 处，对应 88 个不同名称与版本的组合。帮助云函数锁文件另有 78 个安装位置。两套锁文件逐行列在 license-inventory.csv，保留直接或传递依赖关系、来源、版本、SPDX 与校验值。6 个可选 WASI 构建子包随父包分发，使用父包的锁定来源与校验值。没有缺失许可证字段。运行依赖包括 MIT、ISC、BSD-2-Clause、BSD-3-Clause 和 Apache-2.0。开发依赖另出现 MPL-2.0、CC-BY-4.0、BlueOak-1.0.0 和 0BSD。

lightningcss及其平台二进制属于构建工具，caniuse-lite 属于开发依赖，均未作为包加入浏览器模块清单或 Node 生产锁定运行集合。Tailwind 生成样式和 Vite 的模块预加载辅助代码单独保留许可。扫描当前项目自有 src 和 server 的版权、来源标签与静态导入，另核对旧工具清洗函数的项目交接证据。旧清洗转换来自用户提供的旧工作台，其来源记录在 LEGACY-CLEANING-REUSE-REVIEW.md。无法由源码标记证明所有自有代码权属。

## 系统字体引用

src/style.css 的字体栈依次为 Segoe UI、Microsoft YaHei、PingFang SC、system-ui 和 sans-serif。实际上传的 CSS 与候选 CSS 均仅按名称选用本地字体，未发现 @font-face、字体下载地址或字体二进制。PingFang SC 作为可选系统字体，只在终端提供该字形时参与显示。Apple 的 macOS 自带字体清单包含 PingFang SC，开发者指南说明 WebKit 可在 CSS 的 font-family 中指定字体名称。此结论限于现有按名调用方式，不涵盖提取字体文件后分发、自托管或嵌入文档。Windows 字体按微软字体栈 FAQ 核对。

- Apple 系统字体清单。https://support.apple.com/en-ie/108939
- Apple WebKit 字体指定说明。https://developer.apple.com/documentation/technologyoverviews/fonts
- Microsoft 字体分发 FAQ。https://learn.microsoft.com/en-us/typography/fonts/font-faq

## 随包材料

| 产物 | 候选校验结果 |
| --- | --- |
| 网页和内联 Worker | Vite 收集模块声明，补入 Worker 的 fflate、Tailwind CSS、Vite、CloudBase 的预构建版权说明、regenerator-runtime、BSON 的 Base64 和文本编码组件。SheetJS CE 有名称、版权、官网和完整 Apache-2.0 原文。assets/THIRD-PARTY-LICENSES.txt 为 70,165 字节。 |
| 单文件离线 HTML | 许可原文转义写入 HTML 模板，解码后与网页声明逐字相等。文件可离线读取。 |
| 后台容器 | 白名单归档保留网页声明与 dist/SERVER-THIRD-PARTY-LICENSES.txt；后者列出全部 88 个运行组件，209,673 字节。Docker 构建上下文包含这两项。本次实际上传为纯静态 ZIP，未分发 Node/Debian 容器镜像。将来另行部署后台容器时，以选定镜像摘要盘点系统包与 Node 发行版许可；本轮验证覆盖应用运行依赖和 Docker 归档。 |
| 帮助云函数 | 构建产物 THIRD-PARTY-LICENSES.txt 包含全部 78 个运行组件，172,507 字节。云端安装所使用的锁文件保留在同一目录中。 |

运行依赖逐项核对安装版本、发布来源、许可证文本，递归保留供应商随附的 NOTICE、版权及预构建代码附属许可。agent-base、http-proxy-agent、https-proxy-agent 的 MIT 原文采用对应 README 的许可段。tr46 0.0.3 的 npm 包只有 MIT 标识，使用其维护者公开的无年份 MIT 许可，并随 Unicode 映射数据补入 Unicode 官方许可。许可证补充来源如下。

- SheetJS CE 授权与归属要求。https://docs.sheetjs.com/docs/miscellany/license/
- tr46 维护者发布的完整许可。https://github.com/jsdom/tr46/blob/feff5a1db5fbae23242c15efa4e64f71c9750af0/LICENSE.md
- Unicode 许可。https://www.unicode.org/license.txt
- Vite 构建许可证选项。https://vite.dev/config/build-options.html#build-license

## 验证

在隔离目录完成 Vite 生产构建、声明补全、单文件离线构建、帮助函数构建及后台归档。检查静态声明文本非空，验证离线 HTML 解码后与其逐字一致，从归档目录验证两个声明确实入包。上述三个文本的 SHA-256 依次为 7d93de4d404cf6bdc40ac3f435150517a788ca52f4c5ddf9ef06bcbc835d2a29、42902a0b58736f80dd4f61f126d3bdfc7f08984a5e8574252b36247bd6cbbb9c、d1eda858bbea40db8b713021fa9e9226e6cc3c5a94d3f1a253cc1235538ea7c4。线上生效以实际替换和复核为准。
