# 接手 Orbitone 2.1

从 `src/app.ts` 的 `Studio` 和 `src/model.ts` 的 `Settings` 开始。工作台用原生 TypeScript，浏览器构建入口是 `tools/build.mjs`。所有音频在本地处理。播放器、导出和后台模型各有自己的时钟和内存所有权。

## 双曲模式从哪里开始

1. `src/app.ts` 在主工程装载完毕后识别 `#duo`。`src/duo-studio.ts` 中的 Session 暂停主工程，并按主曲 ID 独立保存双曲配置。曲库负责文件本体。改动一轨、关闭面板或后来的读取请求会让旧请求失效。禁止把 A/B 的选段写回主工程的选区。
2. `src/duo.ts` 管理曲目范围、四种路线和每秒转数。前三种模式使用同一运动周期，自由模式各轨单独积分。`src/duo-dsp.ts` 的 Voice 按各自的输入帧前进，首帧计入、尾帧排除。场景的输出帧决定总时间。一首循环时不要重置另一首或运动相位。
3. `src/duo-wave.ts`、`src/duo-orbit.ts` 与 `src/duo-view.ts` 负责选段、空间控制和界面。`src/engine.ts` 把消息送到 AudioWorklet 或兼容引擎。只转移拷贝的通道数据，主工程已有音频可复用。进度按会话和消息版本校验。
4. `src/duo-output.ts` 收集导出选项。`src/jobs.ts` 冻结导出开始时的设置，只交接所需的选段。`src/export-worker.ts` 用同一个 DuoMixer 渲染并保护峰值。试听暂停与监听静音无需烘入文件。实测流程见 [双曲环绕实测](docs/optimization.md#双曲环绕实测)。

## 先走一次制作

1. 入口为 `session.ts → Production.create`。抓取歌曲、编辑版本和试听快照，然后交给 `production.ts → produce`。制作结果与当前混音分开保存，隐藏进度或发生新编辑后，必须由用户明确应用。已改过的混音只能导出当前文件或取回标明初版的文件。撤销恢复的是开始前的设置、音源和位置。
2. `jobs.ts → runModel` 处理采样率转换、版本固定的本地参数和一次 CPU 回退。`ai-worker.ts` 以 44.1 kHz 运行四个 Spleeter 模型。四轨共用 STFT，1536 频点、4096 点窗、1024 步进、分块交叠保留上下文。既有双轨模型保持自己的频点数。长录音超过 7 分钟，分轨只覆盖选段附近。重新选择范围要调用 `needsQuartet`，绝不能把旧范围的空人声交给新制作。
3. `balance.ts` 在相同时间窗比较各轨频带、遮蔽和人声与其余声音的相关性。强人声与相关残留同时出现时降低空间强度、音色增强与混响。手动调整优先。用 `tests/masking.py` 和 `tests/foreground.mjs` 复查，朗读校准只代表本地样本。
4. `stage.ts` 的 `StageAudio` 保存信号，`StageMix` 保存可撤销参数。`quartet` 在 parts 中只存人声、鼓和贝斯，第四轨由主轨减前三轨得到。`duet` 存人声，第二轨取余量。`files` 直接把主轨当作第一条。追加的轨道 i 对应 parts[i-1]。`stage-bus.ts` 是实时与导出的共同取样层。单独导出 24 位 PCM 时用量化后的差值重建第四轨。测试精确求和只适用于无削波、同范围、无额外录音的无损分轨。
5. `soundstage.ts` 负责编辑与撤销，`map.ts` 负责手势和碰撞避让，`stage-view.ts` 负责布局。`locate` 统一计算音频、俯视图与主画面轨迹。`spatial.ts` 使用双耳插值、分数延迟和连续过渡。轨道起点按秒存储，实时播放时换算为采样帧，离线窗口提前对齐并补零，不要再偏移一次。低频居中独立于轨道的方位。混响发送为零时不能继续喂入初次反射或后期混响。
6. `prepare.ts` 将不可变 PCM 的拷贝和 Blob 构造拆分到短任务，优先复用分析线程返回的播放副本。只有独立的播放副本允许转移。`meter.ts` 用约 100 毫秒一项的能量记录统计响度。7 分钟内的制作将成品重新解码并核查电平，超限时最多重做一次。更长成品检查文件头并直接测量渲染中的数据，避免第二份整曲解码。两种情况都要拦截无信号输出。

## 从修改速度到导出

1. **调整**　`screen.ts` 和 `icons.ts` 生成控制项。点击秒数预设、键入周期和拖动滑杆最终进入 `Studio.change`。用 `changed` 处理联动字段，`cleanSettings` 负责数值边界。轨迹周期以秒为单位。音频变速与旋转周期相互独立。
2. **试听**　`Engine.apply` 把参数交给 `worklet.ts`。实时播放与 `export-worker.ts` 都走 `dsp.ts` 的 `Mixer`。播放位置使用源音频的采样帧。会话号隔离歌曲，指令序号防止上一条播放或跳转回执覆盖新状态。`visualizer.ts` 的光点按音频时间校准，页面不可见时停止画面更新。
3. **提交**　拖动中存在临时参数，取消手势恢复起点。推荐试听的临时范围由 `audition.ts` 管理，未采用前保存原范围。后台任务记住 `Edits.version`，完成时只补齐用户未碰过的参数。切换曲目先检查是否有未写入的音轨。
4. **存储**　`imports.ts` 负责一批导入的关联关系。`library.ts` 维护 IndexedDB 的 `tracks`、`originals` 和 `mixes`。歌词只跟随明确的目标。原始文件入库与条目创建同事务。处理后的轨道及其标志也同事务。新数据应能读取 1.0 与 1.1 的库，不更改原文件。
5. **渲染**　`tasks.ts` 固定任务参数，`jobs.ts` 调度 Worker。`exportWindow` 拷贝选段和必要的滤波历史，保留全局坐标。循环边界和音效过渡分别处理。`monitor.ts` 只调节监听，`peaks.ts` 只保护混音成品。独立分轨按原始声道或分离结果输出。

单次导出通过一个 `MessageChannel` 交换 PCM。首个窗口加最多两秒预热，后续窗口复用同一份存储。交接时保持绝对帧号和滤波器状态。重复播放要回到 A 点，保留整段。24 位 WAV 只渲染有独立淡入的第一遍与稳定的第二遍，再引用第二遍的音频数据。16 位抖动、FLAC 和 MP3 编码有连续状态，必须逐遍处理。改变循环或淡入逻辑时运行 `tests/cycles.test.mjs` 和浏览器 99 遍下载检查。

## 排查慢操作

| 现象 | 先看哪里 | 必须保留的行为 |
| --- | --- | --- |
| 导入卡住 | 分开计时元数据、浏览器解码、`analysis-worker.ts` 与 Worklet 装载 | 分析接管输入所有权，之后用返回的 `main`。原始数据一直可取回 |
| 音乐库或歌词变慢 | `rows.ts` 的挂载数量和测高，`panels.ts` 的过滤与焦点 | 跳到末行时先挂载目标再清理旧行，收藏操作保留键盘焦点 |
| 拖动迟滞或位置跳回 | `timeline.ts`、`Studio.drawSoon`、`Engine` 的会话与序号 | 取消、失焦、快速二次操作均可恢复。拖动时只刷新必要值 |
| 显卡不可用 | `packed.ts`、`ai-worker.ts`、`jobs.ts` 的错误类别 | 仅设备兼容错误单次回退。取消、内存不足、损坏组件直接结束。保留完整的 models 目录 |
| 整曲和选段听感不同 | `Mixer.seek`、预热、`automation`、循环与峰值处理 | 同一绝对采样位置对齐。验证干声区间、单声道别名和短 B 轨 |

## 交付检查

在源码根目录按 README 准备环境。测试使用隔离的无头浏览器，需本机 FFmpeg。下列命令都可以单独重跑。

```powershell
npm run typecheck
npm test
npm run build
npm run build:pages
npm run qa:duo
node tests/bench-duo.mjs
npm run qa
npm run qa:edits
npm run qa:ui
npm run qa:audio
npm run qa:studio
npm run qa:four
python tests/quality.py
node tests/print.mjs
node tests/bench-stage.mjs
node tests/recovery.mjs --v11
node tests/portable.mjs
node tests/demo.mjs
python tests/verify.py
npm run qa:soak
npm run qa:soak:stage
node tests/soak.mjs 1800 --interact
python tools/release.py --test-copy
```

- `qa:edits` 包含故障注入。若有 `dist/Orbitone-1.0/Orbitone/index.html`，会在临时目录模拟原路径升级。缺少它时只检查本版重载。人为制造的设备错误只验证恢复流程。真实设备性能另测。
- `qa:studio` 会用浏览器下载 FLAC、解包独立干轨，模拟不同编辑顺序、模型失败、输出异常、触摸和放大字体。`qa:four` 需 WebGPU 与 CPU 两种后端。`node tests/recovery.mjs --v11` 有本机 1.1 备份时检查升级。`tests/portable.mjs` 会实际从回环服务器完成四轨制作，新增模型必须同步更新 `tools/serve.mjs` 的允许列表。
- 如有单独的本地朗读校准，可将 7.5 秒、双声道、48 kHz 的片段放在 `qa/voice.wav`，生成夹具后运行 `python tests/masking.py` 和 `node tests/foreground.mjs`。前者改变人声与器乐相对电平测单轨分离，后者测保护策略在混音中引入的侧声道变化。`node tests/engine.mjs duet-dry 37.5 --masking` 可对照双轨。源码包不含这段朗读。请勿将自备文件、测试输出或隐私数据放入分发包。
- `qa:audio` 的长曲修复需要可用 WebGPU。运行 `node tests/long.mjs --fixture` 可单独生成 212 秒素材。用 `ORBITONE_BROWSER` 指定另一浏览器，用 `ORBITONE_URL` 测完整解压页。
- `node tests/portable.mjs` 验证文件与回环地址两种入口。默认使用 Chromium。已有额外的 Playwright 浏览器时，可设置 `ENGINES=webkit,firefox,chromium`。无 Web Audio 的引擎只能验证说明和重试，单独标示。需要对照同一输入的 AI 后端时，对每个名称运行 `node tests/engine.mjs 名称 1`，名称分别为 `apollo`、`apollo-cpu`、`spleeter`、`spleeter-cpu`，再运行 `python tests/verify.py`。
- `npm run bench -- library 15` 采 105 次键入，`npm run bench -- drag 3` 测 3 轮触摸与 4 倍 CPU 减速。另有 `frames`、`lyrics`、`long 5` 和 `ai`。设置 `ORBITONE_CPU=1` 可测试 AI 的 CPU 路径。原始值在 `qa/perf-*.json`。性能测量串行执行，记录引擎版本、样本量、中位值、尾部耗时与最大值。
- `node tests/memory.mjs` 要求 Windows、PowerShell 7 和已生成的长曲素材。每 75 毫秒采样隔离浏览器的进程，输出各阶段的私有内存与工作集范围。可传入旧网页路径做对照。播放器稳定性有两轮，默认使用减少动态效果，`--interact` 每分钟在 390 像素宽度下进行触摸操作。
- 交互卡顿以真实事件和帧间隔对照。脚本帧回调、音频图和实体耳机分别验收。自动检查不能判断听感或代替真人可访问性测试。
- 只分发经 `tools/release.py` 校验的 ZIP。生成物、实验权重、缓存、测试媒体和个人音乐不进入源码包。模型分片校验失败时重新生成对应离线资源并复测断网打开，不跳过核对。
