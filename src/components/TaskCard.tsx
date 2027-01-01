import { Icon } from './Icon';
import type { DownloadTask } from '../types';
import { fileBaseName, formatBytes, formatDateLabel, formatEta, formatSpeed, getFileKind } from '../lib/format';
import { localizeErrorText, useI18n, type TranslationKey } from '../lib/i18n';

const STATUS_KEY: Record<DownloadTask['status'], TranslationKey> = {
  queued: 'status.queued',
  downloading: 'status.downloading',
  paused: 'status.paused',
  completed: 'status.completed',
  failed: 'status.failed',
};

const FILE_KIND_KEY: Record<ReturnType<typeof getFileKind>['key'], TranslationKey> = {
  archive: 'fileKind.archive',
  video: 'fileKind.video',
  audio: 'fileKind.audio',
  image: 'fileKind.image',
  document: 'fileKind.document',
  app: 'fileKind.app',
  other: 'fileKind.other',
};

interface FileTileProps {
  filename: string;
  size?: 'md' | 'sm';
}

export function FileTile({ filename, size = 'md' }: FileTileProps) {
  const { t } = useI18n();
  const kind = getFileKind(filename);
  return (
    <div className={`file-tile file-tile-${size} kind-${kind.key}`} title={t(FILE_KIND_KEY[kind.key])}>
      <Icon name={kind.icon} size={size === 'md' ? 20 : 18} />
    </div>
  );
}

export function StatusPill({ status }: { status: DownloadTask['status'] }) {
  const { t } = useI18n();
  return (
    <span className={`status-pill status-${status}`}>
      {status === 'downloading' ? (
        <span className="pill-spinner" aria-hidden="true" />
      ) : (
        <span className="pill-dot" aria-hidden="true" />
      )}
      {t(STATUS_KEY[status])}
    </span>
  );
}

interface ActiveTaskCardProps {
  task: DownloadTask;
  index: number;
  compact: boolean;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onOpenFolder: (task: DownloadTask) => void;
  onCopyLink: (task: DownloadTask) => void;
}

export function ActiveTaskCard({
  task,
  index,
  compact,
  onPause,
  onResume,
  onRemove,
  onRetry,
  onOpenFolder,
  onCopyLink,
}: ActiveTaskCardProps) {
  const { t, lang } = useI18n();
  const knownTotal = task.totalSize > 0;
  const ratio = knownTotal ? Math.min(1, task.downloaded / task.totalSize) : 0;
  const percent = Math.round(ratio * 100);
  const indeterminate = task.status === 'downloading' && !knownTotal;
  const hasProgress = task.status === 'downloading' || task.status === 'queued' || task.status === 'paused' || task.status === 'failed';

  const renderMetaRight = () => {
    if (task.status === 'downloading') {
      if (knownTotal) {
        return (
          <>
            <span className="progress-speed">
              <Icon name="arrowDown" size={12} />
              {formatSpeed(task.speed)}
            </span>
            <span className="dot-sep">·</span>
            <span>{t('task.etaLeft', { eta: formatEta(task.eta, lang) })}</span>
          </>
        );
      }
      if (task.downloaded > 0 || task.speed > 0) {
        return (
          <>
            <span className="progress-speed">
              <Icon name="arrowDown" size={12} />
              {formatSpeed(task.speed)}
            </span>
            <span className="dot-sep">·</span>
            <span title={t('task.unknownSizeTip')}>{t('task.unknownSize')}</span>
          </>
        );
      }
      return <span>{t('task.fetchingInfo')}</span>;
    }
    if (task.status === 'queued') {
      return <span>{t('task.waitingSlot')}</span>;
    }
    if (task.status === 'paused') {
      return (
        <span>
          {knownTotal ? t('task.savedPercent', { percent }) : t('task.downloaded', { size: formatBytes(task.downloaded) })}
        </span>
      );
    }
    if (task.status === 'failed') {
      return <span>{t('task.downloaded', { size: formatBytes(task.downloaded) })}</span>;
    }
    return null;
  };

  const renderMetaLeft = () => {
    if (task.status === 'failed') {
      const detail = task.error ? localizeErrorText(lang, task.error) : t('task.downloadFailed');
      return (
        <span className="progress-error" title={detail}>
          <Icon name="alert" size={13} />
          {detail}
        </span>
      );
    }
    if (task.status === 'downloading' && !knownTotal) {
      return <span>{t('task.downloaded', { size: formatBytes(task.downloaded) })}</span>;
    }
    if (task.status === 'queued' && task.downloaded <= 0) {
      return <span>{t('task.queued')}</span>;
    }
    if (knownTotal) {
      return (
        <span>
          {t('task.downloadedPrefix')} <strong className="mono">{formatBytes(task.downloaded)}</strong>
          <span className="progress-total"> / {formatBytes(task.totalSize)}</span>
        </span>
      );
    }
    return <span>{t('task.downloaded', { size: formatBytes(task.downloaded) })}</span>;
  };

  return (
    <article
      className={`task-card status-card-${task.status}${compact ? ' is-compact' : ''}`}
      style={{ animationDelay: `${Math.min(index, 6) * 45}ms` }}
    >
      <div className="task-top">
        <FileTile filename={task.filename} />
        <div className="task-main">
          <div className="task-heading">
            <h3 className="task-name" title={task.filename}>
              {task.filename}
            </h3>
            <StatusPill status={task.status} />
          </div>
          <div className="task-meta">
            <button
              type="button"
              className="source-chip"
              title={`${task.url}\n${t('task.copyLinkHint')}`}
              onClick={() => onCopyLink(task)}
            >
              <Icon name="globe" size={12} />
              <span>{task.source || t('task.unknownSource')}</span>
            </button>
            <span className="meta-dot">·</span>
            <span className="task-time">{t('task.added', { date: formatDateLabel(task.createdAt, lang) })}</span>
            {task.status === 'paused' && (
              <>
                <span className="meta-dot">·</span>
                <span>{t('task.resumeAnytime')}</span>
              </>
            )}
          </div>
        </div>
        <div className="task-actions">
          {(task.status === 'downloading' || task.status === 'queued') && (
            <button
              type="button"
              className="icon-btn task-action task-action-primary"
              data-tip={t('task.pause')}
              aria-label={t('task.pause')}
              onClick={() => onPause(task.id)}
            >
              <Icon name="pause" size={16} />
            </button>
          )}
          {(task.status === 'paused' || task.status === 'failed') && (
            <button
              type="button"
              className="icon-btn task-action task-action-primary"
              data-tip={task.status === 'paused' ? t('task.resume') : t('task.retry')}
              aria-label={task.status === 'paused' ? t('task.resume') : t('task.retry')}
              onClick={() => (task.status === 'paused' ? onResume(task.id) : onRetry(task.id))}
            >
              <Icon name={task.status === 'paused' ? 'play' : 'refresh'} size={16} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn task-action"
            data-tip={t('task.openFolder')}
            aria-label={t('task.openFolder')}
            onClick={() => onOpenFolder(task)}
          >
            <Icon name="folderOpen" size={17} />
          </button>
          <button
            type="button"
            className="icon-btn task-action task-action-danger"
            data-tip={task.status === 'failed' ? t('task.remove') : t('task.cancel')}
            aria-label={task.status === 'failed' ? t('task.remove') : t('task.cancel')}
            onClick={() => onRemove(task.id)}
          >
            <Icon name="x" size={17} />
          </button>
        </div>
      </div>

      {hasProgress && (
        <div className="task-progress">
          <div
            className={`progress-track${indeterminate ? ' is-indeterminate' : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={knownTotal ? percent : undefined}
            aria-label={t('task.progressAria', { name: fileBaseName(task.filename) })}
          >
            <div
              className={`progress-fill fill-${task.status}`}
              style={{ width: indeterminate ? '36%' : `${Math.max(ratio * 100, task.status === 'failed' ? ratio * 100 : 0)}%` }}
            >
              {indeterminate && <span className="progress-shine" />}
            </div>
          </div>
          <div className="progress-meta">
            <div className="progress-meta-left">{renderMetaLeft()}</div>
            <div className="progress-meta-right">{renderMetaRight()}</div>
          </div>
        </div>
      )}
    </article>
  );
}

interface CompletedTaskRowProps {
  task: DownloadTask;
  index: number;
  onOpenFolder: (task: DownloadTask) => void;
  onRemove: (task: DownloadTask) => void;
}

export function CompletedTaskRow({ task, index, onOpenFolder, onRemove }: CompletedTaskRowProps) {
  const { t, lang } = useI18n();
  return (
    <article className="completed-row" style={{ animationDelay: `${Math.min(index, 6) * 40}ms` }}>
      <FileTile filename={task.filename} size="sm" />
      <div className="completed-main">
        <h3 className="completed-name" title={task.filename}>
          {task.filename}
        </h3>
        <div className="completed-meta">
          <span>{task.source}</span>
          <span className="meta-dot">·</span>
          <span className="mono">{formatBytes(task.totalSize)}</span>
          <span className="meta-dot">·</span>
          <span>{t('task.completedAt', { date: formatDateLabel(task.completedAt, lang) })}</span>
        </div>
      </div>
      <div className="completed-actions">
        <button type="button" className="btn btn-secondary btn-sm completed-open" onClick={() => onOpenFolder(task)}>
          <Icon name="folderOpen" size={15} />
          {t('task.openFolder')}
        </button>
        <button
          type="button"
          className="icon-btn task-action task-action-danger"
          data-tip={t('task.removeRecord')}
          aria-label={t('task.removeRecord')}
          onClick={() => onRemove(task)}
        >
          <Icon name="trash" size={16} />
        </button>
      </div>
    </article>
  );
}
