import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { ActiveTaskCard } from '../components/TaskCard';
import { SpeedChart } from '../components/SpeedChart';
import type { DownloadTask } from '../types';
import { clipMiddle, formatSpeed, isLikelyUrl, normalizeUrl, todayLabel } from '../lib/format';
import { useI18n } from '../lib/i18n';

interface DownloadsPageProps {
  tasks: DownloadTask[];
  saveDir: string;
  compact: boolean;
  adding: boolean;
  onAdd: (url: string) => Promise<string | null>;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onOpenFolder: (task: DownloadTask) => void;
  onCopyLink: (task: DownloadTask) => void;
  onChangeFolder: () => void;
  focusSignal?: number;
}

export function DownloadsPage({
  tasks,
  saveDir,
  compact,
  adding,
  onAdd,
  onPause,
  onResume,
  onRemove,
  onRetry,
  onOpenFolder,
  onCopyLink,
  onChangeFolder,
  focusSignal,
}: DownloadsPageProps) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitPhase, setSubmitPhase] = useState<'idle' | 'busy' | 'done'>('idle');
  const [highlight, setHighlight] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneTimer = useRef<number | null>(null);
  const pulseTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (doneTimer.current !== null) window.clearTimeout(doneTimer.current);
      if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (focusSignal === undefined) return;
    const timer = window.setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: false });
      input.select();
      setHighlight(true);
      if (pulseTimer.current !== null) window.clearTimeout(pulseTimer.current);
      pulseTimer.current = window.setTimeout(() => {
        setHighlight(false);
        pulseTimer.current = null;
      }, 900);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusSignal]);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text') ?? '';
      const target = event.target as HTMLElement | null;
      const editing =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (!editing && isLikelyUrl(text)) {
        event.preventDefault();
        setUrl(normalizeUrl(text));
        setError(null);
        inputRef.current?.focus();
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = normalizeUrl(url);
    if (!trimmed) {
      setError(t('downloads.emptyUrl'));
      inputRef.current?.focus();
      return;
    }
    if (!isLikelyUrl(trimmed)) {
      setError(t('downloads.invalidUrl'));
      inputRef.current?.focus();
      return;
    }
    setError(null);
    if (submitPhase !== 'idle') return;
    if (doneTimer.current !== null) {
      window.clearTimeout(doneTimer.current);
      doneTimer.current = null;
    }
    /* DawnUI Download Ring: collapse into a ring for at least one full sweep before confirming. */
    setSubmitPhase('busy');
    const started = performance.now();
    const message = await onAdd(trimmed);
    const remaining = Math.max(0, 680 - (performance.now() - started));
    if (remaining > 0) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, remaining));
    }
    if (message) {
      setError(message);
      setSubmitPhase('idle');
      return;
    }
    setUrl('');
    setSubmitPhase('done');
    doneTimer.current = window.setTimeout(() => {
      setSubmitPhase('idle');
      doneTimer.current = null;
    }, 520);
  };

  const downloading = tasks.filter((task) => task.status === 'downloading');
  const totalSpeed = downloading.reduce((sum, task) => sum + task.speed, 0);
  const pausable = tasks.filter((task) => task.status === 'downloading' || task.status === 'queued');
  const paused = tasks.filter((task) => task.status === 'paused');

  const baseline = downloading.length > 0 ? ` · ${formatSpeed(totalSpeed)}` : '';

  const speedRef = useRef(0);
  speedRef.current = totalSpeed;
  const [speedSamples, setSpeedSamples] = useState<number[]>(() => Array(42).fill(0));
  useEffect(() => {
    const timer = window.setInterval(() => {
      setSpeedSamples((prev) => [...prev.slice(1), speedRef.current]);
    }, 300);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="page downloads-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1>{t('downloads.title')}</h1>
          <p>{t('downloads.subtitle')}</p>
        </div>
        <div className="page-head-aside">
          <SpeedChart speed={totalSpeed} samples={speedSamples} active={downloading.length > 0} />
          <div className="date-chip">
            <Icon name="clock" size={15} />
            <span>{todayLabel(lang)}</span>
          </div>
        </div>
      </div>

      <section className="composer-card" aria-label={t('downloads.newAria')}>
        <div className="composer-glow" aria-hidden="true" />
        <div className="composer-head">
          <div className="composer-intro">
            <div className="composer-icon">
              <Icon name="plus" size={18} />
            </div>
            <div>
              <h2>{t('downloads.newTitle')}</h2>
              <p>{t('downloads.newSubtitle')}</p>
            </div>
          </div>
          <div className="shortcut-hint" aria-hidden="true">
            <span className="kbd">Ctrl</span>
            <span className="kbd-plus">+</span>
            <span className="kbd">V</span>
            <span className="shortcut-text">{t('downloads.quickPaste')}</span>
          </div>
        </div>

        <form className={`url-box${error ? ' has-error' : ''}${highlight ? ' is-pulse' : ''}`} onSubmit={submit} noValidate>
          <span className="url-box-icon">
            <Icon name="link" size={19} />
          </span>
          <input
            ref={inputRef}
            className="url-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('downloads.urlPlaceholder')}
            aria-label={t('downloads.urlAria')}
            aria-invalid={Boolean(error)}
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              if (error) setError(null);
            }}
          />
          {url && (
            <button
              type="button"
              className="url-clear"
              aria-label={t('downloads.clearUrl')}
              onClick={() => {
                setUrl('');
                setError(null);
                inputRef.current?.focus();
              }}
            >
              <Icon name="x" size={15} />
            </button>
          )}
          <button
            type="submit"
            className={`btn btn-primary composer-submit${submitPhase === 'idle' ? '' : ` is-${submitPhase}`}`}
            disabled={adding || submitPhase !== 'idle'}
            aria-busy={submitPhase === 'busy' || adding}
          >
            <span className="composer-submit-face">
              {adding && submitPhase === 'idle' ? (
                <span className="btn-spinner" aria-hidden="true" />
              ) : (
                <Icon name="arrowDown" size={16} />
              )}
              {adding && submitPhase === 'idle' ? t('downloads.adding') : t('downloads.start')}
            </span>
            <svg className="composer-ring" viewBox="0 0 40 40" aria-hidden="true">
              <circle className="composer-ring-bg" cx="20" cy="20" r="13" />
              <circle className="composer-ring-fg" cx="20" cy="20" r="13" />
            </svg>
            <span className="composer-ring-ok" aria-hidden="true">
              <Icon name="check" size={18} />
            </span>
          </button>
        </form>

        {error ? (
          <div className="composer-error" role="alert">
            <Icon name="alert" size={14} />
            <span>{error}</span>
          </div>
        ) : (
          <div className="composer-foot">
            <div className="save-target">
              <Icon name="folderOpen" size={15} />
              <span className="save-target-label">{t('downloads.saveTo')}</span>
              <button type="button" className="save-target-path mono" title={saveDir} onClick={onChangeFolder}>
                {clipMiddle(saveDir || t('downloads.noFolder'), 38)}
              </button>
              <button type="button" className="link-btn" onClick={onChangeFolder}>
                {t('downloads.change')}
              </button>
            </div>
            <div className="composer-tip">
              <Icon name="shield" size={14} />
              {t('downloads.httpTip')}
            </div>
          </div>
        )}
      </section>

      <div className="section-head">
        <div className="section-title">
          <h2>{t('downloads.tasks')}</h2>
          <span className="count-pill">{tasks.length}</span>
          {tasks.length > 0 && (
            <span className="section-summary">
              {t('downloads.active', { count: downloading.length })}
              {baseline}
            </span>
          )}
        </div>
        {tasks.length > 0 && (
          <div className="section-actions">
            {paused.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => paused.forEach((task) => onResume(task.id))}
              >
                <Icon name="play" size={13} />
                {t('downloads.resumeAll')}
              </button>
            )}
            {pausable.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => pausable.forEach((task) => onPause(task.id))}
              >
                <Icon name="pause" size={13} />
                {t('downloads.pauseAll')}
              </button>
            )}
          </div>
        )}
      </div>

      {tasks.length === 0 ? (
        <div className="empty-card">
          <div className="empty-art" aria-hidden="true">
            <span className="empty-ring empty-ring-1" />
            <span className="empty-ring empty-ring-2" />
            <span className="empty-icon">
              <Icon name="download" size={24} />
            </span>
          </div>
          <h3>{t('downloads.emptyTitle')}</h3>
          <p>{t('downloads.emptyBody')}</p>
          <button type="button" className="btn btn-soft" onClick={() => inputRef.current?.focus()}>
            <Icon name="plus" size={16} />
            {t('downloads.emptyCta')}
          </button>
        </div>
      ) : (
        <div className="task-list">
          {tasks.map((task, index) => (
            <ActiveTaskCard
              key={task.id}
              task={task}
              index={index}
              compact={compact}
              onPause={onPause}
              onResume={onResume}
              onRemove={onRemove}
              onRetry={onRetry}
              onOpenFolder={onOpenFolder}
              onCopyLink={onCopyLink}
            />
          ))}
        </div>
      )}
    </div>
  );
}
