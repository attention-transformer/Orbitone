<p align="center">
  <img src="assets/mark.svg" width="72" height="66" alt="">
</p>

<h1 align="center">Orbitone</h1>
<p align="center"><strong>戴上耳机，让两首歌在左右耳之间换位。</strong><br>在手机或电脑的浏览器里选段、混音，导出自己的双耳空间音频。</p>

<p align="center">
  <a href="https://attention-transformer.github.io/Orbitone/#duo"><strong>试听双曲环绕</strong></a> &nbsp; · &nbsp;
  <a href="https://attention-transformer.github.io/Orbitone/">打开完整工作台</a> &nbsp; · &nbsp;
  <a href="https://github.com/attention-transformer/Orbitone/releases/download/v2.1.0/Orbitone-2.1.0-offline.zip">下载 2.1 离线包</a> &nbsp; · &nbsp;
  <a href="docs/guide.md">图文教程</a> &nbsp; · &nbsp;
  <a href="docs/optimization.md">优化与实测</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">更新记录</a>
</p>

[![双曲环绕，琥珀色的 A 曲与蓝色的 B 曲分别拥有独立波形、选段与音量，左侧显示它们相对于耳机的位置](docs/images/duo.png)](https://attention-transformer.github.io/Orbitone/#duo)

## 2.1 新增双曲环绕

**[点这里直接试听](https://attention-transformer.github.io/Orbitone/#duo)**。戴上立体声耳机，调低音量，点 **一起播放**。首次打开用两段原创器乐演示。*Solar Drift* 从左边开始，*Still Harbor* 从右边开始。默认 **双星环绕**，8 秒转一圈，每 4 秒交换左右。试听和混音无需登录或加载分轨模型。

1. 点 A 的 **换歌**，一次选两首本地音频。也可以分别换歌，或点书架图标从音乐库选曲。
2. 在上下两条波形分别拖出一段，或点时间框输入秒数。每首歌都能单独试听、调音量、静音、开关 **循环**。
3. 选一种运动方式，把 **运动周期** 调到 4 秒，听两首歌每 2 秒换边。周期只改变空间移动速度，歌曲保持原速。
4. 点 **导出**，填成品时长、选格式，点 **保存**。两轨都会从自己的选段起点开始。要让某一轨不进成品，请将它静音。

| 模式 | 耳机里的运动 | 可以先这样试 |
| --- | --- | --- |
| 左右交替 | 两首歌从前方往返，轮流来到左右耳 | 4 秒一轮，听清交接 |
| 双星环绕 | 两首歌始终在头部两侧的相对位置，同向绕行 | 8 秒一圈，分辨前后 |
| 反向交错 | 两首歌反向绕行，一前一后两次交会 | 12 秒一圈，跟住其中一首 |
| 自由轨迹 | A、B 各设路线、方向和周期，也可以手绘 | A 定在正前方，B 每 10 秒绕一圈 |

<p align="center"><a href="https://attention-transformer.github.io/Orbitone/#duo"><img src="docs/images/open-duo.png" width="180" height="180" alt="扫码打开双曲环绕"></a><br><sub>手机扫码，点「一起播放」</sub></p>

**这次优化了什么**　两首歌各自计算播放位置，短选段回到起点时，另一首歌和空间运动继续前进。试听和导出共用同一套轨迹算法。手机支持手指描线、细调选段和放大字体。导出只复制所需片段，循环在后台逐段计算。[两首歌的完整操作示例](docs/guide.md#双曲环绕) · [回读成品与验证方法](docs/optimization.md#双曲环绕实测)

## 用一首歌做空间混音

![Orbitone 工作台，金色选区标出 00:20 至 00:40，右侧可调整旋转速度、强度、距离和混响](docs/images/workspace.png)

1. **[打开 Orbitone](https://attention-transformer.github.io/Orbitone/)**，或用手机扫码。无需登录、安装或解压。建议直接用系统浏览器打开。
2. 戴好耳机，调低音量，点 **▶**。首次打开已选好原创试听曲 *Solar Drift* 的第 20 至 40 秒。点 **原声 / 效果** 对比，在 **旋转速度** 调节每圈秒数。
3. 点 **＋ 导入** 选择自己的音频，拖动波形上的 **A、B**，点 **一键制作**。完成后点 **保存 FLAC**，或进入 **调节多轨**。电脑上也可以用空格播放、**B** 对比、**P** 制作。

<p align="center"><a href="https://attention-transformer.github.io/Orbitone/"><img src="docs/images/open-orbitone.png" width="180" height="180" alt="手机扫码打开 Orbitone 网页版"></a><br><sub>手机扫码打开工作台</sub></p>

播放与调速无需加载 AI 模型。首次四轨制作会按需加载约 **78 MB** 模型与推理引擎，建议使用 Wi-Fi 并保持页面打开。音频分析、混音和导出均在本机完成。[手机操作与常见问题](docs/guide.md)

**电脑离线用**　[下载 Orbitone 2.1.0 完整离线包 · 约 198 MiB](https://github.com/attention-transformer/Orbitone/releases/download/v2.1.0/Orbitone-2.1.0-offline.zip)，全部解压后用桌面 Chrome 或 Edge 打开 `Orbitone/index.html`。双曲环绕、两首示例曲和本机 AI 模型已包含在内，首次启动也能断网。保留同级 `models/` 文件夹。升级前请另存成品并保留原音频。[发布说明与校验值](https://github.com/attention-transformer/Orbitone/releases/tag/v2.1.0) · [旧版 2.0](https://github.com/attention-transformer/Orbitone/releases/tag/v2.0.0)

GitHub 的 **Code → Download ZIP** 和 **Source code** 是开发源码。直接使用请选附件 `Orbitone-2.1.0-offline.zip`。

## 先听同一段的三种处理

以下沿用 2.0 发布的试听文件。四个文件都截取自 *Solar Drift* 的同一段 20 秒。戴立体声耳机听，先关闭设备上的其他空间音效。

| 版本 | 下载试听 | 建议关注 |
| --- | --- | --- |
| 原声对照 | [FLAC](https://github.com/attention-transformer/Orbitone/releases/download/v2.0.0/Orbitone-2.0.0-reference.flac) | 先记住鼓和低频的位置。仅剪裁、淡化首尾并增加 0.1 dB，与四轨版同为 −14.6 LUFS。 |
| 一键四轨 | [FLAC](https://github.com/attention-transformer/Orbitone/releases/download/v2.0.0/Orbitone-2.0.0-spatial.flac) · [MP3](https://github.com/attention-transformer/Orbitone/releases/download/v2.0.0/Orbitone-2.0.0-spatial.mp3) | 留意低频是否保持稳定，以及上方乐器的移动。FLAC 来自网页直接导出。 |
| 整段旋转 | [MP3](https://github.com/attention-transformer/Orbitone/releases/download/v2.0.0/Orbitone-2.0.0-orbit.mp3) | 整体每 5 秒转一圈，左右移动更明显。 |

## 做一版自己的混音

| 想做什么 | 从这里开始 |
| --- | --- |
| 只让副歌环绕 | **导入音频 → 试听推荐 → 采用**，关闭片段循环，保留 A–B 选区，选 **导出 → 整曲**。 |
| 两首歌各设一段，循环换边 | 打开 [双曲环绕](https://attention-transformer.github.io/Orbitone/#duo)，分别选段后点 **一起播放**。 |
| 在左右耳之间来回移动 | 选 **左右往返**。两路声音互换位置用 **双轨交叉**。周期可设 1–32 秒，也可跟拍。 |
| 让人声靠前，伴奏绕头 | **双轨混音 → AI 分离四轨**。给人声定点，开启低频居中，给其他乐器设置路线。 |
| 混合自己的录音 | 添加独立音轨，最多 6 轨。每轨可单独设置起点、音量、均衡、混响、位置和速度。 |
| 做循环素材 | **导出 → 仅选段**，设置 1–99 遍。可选 24 位 FLAC、24 位或 16 位 WAV、320 kbps MP3。 |

![四轨混音窗口，左侧是人声、鼓组、贝斯和其他乐器，右侧可拖动编号定位并分别设置路线](docs/images/mixer.png)

## 使用边界

- **文件**　已测试 MP3、WAV、FLAC、M4A/AAC、Opus、AIFF、WMA。单文件上限 450 MB、30 分钟。请使用有权编辑的音频。工作台不接入在线曲库，不支持受保护的 `.ncm` 文件。
- **分离**　一次自动四轨最多 7 分钟。长录音可先选一段，或使用整曲立体声处理。分轨可能有串音，修复无法保证还原已经丢失的细节。
- **听感**　输出为普通双声道耳机音频，使用通用双耳滤波器。前后和高度定位因听者与耳机而异。桌面 Chrome、Edge 已实测。网页触控流程在浏览器模拟环境中验证，鸿蒙和 iOS 真机仍需验证。
- **隐私**　播放器在本机完成分析、推理和导出，不上传歌曲。曲库依赖当前浏览器的本地存储，请保留原文件并另存重要成品。

## 开发与复现

使用 Node.js 24、Python 3.12。首次构建需联网安装依赖并取得 7 份固定版本的模型输入。在 Windows PowerShell 中运行以下命令。

```powershell
npm ci
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools/requirements.txt
.\.venv\Scripts\python.exe tools/fetch-models.py
npm run build
```

网页版运行 `npm run build:pages` 和 `npm run preview:pages`，再打开 [项目路径预览](http://127.0.0.1:48328/Orbitone/)。离线版可打开 `dist/Orbitone/index.html`，或运行 `npm start` 后访问 [本机工作台](http://127.0.0.1:48327/)。`npm test` 运行信号处理和状态测试。构建网页版后可用 `npm run qa:duo` 检查触摸、两曲换位以及四种导出格式，需有 FFmpeg。完整构建、浏览器验收和打包流程见 [开发指南](docs/development.md)。

[使用手册](OFFLINE.md) · [架构与回归清单](HANDOVER.md) · [组件、模型与素材来源](THIRD-PARTY.md) · [2.1 离线包校验值](https://github.com/attention-transformer/Orbitone/releases/download/v2.1.0/SHA256SUMS.txt)

第三方代码、模型、测量数据和字体各自沿用原许可。仓库未为项目自有部分另行指定统一的开源许可证。
