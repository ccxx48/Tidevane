import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { useI18n } from '../lib/i18n';

export interface ContextMenuItem {
  id: string;
  label?: string;
  icon?: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  separator?: boolean;
  onSelect?: () => void | Promise<void>;
}

interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

const EDGE_PADDING = 10;

export function ContextMenu({ open, x, y, items, onClose }: ContextMenuProps) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState({ x, y });
  const [activeIndex, setActiveIndex] = useState(-1);

  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    // offsetWidth/offsetHeight ignore the entrance transform, so clamping is
    // accurate even on the first frame when the menu is still scaled down.
    const width = menu.offsetWidth || rect.width;
    const height = menu.offsetHeight || rect.height;
    const nextX = Math.max(
      EDGE_PADDING,
      Math.min(x, window.innerWidth - width - EDGE_PADDING),
    );
    const nextY = Math.max(
      EDGE_PADDING,
      Math.min(y, window.innerHeight - height - EDGE_PADDING),
    );
    setCoords({ x: nextX, y: nextY });
  }, [open, x, y, items.length]);

  useEffect(() => {
    if (!open) return;
    setActiveIndex(-1);
    const focusTimer = window.setTimeout(() => menuRef.current?.focus({ preventScroll: true }), 20);
    const handlePointerDown = (event: Event) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) onClose();
    };
    const handleDismiss = () => onClose();
    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('touchstart', handlePointerDown, true);
    window.addEventListener('resize', handleDismiss);
    window.addEventListener('blur', handleDismiss);
    window.addEventListener('scroll', handleDismiss, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('touchstart', handlePointerDown, true);
      window.removeEventListener('resize', handleDismiss);
      window.removeEventListener('blur', handleDismiss);
      window.removeEventListener('scroll', handleDismiss, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const enabledIndexes = items
    .map((item, index) => (!item.separator && !item.disabled ? index : -1))
    .filter((index) => index >= 0);

  const moveActive = (direction: 1 | -1) => {
    if (enabledIndexes.length === 0) return;
    const currentPos = enabledIndexes.indexOf(activeIndex);
    let nextPos: number;
    if (currentPos < 0) {
      nextPos = direction === 1 ? 0 : enabledIndexes.length - 1;
    } else {
      nextPos = (currentPos + direction + enabledIndexes.length) % enabledIndexes.length;
    }
    setActiveIndex(enabledIndexes[nextPos]);
  };

  const activate = (item: ContextMenuItem) => {
    if (item.separator || item.disabled) return;
    onClose();
    void item.onSelect?.();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const item = items[activeIndex];
      if (item) activate(item);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      onClose();
    }
  };

  return createPortal(
    <div
      ref={menuRef}
      className="ctx-menu"
      role="menu"
      tabIndex={-1}
      aria-label={t('ctx.aria')}
      style={{ left: coords.x, top: coords.y }}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item, index) => {
        if (item.separator) {
          return <div key={item.id} className="ctx-separator" role="separator" />;
        }
        const active = index === activeIndex;
        const checkbox = item.checked !== undefined;
        return (
          <button
            key={item.id}
            type="button"
            role={checkbox ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={checkbox ? item.checked : undefined}
            aria-disabled={item.disabled || undefined}
            tabIndex={-1}
            className={`ctx-item${active ? ' is-active' : ''}${checkbox ? ' is-checkbox' : ''}`}
            disabled={item.disabled}
            onMouseEnter={() => setActiveIndex(index)}
            onMouseLeave={() => setActiveIndex((prev) => (prev === index ? -1 : prev))}
            onClick={() => activate(item)}
          >
            <span className="ctx-icon" aria-hidden="true">
              {checkbox ? (
                item.checked ? (
                  <span className="ctx-check-box is-checked">
                    <Icon name="check" size={12} strokeWidth={2} />
                  </span>
                ) : (
                  <span className="ctx-check-box" />
                )
              ) : (
                <Icon name={item.icon ?? 'file'} size={16} />
              )}
            </span>
            <span className="ctx-label">{item.label}</span>
            {item.shortcut && <span className="ctx-shortcut">{item.shortcut}</span>}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
