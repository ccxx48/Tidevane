use std::{
    fs::OpenOptions as StdOpenOptions,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, MutexGuard,
    },
    time::{Duration, Instant},
};

use chrono::{SecondsFormat, Utc};
use futures_util::{stream::FuturesUnordered, StreamExt};
use percent_encoding::percent_decode_str;
use reqwest::{
    header::{ACCEPT_ENCODING, CONTENT_DISPOSITION, CONTENT_RANGE, RANGE},
    Client, StatusCode,
};
use serde::{Deserialize, Serialize};
use tauri::{Manager, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tokio::{
    fs::{self, File, OpenOptions},
    io::{AsyncWriteExt, BufWriter},
    time::MissedTickBehavior,
};
use url::Url;
use uuid::Uuid;

/// Files below this size stay on a single connection even when more threads are allowed.
const MIN_SEGMENT_SIZE: u64 = 128 * 1024;
/// Split each file into several times more chunks than active connections.
/// Equal-sized per-connection lanes leave idle threads whenever one TCP stream
/// lags behind; a small backlog of shorter chunks keeps every connection busy
/// until the tail and shrinks the final "last chunk" straggler by this factor.
const SEGMENT_OVERSUBSCRIBE: usize = 4;

/* -------------------------------------------------------------------------- */
/*  Model                                                                     */
/* -------------------------------------------------------------------------- */

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTask {
    pub id: String,
    pub url: String,
    pub filename: String,
    pub save_path: String,
    pub source: String,
    pub total_size: u64,
    pub downloaded: u64,
    pub status: String,
    pub speed: u64,
    pub eta: u64,
    pub error: Option<String>,
    pub created_at: String,
    pub completed_at: Option<String>,
}

struct TaskEntry {
    task: DownloadTask,
    /// Cancellation token belonging to the currently (or last) scheduled worker.
    /// A new token is minted every time a task enters the `downloading` state,
    /// so a paused-then-resumed task can never race with its previous worker.
    cancel: Arc<AtomicBool>,
    order: u64,
    /// Filename advertised by `Content-Disposition` on the first response.
    /// Applied when the URL itself only had an opaque id or branch name.
    suggested_name: Option<String>,
}

struct EngineConfig {
    max_concurrent: usize,
    max_threads: usize,
    speed_limit_kbps: u64,
    resume_enabled: bool,
    auto_retry: bool,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            max_concurrent: 3,
            max_threads: 32,
            speed_limit_kbps: 0,
            resume_enabled: true,
            auto_retry: true,
        }
    }
}

struct EngineInner {
    tasks: Vec<TaskEntry>,
    config: EngineConfig,
    next_order: u64,
}

pub struct Engine {
    inner: Mutex<EngineInner>,
    client: Client,
    /// Wakes the scheduler immediately when a task is queued or a slot frees up.
    wake: tokio::sync::Notify,
    /// Lock-free copy of the speed limit so segment workers never contend on
    /// the engine mutex for every network chunk.
    speed_limit_kbps: AtomicU64,
}

impl Engine {
    fn new() -> Self {
        // HTTP/1.1 is intentional: with HTTP/2 all 32 range requests would be
        // multiplexed onto a single TCP connection, so aggregate throughput
        // would ramp up through one congestion window. Independent HTTP/1.1
        // connections let every segment grow in parallel and saturate the link
        // right after the first response headers arrive.
        let client = Client::builder()
            .user_agent("Tidevane/1.0")
            .connect_timeout(Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::limited(10))
            .tcp_nodelay(true)
            .http1_only()
            .pool_max_idle_per_host(64)
            .pool_idle_timeout(Duration::from_secs(90))
            .build()
            .expect("failed to build HTTP client");
        Self {
            inner: Mutex::new(EngineInner {
                tasks: Vec::new(),
                config: EngineConfig::default(),
                next_order: 0,
            }),
            client,
            wake: tokio::sync::Notify::new(),
            speed_limit_kbps: AtomicU64::new(0),
        }
    }

    fn lock(&self) -> MutexGuard<'_, EngineInner> {
        self.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/* -------------------------------------------------------------------------- */
/*  File naming helpers                                                       */
/* -------------------------------------------------------------------------- */

fn sanitize_filename(input: &str) -> String {
    input
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect::<String>()
        .trim()
        .trim_end_matches('.')
        .to_string()
}

fn has_extension(name: &str) -> bool {
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    !stem.is_empty() && !ext.is_empty()
}

/// Pull a filename out of a Content-Disposition-like string or query value.
fn filename_from_disposition(input: &str) -> Option<String> {
    let lower = input.to_ascii_lowercase();
    for marker in ["filename*=", "filename="] {
        let Some(index) = lower.find(marker) else {
            continue;
        };
        let rest = input[index + marker.len()..].trim_start();
        let raw = if let Some(quoted) = rest.strip_prefix('"') {
            quoted.split('"').next().unwrap_or("")
        } else {
            rest.split(';').next().unwrap_or("").trim()
        };
        let raw = if marker == "filename*=" {
            raw.split("''").nth(1).unwrap_or(raw)
        } else {
            raw
        };
        let decoded = percent_decode_str(raw).decode_utf8_lossy();
        let cleaned = sanitize_filename(&decoded);
        if !cleaned.is_empty() && cleaned != "." && cleaned != ".." {
            return Some(cleaned);
        }
    }
    None
}

fn filename_from_query(url: &Url) -> Option<String> {
    let mut fallback: Option<String> = None;
    for (key, value) in url.query_pairs() {
        let key = key.to_ascii_lowercase();
        let candidate = if marker_is_direct_filename(&key) {
            let decoded = percent_decode_str(&value).decode_utf8_lossy();
            Some(sanitize_filename(&decoded))
        } else {
            filename_from_disposition(&value)
        };
        if let Some(name) = candidate {
            if name.is_empty() || name == "." || name == ".." {
                continue;
            }
            if has_extension(&name) {
                return Some(name);
            }
            if fallback.is_none() {
                fallback = Some(name);
            }
        }
    }
    fallback
}

fn marker_is_direct_filename(key: &str) -> bool {
    matches!(key, "filename" | "file_name" | "fn" | "download_name")
}

fn filename_from_url(url: &Url) -> String {
    let raw = url.path_segments().and_then(|mut segments| segments.next_back()).unwrap_or("");
    let decoded = percent_decode_str(raw).decode_utf8_lossy();
    let path_name = sanitize_filename(&decoded);
    let path_ok = !path_name.is_empty() && path_name != "." && path_name != "..";
    let path_has_ext = path_ok && has_extension(&path_name);

    // Signed CDN links often end in an opaque id such as a UUID while the real
    // filename lives in `?filename=...`, `rscd=...; filename=...` or
    // `response-content-disposition=...; filename=...`.
    let query_name = filename_from_query(url);
    let chosen = match query_name {
        Some(name) if !path_has_ext || has_extension(&name) => name,
        Some(name) if !path_ok => name,
        _ if path_ok => path_name,
        _ => "download".to_string(),
    };
    let mut name = chosen;

    if name.chars().count() > 160 {
        let stem = Path::new(&name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("download");
        let ext = Path::new(&name)
            .extension()
            .and_then(|s| s.to_str())
            .map(|e| format!(".{e}"))
            .unwrap_or_default();
        let short: String = stem.chars().take(120).collect();
        name = format!("{short}{ext}");
    }
    name
}

fn part_path_for(save_path: &Path) -> PathBuf {
    let mut os = save_path.as_os_str().to_os_string();
    os.push(".part");
    PathBuf::from(os)
}

fn meta_path_for(part_path: &Path) -> PathBuf {
    let mut os = part_path.as_os_str().to_os_string();
    os.push(".meta");
    PathBuf::from(os)
}

/// One contiguous byte range of the file. `downloaded` counts bytes already
/// written from `start`; `end` is exclusive.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Segment {
    start: u64,
    end: u64,
    downloaded: u64,
}

impl Segment {
    fn len(&self) -> u64 {
        self.end.saturating_sub(self.start)
    }
}

/// Sidecar file that makes multi-connection downloads resumable: every segment
/// remembers its own progress, so pausing never throws away completed bytes.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct PartMeta {
    total: u64,
    segments: Vec<Segment>,
}

impl PartMeta {
    fn downloaded(&self) -> u64 {
        self.segments.iter().map(|segment| segment.downloaded).sum()
    }

    fn is_valid_for(&self, total: u64) -> bool {
        if self.total != total || self.segments.is_empty() {
            return false;
        }
        let mut cursor = 0u64;
        for segment in &self.segments {
            if segment.start != cursor || segment.end <= segment.start || segment.end > total {
                return false;
            }
            if segment.downloaded > segment.len() {
                return false;
            }
            cursor = segment.end;
        }
        cursor == total
    }
}

/// A tiny aggregate rate limiter shared by all segment workers of one task.
struct RateGate {
    next: tokio::sync::Mutex<tokio::time::Instant>,
}

impl RateGate {
    fn new() -> Self {
        Self {
            next: tokio::sync::Mutex::new(tokio::time::Instant::now()),
        }
    }

    async fn consume(&self, bytes: u64, limit_kbps: u64, cancel: &AtomicBool) -> Result<(), AttemptError> {
        if limit_kbps == 0 || bytes == 0 {
            return Ok(());
        }
        let wait_until = {
            let mut next = self.next.lock().await;
            let now = tokio::time::Instant::now();
            let start = if *next > now { *next } else { now };
            let cost = Duration::from_secs_f64(bytes as f64 / (limit_kbps as f64 * 1024.0));
            *next = start + cost;
            start
        };
        if wait_until > tokio::time::Instant::now() {
            tokio::time::sleep_until(wait_until).await;
        }
        if cancel.load(Ordering::SeqCst) {
            return Err(AttemptError::Cancelled);
        }
        Ok(())
    }
}

fn write_all_at(file: &std::fs::File, mut buf: &[u8], mut offset: u64) -> std::io::Result<()> {
    while !buf.is_empty() {
        #[cfg(target_os = "windows")]
        let written = {
            use std::os::windows::fs::FileExt;
            file.seek_write(buf, offset)?
        };
        #[cfg(not(target_os = "windows"))]
        let written = {
            use std::os::unix::fs::FileExt;
            file.write_at(buf, offset)?
        };
        if written == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::WriteZero,
                "failed to write whole buffer",
            ));
        }
        buf = &buf[written..];
        offset += written as u64;
    }
    Ok(())
}

async fn persist_meta(path: &Path, meta: &PartMeta) -> Result<(), AttemptError> {
    let data = serde_json::to_vec(meta)
        .map_err(|err| AttemptError::Failed(format!("无法保存断点信息：{err}")))?;
    fs::write(path, data)
        .await
        .map_err(|err| AttemptError::Failed(format!("无法保存断点信息：{err}")))
}

fn unique_destination(dir: &Path, filename: &str, tasks: &[TaskEntry]) -> (PathBuf, String) {
    unique_destination_excluding(dir, filename, tasks, "")
}

fn unique_destination_excluding(dir: &Path, filename: &str, tasks: &[TaskEntry], skip_id: &str) -> (PathBuf, String) {
    let source = Path::new(filename);
    let stem = source
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("download");
    let ext = source
        .extension()
        .and_then(|s| s.to_str())
        .map(|e| format!(".{e}"))
        .unwrap_or_default();

    let mut candidate = filename.to_string();
    let mut counter = 1u32;
    loop {
        let path = dir.join(&candidate);
        let part = part_path_for(&path);
        let path_text = path.to_string_lossy();
        let taken = tasks
            .iter()
            .any(|entry| entry.task.id != skip_id && entry.task.save_path.eq_ignore_ascii_case(&path_text));
        if !taken && !path.exists() && !part.exists() {
            return (path, candidate);
        }
        candidate = format!("{stem} ({counter}){ext}");
        counter += 1;
    }
}

fn parse_content_range_total(value: &str) -> Option<u64> {
    let (_, total) = value.rsplit_once('/')?;
    let total = total.trim();
    if total == "*" {
        None
    } else {
        total.parse::<u64>().ok()
    }
}

fn parse_content_range_start(value: &str) -> Option<u64> {
    let (range, _) = value.split_once('/')?;
    let range = range.trim().strip_prefix("bytes ")?;
    let (start, _) = range.split_once('-')?;
    start.trim().parse::<u64>().ok()
}

fn capture_server_filename(engine: &Arc<Engine>, id: &str, response: &reqwest::Response) {
    let Some(value) = response
        .headers()
        .get(CONTENT_DISPOSITION)
        .and_then(|value| value.to_str().ok())
    else {
        return;
    };
    let Some(name) = filename_from_disposition(value) else {
        return;
    };
    if name.is_empty() || name == "." || name == ".." {
        return;
    }
    let mut inner = engine.lock();
    if let Some(entry) = inner.tasks.iter_mut().find(|entry| entry.task.id == id) {
        if entry.suggested_name.is_none() {
            entry.suggested_name = Some(name.clone());
        }
        let current = &entry.task.filename;
        if (!has_extension(current) || current == "download") && has_extension(&name) {
            entry.task.filename = name;
        }
    }
}

fn request_error_message(err: &reqwest::Error) -> String {
    let mut source = std::error::Error::source(err);
    while let Some(cause) = source {
        let text = cause.to_string();
        let lower = text.to_ascii_lowercase();
        if lower.contains("certificate") || lower.contains("unknownissuer") || lower.contains("unknown issuer") {
            return "安全证书校验失败，请检查系统时间、代理证书或网络环境".to_string();
        }
        source = cause.source();
    }
    if err.is_timeout() {
        if err.is_connect() {
            "连接超时，服务器在 15 秒内没有响应".to_string()
        } else {
            "下载超时，服务器长时间没有返回数据".to_string()
        }
    } else if err.is_connect() {
        "无法连接到服务器，请检查网络或链接是否正确".to_string()
    } else {
        format!("网络请求失败：{err}")
    }
}

/* -------------------------------------------------------------------------- */
/*  Engine state helpers                                                      */
/* -------------------------------------------------------------------------- */

fn update_progress(
    engine: &Arc<Engine>,
    id: &str,
    downloaded: u64,
    total: u64,
    speed: Option<u64>,
    eta: Option<u64>,
) -> Option<u64> {
    let mut inner = engine.lock();
    let limit = inner.config.speed_limit_kbps;
    let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == id)?;
    entry.task.downloaded = downloaded;
    if total > 0 {
        entry.task.total_size = total;
    }
    if let Some(speed) = speed {
        entry.task.speed = speed;
    }
    if let Some(eta) = eta {
        entry.task.eta = eta;
    }
    Some(limit)
}

fn update_task<R>(engine: &Arc<Engine>, id: &str, f: impl FnOnce(&mut DownloadTask) -> R) -> Option<R> {
    let mut inner = engine.lock();
    let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == id)?;
    Some(f(&mut entry.task))
}

async fn cleanup_if_removed(engine: &Arc<Engine>, id: &str, part_path: &Path) {
    let still_exists = {
        let inner = engine.lock();
        inner.tasks.iter().any(|entry| entry.task.id == id)
    };
    if !still_exists {
        let _ = fs::remove_file(part_path).await;
        let _ = fs::remove_file(meta_path_for(part_path)).await;
    }
}

/* -------------------------------------------------------------------------- */
/*  Scheduler                                                                 */
/* -------------------------------------------------------------------------- */

async fn scheduler_loop(engine: Arc<Engine>) {
    loop {
        let to_start: Vec<(String, Arc<AtomicBool>)> = {
            let mut inner = engine.lock();
            let active = inner
                .tasks
                .iter()
                .filter(|entry| entry.task.status == "downloading")
                .count();
            let limit = inner.config.max_concurrent.max(1);
            let slots = limit.saturating_sub(active);

            if slots == 0 {
                Vec::new()
            } else {
                let mut queued: Vec<(u64, String)> = inner
                    .tasks
                    .iter()
                    .filter(|entry| entry.task.status == "queued")
                    .map(|entry| (entry.order, entry.task.id.clone()))
                    .collect();
                queued.sort_by_key(|(order, _)| *order);
                let ids: Vec<String> = queued
                    .into_iter()
                    .take(slots)
                    .map(|(_, id)| id)
                    .collect();

                let mut started = Vec::new();
                for id in ids {
                    if let Some(entry) = inner.tasks.iter_mut().find(|entry| entry.task.id == id) {
                        entry.task.status = "downloading".to_string();
                        entry.task.error = None;
                        entry.task.speed = 0;
                        entry.task.eta = 0;
                        entry.task.completed_at = None;
                        let token = Arc::new(AtomicBool::new(false));
                        entry.cancel = token.clone();
                        started.push((id, token));
                    }
                }
                started
            }
        };

        for (id, token) in to_start {
            let worker_engine = engine.clone();
            tauri::async_runtime::spawn(async move {
                run_worker(worker_engine, id, token).await;
            });
        }

        tokio::select! {
            _ = engine.wake.notified() => {}
            _ = tokio::time::sleep(Duration::from_millis(120)) => {}
        }
    }
}

/* -------------------------------------------------------------------------- */
/*  Worker                                                                    */
/* -------------------------------------------------------------------------- */

enum AttemptError {
    Cancelled,
    Failed(String),
}

async fn run_worker(engine: Arc<Engine>, id: String, cancel: Arc<AtomicBool>) {
    let snapshot = {
        let inner = engine.lock();
        let Some(entry) = inner.tasks.iter().find(|entry| entry.task.id == id) else {
            return;
        };
        (
            entry.task.url.clone(),
            entry.task.save_path.clone(),
            inner.config.resume_enabled,
            inner.config.auto_retry,
        )
    };
    let (url, save_path_text, resume_enabled, auto_retry) = snapshot;
    let save_path = PathBuf::from(&save_path_text);
    let part_path = part_path_for(&save_path);
    let client = engine.client.clone();
    let mut retry_count: u32 = 0;

    loop {
        if cancel.load(Ordering::SeqCst) {
            cleanup_if_removed(&engine, &id, &part_path).await;
            return;
        }

        match attempt_download(&engine, &id, &url, &part_path, &cancel, &client, resume_enabled).await
        {
            Ok(downloaded) => {
                let mut missing = false;
                {
                    let mut inner = engine.lock();
                    if cancel.load(Ordering::SeqCst) {
                        return;
                    }
                    if let Some(index) = inner.tasks.iter().position(|entry| entry.task.id == id) {
                        if inner.tasks[index].task.status != "downloading" {
                            return;
                        }
                        let current_path = PathBuf::from(&inner.tasks[index].task.save_path);
                        let current_name = inner.tasks[index].task.filename.clone();
                        let suggested = inner.tasks[index].suggested_name.clone();
                        let desired_name = if has_extension(&current_name) {
                            current_name.clone()
                        } else {
                            suggested.unwrap_or_else(|| current_name.clone())
                        };
                        let actual_name = current_path
                            .file_name()
                            .and_then(|name| name.to_str())
                            .unwrap_or("");
                        let (target_path, target_name) = if desired_name != actual_name {
                            let dir = current_path.parent().unwrap_or_else(|| Path::new(""));
                            unique_destination_excluding(dir, &desired_name, &inner.tasks, &id)
                        } else {
                            (current_path.clone(), current_name)
                        };
                        let entry = &mut inner.tasks[index];
                        entry.suggested_name = None;
                        if let Err(err) = std::fs::rename(&part_path, &target_path) {
                            entry.task.status = "failed".to_string();
                            entry.task.error = Some(format!("无法保存文件：{err}"));
                            entry.task.speed = 0;
                            entry.task.eta = 0;
                            return;
                        }
                        entry.task.filename = target_name;
                        entry.task.save_path = target_path.to_string_lossy().to_string();
                        entry.task.status = "completed".to_string();
                        entry.task.downloaded = downloaded;
                        entry.task.total_size = downloaded;
                        entry.task.speed = 0;
                        entry.task.eta = 0;
                        entry.task.error = None;
                        entry.task.completed_at =
                            Some(Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true));
                    } else {
                        missing = true;
                    }
                }
                let _ = fs::remove_file(meta_path_for(&part_path)).await;
                if missing {
                    let _ = fs::remove_file(&part_path).await;
                }
                engine.wake.notify_one();
                return;
            }
            Err(AttemptError::Cancelled) => {
                cleanup_if_removed(&engine, &id, &part_path).await;
                engine.wake.notify_one();
                return;
            }
            Err(AttemptError::Failed(message)) => {
                if cancel.load(Ordering::SeqCst) {
                    cleanup_if_removed(&engine, &id, &part_path).await;
                    return;
                }

                if auto_retry && retry_count < 2 {
                    retry_count += 1;
                    update_task(&engine, &id, |task| {
                        task.speed = 0;
                        task.eta = 0;
                    });
                    let mut stopped = false;
                    for _ in 0..12 {
                        tokio::time::sleep(Duration::from_millis(100)).await;
                        if cancel.load(Ordering::SeqCst) {
                            stopped = true;
                            break;
                        }
                    }
                    if stopped {
                        cleanup_if_removed(&engine, &id, &part_path).await;
                        engine.wake.notify_one();
                        return;
                    }
                    continue;
                }

                let task_exists = {
                    let mut inner = engine.lock();
                    if let Some(entry) = inner.tasks.iter_mut().find(|entry| entry.task.id == id) {
                        if entry.task.status == "downloading" && !cancel.load(Ordering::SeqCst) {
                            entry.task.status = "failed".to_string();
                            entry.task.error = Some(message);
                            entry.task.speed = 0;
                            entry.task.eta = 0;
                            entry.task.completed_at = None;
                        }
                        true
                    } else {
                        false
                    }
                };
                if !task_exists {
                    let _ = fs::remove_file(&part_path).await;
                }
                engine.wake.notify_one();
                return;
            }
        }
    }
}

async fn attempt_download(
    engine: &Arc<Engine>,
    id: &str,
    url: &str,
    part_path: &Path,
    cancel: &AtomicBool,
    client: &Client,
    resume_enabled: bool,
) -> Result<u64, AttemptError> {
    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }

    let max_threads = engine.lock().config.max_threads.clamp(1, 64);
    if max_threads <= 1 {
        return attempt_single(engine, id, url, part_path, cancel, client, resume_enabled).await;
    }

    let meta_path = meta_path_for(part_path);

    // Resume a segmented download straight from `.part.meta`: total size and
    // every range are already known, so no probe request is needed.
    if resume_enabled {
        if let Ok(data) = fs::read(&meta_path).await {
            if let Ok(saved) = serde_json::from_slice::<PartMeta>(&data) {
                if saved.is_valid_for(saved.total) && saved.downloaded() < saved.total {
                    return run_segmented(engine, id, url, part_path, cancel, client, saved, None, None).await;
                }
            }
        }
    }

    // Fresh start: drop stale sidecars, but keep a legacy single-thread `.part`
    // so it can still be continued as the prefix of the segmented layout.
    let mut existing = if resume_enabled {
        fs::metadata(part_path).await.map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };
    if !resume_enabled || meta_path.exists() {
        let _ = fs::remove_file(part_path).await;
        let _ = fs::remove_file(&meta_path).await;
        existing = 0;
    }

    // One open-ended Range request doubles as the size probe and the first
    // segment's data stream: data starts flowing on the very first response,
    // and the remaining connections are opened the moment headers arrive.
    let first_request = client
        .get(url)
        .header(ACCEPT_ENCODING, "identity")
        .header(RANGE, format!("bytes={existing}-"));
    let response = match first_request.send().await {
        Ok(response) => response,
        Err(err) => {
            if cancel.load(Ordering::SeqCst) {
                return Err(AttemptError::Cancelled);
            }
            return Err(AttemptError::Failed(request_error_message(&err)));
        }
    };
    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }

    let status = response.status();
    if status == StatusCode::RANGE_NOT_SATISFIABLE {
        if existing > 0 {
            let _ = fs::remove_file(part_path).await;
            let _ = fs::remove_file(&meta_path).await;
            return attempt_single(engine, id, url, part_path, cancel, client, false).await;
        }
        return Err(AttemptError::Failed("服务器拒绝了分段下载请求".to_string()));
    }
    if !status.is_success() {
        return Err(AttemptError::Failed(format!(
            "服务器返回 {}，暂时无法下载",
            status.as_u16()
        )));
    }
    capture_server_filename(engine, id, &response);

    if status == StatusCode::PARTIAL_CONTENT {
        let content_range = response
            .headers()
            .get(CONTENT_RANGE)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned);
        let range_start = content_range.as_deref().and_then(parse_content_range_start);
        let total = content_range.as_deref().and_then(parse_content_range_total);
        if let Some(header_start) = range_start {
            if header_start != existing {
                return Err(AttemptError::Failed("服务器返回了错误的续传区间".to_string()));
            }
        }
        if let Some(total) = total {
            if existing >= total {
                return Ok(total);
            }
            if total >= MIN_SEGMENT_SIZE {
                let mut segments = Vec::new();
                if existing > 0 {
                    segments.push(Segment {
                        start: 0,
                        end: existing,
                        downloaded: existing,
                    });
                }
                let remaining = total - existing;
                let wanted = remaining
                    .div_ceil(MIN_SEGMENT_SIZE)
                    .clamp(1, (max_threads * SEGMENT_OVERSUBSCRIBE) as u64)
                    as usize;
                let base = remaining / wanted as u64;
                let extra = remaining % wanted as u64;
                let mut cursor = existing;
                for index in 0..wanted {
                    let size = base + if (index as u64) < extra { 1 } else { 0 };
                    let end = cursor + size;
                    segments.push(Segment {
                        start: cursor,
                        end,
                        downloaded: 0,
                    });
                    cursor = end;
                }
                let first_index = usize::from(existing > 0);
                let meta = PartMeta { total, segments };
                return run_segmented(
                    engine,
                    id,
                    url,
                    part_path,
                    cancel,
                    client,
                    meta,
                    Some(first_index),
                    Some(response),
                )
                .await;
            }
            // Small file: keep streaming the already-open response.
            return consume_single_response(
                engine,
                id,
                response,
                part_path,
                existing > 0,
                existing,
                total,
                cancel,
            )
            .await;
        }
        // 206 without a usable Content-Range: keep this response as a single stream.
        let total = response
            .content_length()
            .map(|len| existing.saturating_add(len))
            .unwrap_or(existing);
        return consume_single_response(
            engine,
            id,
            response,
            part_path,
            existing > 0,
            existing,
            total,
            cancel,
        )
        .await;
    }

    // Server ignored Range and returned 200: use the same body as a single stream.
    if existing > 0 || meta_path.exists() {
        let _ = fs::remove_file(part_path).await;
        let _ = fs::remove_file(&meta_path).await;
    }
    let total = response.content_length().unwrap_or(0);
    consume_single_response(engine, id, response, part_path, false, 0, total, cancel).await
}

/// Runs a planned set of segments concurrently. `first_response`, when given,
/// is an already-open 206 body for the segment at `first_index`, so that
/// connection joins the pool without another request round-trip.
#[allow(clippy::too_many_arguments)]
async fn run_segmented(
    engine: &Arc<Engine>,
    id: &str,
    url: &str,
    part_path: &Path,
    cancel: &AtomicBool,
    client: &Client,
    meta: PartMeta,
    first_index: Option<usize>,
    first_response: Option<reqwest::Response>,
) -> Result<u64, AttemptError> {
    let total = meta.total;
    let meta_path = meta_path_for(part_path);
    persist_meta(&meta_path, &meta).await?;

    if let Some(parent) = part_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let std_file = StdOpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(part_path)
        .map_err(|err| AttemptError::Failed(format!("无法创建临时文件：{err}")))?;
    std_file
        .set_len(total)
        .map_err(|err| AttemptError::Failed(format!("无法准备临时文件：{err}")))?;
    let file = Arc::new(std_file);
    let shared = Arc::new(Mutex::new(meta.clone()));
    let rate_gate = Arc::new(RateGate::new());

    let initial = meta.downloaded();
    let max_threads = engine.lock().config.max_threads.clamp(1, 64);
    let mut pending: std::collections::VecDeque<(usize, Segment, Option<reqwest::Response>)> =
        std::collections::VecDeque::new();
    let mut first_response = first_response;
    for (index, segment) in meta.segments.iter().enumerate() {
        if segment.downloaded < segment.len() {
            let preset = if Some(index) == first_index {
                first_response.take()
            } else {
                None
            };
            pending.push_back((index, segment.clone(), preset));
        }
    }
    drop(meta);

    let mut futures = FuturesUnordered::new();
    while futures.len() < max_threads {
        let Some((index, segment, preset)) = pending.pop_front() else {
            break;
        };
        futures.push(download_segment(
            index,
            segment,
            total,
            &shared,
            &file,
            url,
            client,
            cancel,
            &rate_gate,
            engine,
            preset,
        ));
    }

    update_progress(engine, id, initial, total, Some(0), Some(0))
        .ok_or(AttemptError::Cancelled)?;

    if futures.is_empty() {
        return Ok(total);
    }

    let mut ticker = tokio::time::interval(Duration::from_millis(120));
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    ticker.tick().await;

    let mut last_tick = Instant::now();
    let mut last_bytes = initial;
    let mut smoothed_speed = 0.0f64;

    loop {
        tokio::select! {
            _ = ticker.tick() => {
                if cancel.load(Ordering::SeqCst) {
                    let snapshot = shared.lock().ok().map(|state| state.clone());
                    if let Some(snapshot) = snapshot {
                        let _ = persist_meta(&meta_path, &snapshot).await;
                    }
                    return Err(AttemptError::Cancelled);
                }
                let now_downloaded = shared.lock().map(|state| state.downloaded()).unwrap_or(initial);
                let elapsed = last_tick.elapsed().as_secs_f64();
                if elapsed >= 0.05 {
                    let instant = now_downloaded.saturating_sub(last_bytes) as f64 / elapsed;
                    smoothed_speed = if smoothed_speed <= 0.0 {
                        instant
                    } else {
                        smoothed_speed * 0.15 + instant * 0.85
                    };
                    let speed = smoothed_speed.round() as u64;
                    let eta = if speed > 0 && total > now_downloaded {
                        ((total - now_downloaded) as f64 / smoothed_speed).round() as u64
                    } else {
                        0
                    };
                    last_bytes = now_downloaded;
                    last_tick = Instant::now();
                    update_progress(engine, id, now_downloaded, total, Some(speed), Some(eta))
                        .ok_or(AttemptError::Cancelled)?;
                }
            }
            result = futures.next(), if !futures.is_empty() => {
                match result {
                    Some(Ok(())) => {
                        while futures.len() < max_threads {
                            let Some((index, segment, preset)) = pending.pop_front() else {
                                break;
                            };
                            futures.push(download_segment(
                                index,
                                segment,
                                total,
                                &shared,
                                &file,
                                url,
                                client,
                                cancel,
                                &rate_gate,
                                engine,
                                preset,
                            ));
                        }
                        if futures.is_empty() && pending.is_empty() {
                            break;
                        }
                    }
                    Some(Err(err)) => {
                        let snapshot = shared.lock().ok().map(|state| state.clone());
                        if let Some(snapshot) = snapshot {
                            let _ = persist_meta(&meta_path, &snapshot).await;
                        }
                        return Err(err);
                    }
                    None => break,
                }
            }
        }
    }

    let final_downloaded = shared.lock().map(|state| state.downloaded()).unwrap_or(initial);
    if final_downloaded < total {
        let snapshot = shared.lock().ok().map(|state| state.clone());
        if let Some(snapshot) = snapshot {
            let _ = persist_meta(&meta_path, &snapshot).await;
        }
        return Err(AttemptError::Failed("部分分段尚未下载完整".to_string()));
    }
    update_progress(engine, id, final_downloaded, total, Some(0), Some(0))
        .ok_or(AttemptError::Cancelled)?;
    Ok(final_downloaded)
}

#[allow(clippy::too_many_arguments)]
async fn download_segment(
    index: usize,
    segment: Segment,
    total: u64,
    shared: &Arc<Mutex<PartMeta>>,
    file: &Arc<std::fs::File>,
    url: &str,
    client: &Client,
    cancel: &AtomicBool,
    rate_gate: &Arc<RateGate>,
    engine: &Arc<Engine>,
    preset_response: Option<reqwest::Response>,
) -> Result<(), AttemptError> {
    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }

    let segment_len = segment.len();
    let mut downloaded = segment.downloaded;
    if downloaded >= segment_len {
        return Ok(());
    }

    let request_start = segment.start + downloaded;
    let request_end = segment.end - 1;
    let response = match preset_response {
        Some(response) => response,
        None => {
            let request = client
                .get(url)
                .header(ACCEPT_ENCODING, "identity")
                .header(RANGE, format!("bytes={request_start}-{request_end}"));
            match request.send().await {
                Ok(response) => response,
                Err(err) => {
                    if cancel.load(Ordering::SeqCst) {
                        return Err(AttemptError::Cancelled);
                    }
                    return Err(AttemptError::Failed(request_error_message(&err)));
                }
            }
        }
    };
    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }

    let status = response.status();
    if status == StatusCode::RANGE_NOT_SATISFIABLE {
        return Err(AttemptError::Failed("续传位置已失效，请重试".to_string()));
    }
    if status != StatusCode::PARTIAL_CONTENT {
        return Err(AttemptError::Failed(format!(
            "服务器未按分段返回内容（{}），请重试",
            status.as_u16()
        )));
    }
    let content_range = response
        .headers()
        .get(CONTENT_RANGE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    if let Some(header_total) = content_range.as_deref().and_then(parse_content_range_total) {
        if header_total != total {
            return Err(AttemptError::Failed("服务器返回的文件大小与分段不一致".to_string()));
        }
    }
    if let Some(header_start) = content_range.as_deref().and_then(parse_content_range_start) {
        if header_start != request_start {
            return Err(AttemptError::Failed("服务器返回了错误的 Range 起始位置".to_string()));
        }
    }

    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if cancel.load(Ordering::SeqCst) {
            return Err(AttemptError::Cancelled);
        }
        let bytes = match chunk {
            Ok(bytes) => bytes,
            Err(err) => {
                return Err(AttemptError::Failed(format!("下载连接中断：{err}")));
            }
        };
        if bytes.is_empty() {
            continue;
        }
        let remaining = segment_len - downloaded;
        let take = (bytes.len() as u64).min(remaining) as usize;
        if take == 0 {
            break;
        }
        write_all_at(file, &bytes[..take], segment.start + downloaded)
            .map_err(|err| AttemptError::Failed(format!("写入文件失败：{err}")))?;
        downloaded += take as u64;
        if let Ok(mut state) = shared.lock() {
            if let Some(entry) = state.segments.get_mut(index) {
                entry.downloaded = downloaded;
            }
        }
        let limit_kbps = engine.speed_limit_kbps.load(Ordering::Relaxed);
        if limit_kbps > 0 {
            rate_gate.consume(take as u64, limit_kbps, cancel).await?;
        }
        if downloaded >= segment_len {
            break;
        }
    }

    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }
    if downloaded < segment_len {
        return Err(AttemptError::Failed("连接提前结束，文件尚未下载完整".to_string()));
    }
    Ok(())
}

async fn consume_single_response(
    engine: &Arc<Engine>,
    id: &str,
    response: reqwest::Response,
    part_path: &Path,
    append: bool,
    downloaded_start: u64,
    mut total: u64,
    cancel: &AtomicBool,
) -> Result<u64, AttemptError> {
    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }
    let mut downloaded = downloaded_start;
    update_progress(engine, id, downloaded, total, Some(0), Some(0))
        .ok_or(AttemptError::Cancelled)?;
    if total > 0 && downloaded >= total {
        return Ok(downloaded);
    }

    let file: File = if append {
        match OpenOptions::new().append(true).open(part_path).await {
            Ok(file) => file,
            Err(_) => File::create(part_path)
                .await
                .map_err(|err| AttemptError::Failed(format!("无法创建临时文件：{err}")))?,
        }
    } else {
        File::create(part_path)
            .await
            .map_err(|err| AttemptError::Failed(format!("无法创建临时文件：{err}")))?
    };
    // Buffer small stream chunks into 256 KiB writes so slow chunked servers
    // are not paying a blocking file-write round-trip for every network read.
    let mut writer = BufWriter::with_capacity(256 * 1024, file);

    let stream = response.bytes_stream();
    tokio::pin!(stream);

    let mut ticker = tokio::time::interval(Duration::from_millis(120));
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    ticker.tick().await;

    let mut last_tick = Instant::now();
    let mut bytes_in_window: u64 = 0;
    let mut smoothed_speed: f64 = 0.0;

    loop {
        tokio::select! {
            _ = ticker.tick() => {
                if cancel.load(Ordering::SeqCst) {
                    let _ = writer.flush().await;
                    let _ = update_progress(engine, id, downloaded, total, Some(0), Some(0));
                    return Err(AttemptError::Cancelled);
                }
                let elapsed = last_tick.elapsed().as_secs_f64();
                if elapsed >= 0.05 {
                    if total > 0 && downloaded > total {
                        total = downloaded;
                    }
                    let instant = bytes_in_window as f64 / elapsed;
                    smoothed_speed = if smoothed_speed <= 0.0 {
                        instant
                    } else {
                        smoothed_speed * 0.15 + instant * 0.85
                    };
                    let speed = smoothed_speed.round() as u64;
                    let eta = if speed > 0 && total > downloaded {
                        ((total - downloaded) as f64 / smoothed_speed).round() as u64
                    } else {
                        0
                    };
                    bytes_in_window = 0;
                    last_tick = Instant::now();
                    update_progress(engine, id, downloaded, total, Some(speed), Some(eta))
                        .ok_or(AttemptError::Cancelled)?;
                }
            }
            chunk = stream.next() => {
                match chunk {
                    Some(Ok(bytes)) => {
                        if cancel.load(Ordering::SeqCst) {
                            let _ = writer.flush().await;
                            let _ = update_progress(engine, id, downloaded, total, Some(0), Some(0));
                            return Err(AttemptError::Cancelled);
                        }
                        if bytes.is_empty() {
                            continue;
                        }
                        let chunk_started = Instant::now();
                        if let Err(err) = writer.write_all(&bytes).await {
                            return Err(AttemptError::Failed(format!("写入文件失败：{err}")));
                        }
                        let written = bytes.len() as u64;
                        downloaded += written;
                        bytes_in_window += written;
                        if total > 0 && downloaded > total {
                            total = downloaded;
                        }
                        let limit_kbps = engine.speed_limit_kbps.load(Ordering::Relaxed);
                        if limit_kbps > 0 {
                            let limit_bps = limit_kbps as f64 * 1024.0;
                            let expected = written as f64 / limit_bps;
                            let spent = chunk_started.elapsed().as_secs_f64();
                            if expected > spent {
                                tokio::time::sleep(Duration::from_secs_f64(expected - spent)).await;
                                if cancel.load(Ordering::SeqCst) {
                                    let _ = writer.flush().await;
                                    let _ = update_progress(engine, id, downloaded, total, Some(0), Some(0));
                                    return Err(AttemptError::Cancelled);
                                }
                            }
                        }
                    }
                    Some(Err(err)) => {
                        let _ = writer.flush().await;
                        if cancel.load(Ordering::SeqCst) {
                            return Err(AttemptError::Cancelled);
                        }
                        return Err(AttemptError::Failed(format!("下载连接中断：{err}")));
                    }
                    None => {
                        let _ = writer.flush().await;
                        break;
                    }
                }
            }
        }
    }

    let _ = update_progress(engine, id, downloaded, total, Some(0), Some(0));
    if total > 0 && downloaded < total {
        return Err(AttemptError::Failed("连接提前结束，文件尚未下载完整".to_string()));
    }
    Ok(downloaded)
}

async fn attempt_single(
    engine: &Arc<Engine>,
    id: &str,
    url: &str,
    part_path: &Path,
    cancel: &AtomicBool,
    client: &Client,
    resume_enabled: bool,
) -> Result<u64, AttemptError> {
    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }

    // A segmented `.part` is pre-allocated to its full length and cannot be
    // treated as a contiguous prefix — discard it when falling back to a
    // single connection.
    if meta_path_for(part_path).exists() {
        let _ = fs::remove_file(part_path).await;
        let _ = fs::remove_file(meta_path_for(part_path)).await;
    }

    let known_total = update_task(engine, id, |task| task.total_size).ok_or(AttemptError::Cancelled)?;

    let existing: u64 = if resume_enabled {
        fs::metadata(part_path).await.map(|meta| meta.len()).unwrap_or(0)
    } else {
        let _ = fs::remove_file(part_path).await;
        0
    };

    if known_total > 0 && existing >= known_total {
        update_progress(engine, id, existing, known_total, Some(0), Some(0))
            .ok_or(AttemptError::Cancelled)?;
        return Ok(existing);
    }

    update_task(engine, id, |task| {
        task.downloaded = existing;
        task.total_size = if existing > 0 { known_total } else { 0 };
        task.speed = 0;
        task.eta = 0;
    })
    .ok_or(AttemptError::Cancelled)?;

    let mut request = client.get(url).header(ACCEPT_ENCODING, "identity");
    if existing > 0 && resume_enabled {
        request = request.header(RANGE, format!("bytes={existing}-"));
    }

    let response = match request.send().await {
        Ok(response) => response,
        Err(err) => {
            if cancel.load(Ordering::SeqCst) {
                return Err(AttemptError::Cancelled);
            }
            return Err(AttemptError::Failed(request_error_message(&err)));
        }
    };

    if cancel.load(Ordering::SeqCst) {
        return Err(AttemptError::Cancelled);
    }

    let status = response.status();
    if status == StatusCode::RANGE_NOT_SATISFIABLE {
        if known_total > 0 && existing >= known_total {
            return Ok(existing);
        }
        let _ = fs::remove_file(part_path).await;
        let _ = fs::remove_file(meta_path_for(part_path)).await;
        update_progress(engine, id, 0, 0, Some(0), Some(0)).ok_or(AttemptError::Cancelled)?;
        update_task(engine, id, |task| {
            task.total_size = 0;
        });
        return Err(AttemptError::Failed("续传位置已失效，正在从头下载".to_string()));
    }

    if !status.is_success() {
        return Err(AttemptError::Failed(format!(
            "服务器返回 {}，暂时无法下载",
            status.as_u16()
        )));
    }
    capture_server_filename(engine, id, &response);

    let append = existing > 0 && resume_enabled && status == StatusCode::PARTIAL_CONTENT;
    let content_length = response.content_length().unwrap_or(0);
    let range_total = response
        .headers()
        .get(CONTENT_RANGE)
        .and_then(|value| value.to_str().ok())
        .and_then(parse_content_range_total);

    let mut total: u64;
    let downloaded: u64;

    if append {
        downloaded = existing;
        total = range_total.unwrap_or_else(|| {
            if known_total > 0 {
                known_total
            } else if content_length > 0 {
                existing + content_length
            } else {
                0
            }
        });
    } else {
        downloaded = 0;
        total = content_length;
        if total == 0 {
            total = range_total.unwrap_or(0);
        }
    }

    if total > 0 && downloaded >= total {
        return Ok(downloaded);
    }

    consume_single_response(engine, id, response, part_path, append, downloaded, total, cancel).await
}

/* -------------------------------------------------------------------------- */
/*  Tauri commands                                                            */
/* -------------------------------------------------------------------------- */

#[tauri::command]
fn list_tasks(state: State<'_, Arc<Engine>>) -> Vec<DownloadTask> {
    let inner = state.lock();
    let mut entries: Vec<&TaskEntry> = inner.tasks.iter().collect();
    entries.sort_by(|a, b| b.order.cmp(&a.order));
    entries.into_iter().map(|entry| entry.task.clone()).collect()
}

#[tauri::command]
fn add_download(
    url: String,
    save_dir: String,
    state: State<'_, Arc<Engine>>,
) -> Result<DownloadTask, String> {
    let raw_url = url.trim().replace("\\&", "&");
    let parsed = Url::parse(&raw_url)
        .map_err(|_| "链接格式不正确，请输入完整的 http 或 https 地址".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("仅支持 http 和 https 协议的下载链接".to_string());
    }
    let source = parsed
        .host_str()
        .filter(|host| !host.is_empty())
        .ok_or_else(|| "链接缺少有效的服务器地址".to_string())?
        .to_string();

    let dir = save_dir.trim();
    if dir.is_empty() {
        return Err("还没有设置保存位置，请先选择下载文件夹".to_string());
    }
    let dir_path = PathBuf::from(dir);
    std::fs::create_dir_all(&dir_path).map_err(|err| format!("无法创建保存文件夹：{err}"))?;

    let requested_name = filename_from_url(&parsed);
    let mut inner = state.lock();
    let (save_path, filename) = unique_destination(&dir_path, &requested_name, &inner.tasks);
    inner.next_order += 1;
    let order = inner.next_order;

    let task = DownloadTask {
        id: Uuid::new_v4().to_string(),
        url: raw_url,
        filename,
        save_path: save_path.to_string_lossy().to_string(),
        source,
        total_size: 0,
        downloaded: 0,
        status: "queued".to_string(),
        speed: 0,
        eta: 0,
        error: None,
        created_at: Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
        completed_at: None,
    };

    inner.tasks.push(TaskEntry {
        task: task.clone(),
        cancel: Arc::new(AtomicBool::new(false)),
        order,
        suggested_name: None,
    });
    drop(inner);
    state.wake.notify_one();

    Ok(task)
}

#[tauri::command]
fn pause_download(id: String, state: State<'_, Arc<Engine>>) -> Result<(), String> {
    let mut inner = state.lock();
    let entry = inner
        .tasks
        .iter_mut()
        .find(|entry| entry.task.id == id)
        .ok_or_else(|| "任务不存在".to_string())?;
    if matches!(entry.task.status.as_str(), "downloading" | "queued") {
        entry.cancel.store(true, Ordering::SeqCst);
        entry.task.status = "paused".to_string();
        entry.task.speed = 0;
        entry.task.eta = 0;
    }
    drop(inner);
    state.wake.notify_one();
    Ok(())
}

#[tauri::command]
fn resume_download(id: String, state: State<'_, Arc<Engine>>) -> Result<(), String> {
    let mut inner = state.lock();
    let entry = inner
        .tasks
        .iter_mut()
        .find(|entry| entry.task.id == id)
        .ok_or_else(|| "任务不存在".to_string())?;
    if entry.task.status == "paused" {
        entry.cancel.store(true, Ordering::SeqCst);
        entry.task.status = "queued".to_string();
        entry.task.error = None;
        entry.task.speed = 0;
        entry.task.eta = 0;
    }
    drop(inner);
    state.wake.notify_one();
    Ok(())
}

#[tauri::command]
fn retry_download(id: String, state: State<'_, Arc<Engine>>) -> Result<(), String> {
    let mut inner = state.lock();
    let entry = inner
        .tasks
        .iter_mut()
        .find(|entry| entry.task.id == id)
        .ok_or_else(|| "任务不存在".to_string())?;
    if entry.task.status == "failed" {
        entry.cancel.store(true, Ordering::SeqCst);
        entry.task.status = "queued".to_string();
        entry.task.downloaded = 0;
        entry.task.total_size = 0;
        entry.task.speed = 0;
        entry.task.eta = 0;
        entry.task.error = None;
        entry.task.completed_at = None;
    }
    drop(inner);
    state.wake.notify_one();
    Ok(())
}

#[tauri::command]
async fn remove_download(id: String, state: State<'_, Arc<Engine>>) -> Result<(), String> {
    let (entry, was_completed) = {
        let mut inner = state.lock();
        let position = inner
            .tasks
            .iter()
            .position(|entry| entry.task.id == id)
            .ok_or_else(|| "任务不存在".to_string())?;
        let entry = inner.tasks.remove(position);
        entry.cancel.store(true, Ordering::SeqCst);
        let was_completed = entry.task.status == "completed";
        (entry, was_completed)
    };
    state.wake.notify_one();

    if !was_completed {
        let part = part_path_for(Path::new(&entry.task.save_path));
        let _ = fs::remove_file(&part).await;
        let _ = fs::remove_file(meta_path_for(&part)).await;
    }
    Ok(())
}

#[tauri::command]
fn set_engine_config(
    max_concurrent: u32,
    max_threads: u32,
    speed_limit_kbps: u64,
    resume_enabled: bool,
    auto_retry: bool,
    state: State<'_, Arc<Engine>>,
) {
    {
        let mut inner = state.lock();
        inner.config.max_concurrent = max_concurrent.clamp(1, 8) as usize;
        inner.config.max_threads = max_threads.clamp(1, 64) as usize;
        inner.config.speed_limit_kbps = speed_limit_kbps;
        inner.config.resume_enabled = resume_enabled;
        inner.config.auto_retry = auto_retry;
    }
    state.speed_limit_kbps.store(speed_limit_kbps, Ordering::Relaxed);
    state.wake.notify_one();
}

#[tauri::command]
fn read_clipboard_text(app: tauri::AppHandle) -> Result<String, String> {
    app.clipboard()
        .read_text()
        .map_err(|err| format!("无法读取剪贴板：{err}"))
}

#[tauri::command]
fn get_default_download_dir() -> Result<String, String> {
    let dir = dirs::download_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Downloads")))
        .ok_or_else(|| "无法确定系统下载目录".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|err| format!("无法访问下载目录：{err}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn ensure_directory(path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("保存位置不能为空".to_string());
    }
    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err("请输入完整的绝对路径，例如 C:\\Users\\你的名字\\Downloads".to_string());
    }
    std::fs::create_dir_all(&path).map_err(|err| format!("无法创建该文件夹：{err}"))?;
    let canonical = std::fs::canonicalize(&path).unwrap_or(path);
    let text = canonical.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    let text = text.strip_prefix(r"\\?\").unwrap_or(&text).to_string();
    Ok(text)
}

fn open_directory(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("explorer")
            .arg(path)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|err| format!("无法打开资源管理器：{err}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|err| format!("无法打开访达：{err}"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|err| format!("无法打开文件管理器：{err}"))?;
        Ok(())
    }
}

#[tauri::command]
fn open_in_folder(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        if let Some(parent) = target.parent() {
            if parent.exists() {
                return open_directory(parent);
            }
        }
        return Err("文件夹还不存在，请开始下载后再试".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", target.display()))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|err| format!("无法打开资源管理器：{err}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg("-R")
            .arg(&target)
            .spawn()
            .map_err(|err| format!("无法打开访达：{err}"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let parent = target.parent().unwrap_or(&target);
        open_directory(parent)
    }
}

#[tauri::command]
fn open_config_dir(app: tauri::AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|err| format!("无法确定应用数据目录：{err}"))?;
    std::fs::create_dir_all(&dir).map_err(|err| format!("无法创建应用数据目录：{err}"))?;
    open_directory(&dir)
}

#[tauri::command]
fn window_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|err| err.to_string())
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::WebviewWindow) -> Result<bool, String> {
    let maximized = window.is_maximized().map_err(|err| err.to_string())?;
    if maximized {
        window.unmaximize().map_err(|err| err.to_string())?;
    } else {
        window.maximize().map_err(|err| err.to_string())?;
    }
    Ok(!maximized)
}

#[tauri::command]
fn window_close(window: tauri::WebviewWindow) -> Result<(), String> {
    window.close().map_err(|err| err.to_string())
}

/* -------------------------------------------------------------------------- */
/*  Entry point                                                               */
/* -------------------------------------------------------------------------- */

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(Arc::new(Engine::new()))
        .setup(|app| {
            let engine = app.state::<Arc<Engine>>().inner().clone();
            tauri::async_runtime::spawn(async move {
                scheduler_loop(engine).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_tasks,
            add_download,
            pause_download,
            resume_download,
            retry_download,
            remove_download,
            set_engine_config,
            read_clipboard_text,
            get_default_download_dir,
            ensure_directory,
            open_in_folder,
            open_config_dir,
            window_minimize,
            window_toggle_maximize,
            window_close,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tidevane");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_and_sanitizes_file_names() {
        let url = Url::parse("https://example.com/files/%E8%AE%BE%E8%AE%A1%20%E5%90%88%E9%9B%86.zip?token=1").unwrap();
        assert_eq!(filename_from_url(&url), "设计 合集.zip");

        let tricky = Url::parse("https://example.com/a%2Fb%3Fc.txt").unwrap();
        assert_eq!(filename_from_url(&tricky), "a_b_c.txt");
    }

    #[test]
    fn reads_filename_from_signed_query_parameters() {
        let github = Url::parse(
            "https://release-assets.githubusercontent.com/github-production-release-asset/1457958566/6c409c2f-8c94-4334-9179-52a480d2faf3?sp=r&se=2027-01-01T08%3A32%3A36Z&rscd=attachment%3B+filename%3Dyunx-windows-x64.zip&rsct=application%2Foctet-stream",
        )
        .unwrap();
        assert_eq!(filename_from_url(&github), "yunx-windows-x64.zip");

        let encoded = Url::parse(
            "https://cdn.example.com/download/8f0c1a2b?response-content-disposition=attachment%3B%20filename%3D%22My%20App%201.2.exe%22",
        )
        .unwrap();
        assert_eq!(filename_from_url(&encoded), "My App 1.2.exe");

        let direct = Url::parse("https://cdn.example.com/get?id=42&filename=report-final.pdf").unwrap();
        assert_eq!(filename_from_url(&direct), "report-final.pdf");

        let path_wins = Url::parse("https://cdn.example.com/files/real-name.tar.gz?filename=bad").unwrap();
        assert_eq!(filename_from_url(&path_wins), "real-name.tar.gz");
    }

    #[test]
    fn falls_back_when_url_has_no_file_name() {
        let url = Url::parse("https://example.com/").unwrap();
        assert_eq!(filename_from_url(&url), "download");
    }

    #[test]
    fn parses_content_range_totals() {
        assert_eq!(parse_content_range_total("bytes 200-1023/1024"), Some(1024));
        assert_eq!(parse_content_range_total("bytes 0-9/*"), None);
        assert_eq!(parse_content_range_total("garbage"), None);
        assert_eq!(parse_content_range_start("bytes 200-1023/1024"), Some(200));
        assert_eq!(parse_content_range_start("bytes 0-9/*"), Some(0));
        assert_eq!(parse_content_range_start("garbage"), None);
    }

    #[test]
    fn computes_part_path() {
        let path = Path::new("C:\\Downloads\\archive.zip");
        assert_eq!(part_path_for(path), PathBuf::from("C:\\Downloads\\archive.zip.part"));
    }

    /* ------------------------- engine integration tests ------------------------- */

    use tokio::io::AsyncReadExt;
    use tokio::net::TcpListener;

    fn expected_byte(index: usize) -> u8 {
        (index % 251) as u8
    }

    /// A tiny local HTTP server with optional Range support and throttled writes.
    async fn spawn_test_server(
        total: usize,
        chunk: usize,
        delay_ms: u64,
        support_range: bool,
    ) -> (String, Arc<std::sync::atomic::AtomicUsize>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let range_requests = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counter = range_requests.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let counter = counter.clone();
                tokio::spawn(async move {
                    let mut request = Vec::new();
                    let mut buffer = [0u8; 2048];
                    loop {
                        match socket.read(&mut buffer).await {
                            Ok(0) | Err(_) => return,
                            Ok(count) => {
                                request.extend_from_slice(&buffer[..count]);
                                if request.windows(4).any(|window| window == b"\r\n\r\n") {
                                    break;
                                }
                            }
                        }
                    }

                    let text = String::from_utf8_lossy(&request);
                    let range_line = text
                        .lines()
                        .find(|line| line.to_ascii_lowercase().starts_with("range:"));
                    let had_range = range_line.is_some();
                    let mut start = 0usize;
                    let mut end = total.saturating_sub(1);
                    if support_range {
                        if let Some(line) = range_line {
                            counter.fetch_add(1, Ordering::SeqCst);
                            if let Some(spec) = line.split('=').nth(1) {
                                if let Some((first, last)) = spec.split_once('-') {
                                    start = first.trim().parse().unwrap_or(0);
                                    let last = last.trim();
                                    if !last.is_empty() {
                                        end = last.parse::<usize>().unwrap_or(total - 1).min(total - 1);
                                    }
                                }
                            }
                        }
                    }

                    if start >= total || start > end {
                        let _ = socket
                            .write_all(
                                b"HTTP/1.1 416 Range Not Satisfiable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                            )
                            .await;
                        return;
                    }

                    let body_len = end - start + 1;
                    let header = if had_range && support_range {
                        format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {body_len}\r\nContent-Range: bytes {start}-{end}/{total}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n"
                        )
                    } else {
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {body_len}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n"
                        )
                    };
                    if socket.write_all(header.as_bytes()).await.is_err() {
                        return;
                    }

                    let mut offset = start;
                    while offset <= end {
                        let next = (offset + chunk).min(end + 1);
                        let block: Vec<u8> = (offset..next).map(expected_byte).collect();
                        if socket.write_all(&block).await.is_err() {
                            return;
                        }
                        offset = next;
                        if delay_ms > 0 {
                            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                        }
                    }
                });
            }
        });
        (format!("http://{address}/file.bin"), range_requests)
    }

    async fn spawn_header_named_server(body: Vec<u8>, disposition: &'static str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let body = Arc::new(body);
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let body = body.clone();
                tokio::spawn(async move {
                    let mut buffer = [0u8; 2048];
                    let mut request = Vec::new();
                    loop {
                        match socket.read(&mut buffer).await {
                            Ok(0) | Err(_) => return,
                            Ok(count) => {
                                request.extend_from_slice(&buffer[..count]);
                                if request.windows(4).any(|window| window == b"\r\n\r\n") {
                                    break;
                                }
                            }
                        }
                    }
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Disposition: {disposition}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    if socket.write_all(header.as_bytes()).await.is_err() {
                        return;
                    }
                    let _ = socket.write_all(&body).await;
                });
            }
        });
        format!("http://{address}/repo/zip/refs/heads/dev")
    }

    fn insert_test_task(
        engine: &Arc<Engine>,
        id: &str,
        url: &str,
        save_path: &Path,
        total_hint: u64,
    ) -> Arc<AtomicBool> {
        let token = Arc::new(AtomicBool::new(false));
        let mut inner = engine.lock();
        inner.tasks.push(TaskEntry {
            task: DownloadTask {
                id: id.to_string(),
                url: url.to_string(),
                filename: "file.bin".to_string(),
                save_path: save_path.to_string_lossy().to_string(),
                source: "127.0.0.1".to_string(),
                total_size: total_hint,
                downloaded: 0,
                status: "downloading".to_string(),
                speed: 0,
                eta: 0,
                error: None,
                created_at: Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true),
                completed_at: None,
            },
            cancel: token.clone(),
            order: 1,
            suggested_name: None,
        });
        token
    }

    fn snapshot(engine: &Arc<Engine>, id: &str) -> Option<DownloadTask> {
        engine
            .lock()
            .tasks
            .iter()
            .find(|entry| entry.task.id == id)
            .map(|entry| entry.task.clone())
    }

    async fn wait_for_status(engine: &Arc<Engine>, id: &str, status: &str, timeout_ms: u64) -> DownloadTask {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        loop {
            if let Some(task) = snapshot(engine, id) {
                if task.status == status {
                    return task;
                }
            }
            if Instant::now() >= deadline {
                panic!(
                    "timed out waiting for status `{status}`; last snapshot: {:?}",
                    snapshot(engine, id)
                );
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    fn test_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tidevane-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn verify_bytes(path: &Path, total: usize) {
        let data = std::fs::read(path).unwrap();
        assert_eq!(data.len(), total, "downloaded file has the wrong length");
        for (index, byte) in data.iter().enumerate() {
            if *byte != expected_byte(index) {
                panic!("byte mismatch at offset {index}: expected {}, got {byte}", expected_byte(index));
            }
        }
    }

    #[tokio::test(flavor = "current_thread")]
    async fn downloads_complete_file_and_renames_part() {
        let total = 600_000usize;
        let (url, range_requests) = spawn_test_server(total, 16 * 1024, 1, true).await;
        let dir = test_dir();
        let save_path = dir.join("file.bin");
        let engine = Arc::new(Engine::new());
        assert_eq!(engine.lock().config.max_threads, 32);
        let token = insert_test_task(&engine, "complete-1", &url, &save_path, 0);

        tokio::spawn(run_worker(engine.clone(), "complete-1".into(), token));
        let task = wait_for_status(&engine, "complete-1", "completed", 10_000).await;

        // 600 KB with 32 threads -> 5 segments; the very first open-ended
        // request doubles as the size probe, so there is no extra probe call.
        assert_eq!(range_requests.load(Ordering::SeqCst), 5, "expected exactly the 5 segment requests");
        assert_eq!(task.downloaded, total as u64);
        assert_eq!(task.total_size, total as u64);
        assert_eq!(task.speed, 0);
        assert!(task.completed_at.is_some());
        assert!(task.error.is_none());
        assert!(save_path.exists());
        assert!(!part_path_for(&save_path).exists());
        assert!(!meta_path_for(&part_path_for(&save_path)).exists());
        verify_bytes(&save_path, total);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn pauses_and_resumes_with_http_range() {
        let total = 2_400_000usize;
        let (url, _) = spawn_test_server(total, 16 * 1024, 8, true).await;
        let dir = test_dir();
        let save_path = dir.join("file.bin");
        let part_path = part_path_for(&save_path);
        let engine = Arc::new(Engine::new());
        engine.lock().config.max_threads = 1;
        let first_token = insert_test_task(&engine, "pause-1", &url, &save_path, 0);

        tokio::spawn(run_worker(engine.clone(), "pause-1".into(), first_token.clone()));

        // Let some bytes flow, then pause just like the Tauri command does.
        tokio::time::sleep(Duration::from_millis(320)).await;
        {
            let mut inner = engine.lock();
            let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == "pause-1").unwrap();
            first_token.store(true, Ordering::SeqCst);
            entry.task.status = "paused".to_string();
            entry.task.speed = 0;
            entry.task.eta = 0;
        }
        tokio::time::sleep(Duration::from_millis(220)).await;

        let paused = snapshot(&engine, "pause-1").unwrap();
        assert_eq!(paused.status, "paused");
        assert!(paused.downloaded > 0, "expected partial data after pausing");
        assert!(paused.downloaded < total as u64, "download should not have finished yet");
        let partial_len = std::fs::metadata(&part_path).unwrap().len();
        assert!(partial_len > 0 && partial_len < total as u64);
        assert!(!save_path.exists());

        // Resume with a fresh cancellation token, mirroring the scheduler.
        let second_token = Arc::new(AtomicBool::new(false));
        {
            let mut inner = engine.lock();
            let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == "pause-1").unwrap();
            entry.cancel = second_token.clone();
            entry.task.status = "downloading".to_string();
        }
        tokio::spawn(run_worker(engine.clone(), "pause-1".into(), second_token));

        let finished = wait_for_status(&engine, "pause-1", "completed", 12_000).await;
        assert_eq!(finished.downloaded, total as u64);
        assert_eq!(finished.total_size, total as u64);
        assert!(save_path.exists());
        assert!(!part_path.exists());
        verify_bytes(&save_path, total);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn restarts_when_server_ignores_range() {
        let total = 900_000usize;
        let (url, _) = spawn_test_server(total, 16 * 1024, 6, false).await;
        let dir = test_dir();
        let save_path = dir.join("file.bin");
        let engine = Arc::new(Engine::new());
        engine.lock().config.max_threads = 1;
        let first_token = insert_test_task(&engine, "restart-1", &url, &save_path, 0);

        tokio::spawn(run_worker(engine.clone(), "restart-1".into(), first_token.clone()));
        tokio::time::sleep(Duration::from_millis(220)).await;
        {
            let mut inner = engine.lock();
            let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == "restart-1").unwrap();
            first_token.store(true, Ordering::SeqCst);
            entry.task.status = "paused".to_string();
        }
        tokio::time::sleep(Duration::from_millis(160)).await;
        let partial_len = std::fs::metadata(part_path_for(&save_path)).unwrap().len();
        assert!(partial_len > 0 && partial_len < total as u64);

        let second_token = Arc::new(AtomicBool::new(false));
        {
            let mut inner = engine.lock();
            let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == "restart-1").unwrap();
            entry.cancel = second_token.clone();
            entry.task.status = "downloading".to_string();
        }
        tokio::spawn(run_worker(engine.clone(), "restart-1".into(), second_token));

        let finished = wait_for_status(&engine, "restart-1", "completed", 12_000).await;
        assert_eq!(finished.downloaded, total as u64);
        verify_bytes(&save_path, total);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn segmented_download_pauses_and_resumes_each_segment() {
        let total = 4_000_000usize;
        let (url, range_requests) = spawn_test_server(total, 16 * 1024, 25, true).await;
        let dir = test_dir();
        let save_path = dir.join("file.bin");
        let part_path = part_path_for(&save_path);
        let meta_path = meta_path_for(&part_path);
        let engine = Arc::new(Engine::new());
        engine.lock().config.max_threads = 4;
        let first_token = insert_test_task(&engine, "segment-1", &url, &save_path, 0);

        tokio::spawn(run_worker(engine.clone(), "segment-1".into(), first_token.clone()));
        tokio::time::sleep(Duration::from_millis(360)).await;
        {
            let mut inner = engine.lock();
            let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == "segment-1").unwrap();
            first_token.store(true, Ordering::SeqCst);
            entry.task.status = "paused".to_string();
            entry.task.speed = 0;
            entry.task.eta = 0;
        }
        tokio::time::sleep(Duration::from_millis(260)).await;

        let paused = snapshot(&engine, "segment-1").unwrap();
        assert_eq!(paused.status, "paused");
        assert!(paused.downloaded > 0 && paused.downloaded < total as u64);
        assert!(meta_path.exists(), "segmented downloads should keep a resumable sidecar");
        let meta: PartMeta =
            serde_json::from_slice(&std::fs::read(&meta_path).unwrap()).unwrap();
        assert_eq!(meta.segments.len(), 4 * SEGMENT_OVERSUBSCRIBE);
        let saved = meta.downloaded();
        assert!(saved > 0 && saved < total as u64);
        assert_eq!(std::fs::metadata(&part_path).unwrap().len(), total as u64);
        assert!(!save_path.exists());

        let second_token = Arc::new(AtomicBool::new(false));
        {
            let mut inner = engine.lock();
            let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == "segment-1").unwrap();
            entry.cancel = second_token.clone();
            entry.task.status = "downloading".to_string();
        }
        tokio::spawn(run_worker(engine.clone(), "segment-1".into(), second_token));

        let finished = wait_for_status(&engine, "segment-1", "completed", 15_000).await;
        assert!(range_requests.load(Ordering::SeqCst) > 4);
        assert_eq!(finished.downloaded, total as u64);
        assert!(save_path.exists());
        assert!(!part_path.exists());
        assert!(!meta_path.exists());
        verify_bytes(&save_path, total);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn adopts_content_disposition_filename_for_opaque_url() {
        let body = b"PK\x03\x04tidevane-zip-fixture".to_vec();
        let url = spawn_header_named_server(body.clone(), "attachment; filename=\"tauri-dev.zip\"").await;
        let dir = test_dir();
        let save_path = dir.join("dev");
        let engine = Arc::new(Engine::new());
        let token = insert_test_task(&engine, "named-1", &url, &save_path, 0);
        {
            let mut inner = engine.lock();
            let entry = inner.tasks.iter_mut().find(|entry| entry.task.id == "named-1").unwrap();
            entry.task.filename = "dev".to_string();
        }

        tokio::spawn(run_worker(engine.clone(), "named-1".into(), token));
        let task = wait_for_status(&engine, "named-1", "completed", 10_000).await;
        let expected_path = dir.join("tauri-dev.zip");

        assert_eq!(task.filename, "tauri-dev.zip");
        assert_eq!(PathBuf::from(&task.save_path), expected_path);
        assert_eq!(std::fs::read(&expected_path).unwrap(), body);
        assert!(!save_path.exists());
        assert!(!part_path_for(&save_path).exists());
        let _ = std::fs::remove_dir_all(dir);
    }
}
