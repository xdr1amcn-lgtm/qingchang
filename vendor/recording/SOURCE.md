# 对局录屏组件来源

## 窗口捕获与 MP4 编码

- 项目：<https://github.com/mmozeiko/wcap>
- 固定提交：`aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa`
- 许可：public domain / Unlicense
- 上游许可：<https://github.com/mmozeiko/wcap/blob/aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa/LICENSE>
- 上游二进制 SHA-256：`4BD124FEBF537F0F569BD5CB7486DDBB9E664B509F39E421E6949767829B6BE6`
- 随轻场交付：`wcap-capture.exe`
- 交付二进制 SHA-256：`BEA30B2411D8E53059B526034E7446B15D3D899481310018FB2E8296ABC07017`
- 本轮编译：MSVC `19.52.37029 for x64`，VCTools `14.52.37025`，
  Windows SDK `10.0.26100.0`

轻场基于上述上游版本维护固定节拍与低延迟编码改动，并保留内部隐藏窗口类名
`qingchang_cap_win`，避免与其他 wcap 实例冲突。改动后的源码在
`vendor/recording/wcap-src/`；`build-wcap-patched.cjs` 调用其中的
`build.cmd x64` 重新编译并生成交付文件，不再用只替换字符串的上游二进制。
窗口画面由 Windows Graphics Capture 直接编码成 H.264 MP4，不再使用 GDI
桌面捕获或空标题回退。运行异常和编码器失败只写入 stderr，不播放系统提示音，
也不弹阻塞式消息框。

## 实际运行时

- 保存与混音：FFmpeg `5.1.6-21-gc0067757ab`
- FFmpeg SHA-256：`77B8D8F14C55F1624C333F4BEF75C0E7ED9D509514872AB30ECFD355F2262804`
- 声音：`recording-audio.exe`，本地 .NET Framework WASAPI helper，分别采集默认
  播放设备的 loopback 和默认麦克风，并把 PCM 送入随包 FFmpeg 编成 48 kHz
  双声道 192 kbps ADTS AAC
- 声音 helper SHA-256：`0ED05B1EDF46BBE9C044A3025000D38177CC2845C4A5D5B01261CEEE6FFF0C1B`
- 声音 helper 本轮以 .NET Framework `csc.exe` 的 x64 优化构建重新编译；默认输入设备不可用时直接选择可用采集端点，并输出首包采集时间供音画对齐。
- 启动前画面预检：`capture/recording-capture.exe` 只抓单帧检查发黑，不参与录像
- 预检 helper SHA-256：`4435A00CFF8FC87BF515FCDDFAA5DFEB1BC41C166D920C9C58E5A228ED0E916A`
- FFmpeg 许可正文：`ffmpeg/LICENSE_ffmpeg.md`（LGPL v2.1+）
- OpenH264 许可正文：`ffmpeg/LICENSE_libopenh264`（BSD 与 Cisco AVC/H.264 patent notice）

轻场先用 WASAPI 采集声音，同时把两路 PCM 送入随包 FFmpeg 编成 ADTS AAC，
再让 wcap 录制静音视频；停止后由 FFmpeg 把视频流直接复制并合并声音。当前不能
只隔离游戏进程的声音；开启“系统声音”会采集默认播放设备的全部系统声音。麦克风
默认关闭。
