/**
 * Direct printing helper for millimeter-accurate PDF output without saving a file to disk.
 *
 * Why NOT naive `window.print()` on the React DOM?
 * - Browsers inject headers/footers, ignore exact mm page dimensions across engines,
 *   and inside iframes or mobile WebViews print the UI shell instead of the booklet.
 *
 * Best practice used here:
 * - Generate the exact same vector A4 PDF Blob as export, load it inside a hidden
 *   same-origin iframe, and invoke `iframe.contentWindow.print()`.
 * - Keep the Blob URL alive long enough for the OS print spooler to read it,
 *   and report cleanly when a browser blocks silent iframe printing (e.g. iOS Safari)
 *   so the UI can offer an inline preview / one-tap download fallback.
 */

export interface DirectPrintResult {
  triggered: boolean;
  reason?: 'blocked' | 'unsupported';
}

const PRINT_CLEANUP_DELAY_MS = 90_000;

export function printPdfBlobDirectly(blob: Blob): Promise<DirectPrintResult> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve({ triggered: false, reason: 'unsupported' });
      return;
    }

    const url = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '1px';
    iframe.style.height = '1px';
    iframe.style.border = '0';
    iframe.style.opacity = '0.01';
    iframe.style.pointerEvents = 'none';

    let settled = false;
    const finish = (result: DirectPrintResult) => {
      if (settled) return;
      settled = true;
      setTimeout(() => {
        try {
          if (iframe.parentNode) {
            iframe.parentNode.removeChild(iframe);
          }
        } catch {
          // Ignore already removed iframe
        }
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoked URL
        }
      }, PRINT_CLEANUP_DELAY_MS);
      resolve(result);
    };

    const timeout = setTimeout(() => {
      // Fallback: PDF viewer plugin never fired onload in headless/mobile browser
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        finish({ triggered: true });
      } catch {
        finish({ triggered: false, reason: 'blocked' });
      }
    }, 3500);

    iframe.onload = () => {
      clearTimeout(timeout);
      // Small tick lets Chromium/Firefox built-in PDF viewer finish mounting before print()
      setTimeout(() => {
        try {
          const win = iframe.contentWindow;
          if (!win || typeof win.print !== 'function') {
            finish({ triggered: false, reason: 'unsupported' });
            return;
          }
          win.focus();
          win.print();
          finish({ triggered: true });
        } catch {
          finish({ triggered: false, reason: 'blocked' });
        }
      }, 280);
    };

    iframe.onerror = () => {
      clearTimeout(timeout);
      finish({ triggered: false, reason: 'blocked' });
    };

    iframe.src = url;
    document.body.appendChild(iframe);
  });
}

const DUPLEX_PREFS_KEY = 'strofa_print_duplex_prefs_v1';

export interface StoredDuplexPrefs {
  duplexMethod: 'manual' | 'auto';
  duplexFlip: 'short-edge' | 'long-edge';
  duplexPageOrder: 'interleaved' | 'fronts-then-backs';
  reverseBackOrder: boolean;
  includeFeedMarks: boolean;
  duplexOffsetXMm: number;
  duplexOffsetYMm: number;
}

export function loadStoredDuplexPrefs(): Partial<StoredDuplexPrefs> {
  try {
    const raw = localStorage.getItem(DUPLEX_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<StoredDuplexPrefs>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveStoredDuplexPrefs(prefs: StoredDuplexPrefs): void {
  try {
    localStorage.setItem(DUPLEX_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}
