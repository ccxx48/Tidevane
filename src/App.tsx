import { type MouseEvent as ReactMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './components/Icon';
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu';
import { FolderDialog, Modal, ToastHost, type ToastItem } from './components/controls';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { CompletedPage } from './pages/CompletedPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { SettingsPage } from './pages/SettingsPage';
import { bridge, isDesktop } from './lib/bridge';
import { normalizeUrl } from './lib/format';
import {
  APP_NAME,
  createI18n,
  I18nContext,
  localizeError,
  type Language,
} from './lib/i18n';
import {
  DEFAULT_MAX_THREADS,
  DEFAULT_SETTINGS,
  MAX_THREADS_MAX,
  MAX_THREADS_MIN,
  type AppSettings,
  type ClipboardNotice,
  type CompletionNotice,
  type DownloadTask,
  type Page,
  type TaskStatus,
} from './types';

const SETTINGS_KEY = 'tidevane.settings.v1';

function normalizeSettings(parsed: Partial<AppSettings> | null): AppSettings {
  if (!parsed) return { ...DEFAULT_SETTINGS };
  const parsedThreads = typeof parsed.maxThreads === 'number' && Number.isFinite(parsed.maxThreads)
    ? parsed.maxThreads
    : DEFAULT_MAX_THREADS;
  return {
    ...DEFAULT_SETTINGS,
    ...parsed,
    saveDir: typeof parsed.saveDir === 'string' ? parsed.saveDir : '',
    maxThreads: Math.min(MAX_THREADS_MAX, Math.max(MAX_THREADS_MIN, Math.round(parsedThreads))),
    accent: /^#[0-9a-fA-F]{6}$/.test(parsed.accent ?? '') ? (parsed.accent as string).toLowerCase() : DEFAULT_SETTINGS.accent,
    language: parsed.language === 'zh' ? 'zh' : 'en',
    languageChosen: parsed.languageChosen === true,
  };
}

function loadSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(raw) as Partial<AppSettings>);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function extractDownloadUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"'`]+/i);
  if (!match) return null;
  const raw = normalizeUrl(match[0]).replace(/[)\]}>,.;!?，。；！？：、）》】]+$/u, '');
  try {
    const parsed = new URL(raw);
    if (!/^https?:$/.test(parsed.protocol)) return null;
    return raw;
  } catch {
    return null;
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fallback below */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const [page, setPage] = useState<Page>('downloads');
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [defaultDir, setDefaultDir] = useState('');
  const [adding, setAdding] = useState(false);
  const [folderOpen, setFolderOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [engineOnline, setEngineOnline] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [clipboardNotice, setClipboardNotice] = useState<ClipboardNotice | null>(null);
  const [clipboardBusy, setClipboardBusy] = useState(false);
  const [completions, setCompletions] = useState<CompletionNotice[]>([]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; canScrollTop: boolean } | null>(null);
  const [focusSignal, setFocusSignal] = useState(0);

  const i18n = useMemo(() => createI18n(settings.language), [settings.language]);
  const { t, lang } = i18n;

  const toastSeq = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevStatuses = useRef<Map<string, TaskStatus>>(new Map());
  const statusFeedReady = useRef(false);
  const completionTimers = useRef<number[]>([]);
  const dismissedClipboard = useRef<string | null>(null);
  const pasteDownloadRef = useRef<() => void>(() => {});

  const describeError = (err: unknown) => localizeError(lang, err);

  const pushToast = useCallback((tone: ToastItem['tone'], title: string, detail?: string) => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 3800);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await bridge.listTasks();
      setTasks(list);
      setEngineOnline(true);
    } catch (err) {
      setEngineOnline(false);
      throw err;
    }
  }, []);

  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const handleRefreshTasks = useCallback(() => {
    void refresh()
      .then(() => pushToast('info', t('app.refreshed'), t('app.refreshedDetail')))
      .catch((err) => pushToast('error', t('app.refreshFailed'), describeError(err)));
  }, [refresh, pushToast, t, lang]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || Boolean(target?.isContentEditable);
      if (event.key === 'F5') {
        event.preventDefault();
        handleRefreshTasks();
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v' && !editing) {
        event.preventDefault();
        pasteDownloadRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleRefreshTasks]);

  /* Initial boot: default directory + first task snapshot + polling loop */
  useEffect(() => {
    let alive = true;
    bridge
      .getDefaultDownloadDir()
      .then((dir) => {
        if (!alive) return;
        setDefaultDir(dir);
        setSettings((prev) => (prev.saveDir ? prev : { ...prev, saveDir: dir }));
      })
      .catch(() => {
        /* the engine error banner covers backend failures */
      });

    const poll = async () => {
      try {
        const list = await bridge.listTasks();
        if (!alive) return;
        setTasks(list);
        setEngineOnline(true);
      } catch {
        if (alive) setEngineOnline(false);
      }
    };
    void poll();
    const timer = window.setInterval(poll, 250);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  /* Watch the clipboard for freshly copied http(s) links and surface them in the corner */
  useEffect(() => {
    if (!settings.clipboardWatch) {
      setClipboardNotice(null);
      return;
    }
    let alive = true;
    let baseline = true;
    let lastText = '';
    let inFlight = false;
    const poll = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const text = await bridge.readClipboardText();
        if (!alive) return;
        if (baseline) {
          baseline = false;
          lastText = text;
          return;
        }
        if (text === lastText) return;
        lastText = text;
        const url = extractDownloadUrl(text);
        if (!url) {
          dismissedClipboard.current = null;
          return;
        }
        if (url !== dismissedClipboard.current) {
          setClipboardNotice({ url });
        }
      } catch {
        /* clipboard may be locked by another app for a moment */
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 900);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [settings.clipboardWatch]);

  useEffect(
    () => () => {
      completionTimers.current.forEach((timer) => window.clearTimeout(timer));
      completionTimers.current = [];
    },
    [],
  );

  /* Persist settings locally and reflect visual preferences on the root element */
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage may be unavailable in private webviews */
    }
  }, [settings]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', settings.accent);
    root.dataset.compact = String(settings.compact);
    root.dataset.reduceMotion = String(settings.reduceMotion);
  }, [settings.accent, settings.compact, settings.reduceMotion]);

  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = APP_NAME;
  }, [lang]);

  /* Push engine-related settings to the Rust backend */
  useEffect(() => {
    void bridge
      .setEngineConfig({
        maxConcurrent: settings.maxConcurrent,
        maxThreads: settings.maxThreads,
        speedLimitKbps: settings.speedLimitKbps,
        resumeEnabled: settings.resumeEnabled,
        autoRetry: settings.autoRetry,
      })
      .catch(() => {
        /* non-fatal: the engine still runs with its previous configuration */
      });
  }, [
    settings.maxConcurrent,
    settings.maxThreads,
    settings.speedLimitKbps,
    settings.resumeEnabled,
    settings.autoRetry,
  ]);

  /* Open the folder / show a corner notice once when a task transitions into completed */
  useEffect(() => {
    const previous = prevStatuses.current;
    if (statusFeedReady.current) {
      for (const task of tasks) {
        const before = previous.get(task.id);
        if (task.status === 'completed' && before && before !== 'completed') {
          if (settings.autoOpenFolder) {
            void bridge.openInFolder(task.savePath).catch(() => {
              pushToast('error', t('app.cantOpenFolder'), t('app.completionOpenFailed'));
            });
          }
          if (settings.notifyOnComplete) {
            const noticeId = `${task.id}-${Date.now()}-${toastSeq.current++}`;
            setCompletions((prev) => [
              ...prev.slice(-2),
              { id: noticeId, filename: task.filename, savePath: task.savePath },
            ]);
            const timer = window.setTimeout(() => {
              setCompletions((prev) => prev.filter((notice) => notice.id !== noticeId));
              completionTimers.current = completionTimers.current.filter((item) => item !== timer);
            }, 6500);
            completionTimers.current.push(timer);
          }
        }
      }
    }
    prevStatuses.current = new Map(tasks.map((task) => [task.id, task.status]));
    if (tasks.length > 0) statusFeedReady.current = true;
  }, [tasks, settings.autoOpenFolder, settings.notifyOnComplete, pushToast, t]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    setContextMenu(null);
  }, [page]);

  const activeTasks = useMemo(
    () =>
      tasks
        .filter((task) => task.status !== 'completed')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [tasks],
  );

  const completedTasks = useMemo(
    () =>
      tasks
        .filter((task) => task.status === 'completed')
        .sort(
          (a, b) => new Date(b.completedAt ?? b.createdAt).getTime() - new Date(a.completedAt ?? a.createdAt).getTime(),
        ),
    [tasks],
  );

  /* ------------------------------ actions ------------------------------ */

  const handleAdd = async (url: string): Promise<string | null> => {
    setAdding(true);
    try {
      const cleanUrl = normalizeUrl(url);
      let dir = settings.saveDir;
      if (!dir) {
        dir = defaultDir || (await bridge.getDefaultDownloadDir());
        setDefaultDir(dir);
        setSettings((prev) => ({ ...prev, saveDir: dir }));
      }
      const task = await bridge.addDownload(cleanUrl, dir);
      await refresh();
      pushToast('success', t('app.queued'), task.filename);
      return null;
    } catch (err) {
      return describeError(err);
    } finally {
      setAdding(false);
    }
  };

  const handleClipboardDismiss = () => {
    if (clipboardNotice) dismissedClipboard.current = clipboardNotice.url;
    setClipboardNotice(null);
  };

  const handleClipboardDownload = async () => {
    if (!clipboardNotice || clipboardBusy) return;
    const url = clipboardNotice.url;
    dismissedClipboard.current = url;
    setClipboardBusy(true);
    try {
      const error = await handleAdd(url);
      if (error) {
        pushToast('error', t('app.cantAdd'), error);
      } else {
        setClipboardNotice(null);
        setPage('downloads');
      }
    } finally {
      setClipboardBusy(false);
    }
  };

  const handlePause = (id: string) => {
    void bridge
      .pauseDownload(id)
      .then(refresh)
      .catch((err) => pushToast('error', t('app.pauseFailed'), describeError(err)));
  };

  const handleResume = (id: string) => {
    void bridge
      .resumeDownload(id)
      .then(refresh)
      .catch((err) => pushToast('error', t('app.resumeFailed'), describeError(err)));
  };

  const handleRetry = (id: string) => {
    void bridge
      .retryDownload(id)
      .then(() => {
        pushToast('info', t('app.reconnecting'), t('app.reconnectingDetail'));
        return refresh();
      })
      .catch((err) => pushToast('error', t('app.retryFailed'), describeError(err)));
  };

  const handleRemoveActive = (id: string) => {
    const task = activeTasks.find((item) => item.id === id);
    void bridge
      .removeDownload(id)
      .then(() => {
        if (task) {
          const wasRunning = task.status === 'downloading' || task.status === 'queued';
          pushToast(
            wasRunning ? 'info' : 'success',
            wasRunning ? t('app.downloadCancelled') : t('app.taskRemoved'),
            wasRunning ? t('app.tempCleared') : task.filename,
          );
        }
        return refresh();
      })
      .catch((err) => pushToast('error', t('app.removeFailed'), describeError(err)));
  };

  const handleRemoveCompleted = (task: DownloadTask) => {
    void bridge
      .removeDownload(task.id)
      .then(() => {
        pushToast('success', t('app.recordRemoved'), t('app.localFileKept'));
        return refresh();
      })
      .catch((err) => pushToast('error', t('app.removeFailed'), describeError(err)));
  };

  const confirmClearCompleted = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      const ids = completedTasks.map((task) => task.id);
      await Promise.all(ids.map((id) => bridge.removeDownload(id)));
      setClearOpen(false);
      await refresh();
      pushToast('success', t('app.historyCleared'), t('app.filesKept'));
    } catch (err) {
      pushToast('error', t('app.clearFailed'), describeError(err));
    } finally {
      setClearing(false);
    }
  };

  const handleOpenFolder = (task: DownloadTask) => {
    void bridge
      .openInFolder(task.savePath)
      .then(() => {
        if (!isDesktop) pushToast('info', t('app.locatedInFolder'), task.filename);
      })
      .catch((err) => pushToast('error', t('app.cantOpenFolder'), describeError(err)));
  };

  const handleCompletionOpen = (notice: CompletionNotice) => {
    setCompletions((prev) => prev.filter((item) => item.id !== notice.id));
    void bridge
      .openInFolder(notice.savePath)
      .then(() => {
        if (!isDesktop) pushToast('info', t('app.locatedInFolder'), notice.filename);
      })
      .catch((err) => pushToast('error', t('app.cantOpenFolder'), describeError(err)));
  };

  const handleCompletionDismiss = (id: string) => {
    setCompletions((prev) => prev.filter((notice) => notice.id !== id));
  };

  const handleCopyLink = (task: DownloadTask) => {
    /* Copying from inside the app should not re-trigger the clipboard watcher. */
    dismissedClipboard.current = task.url;
    void copyText(task.url).then((ok) => {
      if (ok) pushToast('success', t('app.linkCopied'), t('app.linkCopiedDetail'));
      else pushToast('error', t('app.copyFailed'), t('app.tryAgain'));
    });
  };

  const handleConfirmFolder = async (path: string) => {
    const resolved = await bridge.ensureDirectory(path);
    setSettings((prev) => ({ ...prev, saveDir: resolved }));
    setFolderOpen(false);
    pushToast('success', t('app.saveDirUpdated'), resolved);
  };

  const handleOpenConfigDir = () => {
    void bridge
      .openConfigDir()
      .then(() => {
        setPage('settings');
        if (!isDesktop) pushToast('info', t('app.demoMode'), t('app.demoConfigDir'));
      })
      .catch((err) => pushToast('error', t('app.cantOpenDir'), describeError(err)));
  };

  const handleWindowControl = (action: 'minimize' | 'toggleMaximize' | 'close') => {
    if (!isDesktop) {
      pushToast('info', t('app.windowControls'), t('app.windowControlsDetail'));
      return;
    }
    void bridge
      .windowControl(action)
      .then((result) => {
        if (action === 'toggleMaximize') setMaximized(Boolean(result));
      })
      .catch((err) => pushToast('error', t('app.windowFailed'), describeError(err)));
  };

  const saveDir = settings.saveDir || defaultDir;

  const handleOpenSaveFolder = () => {
    if (!saveDir) {
      pushToast('info', t('app.noSaveDir'), t('app.noSaveDirDetail'));
      return;
    }
    void bridge
      .openInFolder(saveDir)
      .then(() => {
        if (!isDesktop) pushToast('info', t('app.openedDownloads'), saveDir);
      })
      .catch((err) => pushToast('error', t('app.cantOpenFolder'), describeError(err)));
  };

  const handlePasteAndDownload = async () => {
    try {
      const text = await bridge.readClipboardText();
      const url = extractDownloadUrl(text);
      if (!url) {
        pushToast('info', t('app.noClipboardLink'), t('app.noClipboardLinkDetail'));
        return;
      }
      dismissedClipboard.current = url;
      setClipboardNotice(null);
      setPage('downloads');
      const error = await handleAdd(url);
      if (error) pushToast('error', t('app.cantAdd'), error);
    } catch (err) {
      pushToast('error', t('app.cantReadClipboard'), describeError(err));
    }
  };
  pasteDownloadRef.current = () => {
    void handlePasteAndDownload();
  };

  const chooseLanguage = (language: Language) => {
    setSettings((prev) => ({ ...prev, language, languageChosen: true }));
  };

  const contextMenuItems: ContextMenuItem[] = [
    {
      id: 'paste-download',
      label: t('ctx.pasteDownload'),
      icon: 'clipboard',
      shortcut: 'Ctrl+Shift+V',
      disabled: adding,
      onSelect: handlePasteAndDownload,
    },
    {
      id: 'new-download',
      label: t('ctx.newDownload'),
      icon: 'plus',
      onSelect: () => {
        setPage('downloads');
        setFocusSignal((value) => value + 1);
      },
    },
    {
      id: 'refresh',
      label: t('ctx.refresh'),
      icon: 'refresh',
      shortcut: 'F5',
      onSelect: handleRefreshTasks,
    },
    { id: 'sep-1', separator: true },
    {
      id: 'open-folder',
      label: t('ctx.openFolder'),
      icon: 'folderOpen',
      disabled: !saveDir,
      onSelect: handleOpenSaveFolder,
    },
    {
      id: 'scroll-top',
      label: t('ctx.scrollTop'),
      icon: 'arrowUp',
      disabled: !contextMenu?.canScrollTop,
      onSelect: () => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }),
    },
    { id: 'sep-2', separator: true },
    {
      id: 'compact',
      label: t('ctx.compact'),
      checked: settings.compact,
      onSelect: () => setSettings((prev) => ({ ...prev, compact: !prev.compact })),
    },
    {
      id: 'settings',
      label: t('ctx.settings'),
      icon: 'sliders',
      onSelect: () => setPage('settings'),
    },
  ];

  const handleContentContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as Element | null;
    if (target?.closest('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      canScrollTop: (scrollRef.current?.scrollTop ?? 0) > 8,
    });
  };

  return (
    <I18nContext.Provider value={i18n}>
      <div className="app-shell">
        <Sidebar
          page={page}
          onNavigate={setPage}
          activeCount={activeTasks.length}
          completedCount={completedTasks.length}
          maxConcurrent={settings.maxConcurrent}
          maxThreads={settings.maxThreads}
          speedLimitKbps={settings.speedLimitKbps}
          saveDir={saveDir}
        />

        <div className="main">
          <TitleBar page={page} maximized={maximized} onControl={handleWindowControl} />
          {!engineOnline && (
            <div className="engine-banner" role="alert">
              <Icon name="alert" size={15} />
              <span>{t('engine.banner')}</span>
              <button type="button" className="link-btn" onClick={() => void refresh().catch(() => undefined)}>
                {t('engine.reconnect')}
              </button>
            </div>
          )}
          <main className="content-scroll" ref={scrollRef} onContextMenu={handleContentContextMenu}>
            {page === 'downloads' && (
              <DownloadsPage
                key="downloads"
                tasks={activeTasks}
                saveDir={saveDir}
                compact={settings.compact}
                adding={adding}
                onAdd={handleAdd}
                onPause={handlePause}
                onResume={handleResume}
                onRemove={handleRemoveActive}
                onRetry={handleRetry}
                onOpenFolder={handleOpenFolder}
                onCopyLink={handleCopyLink}
                onChangeFolder={() => setFolderOpen(true)}
                focusSignal={focusSignal}
              />
            )}
            {page === 'completed' && (
              <CompletedPage
                key="completed"
                tasks={completedTasks}
                onOpenFolder={handleOpenFolder}
                onRemove={handleRemoveCompleted}
                onClearAll={() => setClearOpen(true)}
                onGoDownloads={() => setPage('downloads')}
              />
            )}
            {page === 'settings' && (
              <SettingsPage
                key="settings"
                settings={settings}
                defaultDir={defaultDir}
                onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
                onChangeFolder={() => setFolderOpen(true)}
                onOpenConfigDir={handleOpenConfigDir}
                onToast={pushToast}
              />
            )}
          </main>
        </div>

        <FolderDialog
          open={folderOpen}
          current={saveDir}
          defaultDir={defaultDir}
          onClose={() => setFolderOpen(false)}
          onConfirm={handleConfirmFolder}
        />

        <Modal
          open={clearOpen}
          title={t('clear.title')}
          description={t('clear.description', { count: completedTasks.length })}
          icon="trash"
          onClose={() => {
            if (!clearing) setClearOpen(false);
          }}
        >
          <div className="modal-actions modal-actions-plain">
            <button type="button" className="btn btn-secondary" disabled={clearing} onClick={() => setClearOpen(false)}>
              {t('controls.cancel')}
            </button>
            <button type="button" className="btn btn-danger" disabled={clearing} onClick={() => void confirmClearCompleted()}>
              {clearing ? t('clear.cancelling') : t('clear.confirm')}
            </button>
          </div>
        </Modal>

        <ContextMenu
          open={Boolean(contextMenu)}
          x={contextMenu?.x ?? 0}
          y={contextMenu?.y ?? 0}
          items={contextMenuItems}
          onClose={closeContextMenu}
        />

        {!settings.languageChosen && (
          <div className="language-prompt" role="dialog" aria-labelledby="language-prompt-title">
            <span className="language-prompt-badge">
              <Icon name="globe" size={18} />
            </span>
            <div className="language-prompt-body">
              <strong id="language-prompt-title">{t('language.title')}</strong>
              <p>{t('language.subtitle')}</p>
              <div className="language-prompt-options">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => chooseLanguage('en')}>
                  {t('language.english')}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => chooseLanguage('zh')}>
                  {t('language.chinese')}
                </button>
              </div>
            </div>
            <button
              type="button"
              className="corner-pop-close"
              aria-label={t('language.close')}
              onClick={() => chooseLanguage('en')}
            >
              <Icon name="x" size={13} />
            </button>
          </div>
        )}

        <ToastHost
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((toast) => toast.id !== id))}
          clipboard={clipboardNotice}
          clipboardBusy={clipboardBusy}
          onClipboardDownload={() => void handleClipboardDownload()}
          onClipboardDismiss={handleClipboardDismiss}
          completions={completions}
          onCompletionOpen={handleCompletionOpen}
          onCompletionDismiss={handleCompletionDismiss}
        />
      </div>
    </I18nContext.Provider>
  );
}
