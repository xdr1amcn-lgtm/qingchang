# 第三方资源来源与许可记录

本文件记录仓库中第三方资源的来源核对进展。轻场自身源码使用 GPL-3.0-only；第三方资源适用各自的许可。以下核对截至 2026-11-15，未完成的事项不能视为已获许可。

## 已核对来源

| 资源 | 核对结果 | 许可和说明 |
| --- | --- | --- |
| NVIDIA Profile Inspector 3.0.2.1 | 仓库中的 exe、exe.config 和 Reference.xml 与[官方发行包](https://github.com/Orbmu2k/nvidiaProfileInspector/releases/tag/v3.0.2.1)内对应文件的 SHA-256 均一致 | [MIT 许可证](vendor/nvidia-profile-inspector/LICENSE.txt)随文件保存。原副本取自本机其他软件安装目录，现已与上游官方文件核对。 |
| PresentMon 2.6.0 | 与[官方发行文件](https://github.com/GameTechDev/PresentMon/releases/download/v2.6.0/PresentMon-2.6.0-x64.exe) SHA-256 一致，`b2a706bc6ad475749e3b7e3409263aa1e6906d45bdcf993f6dbc0f660188f1af` | [MIT 许可证](vendor/presentmon/LICENSE.txt)随文件保存。 |
| Silero VAD | 与 [sherpa-onnx 发布文件](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx) SHA-256 一致，`9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6` | [Silero MIT 许可证](assets/live-vad-model.LICENSE.txt)随文件保存；仍需确认该转换版本的附加声明。 |
| CAM++ ONNX 模型 | 与 [sherpa-onnx 发布文件](https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx) SHA-256 一致，`f682b514c05d947ee3fa91cd6ec6c5c7543479a128373fa29b1faedccd21fd11` | [原模型页面](https://www.modelscope.cn/models/damo/speech_campplus_sv_zh-cn_16k-common/s)标注 Apache-2.0；ONNX 转换版本是否有附加声明仍待核对。 |
| LibreHardwareMonitor 及随附 DLL | 仓库中的 23 个 DLL 与 [0.9.6 官方发行包](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases/tag/v0.9.6)内同名文件 SHA-256 均一致；其中 22 个依赖还与各自版本的 NuGet 包逐文件核对一致 | [MPL-2.0 许可证](vendor/hardware-monitor/LICENSE-LibreHardwareMonitor.txt)已附，各依赖见下表。 |
| PawnIO 2.2.0 安装器 | 与[官方发行文件](https://github.com/namazso/PawnIO.Setup/releases/tag/2.2.0) SHA-256 一致 | [GPL-2.0 文本](vendor/hardware-monitor/LICENSE-PawnIO.txt)已附；还需核对驱动的源码提供方式和可能适用的例外条款。 |
| RapidOcrOnnx 1.2.2 | Windows CPU x64 程序和 PP-OCRv3 模型取自 [1.2.2 官方发行文件](https://github.com/RapidAI/RapidOcrOnnx/releases/tag/v1.2.2)，程序及模型哈希见 [OCR 来源说明](vendor/ocr/SOURCE.md) | Apache-2.0；许可证与 OpenCV、ONNX Runtime、PaddleOCR 的随附声明均保存在 `vendor/ocr/licenses/`。RapidOCR 程序本身没有发布者数字签名。 |

HidSharp 上游[源码](https://github.com/IntergatedCircuits/HidSharp/blob/main-2.6/HidSharp/HidStream.cs)标注 Apache-2.0；其[许可证文本](vendor/hardware-monitor/LICENSE-Apache-2.0.txt)已补入。PawnIO [2.2.0 上游说明](vendor/hardware-monitor/PawnIO-UPSTREAM-README.md)包含额外例外条款；旧的 `PawnIO-README.md` 只是安装器仓库简介，并不包含该条款。是否适用于本打包方式仍需核对。

### 硬件监测库依赖

以下版本与 NuGet 包中相同名称的 DLL 逐字节一致；许可证信息取自各版本 NuGet 包的元数据。各依赖仍适用各自许可。

| 组件 | 版本 | 许可 |
| --- | --- | --- |
| BlackSharp.Core / DiskInfoToolkit / RAMSPDToolkit-NDD | 1.0.7 / 1.1.2 / 1.4.2 | MPL-2.0，源码分别见 [BlackSharp](https://github.com/Blacktempel/BlackSharp/tree/c70b735c6cec123ee8a046ac4a0bc6c606f52cf0)、[DiskInfoToolkit](https://github.com/Blacktempel/DiskInfoToolkit/tree/25319eae5781e75bcf141e844ceab2afe94d40ea)、[RAMSPDToolkit](https://github.com/Blacktempel/RAMSPDToolkit/tree/3b47b960e0830fef344624ad5e389675d5f0a1ce) |
| HidSharp | 2.6.4 | Apache-2.0 |
| Microsoft.Bcl.AsyncInterfaces / Microsoft.Bcl.HashCode | 10.0.3 / 6.0.0 | [MIT](vendor/hardware-monitor/LICENSE-dotnet-MIT.txt) |
| System.Buffers / System.Numerics.Vectors | 4.6.1 / 4.6.1 | MIT |
| System.Memory / System.Runtime.CompilerServices.Unsafe / System.Threading.Tasks.Extensions | 4.6.3 / 6.1.2 / 4.6.3 | MIT |
| System.Security.AccessControl / System.Security.Principal.Windows | 6.0.0 / 5.0.0 | MIT |
| System.CodeDom、System.Collections.Immutable、System.Formats.Nrbf、System.IO.Pipelines、System.Reflection.Metadata、System.Resources.Extensions、System.Text.Encodings.Web、System.Text.Json、System.Threading.AccessControl | 均为 10.0.3 | MIT |

### 字体和语音运行库

标题制作只打包内置的得意黑 `media/SmileySans.woff2`。其余 9 款字体在用户首次选择时从固定版本的公共开源源下载，不占用轻场自己的服务器。

已有 6 款按需字体使用固定版本的公共聚合仓和三组 jsDelivr 镜像：

- 上游聚合仓：<https://github.com/joeseesun/qiaomu-cover-fonts/tree/1.0.0>
- 主源：`https://cdn.jsdelivr.net/gh/joeseesun/qiaomu-cover-fonts@1.0.0/fonts/`
- 备用源：`https://fastly.jsdelivr.net/gh/joeseesun/qiaomu-cover-fonts@1.0.0/fonts/`
- 备用源：`https://gcore.jsdelivr.net/gh/joeseesun/qiaomu-cover-fonts@1.0.0/fonts/`
- 许可证：`https://raw.githubusercontent.com/joeseesun/qiaomu-cover-fonts/1.0.0/licenses/`

下表的主备源均已实际连通，下载字节数、字体魔数和 SHA-256 全部核对一致。客户端还会在落盘前再次校验，失败时删除临时文件并自动切换下一公共镜像。

| 字体 | 打包方式 | 字节数 | SHA-256 | 许可 |
| --- | --- | ---: | --- | --- |
| 得意黑 Smiley Sans | 内置 `media/SmileySans.woff2` | 1,361,268 | `4895E7A5B72753B7D4BF090581FBC4375E0EC53484944F369A584588F1EEAF08` | SIL OFL 1.1，[本地许可](media/SmileySans-LICENSE.txt) |
| 抖音美好体 Douyin Sans | 按需 `douyin.ttf` | 1,919,404 | `FBECFACDFAC33982774E301073A8D357A09C698CD3134BB6DDEC0F5BFC268FA1` | SIL OFL 1.1 |
| 思源黑体 Bold Noto Sans SC | 按需 `notosans-bold.woff2` | 1,294,524 | `0E7E551D15E71A354679130765B7D45D4225A1EB46A995F08AD1C101D9FF3AD3` | SIL OFL 1.1 |
| 未来荧黑 Bold Glow Sans | 按需 `glow.woff2` | 1,826,500 | `C12D4668A33019C757A9EC2C6D7FC43629189A8D5E8636D9BB38C3936020684C` | SIL OFL 1.1 |
| 江城圆体 Jiangcheng Round | 按需 `jiangcheng.woff2` | 1,565,164 | `0BE9728FE58F3C69AD93A2A952AB0E78089873F06EBE80110B67664FFA22CBDC` | SIL OFL 1.1 |
| 站酷庆科黄油体 ZCOOL QingKe HuangYou | 按需 `huangyou.woff2` | 1,742,972 | `A15D7E72CD7AD20B67ECF6ADF46D08BAB5764EA700EC8FAE7CC29055E9CB9FBC` | SIL OFL 1.1 |
| 思源宋体 Bold Noto Serif SC | 按需 `notoserif-bold.woff2` | 1,715,756 | `D08E531B6E2476D6A68307F6B0C0144DA650491889CF814679C34D2F9FD168C5` | SIL OFL 1.1 |

3 款硬朗标题字使用固定提交、文件与许可均来自其官方开源仓库。每款分别使用 jsDelivr、Fastly jsDelivr 和 GitHub raw 三个公共源自动回退：

| 字体 | 固定版本与文件 | 字节数 | SHA-256 | 许可 |
| --- | --- | ---: | --- | --- |
| 德拉黑体 Dela Gothic One | `syakuzen/DelaGothic@da8b03e57a8977132b3d0358c48c8463374c74ab` / `fonts/ttf/DelaGothicOne-Regular.ttf` | 5,469,244 | `F73C81ED56CA9D07B796228F7F0F7E8F0117B64DCB54DA7246F1001ACE5C6D19` | SIL OFL 1.1 |
| 狮尾三角黑 Bold Swei Triangle Sans | `max32002/swei-3t-sans@420d2154507ae0562cbbb0464642f8891fdc9337` / `WebFont/CJK%20SC/Swei3TSansCJKsc-Bold.woff2` | 5,440,400 | `7569ACA4629130BD69B3DEC57955FA76DBB5620CB5E4E76F6C50A580064590C7` | SIL OFL 1.1 |
| 馒头黑体 Mantou Sans | `mant0u0/MantouSans@826e7a941f3b722033bad786db364287dee55780` / `Font/MantouSans-Regular.ttf` | 2,747,592 | `9FFE52B861B1B5F175C4AADF25DFCB95AFF949E956F658B3072B1E2C6FF714BC` | SIL OFL 1.1 |

寒蝉圆黑体没有找到稳定、可逐字节核验的公共单文件静态源，因此继续使用同为 SIL OFL 1.1、粗圆醒目的江城圆体。马善政毛笔楷书、霞鹜文楷和站酷快乐体已移出当前目录，旧索引与旧字体名会无感回落到内置得意黑。字体下载到轻场自己的 `<userData>/fonts/`，下载成功后同时保存 `OFL-1.1.txt` 和 `LICENSES/<font-id>-OFL-1.1.txt`。

旧 Windows 系统字体微软雅黑、黑体、楷体，以及龙藏、志莽行书、刘建毛草已从标题制作目录移除。旧配置会安全回落到思源黑体或内置得意黑；未下载目标字体时先用得意黑显示。仓库中仍保留的旧 TTF 只用于历史源码核对，不再进入安装包。

运行依赖 `sherpa-onnx-node` 与 `sherpa-onnx-win-x64` 均为 1.13.8，包元数据标注 Apache-2.0，随附 [sherpa-onnx 许可证](licenses/sherpa-onnx-APACHE-2.0.txt)。Windows 原生包中包含 ONNX Runtime DLL，随附其 [MIT 许可证](licenses/onnxruntime-MIT.txt)。以上是已识别的主要项目，不能代替对原生二进制所有嵌入依赖及其声明的完整核对。

## 0.15.2 新增组件

### wcap

- 项目：<https://github.com/mmozeiko/wcap>
- 固定提交：`aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa`
- 许可：public domain / Unlicense
- 轻场交付文件：`vendor/recording/wcap-capture.exe`

轻场只修改内部隐藏窗口类名，避免与其他 wcap 实例冲突。上游源码和许可在
`vendor/recording/wcap-src/`；固定版本、二进制校验值和改造说明见
`vendor/recording/SOURCE.md`。

### FFmpeg 5.1.6-21 and libopenh264

- 运行时：`vendor/recording/ffmpeg/ffmpeg.exe`
- FFmpeg 版本：`5.1.6-21-gc0067757ab`
- FFmpeg SHA-256：`77B8D8F14C55F1624C333F4BEF75C0E7ED9D509514872AB30ECFD355F2262804`
- FFmpeg 许可：GNU Lesser General Public License v2.1 or later
- FFmpeg 许可正文：`vendor/recording/ffmpeg/LICENSE_ffmpeg.md`
- OpenH264 许可：BSD，并包含 Cisco AVC/H.264 patent portfolio notice
- OpenH264 许可正文：`vendor/recording/ffmpeg/LICENSE_libopenh264`

轻场只在停止录制后调用 FFmpeg，把 wcap 生成的视频流直接复制并合并系统声音和
麦克风。用户不需要另外安装 OBS。

### 轻场 WASAPI helper

`vendor/recording/audio/recording-audio.cs` 是轻场本项目编写的本地音频采集
helper，使用 Windows WASAPI 采集系统播放声音与麦克风，并把 48 kHz 双声道
PCM 送入随包 FFmpeg，分别编码为 ADTS AAC。构建产物为
`recording-audio.exe`，SHA-256：

`0ED05B1EDF46BBE9C044A3025000D38177CC2845C4A5D5B01261CEEE6FFF0C1B`

helper 只监听轻场通过标准输入发送的 `start` / `stop`，同时监听 Windows
默认音频设备变化，不连接网络。

### @audio/denoise-detect 0.7.1

轻场使用 `@audio/denoise-detect` 的 `classify()` 在本机分析试音。固定版本为
`0.7.1`，tarball integrity：

`sha512-iiy2B6FawI13NPWWeqScVHT7VOLpxv0w4TY9P4aBpPzm+GzETH8w2zcBHey48J7OUsxqV1j9+JMvvn9FAcj3Ow==`

- 上游仓库：<https://github.com/audiojs/denoise>
- 包目录：<https://github.com/audiojs/denoise/tree/main/packages/denoise-detect>
- 许可：MIT

npm 发布包未附独立 `LICENSE` 文件；包元数据、README 与上游项目均声明 MIT。
README 的版权行是 `MIT © audiojs`。npm 元数据记录的 `gitHead` 目前无法在上游
仓库取得对应提交，因此这里说明的是实际安装的 npm `0.7.1` 发布包，而不是当前
上游 `main` 分支。

轻场直接使用的分析包及其现时锁定依赖均声明 MIT。

| Package | Version |
| --- | ---: |
| `@audio/denoise-detect` | 0.7.1 |
| `@audio/denoise-dehum` | 0.7.1 |
| `@audio/denoise-omlsa` | 0.6.0 |
| `@audio/denoise-dewind` | 0.4.0 |
| `@audio/denoise-wiener` | 0.4.0 |
| `@audio/denoise-declick` | 0.4.0 |
| `@audio/denoise-dereverb` | 0.6.0 |
| `@audio/biquad` | 1.3.0 |
| `@audio/dynamics-compressor` | 0.2.1 |
| `@audio/dynamics-deesser` | 0.4.1 |
| `@audio/dynamics-envelope` | 0.1.4 |
| `@audio/lpc` | 1.2.0 |
| `@audio/noise-estimate` | 2.3.0 |
| `@audio/stft` | 2.1.0 |

#### MIT License

Copyright (c) audiojs

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## 0.17.5 按需补帧组件

### RIFE ncnn Vulkan

- 项目：<https://github.com/TNTwise/rife-ncnn-vulkan>
- 固定发行版：`20250112`
- 模型：`rife-v4.26`
- 许可：MIT；下载安装时同时保存发行包内的许可文本
- 交付方式：不随安装包分发，用户首次选择补帧能力时按需下载
- 核心文件 SHA-256：
  - `rife-ncnn-vulkan.exe`：`DDEE627A5342E6AC4456625921B8D5FF52C2B459102C1C220106623AE358725A`
  - `rife-v4.26/flownet.bin`：`94D58E30B75D7C7609CFA6F3BDAD524DEDDD14F5F75E85C36D2F827EF5C64731`
  - `rife-v4.26/flownet.param`：`A08A2BBE1CFF44BAAD19A3BA9CEF2A7B5DB47B02300386DE2422E5FC9F8459F2`

## 仍待处理

- `assets/直播伴侣背景-确定版.png` 的办公室背景来源于三角洲官方游戏场景；`media/safe-scene.png` 包含同一背景。开发者于 2026-11-15 表示已就背景图的使用问题询问并确认没有问题。具体授权条款、范围及书面文件未提供，游戏素材不因项目源代码的 GPL 许可证而改变权利归属。
- 开发者确认主播和哈基蜂人物是自己生成的；该确认不适用于上述官方游戏背景。还需核对其他图标、素材的权利归属及使用的生成服务条款。
- 字体许可证与文件内嵌的版本、版权信息已核对；还未完成上游字体原始文件哈希比对。
- 开发者于 2026-11-15 表示已询问并确认语音模型转换版本及语音原生组件内部依赖的使用没有问题；具体答复和许可文件未提供。相关组件仍适用各自许可证，Windows 安装包的完整第三方声明仍可继续完善。

本清单不是完整法律审查，不能单独作为所有文件已获公开再分发许可的证明。
