import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import {
  getThemeModeShortLabel,
  getThemeModeTitle,
  type ThemeMode,
} from '../utils/themePreference';

interface ThemeCycleButtonProps {
  mode: ThemeMode;
  onCycle: () => void;
  size?: 'xs' | 'sm';
}

export const ThemeCycleButton: React.FC<ThemeCycleButtonProps> = ({
  mode,
  onCycle,
  size = 'xs',
}) => {
  const label = getThemeModeShortLabel(mode);
  const title = getThemeModeTitle(mode);
  const Icon = mode === 'light' ? Sun : mode === 'dark' ? Moon : Monitor;
  const padding = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-2 sm:px-2.5 py-1 text-xs';

  return (
    <button
      type="button"
      onClick={onCycle}
      title={title}
      aria-label={title}
      data-theme-mode={mode}
      className={`inline-flex items-center gap-1.5 ${padding} rounded-md border border-[#DDD9CE] dark:border-[#2A2A33] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#171717] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
};
