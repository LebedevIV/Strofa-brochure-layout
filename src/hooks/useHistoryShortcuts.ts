import { useEffect } from 'react';

export interface HistoryShortcutsOptions {
  enabled: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenCommandPalette?: () => void;
}

/**
 * Global keyboard shortcuts for Undo/Redo (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y)
 * and the Command Palette (Ctrl/Cmd+K). Skips Undo/Redo inside editable inputs
 * so native text undo remains intact.
 */
export function useHistoryAndPaletteShortcuts({
  enabled,
  onUndo,
  onRedo,
  onOpenCommandPalette,
}: HistoryShortcutsOptions): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();

      if (key === 'k' && onOpenCommandPalette) {
        e.preventDefault();
        onOpenCommandPalette();
        return;
      }

      if (!enabled) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditable) return;

      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        onUndo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        onRedo();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, onUndo, onRedo, onOpenCommandPalette]);
}
