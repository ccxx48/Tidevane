import type { Language } from './i18n';

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ZH_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  const digits = index === 0 ? 0 : value >= 100 ? 1 : decimals;
  return `${value.toFixed(digits)} ${units[index]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSecond, 1)}/s`;
}

export function formatEta(seconds: number, lang: Language = 'en'): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return lang === 'zh' ? `${h} 小时 ${m} 分` : `${h}h ${m}m`;
  }
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDateLabel(iso?: string | null, lang: Language = 'en'): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = date.getTime();
  const hm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (lang === 'zh') {
    if (time >= startOfToday) return `今天 ${hm}`;
    if (time >= startOfToday - 86_400_000) return `昨天 ${hm}`;
    return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${hm}`;
  }
  if (time >= startOfToday) return `Today ${hm}`;
  if (time >= startOfToday - 86_400_000) return `Yesterday ${hm}`;
  return `${EN_MONTHS[date.getMonth()]} ${date.getDate()}, ${hm}`;
}

export function todayLabel(lang: Language = 'en'): string {
  const now = new Date();
  if (lang === 'zh') {
    return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${ZH_WEEKDAYS[now.getDay()]}`;
  }
  return `${EN_MONTHS[now.getMonth()]} ${now.getDate()} · ${EN_WEEKDAYS[now.getDay()]}`;
}

export function normalizeUrl(value: string): string {
  return value.trim().replace(/\\&/g, '&');
}

export function isLikelyUrl(value: string): boolean {
  const trimmed = normalizeUrl(value);
  if (!trimmed) return false;
  return /^https?:\/\/[^\s]+$/i.test(trimmed);
}

export interface FileKind {
  key: 'archive' | 'video' | 'audio' | 'image' | 'document' | 'app' | 'other';
  icon: string;
}

const EXT_MAP: Record<string, FileKind> = {};

function register(exts: string[], kind: FileKind) {
  exts.forEach((ext) => {
    EXT_MAP[ext] = kind;
  });
}

register(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso'], {
  key: 'archive',
  icon: 'archive',
});
register(['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'm4v', 'ts'], {
  key: 'video',
  icon: 'video',
});
register(['mp3', 'flac', 'wav', 'aac', 'm4a', 'ogg', 'ape', 'opus'], {
  key: 'audio',
  icon: 'music',
});
register(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'tiff', 'psd', 'ai', 'fig'], {
  key: 'image',
  icon: 'image',
});
register(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'epub', 'csv', 'json'], {
  key: 'document',
  icon: 'fileText',
});
register(['exe', 'msi', 'dmg', 'pkg', 'apk', 'deb', 'rpm', 'appimage'], {
  key: 'app',
  icon: 'package',
});

const OTHER_KIND: FileKind = { key: 'other', icon: 'file' };

export function getFileKind(filename: string): FileKind {
  const dot = filename.lastIndexOf('.');
  if (dot < 0) return OTHER_KIND;
  return EXT_MAP[filename.slice(dot + 1).toLowerCase()] ?? OTHER_KIND;
}

export function fileBaseName(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(0, dot) : filename;
}

export function clipMiddle(text: string, max = 46): string {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) * 0.62);
  const tail = max - 1 - head;
  return `${text.slice(0, head)}…${text.slice(-tail)}`;
}
