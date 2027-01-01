import { Icon } from './Icon';
import { SlidingRail, useSlidingRail } from './SlidingRail';
import type { Page } from '../types';
import { APP_NAME, useI18n } from '../lib/i18n';

interface SidebarProps {
  page: Page;
  onNavigate: (page: Page) => void;
  activeCount: number;
  completedCount: number;
  maxConcurrent: number;
  maxThreads: number;
  speedLimitKbps: number;
  saveDir: string;
}

const NAV_ITEMS: { page: Page; labelKey: 'nav.downloads' | 'nav.completed' | 'nav.settings'; icon: string }[] = [
  { page: 'downloads', labelKey: 'nav.downloads', icon: 'download' },
  { page: 'completed', labelKey: 'nav.completed', icon: 'checkCircle' },
  { page: 'settings', labelKey: 'nav.settings', icon: 'sliders' },
];

export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <div className="logo-mark" style={{ width: size, height: size, borderRadius: size * 0.29 }}>
      <svg viewBox="0 0 32 32" width={size * 0.68} height={size * 0.68} fill="none" aria-hidden="true">
        <path
          d="M16 6.5v13.2M10.4 14.8 16 20.4l5.6-5.6M8.6 25.2h14.8"
          stroke="white"
          strokeWidth="2.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function Sidebar({
  page,
  onNavigate,
  activeCount,
  completedCount,
  maxConcurrent,
  maxThreads,
  speedLimitKbps,
  saveDir,
}: SidebarProps) {
  const { t } = useI18n();
  const navRail = useSlidingRail<HTMLElement>(page, 4);
  const limitMb = speedLimitKbps / 1024;
  const limitValue =
    speedLimitKbps === 0
      ? t('sidebar.unlimited')
      : `${Number.isInteger(limitMb) ? limitMb : limitMb.toFixed(1)} MB/s`;
  const limitLabel =
    speedLimitKbps === 0 ? t('sidebar.unlimited') : t('sidebar.limited', { value: limitValue });

  return (
    <aside className="sidebar">
      <div className="brand">
        <LogoMark />
        <div className="brand-text">
          <span className="brand-name">{APP_NAME}</span>
          <span className="brand-sub">{t('brand.sub')}</span>
        </div>
      </div>

      <div className="nav-label">{t('nav.section')}</div>
      <nav className="nav" aria-label={t('nav.mainAria')} ref={navRail.groupRef}>
        <SlidingRail style={navRail.railStyle} />
        {NAV_ITEMS.map((item) => {
          const active = page === item.page;
          const count = item.page === 'downloads' ? activeCount : item.page === 'completed' ? completedCount : 0;
          return (
            <button
              key={item.page}
              type="button"
              className={`nav-item${active ? ' is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(item.page)}
            >
              <Icon name={item.icon} size={18} />
              <span className="nav-item-label">{t(item.labelKey)}</span>
              {count > 0 && (
                <span key={count} className="nav-count">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-spacer" />

      <button type="button" className="engine-card" onClick={() => onNavigate('settings')}>
        <div className="engine-top">
          <span className="engine-pulse" aria-hidden="true" />
          <span className="engine-title">{t('sidebar.engineReady')}</span>
          <span className="engine-chip">{t('sidebar.local')}</span>
        </div>
        <div
          className="engine-meta"
          title={t('sidebar.engineTitle', { concurrent: maxConcurrent, threads: maxThreads, limit: limitLabel })}
        >
          {t('sidebar.engineMeta', { concurrent: maxConcurrent, threads: maxThreads, limit: limitValue })}
        </div>
        <div className="engine-divider" />
        <div className="engine-path">
          <Icon name="hardDrive" size={14} />
          <span className="mono" title={saveDir}>
            {saveDir || t('sidebar.noFolder')}
          </span>
        </div>
      </button>

      <div className="sidebar-foot">
        <span>{APP_NAME}</span>
        <span className="mono">v1.0.0</span>
      </div>
    </aside>
  );
}
