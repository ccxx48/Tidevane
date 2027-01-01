# GitHub publishing kit — Tidevane v1.0.0

Everything below is ready to paste into GitHub. Replace `<your-github-username>` with your account or organization name.

## 1. Repository basics

| Field | Value |
| --- | --- |
| Repository name | `tidevane` |
| Visibility | Public |
| Default branch | `main` |
| Description | A calm, local-first Windows desktop downloader built with Tauri 2, React and Rust. Multi-threaded segmented HTTP/HTTPS downloads, resumable transfers, queueing, speed limits, clipboard detection and an English / Simplified Chinese UI — no relay servers. |
| Website | Leave empty, or use `https://github.com/<your-github-username>/tidevane/releases/latest` |
| Social preview | Upload `docs/screenshots/17-downloads-english.png` (Settings → Social preview) |

Repository description character count: 248 / 350 (GitHub limit).

Chinese alternative for the description field, if you prefer a Chinese-first repo:

> 一个安静、本地优先的 Windows 桌面下载器：Tauri 2 + React + Rust，多线程分段下载、断点续传、任务队列、限速、剪贴板识别与中英文界面，文件直接写入本机。

## 2. About panel

**Description** (same as above, keep it to one sentence):

> A calm, local-first Windows desktop downloader built with Tauri 2, React and Rust. Multi-threaded segmented HTTP/HTTPS downloads, resumable transfers, queueing, speed limits, clipboard detection and an English / Simplified Chinese UI — no relay servers.

**Topics** (paste comma-separated into the GitHub Topics box):

```text
downloader, download-manager, windows, tauri, tauri-app, rust, react, typescript, desktop-app, http-downloader, multi-threaded, resumable-download, speed-limiter
```

**README shown on the repo home**: `README.md` is English (primary); `README.zh-CN.md` is linked from the top of both files as 简体中文.

**Releases link** in the About panel: GitHub adds it automatically once the first release is published.

## 3. In-app About copy (Settings → About)

The app's About page is already localized. If you want a longer paragraph later, use these:

**English**

> Tidevane is a calm, local-first download manager for Windows 10/11. Paste a direct HTTP/HTTPS link and it splits the file into short segments, writes straight to your chosen folder, and resumes from where it stopped if the connection drops. Built with Tauri 2, React 18, TypeScript and Rust — no account required and no relay servers.

**简体中文**

> Tidevane 是一个安静、本地优先的 Windows 10/11 下载器。粘贴 HTTP/HTTPS 直链后，它会把文件拆成多个短分段并直接写入你选择的文件夹；连接中断时会从已下载位置继续。基于 Tauri 2、React 18、TypeScript 与 Rust 构建，不需要账号，也没有中转服务器。

## 4. First release

- **Tag**: `v1.0.0`
- **Release title**: `Tidevane v1.0.0`
- **Assets to upload** (from the local `release/` folder):
  - `Tidevane-Setup-1.0.0.exe`
  - `Tidevane-Portable-1.0.0.exe`

**Release notes**: copy the contents of [`docs/release-notes-v1.0.0.md`](release-notes-v1.0.0.md) into the release description (the `gh` command in section 5 reads it directly). It includes the highlights, asset list, unsigned-build notice and SHA-256 checksums for both executables.

## 5. Publish checklist

1. **Choose a license.** The repository does not contain a `LICENSE` file yet. Pick one (MIT is a common fit for a personal open-source app) and add it before making the repository public; without a license others have no legal right to reuse the code. Also review `docs/dawnui/NOTICE.md` — DawnUI's metadata notes that commercial use requires permission from the author.
2. Check that a fresh clone would not include local artifacts: `node_modules/`, `dist/`, `src-tauri/target/`, `release/` and `*.log` are in `.gitignore`.
3. Initialize git and push (run from the project root):

   ```powershell
   git init -b main
   git add .
   git commit -m "Initial release: Tidevane v1.0.0"
   gh repo create tidevane --public --source=. --remote=origin --push
   ```

   If you prefer the GitHub website, create an empty `tidevane` repository and push to its remote instead.

4. Create the release and attach the two executables:

   ```powershell
   gh release create v1.0.0 `
     release/Tidevane-Setup-1.0.0.exe `
     release/Tidevane-Portable-1.0.0.exe `
     --title "Tidevane v1.0.0" `
     --notes-file docs/release-notes-v1.0.0.md
   ```

5. On the repository page, click **Edit** next to **About**, paste the description and topics from sections 1–2, save, then upload the social preview image.
6. Double-check the rendered README on GitHub: screenshots load, the language switcher works, and the Releases link points to `v1.0.0`.
