# 从源码构建 Orbitone

[项目首页](../README.md) · [接手与回归清单](../HANDOVER.md) · [优化实测](optimization.md) · [依赖和许可](../THIRD-PARTY.md)

想直接听歌可以 [打开网页版](https://attention-transformer.github.io/Orbitone/) 或 [下载离线包](https://github.com/attention-transformer/Orbitone/releases/download/v2.1.0/Orbitone-2.1.0-offline.zip)。下文用于修改 TypeScript、重新打包、复测音频与定位问题。

## 准备环境

开发和交付验证使用 Windows 11、Node.js 24、npm、Python 3.12、桌面 Chrome 或 Edge。浏览器回归还需要在 PATH 中能找到 `ffmpeg`，音频检查建议同时安装 `ffprobe`。构建自身不调用系统 FFmpeg。

```powershell
git clone --single-branch --branch main https://github.com/attention-transformer/Orbitone.git
Set-Location Orbitone
npm ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools/requirements.txt
.\.venv\Scripts\python.exe tools/fetch-models.py
npm run build
```

其他系统使用虚拟环境中的 `.venv/bin/python`。如果机器只安装了 Python 启动器，可以用 `py -3.12 -m venv .venv`。以上命令在项目根目录执行。首次准备需访问 npm、Python 软件源和 Hugging Face。

- [fetch-models.py](../tools/fetch-models.py) 与 [quartet.json](../tools/quartet.json) 固定两份双轨 ONNX、四份四轨 ONNX 和一份 Apollo 原始权重。脚本按 SHA-256 核验后转换 Apollo。缓存放在 `work/models/`。已有七份原始输入时可加 `--offline`。只有离线网页中的分片无法直接代替这些构建输入。
- 若参数校验失败，检查报错中指定的文件。保留异常文件用于排查，将其移出缓存后再重新获取。不要把预期摘要改成失败文件的摘要。
- 预计算的双耳滤波器与字体子集已随源码提交。需要更新时在虚拟环境中分别运行 `python tools/fetch-models.py --hrtf`、`python tools/prepare-type.py`。前者还会取得并校验 MIT KEMAR 原始测量。
- [bundle.mjs](../tools/bundle.mjs) 打包页面、音频工作线程、推理引擎和兼容解码器。[build.mjs](../tools/build.mjs) 把 [离线手册](../OFFLINE.md) 作为离线包内的 README，避免引用 GitHub 专用截图。源码首页和离线说明分开维护。

## 启动与修改

打开 `dist/Orbitone/index.html`。也可以执行 `npm start` 后打开 [http://127.0.0.1:48327/](http://127.0.0.1:48327/)。服务仅监听本机回环地址。`npm run dev` 会先构建再启动服务。更新代码后重新运行 `npm run build` 并刷新。

文件入口和本机服务使用不同的浏览器存储。验证数据迁移时请保持入口一致，使用隔离配置。需要单独输出测试构建时可以指定 `ORBITONE_BUILD_DIR`。发布脚本读取默认的 `dist/Orbitone/` 及 `dist/.orbit-packs.json`。

| 想修改的行为 | 建议先读 |
| --- | --- |
| 从操作到自动制作 | [app.ts](../src/app.ts) → [session.ts](../src/session.ts) → [production.ts](../src/production.ts) → [balance.ts](../src/balance.ts) |
| 分离、修复与设备回退 | [jobs.ts](../src/jobs.ts) → [ai-worker.ts](../src/ai-worker.ts) |
| 每轨位置和运动 | [stage.ts](../src/stage.ts)、[map.ts](../src/map.ts)、[spatial.ts](../src/spatial.ts) |
| 实时播放与离线混音一致性 | [worklet.ts](../src/worklet.ts)、[export-worker.ts](../src/export-worker.ts) 共用 [dsp.ts](../src/dsp.ts) 和 [stage-bus.ts](../src/stage-bus.ts) |
| 导入、保存和恢复 | [imports.ts](../src/imports.ts)、[library.ts](../src/library.ts)、[prepare.ts](../src/prepare.ts) |

混音的音量和静音要写入成品，监听音量和原声对比只影响试听。试听推荐在「采用」之前应能完整恢复。后台结果不能覆盖用户后来的编辑。调整这些逻辑时请读 [HANDOVER.md](../HANDOVER.md) 里的时序和音频缓冲区说明。

## GitHub Pages 网页版

[在线地址](https://attention-transformer.github.io/Orbitone/) 使用 `gh-pages` 分支根目录，`main` 保存开发源码。只克隆 `main` 可以跳过构建好的模型分片。完成上面的依赖和模型准备后，在项目根目录运行以下命令。

```powershell
npm run build:pages
npm run qa:duo
npm run qa:pages
npm run preview:pages
```

本机访问 [http://127.0.0.1:48328/Orbitone/](http://127.0.0.1:48328/Orbitone/)。预览服务只读取发布清单中的文件，使用与线上相同的项目子路径。用 Ctrl+C 停止。不要用 `file://` 直接打开网页发行目录。该版本使用同源请求、Web Crypto 和浏览器缓存，需要 HTTPS 或本机回环地址。

- [pages.mjs](../tools/pages.mjs) 将试听曲、字体、推理线程、编码器与模型拆开。模型原始块最大 4 MiB，压缩后独立命名。启动阶段不拉取分轨、修复或导出模型。
- [site.ts](../src/site.ts) 核对每个模型分片的 SHA-256，重试失败的请求，尽量复用浏览器中校验通过的缓存。首次四轨模型与推理引擎合计约 78 MB，另有页面、试听曲、推理和编码脚本。清除站点数据可能需要重新加载组件，也可能清掉曲库。
- [production.ts](../src/production.ts) 对触屏设备的选段制作缩小分轨输入，前后各留最多一秒。手动四轨分离和整曲制作仍处理整曲。离线版本保留原有模型读取路径。
- [双曲模式浏览器测试](../tests/duo.mjs) 用程序生成两份带选区外标记的 WAV。浏览器分别操作触屏和桌面界面后，FFmpeg 读取实际导出的文件，检查时间、左右换位、短轨循环、长轨停止和越界信号。默认启动临时预览服务。可加 `--mobile-only` 或 `--desktop-only`。报告在 `qa/duo/local/checks.json`，公开站点报告在 `qa/duo/live/`。设置 `DUO_SUITE` 可改用另一组输出目录。
- 用 `node tests/bench-duo.mjs` 单独复测四种模式的运算耗时。它不依赖浏览器或已构建的网页。以 48 kHz 生成两首长度相同、选段不同的立体声测试信号，只计量混音器处理 128 帧的时间。
- [pages.mjs 浏览器测试](../tests/pages.mjs) 启动临时预览服务，检查手机与桌面播放、调速、一键制作、FLAC 文件头、多轨独听与撤销、本地曲库恢复。仅本机测试会模拟加载失败和缓存损坏，文件分享面板使用替身，测试不会发送音频。

发布时按 `dist/.pages-files.json` 核对 `dist/pages/` 内文件的大小和摘要，放入独立的 `gh-pages` 分支根目录。保留 `.nojekyll`、`THIRD-PARTY.md` 和 `licenses/`。为兼容仍打开的旧页面，2.1 另保留上一次已发布首页引用的 4 个旧版带指纹文件（入口脚本、样式、渲染和 FLAC 脚本）。只从已发布版本核验内容后选取，不要将整个构建目录递归复制。清单、测试录音、模型原件与中间构建均不发布。检查分支差异后正常推送，保留前次提交以便回退。

上线后在新终端复测公开地址。下面命令会通过两个全新的浏览器会话各加载一次四轨模型。单独测触控可在 `node tests/pages.mjs` 后加 `--mobile-only`。

```powershell
$env:ORBITONE_PAGES_URL = 'https://attention-transformer.github.io/Orbitone/'
try {
    node tests/duo.mjs
    if ($LASTEXITCODE) { throw '双曲环绕验证未通过' }
    node tests/pages.mjs
} finally {
    Remove-Item Env:ORBITONE_PAGES_URL
}
```

检查 `qa/pages/live/` 的报告、截图和 FLAC。发布目录按内容生成文件名，若站点刚更新且遇到加载错误，核对 GitHub 的 Pages 构建提交以及浏览器实际收到的 `index.html` 和脚本地址。

## 从快到慢做回归

**基础验证** 可先跑类型与信号测试。若只需这组检查，安装 npm 依赖后即可执行。

```powershell
npm run typecheck
npm test
node tests/bench-stage.mjs
```

**浏览器验证** 在完整构建后执行。浏览器查找顺序为 `ORBITONE_BROWSER`、Windows 常见的 Chrome 或 Edge 位置、Playwright 自带的 Chromium。若系统未安装合适的浏览器，可运行 `npx playwright install chromium`。需要改测另一个解压目录时，为支持该选项的脚本指定 `ORBITONE_URL`，值为指向 `index.html` 的完整 file URL。

```powershell
npm run qa
npm run qa:edits
npm run qa:ui
npm run qa:studio
node tests/portable.mjs
```

**模型与成品验证** 使用本机 FFmpeg、支持 WebGPU 的浏览器和可用内存。`qa:four` 要分别走 WebGPU 和 CPU，两种后端都需可用。无 GPU 设备上的常规播放和立体声输出可以独立检查。

```powershell
npm run qa:audio
npm run qa:four
.\.venv\Scripts\python.exe tests/quality.py
node tests/print.mjs
npm run qa:soak:stage
```

- 浏览器检查会在 `qa/` 生成临时素材和下载结果。默认测试用 [fixtures.mjs](../tests/fixtures.mjs) 从两首内置器乐生成，缺少独立朗读参考时跳过该项信噪比对照。公开版可验证干轨帧数、求和、峰值及后端一致性。历史朗读数值不能由纯器乐重现。
- `tests/print.mjs` 包含 212 秒四轨整曲和 422 秒立体声整曲。`qa:soak:stage` 是 30 分钟连续交互回归。性能测试尽量串行运行，记录浏览器版本、负载和实际后端。
- 旧工程升级用例需要对应的本地旧版。仓库从 2.0 起保留 Git 历史。没有旧版快照时，请区分本版重载与跨版本升级。
- 对于完整音频回归、异常注入、Windows 内存采样与更多参数，参见 [接手清单](../HANDOVER.md#交付检查)。

## 打包与校验

按默认路径构建后，运行以下命令。发布脚本会核对模型清单与分片摘要，以文件白名单生成两个 ZIP，逐个读回检查，并将离线版解压到测试目录。

```powershell
.\.venv\Scripts\python.exe tools/release.py --test-copy
Get-Content -Encoding utf8 dist/SHA256SUMS.txt
Get-FileHash -Algorithm SHA256 dist/Orbitone-离线完整版.zip
```

| 文件 | 内容 |
| --- | --- |
| `dist/Orbitone-离线完整版.zip` | 页面、离线模型、使用说明、第三方许可。可直接分发。 |
| `dist/Orbitone-源码.zip` | 应用与构建源码、测试、示例、文档和截图。重建时另取依赖及模型。 |
| `dist/SHA256SUMS.txt` | 本次打包所得的两个压缩文件摘要。 |

GitHub 的发布附件使用带版本号的英文文件名。发布时复制校验过的离线 ZIP，按附件名称生成单独的 `SHA256SUMS.txt`。本地两份 ZIP 的校验表仍使用构建目录里的中文文件名。验证下载时，将 `Get-FileHash .\Orbitone-2.1.0-offline.zip -Algorithm SHA256` 的输出与 [发布校验表](https://github.com/attention-transformer/Orbitone/releases/download/v2.1.0/SHA256SUMS.txt) 的对应行比较。GitHub 自动生成的源码归档有自己的目录前缀。重建的 ZIP 也可能因时间戳或压缩器不同而有不同摘要，应另核对解压后的文件内容。

构建依赖的版本在 [package-lock.json](../package-lock.json) 中固定。浏览器兼容解码器使用 [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) 的 [单线程核心 0.12.10](https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10)，MP3 编码使用 [lamejs 的对应修订](https://github.com/shijinyu/lamejs/tree/1fb0ef5fa177413107e2e107d054a9b994e3f79c)。项目的加载与封装代码见 [tools/bundle.mjs](../tools/bundle.mjs) 和 [src/mp3.ts](../src/mp3.ts)。打包时保留 [第三方声明](../THIRD-PARTY.md)、`licenses/` 和 `tools/resona/LICENSE`，并检查构建生成的 `licenses/INDEX.txt`。
