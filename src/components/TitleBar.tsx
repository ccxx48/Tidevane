import { Icon } from './Icon';
import type { Page } from '../types';
import { useI18n } from '../lib/i18n';

interface TitleBarProps {
  page: Page;
  maximized: boolean;
  onControl: (action: 'minimize' | 'toggleMaximize' | 'close') => void;
}

const PAGE_META: Record<Page, { labelKey: 'nav.downloads' | 'nav.completed' | 'nav.settings'; icon: string }> = {
  downloads: { labelKey: 'nav.downloads', icon: 'download' },
  completed: { labelKey: 'nav.completed', icon: 'checkCircle' },
  settings: { labelKey: 'nav.settings', icon: 'sliders' },
};

export function TitleBar({ page, maximized, onControl }: TitleBarProps) {
  const { t } = useI18n();
  const meta = PAGE_META[page];
  return (
    <header
      className="titlebar"
      data-tauri-drag-region
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest('.window-controls')) return;
        onControl('toggleMaximize');
      }}
    >
      <div className="titlebar-left" data-tauri-drag-region key={page}>
        <span className="titlebar-crumb-icon">
          <Icon name={meta.icon} size={15} />
        </span>
        <span className="titlebar-crumb-current">{t(meta.labelKey)}</span>
        <span className="titlebar-crumb-sep" aria-hidden="true" />
        <span className="titlebar-secure">
          <Icon name="shield" size={14} />
          {t('titlebar.secure')}
        </span>
      </div>
      <div className="window-controls">
        <button type="button" className="window-btn" aria-label={t('window.minimize')} title={t('window.minimize')} onClick={() => onControl('minimize')}>
          <Icon name="minimize" size={16} />
        </button>
        <button
          type="button"
          className="window-btn"
          aria-label={maximized ? t('window.restore') : t('window.maximize')}
          title={maximized ? t('window.restore') : t('window.maximize')}
          onClick={() => onControl('toggleMaximize')}
        >
          <Icon name={maximized ? 'restore' : 'maximize'} size={15} />
        </button>
        <button
          type="button"
          className="window-btn window-btn-close"
          aria-label={t('window.close')}
          title={t('window.close')}
          onClick={() => onControl('close')}
        >
          <Icon name="x" size={16} />
        </button>
      </div>
    </header>
  );
}
