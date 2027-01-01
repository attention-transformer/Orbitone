# Orbitone 第三方组件与素材

网页版在用户电脑上直接处理已导入的音频。下列链接供查阅或重建程序，播放、分轨、修复和导出都不需要访问这些网站。

## 空间渲染

双耳滤波器采用 [MIT Media Laboratory 的 KEMAR 测量数据](https://sound.media.mit.edu/resources/KEMAR.html)。测量者为 Bill Gardner 和 Keith Martin，1994 年。致谢 Bill Gardner、Keith Martin 和 MIT Media Laboratory。

Orbitone 从 diffuse.zip 取用 710 个方向的测量。保留原有水平面处理，并增加从 −40° 至 +90° 的 14 层高度数据。分别平滑频响、生成最小相位脉冲响应，并为 44.1 kHz 与 48 kHz 预计算 64 点滤波器。在运动时对相邻方位与高度插值，另行计算两耳间的时间差。随源码提供转换程序 tools/prepare-hrtf.py。数据来源及使用条件请见上述 MIT 页面。

## 分轨与修复

- [Deezer Spleeter](https://github.com/deezer/spleeter) 由 Deezer SA 及贡献者开发，采用 MIT 许可。两条分轨网络来自 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 提供的 [Spleeter 2 stems FP16 转换版](https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/tree/93ba771920ade509f8cbd6825b1a90856c797e08)。保留原 ONNX 参数，使用 Base64 分片离线打包，并在应用内实现短时傅里叶变换、重叠分块、双掩膜与残差重组。详见 licenses/Spleeter.txt 与 licenses/Sherpa-ONNX.txt。
- 四轨版来自 [Best-Practice 的 Spleeter 4 stems ONNX](https://huggingface.co/Best-Practice/spleeter-4stems-onnx/tree/486643021f18a4d057d282fff1d11b89a30e9887)。使用人声、鼓组、贝斯和其他乐器四个 wide FP16 模型，保留原始参数，另行分片封装。按[发布说明](https://huggingface.co/Best-Practice/spleeter-4stems-onnx)标明 Apache-2.0，随附 Apache License 2.0 全文见 licenses/Sherpa-ONNX.txt。Deezer 原始实现的 MIT 声明见 licenses/Spleeter.txt。固定文件摘要在源码 tools/quartet.json。Orbitone 自行实现联合掩膜、声道对齐、分轨回混和空间渲染。
- [Apollo](https://github.com/JusperLee/Apollo) 的作者为 Kai Li 和 Yi Luo，论文为 *Apollo: Band-sequence Modeling for High-Quality Audio Restoration*。采用 [指定版本的权重](https://huggingface.co/JusperLee/Apollo/tree/c68bd80fdd9c0d93d2f4a833cb154624f660a561)。Orbitone 重新排列模型参数，将网络转换为 ONNX，补全一维卷积参数，并封装到 models/apollo.js 及其后续编号文件。该模型及本次适配继续按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供，完整许可见 licenses/CC-BY-SA-4.0.txt。
- 构建时采用 [Layfate/Resona](https://github.com/Layfate/Resona) 的 MIT 许可图构造、权重排列及读取代码，经改写用于独立构建，保留原声明。详见 tools/resona/LICENSE 和离线包 licenses/Resona.txt。
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime/tree/v1.22.0/js/web) 1.22.0 来自 Microsoft，采用 MIT 许可。将官方 WASM 字节以 gzip 压缩后分片保存，在装载逻辑中将模块地址改为读取随包资源，支持 WebGPU 与 CPU。详见 licenses/ONNXRuntime.txt 与 licenses/ONNX-ThirdParty.txt。

## 电平读数

综合响度依据 [ITU-R BS.1770-5](https://www.itu.int/dms_pubrec/itu-r/rec/bs/R-REC-BS.1770-5-202311-I%21%21PDF-E.pdf) 的双声道 K 加权与门限思想实现，滤波器参数对照了 [libebur128](https://github.com/jiixyj/libebur128/blob/master/ebur128/ebur128.c)。程序保留独立实现。峰值保护使用四倍插值估算。页面读数用于制作自检，未经广播设备认证。

## 音频与界面

| 组件 | 用途 | 许可与来源 |
| --- | --- | --- |
| [FFmpeg](https://ffmpeg.org/) 与 [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) | 浏览器不支持的本地格式，按需在独立 Worker 运行 | [@ffmpeg/core 0.12.10](https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10) 的官方单线程核心，GPL-2.0-or-later。WASM 采用 gzip 压缩和离线分片装载。详见 licenses/GPL-2.0-or-later.txt |
| [LAME JavaScript 移植版](https://github.com/shijinyu/lamejs) | 编码 320 kbps MP3 | @breezystack/lamejs 1.2.7，LGPL-3.0，另有独立编写的间隙标记封装代码 |
| [libflac.js](https://github.com/mmig/libflac.js) 和 [FLAC](https://github.com/xiph/flac) | 输出 24 位无损 FLAC | MIT 与 FLAC 库许可，见 licenses/libflacjs.txt、licenses/FLAC.txt |
| [fft.js](https://github.com/indutny/fft.js) | 频谱、候选段检测与模型前后处理 | MIT |
| [music-metadata](https://github.com/Borewit/music-metadata) | 读取本机音频的标签、格式与专辑封面 | MIT |
| [fflate](https://github.com/101arrowz/fflate) | 分片解压兼容、打包多轨和批量导出 | MIT |
| [Lucide](https://lucide.dev/) | 操作图标 | ISC 和 MIT，见 licenses/lucide.txt |
| [Figtree](https://fontsource.org/fonts/figtree)、[Instrument Sans](https://fontsource.org/fonts/instrument-sans)、[Noto Sans SC](https://fontsource.org/fonts/noto-sans-sc) | 拉丁字体和中文界面字形 | SIL OFL 1.1。中文子集更名为 Orbitone UI SC，生成脚本为 tools/prepare-type.py |

分发目录的 licenses/INDEX.txt 列出随包运行组件的具体版本、许可文件名和 npm 源包。构建所用精确版本也记录在 package-lock.json 中。

## 试听与设计

Solar Drift 和 Still Harbor 是本项目通过 Sound 生成的两段原创器乐试听，经过剪裁、淡化和编码。试听封面和耳机图像为本项目生成的视觉素材。Logo、交互式波形、轨道和频谱由网页绘制。测试用的朗读音频、个人文件以及平台音乐都不在离线包中。

交互设计参考了 [wavesurfer.js](https://github.com/katspaugh/wavesurfer.js) 的选区交互、[waveform-playlist](https://github.com/naomiaro/waveform-playlist) 的多轨工作方式和 [AudioMass](https://github.com/pkalogiros/AudioMass) 的浏览器本地编辑思路。这三项仅作为设计参考。Orbitone 的波形、控制界面、混音器与音频调度为独立实现。
