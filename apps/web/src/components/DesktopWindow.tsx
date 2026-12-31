import { useRef, useState } from 'react';

import { BrandLogo } from './BrandLogo';
import { CloseIcon } from './Icons';

export interface WindowOffset {
  x: number;
  y: number;
}

interface DesktopWindowProps {
  title: string;
  windowState: 'open' | 'minimised' | 'closed';
  offset: WindowOffset;
  onOffsetChange: (next: WindowOffset) => void;
  onMinimise: () => void;
  onClose: () => void;
  onRestore: () => void;
  children: React.ReactNode;
}

const DESKTOP_DRAG_QUERY = '(min-width: 64rem)';

export function DesktopWindow({
  title,
  windowState,
  offset,
  onOffsetChange,
  onMinimise,
  onClose,
  onRestore,
  children,
}: DesktopWindowProps) {
  const [isDragging, setIsDragging] = useState(false);
  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const handleTitleBarPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!window.matchMedia(DESKTOP_DRAG_QUERY).matches) {
      return;
    }
    if ((event.target as HTMLElement).closest('button')) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    dragOriginRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setIsDragging(true);
  };

  const handleTitleBarPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragOriginRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    const maxX = Math.max(120, Math.floor(window.innerWidth * 0.22));
    const maxY = Math.max(120, Math.floor(window.innerHeight * 0.3));
    const nextX = Math.min(maxX, Math.max(-maxX, drag.originX + (event.clientX - drag.startX)));
    const nextY = Math.min(maxY, Math.max(-24, drag.originY + (event.clientY - drag.startY)));

    onOffsetChange({ x: nextX, y: nextY });
  };

  const handleTitleBarPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragOriginRef.current?.pointerId === event.pointerId) {
      event.currentTarget.releasePointerCapture(event.pointerId);
      dragOriginRef.current = null;
      setIsDragging(false);
    }
  };

  if (windowState !== 'open') {
    return (
      <div className="window-restore-dock">
        <div className="window-restore-card stack-3">
          <p className="type-small">
            {windowState === 'minimised'
              ? 'Window minimised to desktop.'
              : 'Window closed. Select any desktop icon or reopen below.'}
          </p>
          <button type="button" className="btn-3d btn-3d--primary" onClick={onRestore}>
            Reopen {title}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`desktop-window window-animate-open${isDragging ? ' desktop-window--dragging' : ''}`}
      style={{
        ['--window-offset-x' as string]: `${offset.x}px`,
        ['--window-offset-y' as string]: `${offset.y}px`,
      }}
    >
      <div
        className="desktop-window-titlebar"
        title="Drag to move · Double-click to reset position"
        onPointerDown={handleTitleBarPointerDown}
        onPointerMove={handleTitleBarPointerMove}
        onPointerUp={handleTitleBarPointerUp}
        onPointerCancel={handleTitleBarPointerUp}
        onDoubleClick={() => onOffsetChange({ x: 0, y: 0 })}
      >
        <div className="window-title-group">
          <span className="window-title-badge" aria-hidden="true">
            <BrandLogo size={12} />
          </span>
          <span className="window-title-text">{title}</span>
        </div>

        <span className="window-title-grip" aria-hidden="true">
          <span className="window-grip-line" />
          <span className="window-grip-line" />
          <span className="window-grip-line" />
        </span>

        <div className="window-controls">
          <button
            type="button"
            className="window-control-btn"
            aria-label="Minimise window"
            onClick={onMinimise}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <line x1="2" y1="7.5" x2="10" y2="7.5" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </button>
          <button
            type="button"
            className="window-control-btn"
            aria-label="Close window"
            onClick={onClose}
          >
            <CloseIcon className="window-control-icon" />
          </button>
        </div>
      </div>

      <div className="desktop-window-body">{children}</div>
    </div>
  );
}
