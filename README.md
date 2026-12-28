# MossBuddy

**和 MOSS-Live 一起看屏、语音聊天、回看一段录像。** 面向 Windows x64 的独立桌面客户端，使用 Electron 和 TypeScript 构建。

![MossBuddy 未连接时的桌面界面，尚未共享屏幕或启用麦克风](docs/welcome.png)

## 可以做什么

- 选择一个窗口或整个屏幕，先在本机预览。通话中可以换源、停止共享、静音或挂断。
- 和 MOSS-Live 语音交流，查看双方字幕。续聊记忆保留在当前进程内，可随时清空。
- 分别选择是否录制和保存文字。录制目标最高为 1080p 30 帧，WebM 包含所选画面、麦克风和助手声音，不含系统或游戏音效。实际帧率取决于画面源、编码能力和系统负载。
- 本地检索原创术语，结合自己有权使用的资料做赛后分析。没有资料包时也能启动、预览、通话和录制。

## 从源码启动

准备 Windows x64、Node.js 24 或更高版本与 npm。首次安装需要下载依赖和 Electron 运行时。在项目根目录打开 PowerShell。

```powershell
Set-Location app
npm.cmd ci
npm.cmd run dev
```

首次使用可以点 **先不连接，只预览画面**。需要语音时，在「设置 → 连接」里填写自己的 [MOSS API Key](https://platform.moss.cn/app/api-keys/)，选好画面、录制选项与时长，点击 **开始通话**。真实调用可能产生费用，参阅 [MOSS 快速开始](https://platform.moss.cn/docs/getting-started/quickstart) 和 [计费说明](https://platform.moss.cn/pricing)。

开发模式通过设置输入的密钥只在本次运行中生效。Windows 单文件版可保存到本机凭据管理器。启动时如已有 `MOSS_API_KEY` 环境变量，将优先使用它。请勿把密钥写进项目或启动命令。

## 构建 Windows 单文件版

在 `app` 目录运行以下命令。构建还需要 Windows PowerShell 和 .NET Framework 4.x 的 64 位 C# 编译器。

```powershell
npm.cmd run pack:win
$check = Start-Process -FilePath .\out\MossBuddy.exe -ArgumentList '--verify-exe' -Wait -PassThru
$check.ExitCode
```

退出码为 0 表示离线自检通过。双击 `app/out/MossBuddy.exe` 即可启动。首次运行会将运行时解压到本机缓存，后续启动校验并复用缓存。源码构建不会附带签名。

## 隐私与本机文件

| 场景 | 数据去向 |
| --- | --- |
| 仅预览 | 预览留在本机。选择完整屏幕可能把通知、其他程序和本窗口一起拍进去 |
| 连接服务 | 验证密钥和获取音色会访问 MOSS，试听可能读取平台提供的音频链接 |
| 开始通话 | 麦克风音频、正在共享的画面、提示词、启用的续聊上下文及复盘查询结果可能发往 MOSS。关闭本地录制不会停止通话传输 |
| 录制与保存文字 | 默认均关闭，打开后写入系统「视频」下的 `MossBuddy` 或自选目录。通话诊断日志也会单独保存在通话目录 |
| 单文件版设置与运行日志 | `%APPDATA%\MossBuddy\community-v1`，运行日志保留最近 20 次。清空续聊不删除已经保存的文件 |

优先共享单一窗口，录制前取得相关人员同意。请勿分享原始录像、聊天、日志或完整工作目录。发现密钥误传时参阅 [安全说明](SECURITY.md)。

## 可选的录像复盘

默认通话不启用选牌与出装查询。复盘功能只适用于已结束的录像或自行制作的练习材料，每次启动都需要重新开启。模型可能误读画面或产生错误解释。请勿将其用于对局中的实时决策。

公开仓库不分发游戏、社区或商业数据。兼容层目前只接受特定历史版本的本地快照，并非自动下载器。

- 源码运行时，放在 `app/local-data/` 或由 `MOSSBUDDY_DATA_DIR` 指定。单文件版读取 EXE 旁的 `local-data/`。
- 核心资料文件为 `hero101.json`、`kiwi.json`、`qq101.json`、`builds101.json` 和 `match.json`。具体版本与结构见 [加载检查](app/src/data/local.mts)。缺失或校验失败时按无资料模式启动。
- 可选社区查询使用同一目录的 `reference.sqlite3`。可选 Veyra 文件位于源码仓库根目录或 EXE 旁的 `Veyra.local.json`。开发时也可通过 `MOSSBUDDY_VEYRA` 指定文件。
- 资料及其中的统计信息可能受商业使用、再分发或联网传输限制，接入前请核对 [第三方声明](THIRD_PARTY_NOTICES.md)。

## 开发和验证

以下命令都在 `app` 目录执行。

| 命令 | 用途 |
| --- | --- |
| `npm.cmd run typecheck` | 仅做类型检查 |
| `npm.cmd test` | 离线测试。缺少外部资料时会明确跳过相应测试 |
| `npm.cmd run smoke` | 使用模拟服务和合成画面演练桌面端，不消耗真实通话额度 |
| `npm.cmd run test:pack` | 要求完整、有权使用的本地资料，缺少时直接失败 |
| `npm.cmd run check:public` | 在 Git 克隆中检查暂存区的文件类型、密钥特征、个人路径和锁文件来源。提交前先暂存改动 |

主进程位于 [app/src/main](app/src/main)，桌面界面入口是 [desk.ts](app/src/renderer/desk.ts)，进程间接口见 [preload](app/src/preload)。修改后请运行检查，并使用合成数据复现问题。

## 开源许可

原创代码采用 [GNU GPL 第 3 版](LICENSE)（`GPL-3.0-only`）。可以商用、收费、修改和再分发。向他人分发修改版时，须按 GPL 第 3 版许可涵盖的作品，保留必要声明并标明修改。分发 EXE 时应按第 6 条提供完整对应源码。个人使用或公司内部修改通常无需向公众公开，仅通过网络提供服务通常也不会触发交付源码的义务。

该许可不授予外部数据、游戏资产、商标或云服务的使用权。MossBuddy 与 Riot Games、腾讯和 MOSS 平台无隶属关系，未经 Riot Games 认可，不代表其观点。详见 [许可与第三方声明](THIRD_PARTY_NOTICES.md)。
