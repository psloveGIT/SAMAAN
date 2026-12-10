import { useEffect } from 'react';

export interface HotkeyHandlers {
  onTogglePrivacy: () => void;
  onFocusSearch: () => void;
}

/**
 * Registers global SAMAAN keyboard shortcuts using physical `event.code`
 * so shortcuts work identically regardless of active Persian/English keyboard layout.
 */
export function useHotkeys(handlers: HotkeyHandlers): void {
  const { onTogglePrivacy, onFocusSearch } = handlers;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyH') {
        event.preventDefault();
        onTogglePrivacy();
        return;
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'KeyK') {
        event.preventDefault();
        onFocusSearch();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onTogglePrivacy, onFocusSearch]);
}
