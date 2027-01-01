<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="96" height="96" alt="Tidevane icon" />

# Tidevane

**A calm, local-first desktop downloader for Windows.**

Built with Tauri 2, React 18, TypeScript and Rust.

[English](README.md) · [简体中文](README.zh-CN.md)

![Platform: Windows 10/11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-3d5afe)
![Built with Tauri 2](https://img.shields.io/badge/built%20with-Tauri%202-24c8db)
![Frontend: React 18 + TypeScript](https://img.shields.io/badge/frontend-React%2018%20%2B%20TypeScript-149eca)
![Backend: Rust](https://img.shields.io/badge/backend-Rust-000000)

</div>

![Tidevane downloads page](docs/screenshots/17-downloads-english.png)

Tidevane keeps downloading out of your way: paste a direct link, and it writes straight to a local folder with multi-threaded segments, a quiet interface, and no relay servers in between. The interface ships in English and Simplified Chinese.

## Features

- **Direct HTTP / HTTPS downloads** — paste a link, press Enter, or use global `Ctrl + V`. Links copied from chat apps or Markdown (including stray `\&` escapes) are cleaned before they are queued.
- **Queue with concurrency control** — run 2–5 downloads at once; extra tasks wait their turn automatically. Pause, resume, retry, or remove tasks individually or all at once.
- **Multi-threaded segmented downloads** — up to **32 threads per task** by default (1–64 in Settings). When the server supports `Range` and the file is large enough, Tidevane splits it into short segments and feeds up to 64 concurrent workers from a shared queue (`4 × max_threads` segments, minimum 128 KiB per segment). A worker that finishes a segment immediately picks up the next one, so a few slow tail connections do not hold the whole download back. Servers without `Range` support fall back to a single stream.
- **Fast starts, no artificial ramp-up** — the scheduler wakes immediately, the first open-ended `Range` request both probes the file and starts downloading the first segment, and the remaining segments connect as soon as the response headers arrive. Requests are pinned to HTTP/1.1 so each segment gets its own TCP connection and congestion window instead of sharing one multiplexed HTTP/2 connection.
- **Resumable transfers** — pause and resume, or retry after a failure, from the bytes already downloaded. Segmented tasks keep their per-segment state in a `.part.meta` file next to the temporary `.part` file and only fetch the missing ranges. If a server ignores `Range`, the download restarts cleanly from zero.
- **Real local engine** — a Rust backend streams responses with `reqwest` into a `.part` file in the destination folder and atomically renames it when complete. File names are detected from the URL path, `Content-Disposition`, `?filename=`, or signed GitHub Release parameters (`rscd=...; filename=...`), so a signed link saves as `yunx-windows-x64.zip` rather than a UUID.
- **Automatic retries** — up to two automatic retries on network errors, then a clear error message with a manual retry action.
- **Speed limits** — choose Unlimited or a custom limit from 0.1 to 1024 MB/s. All segments of a task share one rate limiter, and changes apply to running tasks immediately.
- **Clipboard monitor** — when you copy a download link, a small card appears in the bottom-right corner with **Download now** and **Ignore**. Can be turned off in Settings.
- **Completion notifications** — a card slides in at the bottom-right when a download finishes, with a shortcut to open the file in Explorer.
- **Blank-area context menu** — right-click empty space for a browser-style menu: paste and download, new download (focuses the URL field), refresh (`F5`), open downloads folder, scroll to top, toggle compact mode, or open Settings. Keyboard navigable with arrow keys, Enter and `Esc`.
- **Completed history** — search by file name or source, filter by file type, reveal a file in its folder, remove one record, or clear the list without touching local files.
- **Choose where files go** — use the system Downloads folder or any absolute path. Missing folders are created automatically; optionally reveal the file when done.
- **Appearance** — eight accent presets plus a custom `#RRGGBB` color picker, compact density, and reduced motion. Every change is saved locally.
- **English / Simplified Chinese UI** — English by default. On first launch a language card appears in the top-right corner; you can switch anytime in **Settings → General → Interface language**. Dates, file kinds, notifications and error messages follow the selected language immediately.
- **Live speed chart** — a compact card in the top-right corner of the Downloads page plots the combined speed of all active tasks over the last ~12 seconds, with a soft vertical gradient under the line.
- **Custom-drawn controls** — switches, selects, steppers, color picker, dialogs, toasts and the frameless title bar are all custom-built, with restrained motion and a single sliding accent indicator for switchable navigation groups.
- **DawnUI micro-interactions** — the toggle stretches before it settles, the Start button collapses into a progress ring and finishes with a check, and stacked notices push older ones back.

## Screenshots

| Downloads | Completed |
| --- | --- |
| ![Downloads](docs/screenshots/17-downloads-english.png) | ![Completed](docs/screenshots/02-completed.png) |

| First launch · language picker | Settings · General (Chinese) |
| --- | --- |
| ![First launch](docs/screenshots/00-first-run-language.png) | ![Settings general](docs/screenshots/03-settings-general.png) |

| Settings · Download | Settings · About |
| --- | --- |
| ![Download settings](docs/screenshots/06-settings-download.png) | ![About](docs/screenshots/07-settings-about.png) |

| Clipboard prompt | Completion notice |
| --- | --- |
| ![Clipboard prompt](docs/screenshots/11-clipboard-popup.png) | ![Completion notice](docs/screenshots/12-completion-popup.png) |

| Blank-area context menu | Custom speed limit |
| --- | --- |
| ![Context menu](docs/screenshots/15-context-menu.png) | ![Custom speed limit](docs/screenshots/10-custom-speed.png) |

> Screenshots use the built-in browser demo data; no real downloads are running.

## Download

Grab the latest build from the [Releases](ccxx48/Tidevane/releases/latest) page:

| File | What it is |
| --- | --- |
| `Tidevane-Portable-1.0.0.exe` | Single-file portable build — just run it |

Requirements: Windows 10 or 11 (x64) with WebView2. The builds are not code-signed yet, so Windows SmartScreen may show a warning on first run — choose **More info → Run anyway**.

## Project Structure

```text
.
├── src/                          # React 18 + TypeScript frontend
│   ├── App.tsx                   # state, polling, task actions, dialogs and global toasts
│   ├── styles.css                # design tokens and component styles / motion
│   ├── types.ts                  # tasks, settings and accent presets
│   ├── lib/
│   │   ├── bridge.ts             # Tauri invoke bridge + browser demo bridge
│   │   ├── i18n.tsx              # English / Simplified Chinese copy, context and error localization
│   │   └── format.ts             # file size / speed / time / file kind formatting
│   ├── components/               # sidebar, title bar, task cards, icons, custom controls
│   └── pages/                    # Downloads / Completed / Settings
├── src-tauri/                    # Rust backend (Tauri 2)
│   ├── src/lib.rs                # download engine, queue scheduler, Tauri commands, engine tests
│   ├── src/main.rs               # desktop entry point
│   ├── tauri.conf.json           # window and bundle configuration
│   ├── capabilities/default.json # permissions
│   └── icons/                    # app icons
├── scripts/
│   ├── screenshot.mjs            # documentation screenshot script
│   └── e2e.mjs                   # browser interaction regression checks
├── release/                      # local hand-off builds (git-ignored; upload them to GitHub Releases)
├── docs/
│   ├── screenshots/              # README and preview images
│   ├── github-publish.md         # copy-paste GitHub description, topics and publishing steps
│   └── release-notes-v1.0.0.md   # release notes for the first public release
└── package.json
```

## How the Download Engine Works

The Rust side owns all task state. The frontend polls a snapshot every 500 ms and renders it — simple and reliable, without flooding the WebView with events.

| Command | Purpose |
| --- | --- |
| `list_tasks` | Return snapshots of all tasks |
| `add_download(url, saveDir)` | Validate the link, resolve the file name, handle duplicates (` (1)` suffix), queue the task |
| `pause_download(id)` / `resume_download(id)` | Cancel through a per-task token; resuming requeues and continues from `.part` / `.part.meta` |
| `retry_download(id)` | Reset a failed task and requeue it |
| `remove_download(id)` | Cancel a running task and clean up `.part` / `.part.meta`; completed records are removed without touching local files |
| `set_engine_config(...)` | Sync concurrency, per-task thread limit (1–64), speed limit, resume and auto-retry switches |
| `get_default_download_dir` / `ensure_directory` | Read the system Downloads folder; validate and create a target folder |
| `open_in_folder` / `open_config_dir` | Reveal a file in Explorer / open the app data folder |
| `read_clipboard_text` | Read the system clipboard through the Tauri clipboard plugin |
| `window_minimize` / `window_toggle_maximize` / `window_close` | Frameless title bar controls |

Implementation notes:

- **Scheduling** — the background scheduler is woken instantly via `tokio::sync::Notify` (with a 120 ms safety poll). Tasks start FIFO within `max_concurrent`. Each entry into `downloading` creates a fresh cancellation token so pausing and immediately resuming never mixes old and new workers.
- **Segmented transfers** — a new task sends one open-ended `Range: bytes=<already>-` request and treats its response body as the first segment. If the response is `206` with a `Content-Range` total of at least 128 KiB, the remaining segments start at the same moment the headers arrive. Work is split into `4 × max_threads` short ranges, consumed by at most `max_threads` concurrent workers from a queue; each segment writes into the shared `.part` file with positioned writes (and pre-allocated length on Windows). If `Range` is ignored (`200`), the task falls back to a single stream and restarts cleanly.
- **Resume** — single-stream downloads resume with `Range: bytes=<downloaded>-`. Segmented downloads read `.part.meta` and request only the missing part of each segment, skipping even the probe request. Requests send `Accept-Encoding: identity` so compressed transfer lengths cannot skew the offsets. A `200` response on a ranged request triggers a clean restart.
- **Rate limiting** — a shared `RateGate` throttles all segments of one task; waiting is cancellation-aware so pausing never drags. The limit is read through an `AtomicU64` and costs nothing on the data path when disabled.
- **Integrity** — if the known total length is not reached because a connection ended early, the task fails into retry rather than renaming a truncated file. When all segments finish, `.part.meta` is removed first, then `.part` is atomically renamed to the final file.
- **Progress and speed** — downloaded bytes are aggregated roughly every 120 ms; displayed speed blends 15% history with 85% instantaneous value (the first sample is instantaneous). The UI polls every 250 ms.
- **TLS and URL handling** — TLS uses the platform certificate store (`rustls-tls-native-roots`), so local acceleration tools such as Steam++ / Watt Toolkit work. Invalid certificates produce a clear certificate error rather than a generic connection failure.
- **Streaming display** — when a server omits `Content-Length` but is already sending data, the task card shows live speed and "total size unknown" instead of staying on "fetching file info".

## Scope and Notes

- Tidevane focuses on **direct HTTP / HTTPS links**. It does not parse cloud-drive pages, sniff browser traffic, or handle BitTorrent / magnet links.
- The clipboard monitor polls the system clipboard while the app is running. If the system restricts background clipboard access, a prompt may appear only after Tidevane regains focus.
- The task list lives in memory and is not kept across restarts; downloaded files, appearance and engine settings are preserved.
- Settings (including interface language) are stored locally through WebView `localStorage`; the app data folder is provided by Tauri's `app_config_dir`.
- Update checks read a JSON manifest URL defined in the Settings page source (`UPDATE_MANIFEST_URL`). Release builds currently ship without a feed configured, so **Check for updates** reports that no update source is set instead of pretending to check.

