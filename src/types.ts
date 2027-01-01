import type { Language } from './lib/i18n';

export type TaskStatus = 'queued' | 'downloading' | 'paused' | 'completed' | 'failed';

export interface DownloadTask {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  source: string;
  totalSize: number;
  downloaded: number;
  status: TaskStatus;
  speed: number;
  eta: number;
  error?: string | null;
  createdAt: string;
  completedAt?: string | null;
}

export type Page = 'downloads' | 'completed' | 'settings';
export type SettingsTab = 'general' | 'download' | 'appearance' | 'about';

export interface AppSettings {
  saveDir: string;
  maxConcurrent: number;
  maxThreads: number;
  speedLimitKbps: number;
  resumeEnabled: boolean;
  autoRetry: boolean;
  autoOpenFolder: boolean;
  clipboardWatch: boolean;
  notifyOnComplete: boolean;
  accent: string;
  compact: boolean;
  reduceMotion: boolean;
  language: Language;
  languageChosen: boolean;
}

export const MAX_THREADS_MIN = 1;
export const MAX_THREADS_MAX = 64;
export const DEFAULT_MAX_THREADS = 32;

export interface ClipboardNotice {
  url: string;
}

export interface CompletionNotice {
  id: string;
  filename: string;
  savePath: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  saveDir: '',
  maxConcurrent: 3,
  maxThreads: DEFAULT_MAX_THREADS,
  speedLimitKbps: 0,
  resumeEnabled: true,
  autoRetry: true,
  autoOpenFolder: false,
  clipboardWatch: true,
  notifyOnComplete: true,
  accent: '#3d5afe',
  compact: false,
  reduceMotion: false,
  language: 'en',
  languageChosen: false,
};

export const ACCENT_PRESETS = [
  { id: 'klein', value: '#3d5afe' },
  { id: 'iris', value: '#7c5cff' },
  { id: 'turquoise', value: '#0ea5a6' },
  { id: 'emerald', value: '#16a36a' },
  { id: 'amber', value: '#f08a24' },
  { id: 'coral', value: '#e5484d' },
  { id: 'magenta', value: '#d946a3' },
  { id: 'teal', value: '#0b8ce9' },
] as const;
