import { type ReactNode, useState } from 'react';
import { Icon } from '../components/Icon';
import { ColorPicker, NumberStepper, Select, Switch } from '../components/controls';
import { LogoMark } from '../components/Sidebar';
import { SlidingRail, useSlidingRail } from '../components/SlidingRail';
import { MAX_THREADS_MAX, MAX_THREADS_MIN, type AppSettings, type SettingsTab } from '../types';
import { clipMiddle } from '../lib/format';
import { APP_NAME, APP_VERSION, useI18n, type Language, type TranslationKey } from '../lib/i18n';

interface SettingsPageProps {
  settings: AppSettings;
  defaultDir: string;
  onChange: (patch: Partial<AppSettings>) => void;
  onChangeFolder: () => void;
  onOpenConfigDir: () => void;
  onToast: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

/**
 * Set this to a JSON manifest such as:
 *   { "version": "1.1.0", "url": "https://github.com/<owner>/<repo>/releases/latest" }
 * The checker compares `version` with APP_VERSION. When empty, the UI says so
 * instead of pretending an update check happened.
 */
const UPDATE_MANIFEST_URL = '';

interface UpdateManifest {
  version?: string;
  url?: string;
  notes?: string;
}

function compareVersions(a: string, b: string): number {
  const left = a.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const TABS: { id: SettingsTab; labelKey: TranslationKey; icon: string }[] = [
  { id: 'general', labelKey: 'settings.tab.general', icon: 'layout' },
  { id: 'download', labelKey: 'settings.tab.download', icon: 'download' },
  { id: 'appearance', labelKey: 'settings.tab.appearance', icon: 'palette' },
  { id: 'about', labelKey: 'settings.tab.about', icon: 'info' },
];

const CONCURRENCY_VALUES = [
  { value: 2, hintKey: 'settings.general.concurrentLight' as TranslationKey },
  { value: 3, hintKey: 'settings.general.concurrentRecommended' as TranslationKey },
  { value: 4, hintKey: 'settings.general.concurrentFaster' as TranslationKey },
  { value: 5, hintKey: 'settings.general.concurrentFull' as TranslationKey },
];

const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'zh', label: '简体中文' },
];

interface SettingRowProps {
  icon: string;
  title: string;
  description: ReactNode;
  control: ReactNode;
}

function SettingRow({ icon, title, description, control }: SettingRowProps) {
  return (
    <div className="setting-row">
      <div className="setting-icon">
        <Icon name={icon} size={18} />
      </div>
      <div className="setting-copy">
        <div className="setting-title">{title}</div>
        <div className="setting-desc">{description}</div>
      </div>
      <div className="setting-control">{control}</div>
    </div>
  );
}

export function SettingsPage({
  settings,
  defaultDir,
  onChange,
  onChangeFolder,
  onOpenConfigDir,
  onToast,
}: SettingsPageProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SettingsTab>('general');
  const [checking, setChecking] = useState(false);
  const tabRail = useSlidingRail<HTMLElement>(tab, 5);

  const concurrencyOptions = CONCURRENCY_VALUES.map((item) => ({
    value: item.value,
    label: t('settings.general.taskUnit', { count: item.value }),
    hint: t(item.hintKey),
  }));
  const speedModeOptions = [
    { value: 0, label: t('settings.download.unlimited'), hint: t('settings.download.unlimitedHint') },
    { value: 1, label: t('settings.download.custom'), hint: t('settings.download.customHint') },
  ];

  const checkUpdate = async () => {
    if (checking) return;
    setChecking(true);
    try {
      if (!UPDATE_MANIFEST_URL) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 320));
        onToast('info', t('update.unconfigured'), t('update.unconfiguredDetail'));
        return;
      }
      const response = await fetch(UPDATE_MANIFEST_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as UpdateManifest;
      const latest = String(data.version ?? '').replace(/^v/i, '').trim();
      if (!latest) throw new Error('Invalid update manifest');
      if (compareVersions(latest, APP_VERSION) > 0) {
        onToast('success', t('update.available'), t('update.availableDetail', { version: latest }));
      } else {
        onToast('success', t('update.latest'), t('update.latestDetail', { app: APP_NAME, version: APP_VERSION }));
      }
    } catch {
      onToast('error', t('update.failed'), t('update.failedDetail'));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="page settings-page">
      <div className="page-head">
        <div className="page-head-copy">
          <h1>{t('settings.title')}</h1>
          <p>{t('settings.subtitle')}</p>
        </div>
        <div className="date-chip">
          <Icon name="shield" size={15} />
          <span>{t('settings.localOnly')}</span>
        </div>
      </div>

      <div className="settings-layout">
        <aside className="settings-tabs" role="tablist" aria-label={t('settings.tabsAria')} ref={tabRail.groupRef}>
          <SlidingRail style={tabRail.railStyle} />
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`settings-tab${tab === item.id ? ' is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              <Icon name={item.icon} size={17} />
              <span>{t(item.labelKey)}</span>
            </button>
          ))}
        </aside>

        <div className="settings-content">
          {tab === 'general' && (
            <div className="tab-panel" key="general">
              <div className="settings-section-label">{t('settings.general.savingSection')}</div>
              <div className="settings-card">
                <SettingRow
                  icon="globe"
                  title={t('settings.language.title')}
                  description={t('settings.language.description')}
                  control={
                    <Select
                      value={settings.language}
                      options={LANGUAGE_OPTIONS}
                      onChange={(value) => onChange({ language: value, languageChosen: true })}
                      width={150}
                      label={t('settings.language.title')}
                    />
                  }
                />
                <SettingRow
                  icon="folderOpen"
                  title={t('settings.general.saveDir')}
                  description={t('settings.general.saveDirDesc')}
                  control={
                    <div className="setting-inline">
                      <span className="path-chip mono" title={settings.saveDir}>
                        {clipMiddle(settings.saveDir || t('settings.general.notSet'), 26)}
                      </span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={onChangeFolder}>
                        {t('settings.general.change')}
                      </button>
                    </div>
                  }
                />
                <SettingRow
                  icon="activity"
                  title={t('settings.general.concurrent')}
                  description={t('settings.general.concurrentDesc')}
                  control={
                    <Select
                      value={settings.maxConcurrent}
                      options={concurrencyOptions}
                      onChange={(value) => onChange({ maxConcurrent: value })}
                      width={170}
                      label={t('settings.general.concurrent')}
                    />
                  }
                />
                <SettingRow
                  icon="folder"
                  title={t('settings.general.openFolder')}
                  description={t('settings.general.openFolderDesc')}
                  control={
                    <Switch
                      checked={settings.autoOpenFolder}
                      onChange={(value) => onChange({ autoOpenFolder: value })}
                      label={t('settings.general.openFolder')}
                    />
                  }
                />
              </div>
              <div className="settings-section-label">{t('settings.general.notifySection')}</div>
              <div className="settings-card">
                <SettingRow
                  icon="clipboard"
                  title={t('settings.general.clipboard')}
                  description={t('settings.general.clipboardDesc')}
                  control={
                    <Switch
                      checked={settings.clipboardWatch}
                      onChange={(value) => onChange({ clipboardWatch: value })}
                      label={t('settings.general.clipboard')}
                    />
                  }
                />
                <SettingRow
                  icon="bell"
                  title={t('settings.general.notify')}
                  description={t('settings.general.notifyDesc')}
                  control={
                    <Switch
                      checked={settings.notifyOnComplete}
                      onChange={(value) => onChange({ notifyOnComplete: value })}
                      label={t('settings.general.notify')}
                    />
                  }
                />
              </div>
              <div className="settings-note">
                <span className="settings-note-icon">
                  <Icon name="shield" size={17} />
                </span>
                <div>
                  <strong>{t('settings.general.privacyTitle')}</strong>
                  <p>{t('settings.general.privacyBody')}</p>
                </div>
              </div>
            </div>
          )}

          {tab === 'download' && (
            <div className="tab-panel" key="download">
              <div className="settings-section-label">{t('settings.download.section')}</div>
              <div className="settings-card">
                <SettingRow
                  icon="cpu"
                  title={t('settings.download.threads')}
                  description={t('settings.download.threadsDesc')}
                  control={
                    <NumberStepper
                      value={settings.maxThreads}
                      min={MAX_THREADS_MIN}
                      max={MAX_THREADS_MAX}
                      step={1}
                      decimals={0}
                      unit={t('settings.download.threadsUnit')}
                      width={176}
                      label={t('settings.download.threads')}
                      onChange={(value) => onChange({ maxThreads: Math.round(value) })}
                    />
                  }
                />
                <SettingRow
                  icon="gauge"
                  title={t('settings.download.speedLimit')}
                  description={t('settings.download.speedLimitDesc')}
                  control={
                    <div className="setting-inline">
                      {settings.speedLimitKbps > 0 && (
                        <NumberStepper
                          value={settings.speedLimitKbps / 1024}
                          min={0.1}
                          max={1024}
                          step={0.5}
                          decimals={1}
                          unit="MB/s"
                          width={162}
                          label={t('settings.download.customLimit')}
                          onChange={(value) => onChange({ speedLimitKbps: Math.max(102, Math.round(value * 1024)) })}
                        />
                      )}
                      <Select
                        value={settings.speedLimitKbps > 0 ? 1 : 0}
                        options={speedModeOptions}
                        onChange={(mode) =>
                          onChange({
                            speedLimitKbps: mode === 0 ? 0 : settings.speedLimitKbps > 0 ? settings.speedLimitKbps : 1024,
                          })
                        }
                        width={132}
                        label={t('settings.download.limitMode')}
                      />
                    </div>
                  }
                />
                <SettingRow
                  icon="refresh"
                  title={t('settings.download.resume')}
                  description={t('settings.download.resumeDesc')}
                  control={
                    <Switch
                      checked={settings.resumeEnabled}
                      onChange={(value) => onChange({ resumeEnabled: value })}
                      label={t('settings.download.resume')}
                    />
                  }
                />
                <SettingRow
                  icon="bolt"
                  title={t('settings.download.autoRetry')}
                  description={t('settings.download.autoRetryDesc')}
                  control={
                    <Switch
                      checked={settings.autoRetry}
                      onChange={(value) => onChange({ autoRetry: value })}
                      label={t('settings.download.autoRetry')}
                    />
                  }
                />
              </div>
              <div className="settings-note">
                <span className="settings-note-icon">
                  <Icon name="info" size={17} />
                </span>
                <div>
                  <strong>{t('settings.download.tempTitle')}</strong>
                  <p>{t('settings.download.tempBody')}</p>
                </div>
              </div>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="tab-panel" key="appearance">
              <div className="settings-section-label">{t('settings.appearance.section')}</div>
              <div className="settings-card">
                <SettingRow
                  icon="palette"
                  title={t('settings.appearance.accent')}
                  description={t('settings.appearance.accentDesc')}
                  control={<ColorPicker value={settings.accent} onChange={(value) => onChange({ accent: value })} />}
                />
                <SettingRow
                  icon="layout"
                  title={t('settings.appearance.compact')}
                  description={t('settings.appearance.compactDesc')}
                  control={
                    <Switch
                      checked={settings.compact}
                      onChange={(value) => onChange({ compact: value })}
                      label={t('settings.appearance.compact')}
                    />
                  }
                />
                <SettingRow
                  icon="sparkles"
                  title={t('settings.appearance.reduceMotion')}
                  description={t('settings.appearance.reduceMotionDesc')}
                  control={
                    <Switch
                      checked={settings.reduceMotion}
                      onChange={(value) => onChange({ reduceMotion: value })}
                      label={t('settings.appearance.reduceMotion')}
                    />
                  }
                />
              </div>

              <div className="theme-preview">
                <div className="theme-preview-head">
                  <span>{t('settings.appearance.preview')}</span>
                  <span className="mono">{settings.accent.toUpperCase()}</span>
                </div>
                <div className="preview-window" aria-hidden="true">
                  <div className="preview-bar">
                    <span className="preview-logo">
                      <Icon name="download" size={12} />
                    </span>
                    <span className="preview-line w24" />
                    <span className="preview-bar-dots">
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                  <div className="preview-body">
                    <div className="preview-task">
                      <span className="preview-tile">
                        <Icon name="archive" size={18} />
                      </span>
                      <div className="preview-task-main">
                        <div className="preview-row">
                          <span className="preview-line dark w58" />
                          <span className="preview-tag">{t('settings.appearance.previewDownloading')}</span>
                        </div>
                        <div className="preview-progress">
                          <span style={{ width: '64%' }} />
                        </div>
                        <div className="preview-row">
                          <span className="preview-line w42" />
                          <span className="preview-line accent w24" />
                        </div>
                      </div>
                    </div>
                    <div className="preview-buttons">
                      <span className="preview-btn primary">{t('settings.appearance.previewStart')}</span>
                      <span className="preview-btn">{t('settings.appearance.previewPause')}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'about' && (
            <div className="tab-panel" key="about">
              <div className="about-hero">
                <div className="about-watermark" aria-hidden="true">
                  <Icon name="download" size={148} strokeWidth={1.1} />
                </div>
                <LogoMark size={58} />
                <div className="about-copy">
                  <div className="about-title-row">
                    <h2>{APP_NAME}</h2>
                    <span className="version-chip mono">v{APP_VERSION}</span>
                  </div>
                  <p>{t('settings.about.tagline')}</p>
                  <div className="about-tags">
                    <span>{t('settings.about.tagDesktop')}</span>
                    <span>{t('settings.about.tagLocal')}</span>
                    <span>{t('settings.about.tagThreads')}</span>
                    <span>{t('settings.about.tagResume')}</span>
                  </div>
                </div>
              </div>

              <div className="settings-section-label">{t('settings.about.section')}</div>
              <div className="settings-card">
                <SettingRow
                  icon="monitor"
                  title={t('settings.about.platform')}
                  description={t('settings.about.platformDesc')}
                  control={<span className="info-chip">Windows · x64</span>}
                />
                <SettingRow
                  icon="bolt"
                  title={t('settings.about.stack')}
                  description="React 18 · TypeScript · Vite · Rust · Tauri 2"
                  control={<span className="info-chip">{t('settings.about.openSource')}</span>}
                />
                <SettingRow
                  icon="refresh"
                  title={t('settings.about.update')}
                  description={t('settings.about.updateDesc', { version: APP_VERSION })}
                  control={
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void checkUpdate()} disabled={checking}>
                      {checking ? <span className="btn-spinner btn-spinner-dark" aria-hidden="true" /> : <Icon name="refresh" size={15} />}
                      {checking ? t('settings.about.checking') : t('settings.about.check')}
                    </button>
                  }
                />
                <SettingRow
                  icon="folderOpen"
                  title={t('settings.about.dataDir')}
                  description={t('settings.about.dataDirDesc', { app: APP_NAME })}
                  control={
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenConfigDir}>
                      <Icon name="external" size={15} />
                      {t('settings.about.openDir')}
                    </button>
                  }
                />
              </div>
              <div className="about-foot">{t('settings.about.footer', { app: APP_NAME })}</div>
            </div>
          )}
        </div>
      </div>
      {!defaultDir && tab === 'general' && <span className="sr-only">{t('settings.loadingDir')}</span>}
    </div>
  );
}
