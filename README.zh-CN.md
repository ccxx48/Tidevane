<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="96" height="96" alt="Tidevane 图标" />

# Tidevane

**一个高速、本地优先的 Windows 桌面下载器。**

使用 Tauri 2、React 18、TypeScript 与 Rust 构建。

[English](README.md) · **简体中文**

![平台：Windows 10/11](https://img.shields.io/badge/%E5%B9%B3%E5%8F%B0-Windows%2010%20%7C%2011-3d5afe)
![基于 Tauri 2](https://img.shields.io/badge/%E5%9F%BA%E4%BA%8E-Tauri%202-24c8db)
![前端：React 18 + TypeScript](https://img.shields.io/badge/%E5%89%8D%E7%AB%AF-React%2018%20%2B%20TypeScript-149eca)
![后端：Rust](https://img.shields.io/badge/%E5%90%8E%E7%AB%AF-Rust-000000)

</div>

![Tidevane 下载中页面](docs/screenshots/01-downloads.png)

Tidevane 把下载这件事做到安静顺手：粘贴直链，多线程分段直接写入本机文件夹，不经过任何中转服务器。界面支持英语与简体中文。

## 功能

- **HTTP / HTTPS 直链下载** — 粘贴链接、按回车或全局 `Ctrl + V` 即可加入队列；自动清理从聊天或 Markdown 复制时混入的 `\&` 转义。
- **任务队列与并发控制** — 可设置同时下载 2–5 个任务，超出的任务自动排队；支持单个或全部暂停、继续、重试与移除。
- **多线程分段下载** — 每个任务默认最多 **32 个线程**（设置中可调 1–64）。当服务器支持 `Range` 且文件足够大时，自动拆分为短分段，由最多 64 个并发工作线程共享队列（`4 × max_threads` 个分段，每段最小 128 KiB）。先完成的连接会立刻领取下一段，避免个别慢连接拖住尾部；服务器不支持 `Range` 时自动回退为单线程。
- **满速启动，不做人为爬坡** — 调度器立即唤醒，首个开放式 `Range` 请求同时完成探测与第一段下载，其余分段在响应头到达时立刻并发建连；强制 HTTP/1.1，让每条分段拥有独立 TCP 连接与拥塞窗口，避免 HTTP/2 单连接多路复用把并发挤在一个窗口里。
- **断点续传** — 暂停后继续、失败重试都会从已下载字节续传。多线程任务把每段进度记录在同目录的 `.part.meta` 中，恢复时只补齐缺失区间；服务器忽略 `Range` 返回 `200` 时自动从头重下，不会损坏文件。
- **真实本地引擎** — Rust 后端基于 `reqwest` 流式写入同目录的 `.part` 临时文件，完成后原子重命名为正式文件。文件名会从 URL 路径、`Content-Disposition`、`?filename=` 或 GitHub Release 签名参数（`rscd=...; filename=...`）中解析，因此签名链接会保存为 `yunx-windows-x64.zip` 而不是一串 UUID。
- **失败自动重试** — 网络波动最多自动重试 2 次，仍失败则显示原因并提供手动重试。
- **下载限速** — 仅保留「不限速 / 自定义」两档，自定义范围 0.1–1024 MB/s。同一任务的所有分段共享同一个限速器，保存后立即作用于进行中的任务。
- **剪贴板监控** — 复制下载链接后，窗口右下角弹出提示卡片，可一键「立即下载」或「忽略」；可在设置中关闭。
- **下载完成通知** — 任务完成后在右下角弹出提示卡片，可直接在资源管理器中定位文件。
- **空白区右键菜单** — 在页面空白处右键打开浏览器风格菜单：粘贴并下载、新建下载（自动聚焦链接输入框）、刷新（`F5`）、打开下载文件夹、回到顶部、切换紧凑模式或进入设置；支持方向键、回车与 `Esc`。
- **已完成管理** — 按文件名或来源搜索、按文件类型筛选、打开所在文件夹、移除单条记录或清空列表（不会删除本地文件）。
- **保存位置** — 默认使用系统下载目录，也可改为任意绝对路径；文件夹不存在时自动创建，可选完成后自动定位文件。
- **外观与密度** — 8 个预设强调色、自定义 `#RRGGBB` 取色器、紧凑列表与减少动效开关；所有设置自动保存在本机。
- **英语 / 简体中文界面** — 默认英语；首次打开时在右上角弹出语言选择卡片，也可随时在「设置 → 常规 → 界面语言」切换。日期、文件类型、通知与错误提示立即同步为所选语言。
- **主页实时速度曲线** — 下载中页面右上角显示最近约 12 秒的合计下载速度折线，线条下方有自上而下渐隐的强调色渐变。
- **全自绘控件** — 开关、下拉框、数字步进器、取色器、弹窗、Toast 与无边框标题栏全部自绘，动效克制；仅对同位置可切换的导航组保留一条滑动强调色指示线。
- **DawnUI 微交互** — 开关拨动时先拉长再弹性收拢；点击「开始下载」后按钮收缩为进度环并以对勾确认；右下角通知从上方弹入，旧通知向后收拢让位。

## 界面截图

| 下载中 | 已完成 |
| --- | --- |
| ![下载中](docs/screenshots/01-downloads.png) | ![已完成](docs/screenshots/02-completed.png) |

| 首次启动 · 语言选择 | 设置 · 常规（中文） |
| --- | --- |
| ![首次启动](docs/screenshots/00-first-run-language.png) | ![常规设置](docs/screenshots/03-settings-general.png) |

| 设置 · 下载 | 设置 · 关于 |
| --- | --- |
| ![下载设置](docs/screenshots/06-settings-download.png) | ![关于](docs/screenshots/07-settings-about.png) |

| 剪贴板检测弹窗 | 下载完成通知 |
| --- | --- |
| ![剪贴板检测](docs/screenshots/11-clipboard-popup.png) | ![下载完成通知](docs/screenshots/12-completion-popup.png) |

| 空白区右键菜单 | 自定义限速 |
| --- | --- |
| ![右键菜单](docs/screenshots/15-context-menu.png) | ![自定义限速](docs/screenshots/10-custom-speed.png) |

> 截图使用内置的浏览器演示数据，并未真正发起下载。

## 下载安装

前往 [Releases](ccxx48/Tidevane/releases/latest) 获取最新版本：

| 文件 | 说明 |
| --- | --- |
| `Tidevane-Portable-1.0.0.exe` | 单文件便携版，直接运行 |

系统要求：Windows 10 / 11（x64）。当前构建尚未代码签名，首次运行 Windows SmartScreen 可能提示「更多信息 → 仍要运行」。

## 项目结构

```text
.
├── src/                          # React 18 + TypeScript 前端
│   ├── App.tsx                   # 状态、轮询、任务操作、弹窗与全局 Toast
│   ├── styles.css                # 设计变量与全部组件样式 / 动效
│   ├── types.ts                  # 任务、设置与强调色预设类型
│   ├── lib/
│   │   ├── bridge.ts             # Tauri invoke 桥接 + 浏览器演示桥接
│   │   ├── i18n.tsx              # 英语 / 简体中文词条、语言上下文与错误本地化
│   │   └── format.ts             # 文件大小 / 速度 / 时间 / 文件类型
│   ├── components/               # 侧边栏、标题栏、任务卡、图标与自绘控件
│   └── pages/                    # 下载中 / 已完成 / 设置
├── src-tauri/                    # Rust 后端（Tauri 2）
│   ├── src/lib.rs                # 下载引擎、队列调度、Tauri 命令与引擎测试
│   ├── src/main.rs               # 桌面入口
│   ├── tauri.conf.json           # 窗口与打包配置
│   ├── capabilities/default.json # 权限
│   └── icons/                    # 应用图标
├── scripts/
│   ├── screenshot.mjs            # 文档截图脚本
│   └── e2e.mjs                   # 浏览器交互回归检查
├── release/                      # 本地整理好的发布产物（已 .gitignore，请上传到 GitHub Releases）
├── docs/
│   ├── screenshots/              # README 与预览图
│   ├── github-publish.md         # GitHub 描述、Topics 与发布步骤文案
│   └── release-notes-v1.0.0.md   # v1.0.0 发行说明
└── package.json
```

## 下载引擎

Rust 侧维护全部任务状态，前端每 500 ms 拉取一次快照渲染，简单可靠，也不会用高频事件淹没 WebView。

| 命令 | 作用 |
| --- | --- |
| `list_tasks` | 返回全部任务快照 |
| `add_download(url, saveDir)` | 校验链接、解析文件名、处理重名（追加 ` (1)`）并入队 |
| `pause_download(id)` / `resume_download(id)` | 通过任务独立取消令牌暂停；恢复时重新入队并从 `.part` / `.part.meta` 续传 |
| `retry_download(id)` | 重置失败任务并重新入队 |
| `remove_download(id)` | 取消运行中的任务并清理 `.part` / `.part.meta`；已完成记录只移除记录，不动本地文件 |
| `set_engine_config(...)` | 同步并发数、每任务最大线程数（1–64）、限速、续传与自动重试开关 |
| `get_default_download_dir` / `ensure_directory` | 读取系统下载目录；校验并创建目标文件夹 |
| `open_in_folder` / `open_config_dir` | 在资源管理器中定位文件 / 打开应用数据目录 |
| `read_clipboard_text` | 通过 Tauri 剪贴板插件读取系统剪贴板 |
| `window_minimize` / `window_toggle_maximize` / `window_close` | 自定义标题栏窗口控制 |

实现细节：

- **调度** — 后台调度循环通过 `tokio::sync::Notify` 即时唤醒（120 ms 兜底轮询），按先进先出启动不超过 `max_concurrent` 的任务。每次进入 `downloading` 都创建新的取消令牌，避免暂停后立刻继续时新旧工作线程互相干扰。
- **多线程分段** — 新任务只发一次开放式 `Range: bytes=<已下载>-` 请求，响应体直接作为第一段继续读取；若返回 `206` 且 `Content-Range` 给出总大小（不少于 128 KiB），在拿到响应头的同一时刻并发启动其余分段。分段划分为 `4 × max_threads` 个短区间，由最多 `max_threads` 个并发工作线程从队列领取，各段通过定位写入汇入同一个 `.part` 文件（Windows 使用 `seek_write` 并预分配文件长度）。服务器返回 `200` 忽略 `Range` 时回退单线程并干净重下。
- **续传** — 单线程使用 `Range: bytes=<已下载>-`；多线程恢复时读取 `.part.meta`，只请求每段未完成区间，连探测请求都省去。请求携带 `Accept-Encoding: identity`，避免压缩传输导致长度不一致；续传请求若返回 `200` 则截断重下。
- **限速** — `RateGate` 让同一任务全部分段共享限速令牌；等待过程可被取消，不拖延暂停。限速值通过 `AtomicU64` 读取，关闭限速时数据路径无额外开销。
- **完整性** — 已知总长度但连接提前结束时判定失败并进入重试，不会把残缺文件重命名为正式文件。全部分段完成后先清理 `.part.meta`，再把 `.part` 原子重命名为正式文件。
- **进度与速度** — 约每 120 ms 汇总已下载字节并采样速度，显示值按 15% 历史 + 85% 瞬时加权（首帧使用瞬时值）；前端每 250 ms 轮询。
- **TLS 与链接处理** — TLS 使用系统证书库（`rustls-tls-native-roots`），兼容 Steam++ / Watt Toolkit 等本地加速代理；证书异常时会明确提示证书校验失败，而不是笼统的连接失败。
- **流式传输展示** — 服务器未提供 `Content-Length` 但已在传输数据时，进度区显示实时速度与「总大小未知」，不再停留在「正在获取文件信息…」。

## 范围说明

- Tidevane 聚焦 **HTTP / HTTPS 直链下载**，不做网盘页面解析、浏览器流量嗅探或 BT / 磁力链。
- 剪贴板检测仅在应用运行期间轮询系统剪贴板；若系统限制后台读取，可能延迟到应用重新获得焦点后才弹出提示。
- 任务列表保存在内存中，关闭应用后不保留历史任务；已下载文件、外观与引擎设置会保留。
- 设置（包括界面语言）通过 WebView `localStorage` 保存在本机；应用数据目录由 Tauri 的 `app_config_dir` 提供。
- 检查更新读取设置页源码中的 JSON 清单地址（`UPDATE_MANIFEST_URL`）；当前发布版尚未配置更新源，点击「检查更新」会如实提示尚未配置，而不是假装检查成功。

