import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { ACCENT_PRESETS, type ClipboardNotice, type CompletionNotice } from '../types';
import { clipMiddle } from '../lib/format';
import { localizeError, useI18n, type TranslationKey } from '../lib/i18n';

/* ------------------------------------------------------------------ */
/*  Hooks                                                              */
/* ------------------------------------------------------------------ */

function useDismiss(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('touchstart', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('touchstart', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);
  return ref;
}

/* ------------------------------------------------------------------ */
/*  Switch                                                             */
/* ------------------------------------------------------------------ */

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}

export function Switch({ checked, onChange, label }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Number stepper                                                     */
/* ------------------------------------------------------------------ */

interface NumberStepperProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  width?: number;
  label?: string;
  onChange: (value: number) => void;
}

export function NumberStepper({
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  unit,
  width = 176,
  label,
  onChange,
}: NumberStepperProps) {
  const { t } = useI18n();
  const format = (input: number) => input.toFixed(decimals);
  const fieldLabel = label ?? t('controls.value');
  const [draft, setDraft] = useState(format(value));

  useEffect(() => {
    setDraft(format(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, decimals]);

  const normalize = (input: number) => {
    const factor = 10 ** decimals;
    return Math.min(max, Math.max(min, Math.round(input * factor) / factor));
  };
  const parsedDraft = () => {
    const parsed = Number(draft.replace(',', '.').trim());
    return Number.isFinite(parsed) && draft.trim() !== '' ? parsed : value;
  };
  const commit = () => {
    const next = normalize(parsedDraft());
    onChange(next);
    setDraft(format(next));
  };
  const nudge = (direction: 1 | -1) => {
    const next = normalize(parsedDraft() + direction * step);
    onChange(next);
    setDraft(format(next));
  };

  return (
    <div className="stepper" style={{ width }}>
      <button
        type="button"
        className="stepper-btn"
        aria-label={t('controls.decrease', { label: fieldLabel })}
        disabled={value <= min}
        onClick={() => nudge(-1)}
      >
        <Icon name="minimize" size={14} />
      </button>
      <span className="stepper-field">
        <input
          className="stepper-input"
          aria-label={label}
          inputMode="decimal"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              setDraft(format(value));
              event.currentTarget.blur();
            }
          }}
        />
        {unit && <span className="stepper-unit">{unit}</span>}
      </span>
      <button
        type="button"
        className="stepper-btn"
        aria-label={t('controls.increase', { label: fieldLabel })}
        disabled={value >= max}
        onClick={() => nudge(1)}
      >
        <Icon name="plus" size={14} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Select                                                             */
/* ------------------------------------------------------------------ */

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

interface SelectProps<T extends string | number> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  width?: number;
  label?: string;
}

export function Select<T extends string | number>({ value, options, onChange, width = 164, label }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const wrapRef = useDismiss(open, () => setOpen(false));
  const listId = useId();
  const current = options.find((option) => option.value === value) ?? options[0];

  return (
    <div className="select" ref={wrapRef} style={{ width }}>
      <button
        type="button"
        className={`select-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="select-value">{current?.label}</span>
        <Icon name="chevronDown" size={15} className="select-chevron" />
      </button>
      {open && (
        <div className="popover select-popover" role="listbox" id={listId}>
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={String(option.value)}
                type="button"
                role="option"
                aria-selected={selected}
                className={`select-option${selected ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span className="select-option-text">
                  <span>{option.label}</span>
                  {option.hint && <small>{option.hint}</small>}
                </span>
                {selected && <Icon name="check" size={15} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Color picker                                                       */
/* ------------------------------------------------------------------ */

interface ColorPickerProps {
  value: string;
  onChange: (value: string) => void;
}

export function ColorPicker({ value, onChange }: ColorPickerProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState('');
  const wrapRef = useDismiss(open, () => setOpen(false));

  useEffect(() => {
    if (open) {
      setDraft(value);
      setError('');
    }
  }, [open, value]);

  const applyDraft = () => {
    const normalized = draft.trim().startsWith('#') ? draft.trim() : `#${draft.trim()}`;
    if (!/^#[0-9a-fA-F]{6}$/.test(normalized)) {
      setError(t('controls.hexError'));
      return;
    }
    onChange(normalized.toLowerCase());
    setOpen(false);
  };

  return (
    <div className="select color-picker" ref={wrapRef}>
      <button
        type="button"
        className={`select-trigger color-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="color-dot" style={{ background: value }} />
        <span className="select-value mono">{value.toUpperCase()}</span>
        <Icon name="chevronDown" size={15} className="select-chevron" />
      </button>
      {open && (
        <div className="popover color-popover" role="dialog" aria-label={t('controls.chooseAccent')}>
          <div className="popover-title">{t('controls.presetAccents')}</div>
          <div className="swatch-grid">
            {ACCENT_PRESETS.map((preset) => {
              const selected = preset.value.toLowerCase() === value.toLowerCase();
              const presetName = t(`accent.${preset.id}` as TranslationKey);
              return (
                <button
                  key={preset.value}
                  type="button"
                  className={`swatch${selected ? ' is-selected' : ''}`}
                  title={presetName}
                  aria-label={presetName}
                  onClick={() => {
                    onChange(preset.value);
                    setOpen(false);
                  }}
                >
                  <span style={{ background: preset.value }}>
                    {selected && <Icon name="check" size={15} />}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="color-names">
            {(() => {
              const active = ACCENT_PRESETS.find((p) => p.value.toLowerCase() === value.toLowerCase());
              return active ? t(`accent.${active.id}` as TranslationKey) : t('controls.customColor');
            })()}
          </div>
          <div className="popover-divider" />
          <label className="popover-title" htmlFor="accent-hex">
            {t('controls.customHex')}
          </label>
          <div className={`hex-row${error ? ' has-error' : ''}`}>
            <span className="hex-prefix">#</span>
            <input
              id="accent-hex"
              className="hex-input mono"
              value={draft.replace(/^#/, '')}
              maxLength={7}
              spellCheck={false}
              onChange={(event) => {
                setDraft(event.target.value);
                setError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  applyDraft();
                }
              }}
            />
            <button type="button" className="btn btn-soft btn-sm" onClick={applyDraft}>
              {t('controls.apply')}
            </button>
          </div>
          {error && <div className="field-error">{error}</div>}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Modal                                                              */
/* ------------------------------------------------------------------ */

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  icon?: string;
  children?: ReactNode;
  onClose: () => void;
  width?: number;
}

export function Modal({ open, title, description, icon, children, onClose, width = 430 }: ModalProps) {
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={title} style={{ width }}>
        <div className="modal-head">
          <div className="modal-head-main">
            {icon && (
              <div className="modal-icon">
                <Icon name={icon} size={19} />
              </div>
            )}
            <div>
              <h3>{title}</h3>
              {description && <p>{description}</p>}
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label={t('modal.close')} onClick={onClose}>
            <Icon name="x" size={17} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/*  Folder dialog                                                      */
/* ------------------------------------------------------------------ */

interface FolderDialogProps {
  open: boolean;
  current: string;
  defaultDir: string;
  onClose: () => void;
  onConfirm: (path: string) => Promise<void>;
}

export function FolderDialog({ open, current, defaultDir, onClose, onConfirm }: FolderDialogProps) {
  const { t, lang } = useI18n();
  const [value, setValue] = useState(current);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setValue(current);
      setError('');
      setBusy(false);
      const timer = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(timer);
    }
  }, [open, current]);

  const submit = async () => {
    if (busy) return;
    if (!value.trim()) {
      setError(t('folder.emptyError'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onConfirm(value.trim());
    } catch (err) {
      setError(localizeError(lang, err) || t('folder.genericError'));
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('folder.title')}
      description={t('folder.description')}
      icon="folder"
      onClose={onClose}
    >
      <form
        className="modal-body"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="input-label" htmlFor="folder-path">
          {t('folder.pathLabel')}
        </label>
        <div className={`text-field${error ? ' has-error' : ''}`}>
          <Icon name="folderOpen" size={17} />
          <input
            id="folder-path"
            ref={inputRef}
            className="mono"
            value={value}
            placeholder={t('folder.pathPlaceholder')}
            spellCheck={false}
            onChange={(event) => {
              setValue(event.target.value);
              setError('');
            }}
          />
        </div>
        {error ? (
          <div className="field-error">
            <Icon name="alert" size={13} /> {error}
          </div>
        ) : (
          <p className="field-hint">{t('folder.hint')}</p>
        )}
        {defaultDir && defaultDir !== value && (
          <button type="button" className="folder-suggestion" onClick={() => setValue(defaultDir)}>
            <span className="folder-suggestion-icon">
              <Icon name="download" size={16} />
            </span>
            <span className="folder-suggestion-text">
              <strong>{t('folder.systemTitle')}</strong>
              <small className="mono">{clipMiddle(defaultDir, 42)}</small>
            </span>
            <span className="folder-suggestion-action">{t('folder.use')}</span>
          </button>
        )}
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            {t('controls.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('controls.applying') : t('folder.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Toast host                                                         */
/* ------------------------------------------------------------------ */

export interface ToastItem {
  id: number;
  tone: 'success' | 'error' | 'info';
  title: string;
  detail?: string;
}

interface ToastHostProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
  clipboard?: ClipboardNotice | null;
  clipboardBusy?: boolean;
  onClipboardDownload?: () => void;
  onClipboardDismiss?: () => void;
  completions?: CompletionNotice[];
  onCompletionOpen?: (notice: CompletionNotice) => void;
  onCompletionDismiss?: (id: string) => void;
}

export function ToastHost({
  toasts,
  onDismiss,
  clipboard,
  clipboardBusy = false,
  onClipboardDownload,
  onClipboardDismiss,
  completions = [],
  onCompletionOpen,
  onCompletionDismiss,
}: ToastHostProps) {
  const { t } = useI18n();
  return createPortal(
    <div className="toast-host" aria-live="polite">
      {clipboard && (
        <div key={clipboard.url} className="corner-pop clipboard-popup" role="dialog" aria-label={t('clipboard.aria')}>
          <span className="corner-pop-badge clipboard-badge">
            <Icon name="clipboard" size={17} />
          </span>
          <div className="corner-pop-body">
            <strong>{t('clipboard.title')}</strong>
            <span className="clipboard-url" title={clipboard.url}>
              {clipboard.url}
            </span>
            <div className="corner-pop-actions">
              <button type="button" className="btn btn-ghost btn-xs" onClick={onClipboardDismiss}>
                {t('clipboard.ignore')}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={clipboardBusy}
                onClick={onClipboardDownload}
              >
                <Icon name="download" size={13} />
                {clipboardBusy ? t('clipboard.adding') : t('clipboard.downloadNow')}
              </button>
            </div>
          </div>
          <button type="button" className="corner-pop-close" aria-label={t('clipboard.close')} onClick={onClipboardDismiss}>
            <Icon name="x" size={13} />
          </button>
        </div>
      )}
      {completions.map((notice) => (
        <div key={notice.id} className="corner-pop completion-popup" role="status">
          <span className="corner-pop-badge complete-badge">
            <Icon name="checkCircle" size={18} />
          </span>
          <div className="corner-pop-body">
            <strong>{t('completion.title')}</strong>
            <span className="corner-pop-filename" title={notice.filename}>
              {notice.filename}
            </span>
            <div className="corner-pop-actions">
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => onCompletionOpen?.(notice)}
              >
                <Icon name="folder" size={13} />
                {t('completion.openFolder')}
              </button>
            </div>
          </div>
          <button
            type="button"
            className="corner-pop-close"
            aria-label={t('completion.close')}
            onClick={() => onCompletionDismiss?.(notice.id)}
          >
            <Icon name="x" size={13} />
          </button>
        </div>
      ))}
      {toasts.map((toast) => {
        const icon = toast.tone === 'success' ? 'checkCircle' : toast.tone === 'error' ? 'alert' : 'info';
        return (
          <div key={toast.id} className={`toast toast-${toast.tone}`}>
            <span className="toast-icon">
              <Icon name={icon} size={17} />
            </span>
            <div className="toast-text">
              <strong>{toast.title}</strong>
              {toast.detail && <span>{toast.detail}</span>}
            </div>
            <button type="button" className="toast-close" aria-label={t('toast.dismiss')} onClick={() => onDismiss(toast.id)}>
              <Icon name="x" size={14} />
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}

export const visuallyHidden: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};
