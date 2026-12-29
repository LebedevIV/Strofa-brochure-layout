import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bookmark, RotateCcw } from 'lucide-react';
import type { PaperFormatId } from '../types/chapbook';
import type { StoredDuplexPrefs } from '../utils/directPrint';
import {
  valuesEqual,
  type DuplexDefaults,
  type FormatGeometryDefaults,
  type FormatScopedKey,
  type GlobalBookletDefaults,
  type GlobalDefaultKey,
  type UserDefaultsProfile,
} from '../utils/userDefaults';

export interface UserDefaultsController {
  profile: UserDefaultsProfile;
  overrideCount: number;
  cloudSynced: boolean;
  onPinGlobal: (patch: GlobalBookletDefaults, label?: string) => void;
  onResetGlobal: (keys: readonly GlobalDefaultKey[], label?: string) => void;
  onPinFormat: (formatId: PaperFormatId, patch: FormatGeometryDefaults, label?: string) => void;
  onResetFormat: (formatId: PaperFormatId, keys: readonly FormatScopedKey[], label?: string) => void;
  onPinDuplex: (patch: DuplexDefaults, label?: string) => void;
  onResetDuplex: (keys: readonly (keyof StoredDuplexPrefs)[], label?: string) => void;
  onCaptureCurrentProject: (duplex?: Partial<StoredDuplexPrefs>) => void;
  onResetAll: () => void;
  onOpenModal: () => void;
}

interface DefaultSettingControlProps {
  label: string;
  currentValues: Record<string, unknown>;
  userValues?: Record<string, unknown>;
  factoryValues: Record<string, unknown>;
  hasUserDefault: boolean;
  onPinCurrent: () => void;
  onApplyValue: (patch: Record<string, unknown>) => void;
  onClearUserDefault: () => void;
  compact?: boolean;
}

function allKeysMatch(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  keys: string[]
): boolean {
  return keys.every((k) => valuesEqual(a[k], b[k]));
}

export const DefaultSettingControl: React.FC<DefaultSettingControlProps> = ({
  label,
  currentValues,
  userValues,
  factoryValues,
  hasUserDefault,
  onPinCurrent,
  onApplyValue,
  onClearUserDefault,
  compact = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{ top: number; left: number; openUp: boolean } | null>(
    null
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const resetBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!menuOpen || !resetBtnRef.current) {
      setMenuCoords(null);
      return;
    }
    const updatePos = () => {
      const btn = resetBtnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuW = 216;
      const estimatedH = 128;
      const margin = 8;
      let left = rect.right - menuW;
      if (left < margin) left = margin;
      if (left + menuW > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - menuW - margin);
      }
      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const openUp = spaceBelow < estimatedH && rect.top > estimatedH;
      const top = openUp ? rect.top - 4 : rect.bottom + 4;
      setMenuCoords({ top, left, openUp });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const keys = Object.keys(factoryValues);
  const matchesUser = hasUserDefault && userValues ? allKeysMatch(currentValues, userValues, keys) : false;
  const matchesFactory = allKeysMatch(currentValues, factoryValues, keys);
  const showReset = !matchesFactory || (hasUserDefault && !matchesUser) || hasUserDefault;

  const btnSize = compact ? 'p-0.5' : 'p-1';
  const iconSize = compact ? 'w-3 h-3' : 'w-3.5 h-3.5';

  const handleResetClick = () => {
    if (!hasUserDefault) {
      // No custom user default: reset directly to developer factory value
      onApplyValue(factoryValues);
      return;
    }
    setMenuOpen((prev) => !prev);
  };

  const menuEl =
    menuOpen && hasUserDefault && menuCoords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Сброс: ${label}`}
            style={{
              position: 'fixed',
              top: menuCoords.top,
              left: menuCoords.left,
              width: 216,
              transform: menuCoords.openUp ? 'translateY(-100%)' : undefined,
            }}
            className="rounded-lg border border-[#DDD9CE] dark:border-[#2C2C36] bg-[#FAF9F6] dark:bg-[#15151B] shadow-2xl py-1 z-[100] text-[11px]"
          >
            {userValues && !matchesUser && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onApplyValue(userValues);
                }}
                className="w-full px-3 py-1.5 text-left text-[#171717] dark:text-[#EDEDEA] hover:bg-[#EFECE4] dark:hover:bg-[#21212A] transition-colors cursor-pointer"
              >
                К моему умолчанию
              </button>
            )}
            {!matchesFactory && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onApplyValue(factoryValues);
                }}
                className="w-full px-3 py-1.5 text-left text-[#171717] dark:text-[#EDEDEA] hover:bg-[#EFECE4] dark:hover:bg-[#21212A] transition-colors cursor-pointer"
              >
                К заводскому (в проекте)
              </button>
            )}
            <div className="my-1 border-t border-[#E6E3DA] dark:border-[#25252F]" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onClearUserDefault();
              }}
              className="w-full px-3 py-1.5 text-left text-[#A33024] dark:text-[#F28477] hover:bg-[#C43E2F]/10 transition-colors cursor-pointer"
            >
              Сбросить моё по умолчанию
            </button>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-0.5 shrink-0">
      <button
        type="button"
        onClick={onPinCurrent}
        aria-label={`Использовать по умолчанию: ${label}`}
        aria-pressed={matchesUser}
        title={
          matchesUser
            ? `Сохранено как ваше значение по умолчанию (${label})`
            : `Использовать текущее значение по умолчанию для новых проектов (${label})`
        }
        className={`${btnSize} rounded transition-colors cursor-pointer ${
          matchesUser
            ? 'text-[#C85A32] dark:text-[#F08860] hover:bg-[#C85A32]/12'
            : 'text-[#928E85] dark:text-[#6E6E7A] hover:text-[#C85A32] dark:hover:text-[#F08860] hover:bg-black/5 dark:hover:bg-white/5'
        }`}
      >
        <Bookmark
          className={iconSize}
          fill={matchesUser ? 'currentColor' : 'none'}
        />
      </button>

      {showReset && (
        <button
          ref={resetBtnRef}
          type="button"
          onClick={handleResetClick}
          aria-label={`Сбросить настройку: ${label}`}
          aria-haspopup={hasUserDefault ? 'menu' : undefined}
          aria-expanded={hasUserDefault ? menuOpen : undefined}
          title={
            hasUserDefault
              ? `Сбросить «${label}» (к моему умолчанию или заводскому)`
              : `Сбросить «${label}» к заводскому значению`
          }
          className={`${btnSize} rounded text-[#928E85] dark:text-[#6E6E7A] hover:text-[#171717] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer`}
        >
          <RotateCcw className={iconSize} />
        </button>
      )}

      {menuEl}
    </div>
  );
};
