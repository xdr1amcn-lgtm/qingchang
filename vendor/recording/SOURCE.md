# 对局录屏组件来源

## 窗口捕获与 MP4 编码

- 项目：<https://github.com/mmozeiko/wcap>
- 固定提交：`aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa`
- 许可：public domain / Unlicense
- 上游许可：<https://github.com/mmozeiko/wcap/blob/aa25ccb806d7a6e1c0bfdcca863aabcd8e9badfa/LICENSE>
- 上游二进制 SHA-256：`4BD124FEBF537F0F569BD5CB7486DDBB9E664B509F39E421E6949767829B6BE6`
- 随轻场交付：`wcap-capture.exe`
- 交付二进制 SHA-256：`956157B6E9F39A55697AA095E53F199E38278FA95750CD6AC9C1D185928616DF`

轻场固定使用上述上游版本，只把内部隐藏窗口类名从 `wcap_window_class` 改为
`qingchang_cap_win`，避免与其他 wcap 实例冲突。改动后的源码在
`vendor/recording/wcap-src/wcap.c`；`build-wcap-patched.cjs` 会在校验上游二进制
SHA-256 后生成交付文件。窗口画面由 Windows Graphics Capture 直接编码成 H.264
MP4，不再使用 GDI 桌面捕获或空标题回退。

## 实际运行时

- 保存与混音：FFmpeg `5.1.6-21-gc0067757ab`
- FFmpeg SHA-256：`77B8D8F14C55F1624C333F4BEF75C0E7ED9D509514872AB30ECFD355F2262804`
- 声音：`recording-audio.exe`，本地 .NET Framework WASAPI helper，分别采集默认
  播放设备的 loopback 和默认麦克风
- 声音 helper SHA-256：`4EB6229C8607069AE59CED205FA57311381E9F3274190D8ABD47664B3968AF90`
- 启动前画面预检：`capture/recording-capture.exe` 只抓单帧检查发黑，不参与录像
- 预检 helper SHA-256：`4435A00CFF8FC87BF515FCDDFAA5DFEB1BC41C166D920C9C58E5A228ED0E916A`
- FFmpeg 许可正文：`ffmpeg/LICENSE_ffmpeg.md`（LGPL v2.1+）
- OpenH264 许可正文：`ffmpeg/LICENSE_libopenh264`（BSD 与 Cisco AVC/H.264 patent notice）

轻场先用 WASAPI 采集声音，再让 wcap 录制静音视频；停止后由 FFmpeg 把视频流
直接复制并合并系统声音和麦克风。当前不能只隔离游戏进程的声音；开启“系统声音”
会采集默认播放设备的全部系统声音。麦克风默认关闭。
