import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { Select } from '../components/controls';
import { CompletedTaskRow } from '../components/TaskCard';
import type { DownloadTask } from '../types';
import { formatBytes, getFileKind } from '../lib/format';
import { useI18n, type TranslationKey } from '../lib/i18n';

interface CompletedPageProps {
  tasks: DownloadTask[];
  onOpenFolder: (task: DownloadTask) => void;
  onRemove: (task: DownloadTask) => void;
  onClearAll: () => void;
  onGoDownloads: () => void;
}

type KindFilter = 'all' | 'archive' | 'document' | 'media' | 'image' | 'app' | 'other';

const KIND_FILTERS: { value: KindFilter; labelKey: TranslationKey }[] = [
  { value: 'all', labelKey: 'kind.all' },
  { value: 'archive', labelKey: 'kind.archive' },
  { value: 'document', labelKey: 'kind.document' },
  { value: 'media', labelKey: 'kind.media' },
  { value: 'image', labelKey: 'kind.image' },
  { value: 'app', labelKey: 'kind.app' },
  { value: 'other', labelKey: 'kind.other' },
];

function matchesKind(filename: string, filter: KindFilter): boolean {
  if (filter === 'all') return true;
  const kind = getFileKind(filename).key;
  if (filter === 'media') return kind === 'audio' || kind === 'video';
  return kind === filter;
}

export function CompletedPage({ tasks, onOpenFolder, onRemove, onClearAll, onGoDownloads }: CompletedPageProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');

  const sorted = useMemo(
    () =>
      [...tasks].sort(
        (a, b) => new Date(b.completedAt ?? b.createdAt).getTime() - new Date(a.completedAt ?? a.createdAt).getTime(),
      ),
    [tasks],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sorted.filter((task) => {
      if (!matchesKind(task.filename, kind)) return false;
      if (!q) return true;
      return task.filename.toLowerCase().includes(q) || task.source.toLowerCase().includes(q);
    });
  }, [sorted, query, kind]);

  const totalBytes = sorted.reduce((sum, task) => sum + task.totalSize, 0);
  const hasFilter = query.trim().length > 0 || kind !== 'all';
  const kindOptions = KIND_FILTERS.map((item) => ({ value: item.value, label: t(item.labelKey) }));

  return (
    <div className="page completed-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1>{t('completed.title')}</h1>
          <p>
            {sorted.length > 0
              ? t('completed.summary', { count: sorted.length, size: formatBytes(totalBytes) })
              : t('completed.emptyBody')}
          </p>
        </div>
        <div className="date-chip">
          <Icon name="checkCircle" size={15} />
          <span>{t('completed.fileCount', { count: sorted.length })}</span>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="empty-card">
          <div className="empty-art" aria-hidden="true">
            <span className="empty-ring empty-ring-1" />
            <span className="empty-ring empty-ring-2" />
            <span className="empty-icon">
              <Icon name="inbox" size={24} />
            </span>
          </div>
          <h3>{t('completed.emptyTitle')}</h3>
          <p>{t('completed.emptyHint')}</p>
          <button type="button" className="btn btn-soft" onClick={onGoDownloads}>
            <Icon name="arrowDown" size={16} />
            {t('completed.goDownloads')}
          </button>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="search-field">
              <Icon name="search" size={17} />
              <input
                type="text"
                placeholder={t('completed.searchPlaceholder')}
                aria-label={t('completed.searchAria')}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query && (
                <button type="button" className="url-clear search-clear" aria-label={t('completed.clearSearch')} onClick={() => setQuery('')}>
                  <Icon name="x" size={14} />
                </button>
              )}
            </div>
            <div className="toolbar-right">
              <Select value={kind} options={kindOptions} onChange={setKind} width={136} label={t('completed.filterAria')} />
              <button type="button" className="btn btn-danger-ghost btn-sm" onClick={onClearAll}>
                <Icon name="trash" size={15} />
                {t('completed.clearHistory')}
              </button>
            </div>
          </div>

          <div className="section-head section-head-tight">
            <div className="section-title">
              <h2>{t('completed.listTitle')}</h2>
              <span className="count-pill">{filtered.length}</span>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="empty-card empty-card-sm">
              <div className="empty-art" aria-hidden="true">
                <span className="empty-ring empty-ring-1" />
                <span className="empty-ring empty-ring-2" />
                <span className="empty-icon">
                  <Icon name="search" size={24} />
                </span>
              </div>
              <h3>{t('completed.noMatchTitle')}</h3>
              <p>{t('completed.noMatchBody')}</p>
              {hasFilter && (
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => {
                    setQuery('');
                    setKind('all');
                  }}
                >
                  {t('completed.clearFilters')}
                </button>
              )}
            </div>
          ) : (
            <div className="completed-list">
              {filtered.map((task, index) => (
                <CompletedTaskRow
                  key={task.id}
                  task={task}
                  index={index}
                  onOpenFolder={onOpenFolder}
                  onRemove={onRemove}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
