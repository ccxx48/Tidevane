# Tidevane v1.0.0

The first public release of Tidevane — a calm, local-first desktop downloader for Windows 10/11.

## Highlights

- HTTP / HTTPS direct downloads written straight to a local folder, with no relay servers
- Multi-threaded segmented downloads: 32 threads per task by default (1–64 in Settings), 4× worker segments fed from a shared queue so slow tail connections don't stall the task
- Fast starts: the first open-ended Range request probes the file and starts the first segment; HTTP/1.1 keeps every segment on its own TCP connection
- Pause, resume, automatic retry (up to 2 attempts) and per-segment `.part.meta` resume state
- Queue with 2–5 concurrent downloads, per-task or global pause/resume
- Unlimited or custom speed limit (0.1–1024 MB/s), shared across all segments
- Clipboard link detection, completion notices and a blank-area context menu
- Completed history with search, file-kind filters and reveal-in-folder
- English (default) and Simplified Chinese UI with a first-run language picker
- Live speed chart with a gradient fill, eight accent presets plus a custom color picker, compact density and reduced motion

## Downloads

- `Tidevane-Setup-1.0.0.exe` — NSIS installer (English / Simplified Chinese setup, installs WebView2 if needed)
- `Tidevane-Portable-1.0.0.exe` — single-file portable build

Windows 10/11 x64 with WebView2 is required. Builds are not code-signed yet; if SmartScreen appears, choose **More info → Run anyway**.

## Checksums (SHA-256)

```text
6e3cb9ac55b6d1bacc4456f1d52d5b2d6aa04ed8d5bca4c25b82bc5057420156  Tidevane-Setup-1.0.0.exe
dacdf2431041a650c9abc8f04411cb798056371980a91cedd78ce59fdd8a1702  Tidevane-Portable-1.0.0.exe
```

## Notes

- Direct HTTP / HTTPS links only; cloud-drive page parsing, browser traffic sniffing and BitTorrent / magnet links are out of scope.
- The task list is kept in memory and is not preserved across restarts.
- **Check for updates** reports that no update source is configured yet; a release manifest URL can be set in `src/pages/SettingsPage.tsx` (`UPDATE_MANIFEST_URL`).
