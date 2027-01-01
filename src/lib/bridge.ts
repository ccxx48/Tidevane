import { invoke } from '@tauri-apps/api/core';
import type { DownloadTask } from '../types';

export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const MB = 1024 * 1024;

/* ------------------------------------------------------------------ */
/*  Desktop bridge (Tauri 2 / Rust)                                    */
/* ------------------------------------------------------------------ */

export const desktopBridge = {
  listTasks: () => invoke<DownloadTask[]>('list_tasks'),
  addDownload: (url: string, saveDir: string) => invoke<DownloadTask>('add_download', { url, saveDir }),
  pauseDownload: (id: string) => invoke<void>('pause_download', { id }),
  resumeDownload: (id: string) => invoke<void>('resume_download', { id }),
  removeDownload: (id: string) => invoke<void>('remove_download', { id }),
  retryDownload: (id: string) => invoke<void>('retry_download', { id }),
  openInFolder: (path: string) => invoke<void>('open_in_folder', { path }),
  getDefaultDownloadDir: () => invoke<string>('get_default_download_dir'),
  ensureDirectory: (path: string) => invoke<string>('ensure_directory', { path }),
  openConfigDir: () => invoke<void>('open_config_dir'),
  setEngineConfig: (config: {
    maxConcurrent: number;
    maxThreads: number;
    speedLimitKbps: number;
    resumeEnabled: boolean;
    autoRetry: boolean;
  }) => invoke<void>('set_engine_config', config),
  readClipboardText: () => invoke<string>('read_clipboard_text'),
  windowControl: (action: 'minimize' | 'toggleMaximize' | 'close') =>
    invoke<boolean | void>(`window_${action === 'toggleMaximize' ? 'toggle_maximize' : action}`),
};

/* ------------------------------------------------------------------ */
/*  Browser demo bridge — lets the UI run and be previewed in Vite     */
/* ------------------------------------------------------------------ */

const MOCK_DIR = 'C:\\Users\\ccxx48\\Downloads';
const now = Date.now();
const minutesAgo = (m: number) => new Date(now - m * 60_000).toISOString();

const mockTasks: DownloadTask[] = [
  {
    id: 'demo-1',
    url: 'https://cdn.uistore.design/packs/design-system-2026.zip',
    filename: 'Design-System-2026-Bundle.zip',
    savePath: `${MOCK_DIR}\\Design-System-2026-Bundle.zip`,
    source: 'cdn.uistore.design',
    totalSize: 2580 * MB,
    downloaded: 812 * MB,
    status: 'downloading',
    speed: 12.4 * MB,
    eta: 140,
    error: null,
    createdAt: minutesAgo(7),
    completedAt: null,
  },
  {
    id: 'demo-2',
    url: 'https://fonts.gstatic.com/noto/sans-sc/NotoSansSC-Family.zip',
    filename: 'Noto-Sans-SC-Family.zip',
    savePath: `${MOCK_DIR}\\Noto-Sans-SC-Family.zip`,
    source: 'fonts.gstatic.com',
    totalSize: 684 * MB,
    downloaded: 148 * MB,
    status: 'downloading',
    speed: 5.8 * MB,
    eta: 92,
    error: null,
    createdAt: minutesAgo(14),
    completedAt: null,
  },
  {
    id: 'demo-3',
    url: 'https://archive.org/download/coastline-ambience/coastline-lossless.flac',
    filename: 'Coastline-Ambience-Lossless.flac',
    savePath: `${MOCK_DIR}\\Coastline-Ambience-Lossless.flac`,
    source: 'archive.org',
    totalSize: 612 * MB,
    downloaded: 242 * MB,
    status: 'paused',
    speed: 0,
    eta: 0,
    error: null,
    createdAt: minutesAgo(31),
    completedAt: null,
  },
  {
    id: 'demo-4',
    url: 'https://download.postgresql.org/pub/binary/v17/windows/postgresql-17-windows-x64.exe',
    filename: 'PostgreSQL-17-Windows-x64.exe',
    savePath: `${MOCK_DIR}\\PostgreSQL-17-Windows-x64.exe`,
    source: 'download.postgresql.org',
    totalSize: 318 * MB,
    downloaded: 18.2 * MB,
    status: 'failed',
    speed: 0,
    eta: 0,
    error: '连接超时，服务器在 15 秒内没有响应',
    createdAt: minutesAgo(46),
    completedAt: null,
  },
  {
    id: 'demo-5',
    url: 'https://github.com/lumen-launcher/Lumen/releases/download/v1.3.5/Lumen-Setup-1.3.5.exe',
    filename: 'Lumen-Setup-1.3.5.exe',
    savePath: `${MOCK_DIR}\\Lumen-Setup-1.3.5.exe`,
    source: 'github.com',
    totalSize: 92.4 * MB,
    downloaded: 92.4 * MB,
    status: 'completed',
    speed: 0,
    eta: 0,
    error: null,
    createdAt: minutesAgo(96),
    completedAt: minutesAgo(72),
  },
  {
    id: 'demo-6',
    url: 'https://cdn.cityguides.example/changsha/issue-12.pdf',
    filename: 'City-Guide-Changsha.pdf',
    savePath: `${MOCK_DIR}\\City-Guide-Changsha.pdf`,
    source: 'cdn.cityguides.example',
    totalSize: 24.6 * MB,
    downloaded: 24.6 * MB,
    status: 'completed',
    speed: 0,
    eta: 0,
    error: null,
    createdAt: minutesAgo(1260),
    completedAt: minutesAgo(1245),
  },
  {
    id: 'demo-7',
    url: 'https://cdn.uistore.design/packs/launch-week-visuals.zip',
    filename: 'Launch-Week-Visuals.zip',
    savePath: `${MOCK_DIR}\\Launch-Week-Visuals.zip`,
    source: 'cdn.uistore.design',
    totalSize: 184 * MB,
    downloaded: 184 * MB,
    status: 'completed',
    speed: 0,
    eta: 0,
    error: null,
    createdAt: minutesAgo(2880),
    completedAt: minutesAgo(2850),
  },
];

const mockBaseSpeed = new Map<string, number>([
  ['demo-1', 12.4 * MB],
  ['demo-2', 5.8 * MB],
]);

let mockTimer: ReturnType<typeof setInterval> | null = null;

function tickMock() {
  let changed = false;
  for (const task of mockTasks) {
    if (task.status !== 'downloading') continue;
    const base = mockBaseSpeed.get(task.id) ?? 4 * MB;
    const speed = base * (0.93 + Math.random() * 0.14);
    task.speed = speed;
    task.downloaded = Math.min(task.totalSize, task.downloaded + speed * 0.5);
    task.eta = speed > 0 ? Math.max(1, Math.round((task.totalSize - task.downloaded) / speed)) : 0;
    if (task.downloaded >= task.totalSize) {
      task.status = 'completed';
      task.completedAt = new Date().toISOString();
      task.speed = 0;
      task.eta = 0;
      changed = true;
    }
  }
  return changed;
}

function ensureMockTimer() {
  if (mockTimer) return;
  mockTimer = setInterval(tickMock, 500);
}

function mockId() {
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function filenameFromDisposition(input: string): string | null {
  const match = input.match(/filename\*?=(?:"([^"]+)"|([^;]+))/i);
  if (!match) return null;
  let raw = (match[1] ?? match[2] ?? '').trim();
  if (/^utf-8''/i.test(raw)) raw = raw.slice(7);
  try {
    raw = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  const cleaned = raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : null;
}

function filenameFromUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('链接格式不正确，请输入完整的 http 或 https 地址');
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    throw new Error('仅支持 http 和 https 协议的下载链接');
  }
  const raw = parsed.pathname.split('/').filter(Boolean).pop() ?? '';
  let pathName = raw;
  try {
    pathName = decodeURIComponent(raw);
  } catch {
    /* keep raw */
  }
  pathName = pathName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  const pathHasExt = /\.[^./\\]+$/.test(pathName);

  let queryName: string | null = null;
  parsed.searchParams.forEach((value, key) => {
    if (queryName) return;
    const lower = key.toLowerCase();
    let candidate: string | null = null;
    if (['filename', 'file_name', 'fn', 'download_name'].includes(lower)) {
      candidate = value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
    } else {
      candidate = filenameFromDisposition(value);
    }
    if (candidate && candidate !== '.' && candidate !== '..') {
      if (candidate.includes('.') || !queryName) queryName = candidate;
    }
  });

  if (queryName && (!pathHasExt || /\.[^./\\]+$/.test(queryName))) return queryName;
  return pathName || queryName || 'download';
}

function uniquePath(dir: string, filename: string): string {
  const dot = filename.lastIndexOf('.');
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : '';
  const sep = dir.endsWith('\\') || dir.endsWith('/') ? '' : '\\';
  const taken = new Set(mockTasks.map((t) => t.savePath.toLowerCase()));
  let candidate = `${dir}${sep}${filename}`;
  let counter = 1;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${dir}${sep}${stem} (${counter})${ext}`;
    counter += 1;
  }
  return candidate;
}

function ensureMockHooks() {
  if (typeof window === 'undefined') return;
  const w = window as unknown as Record<string, unknown>;
  if (typeof w.__TIDEVANE_MOCK_COMPLETE__ !== 'function') {
    w.__TIDEVANE_MOCK_COMPLETE__ = (id: string) => {
      const task = mockTasks.find((item) => item.id === id);
      if (!task) return;
      task.downloaded = task.totalSize;
      task.status = 'completed';
      task.completedAt = new Date().toISOString();
      task.speed = 0;
      task.eta = 0;
    };
  }
}

export const mockBridge: typeof desktopBridge = {
  async listTasks() {
    ensureMockTimer();
    ensureMockHooks();
    tickMock();
    return mockTasks.map((task) => ({ ...task }));
  },
  async addDownload(url, saveDir) {
    ensureMockTimer();
    const trimmed = url.trim().replace(/\\&/g, '&');
    const filename = filenameFromUrl(trimmed);
    const dir = saveDir || MOCK_DIR;
    const namedSize = filename.match(/^(\d+(?:\.\d+)?)\s*MB\.bin$/i);
    const totalSize = namedSize
      ? Math.round(Number(namedSize[1]) * MB)
      : Math.round((36 + Math.random() * 240) * MB);
    const task: DownloadTask = {
      id: mockId(),
      url: trimmed,
      filename,
      savePath: uniquePath(dir, filename),
      source: new URL(trimmed).hostname,
      totalSize,
      downloaded: 0,
      status: 'queued',
      speed: 0,
      eta: 0,
      error: null,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    mockTasks.unshift(task);
    mockBaseSpeed.set(task.id, (2.8 + Math.random() * 8.2) * MB);
    setTimeout(() => {
      const current = mockTasks.find((t) => t.id === task.id);
      if (current && current.status === 'queued') current.status = 'downloading';
    }, 480);
    return { ...task };
  },
  async pauseDownload(id) {
    const task = mockTasks.find((t) => t.id === id);
    if (task && (task.status === 'downloading' || task.status === 'queued')) {
      task.status = 'paused';
      task.speed = 0;
      task.eta = 0;
    }
  },
  async resumeDownload(id) {
    const task = mockTasks.find((t) => t.id === id);
    if (task && task.status === 'paused') {
      task.status = 'queued';
      setTimeout(() => {
        const current = mockTasks.find((t) => t.id === id);
        if (current && current.status === 'queued') current.status = 'downloading';
      }, 320);
    }
  },
  async removeDownload(id) {
    const index = mockTasks.findIndex((t) => t.id === id);
    if (index >= 0) mockTasks.splice(index, 1);
  },
  async retryDownload(id) {
    const task = mockTasks.find((t) => t.id === id);
    if (task && task.status === 'failed') {
      task.status = 'queued';
      task.downloaded = 0;
      task.error = null;
      task.speed = 0;
      task.eta = 0;
      setTimeout(() => {
        const current = mockTasks.find((t) => t.id === id);
        if (current && current.status === 'queued') current.status = 'downloading';
      }, 480);
    }
  },
  async openInFolder() {
    /* no-op in browser preview */
  },
  async getDefaultDownloadDir() {
    return MOCK_DIR;
  },
  async ensureDirectory(path) {
    const trimmed = path.trim();
    if (!/^([A-Za-z]:[\\/]|\/)/.test(trimmed)) {
      throw new Error('请输入完整的绝对路径，例如 C:\\Users\\你的名字\\Downloads');
    }
    return trimmed.replace(/[\\/]+$/, '');
  },
  async openConfigDir() {
    /* no-op in browser preview */
  },
  async setEngineConfig() {
    /* settings are applied by the mock tick loop where relevant */
  },
  async readClipboardText() {
    const override = (window as unknown as Record<string, unknown>).__TIDEVANE_CLIPBOARD__;
    if (typeof override === 'string') return override;
    try {
      return (await navigator.clipboard?.readText()) ?? '';
    } catch {
      return '';
    }
  },
  async windowControl() {
    return false;
  },
};

export const bridge: typeof desktopBridge = isDesktop ? desktopBridge : mockBridge;
