# 许可与第三方声明

MossBuddy 的原创源码按 [GNU GPL 第 3 版](LICENSE)（GPL-3.0-only）发布。本说明不改变依赖、外部服务、商标、数据或用户素材的权利归属。

## 软件组件

| 组件 | 本项目的使用方式 | 许可与随附文件 |
| --- | --- | --- |
| [Electron](https://github.com/electron/electron) | Windows 桌面运行时 | MIT。解包后的运行目录保留 `LICENSE` |
| [Chromium](https://www.chromium.org/) 和 Electron 的内置组件 | 音视频、窗口与浏览器功能 | 分别按各自条款授权，见运行目录的 `LICENSES.chromium.html` 和 Electron 发行说明 |
| [ws](https://github.com/websockets/ws) | 主进程的 WebSocket 客户端 | MIT。保留 `resources/app/node_modules/ws/LICENSE` |
| [TypeScript](https://github.com/microsoft/TypeScript)、类型声明与安装工具 | 开发和构建 | TypeScript 使用 Apache-2.0，其他版本及许可证见 [npm 锁文件](app/package-lock.json) 和各包 LICENSE |
| Python、[NumPy](https://numpy.org/) 和 [OpenCV](https://opencv.org/) | 可选的离线视频分析脚本 | 自行安装。仓库和桌面包未包含这些运行库 |

构建脚本将本说明与 `MossBuddy-LICENSE.txt` 放入 Windows 运行目录，保留运行时的许可文件。自行发布构建产物时，请一同提供相应版本的完整对应源码和构建脚本，保留所需声明，核查所用二进制组件的分发义务。

## 服务和商标

- [MOSS-Live](https://platform.moss.cn/docs/getting-started/quickstart) 为外部服务。使用者自行开通服务，遵守其协议、计费与数据处理规则。开源许可不包含服务访问权或音色授权。
- MossBuddy 与 Riot Games、腾讯或 MOSS 平台没有隶属关系。Riot Games 未认可该项目，项目不代表 Riot Games 或参与其产品制作及管理的人员的观点。League of Legends 等名称和商标归各自权利人所有。参阅 [Riot 通用政策](https://developer.riotgames.com/policies/general) 和 [英雄联盟开发者政策](https://developer.riotgames.com/docs/lol)。
- 本仓库只发布独立开发的源码与测试，未取得游戏厂商产品批准。上线面向玩家的服务或发行客户端前，应按目标区域与功能确认注册、审批、知识产权及公平竞技要求。不得将本说明当作批准证明。

## 本地可选资源

公开版不附带数据快照、抓取工具、游戏美术、社区原文、第三方录音、对局录像或预生成音色。代码中的兼容字段名、测试断言和来源提示用于验证接口，不授予数据使用权。

- [腾讯 101](https://101.qq.com/)、[Veyra](https://lolveyra.cn/) 及 [Hextech ARAM Cheat Sheet](https://github.com/yuejianli-z/Hextech-ARAM-Cheat-Sheet) 的内容须另行取得适用授权。公开访问不等于允许复制、再分发或商业使用。
- [aramhex-data](https://github.com/czgreat/aramhex-data) 标明 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，有署名和非商业限制。其数据及衍生统计不随项目发布。其他社区资料也应逐项核对来源、版本与许可。
- 仅加载可信且有权使用的资料。启用联网复盘时，资料摘要可能作为上下文发给服务商，应事先取得相应权限。未明确授权时请不要加载、打包或上传。
