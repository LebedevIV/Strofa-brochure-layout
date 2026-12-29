import React, { useEffect, useState } from 'react';
import { Bookmark, Cloud, HardDrive, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { listUserDefaultOverrides } from '../utils/userDefaults';
import type { UserDefaultsController } from './DefaultSettingControl';

interface UserDefaultsModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultsCtrl: UserDefaultsController;
  hasActiveProject: boolean;
}

export const UserDefaultsModal: React.FC<UserDefaultsModalProps> = ({
  isOpen,
  onClose,
  defaultsCtrl,
  hasActiveProject,
}) => {
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmResetAll(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const items = listUserDefaultOverrides(defaultsCtrl.profile);
  const globalItems = items.filter((i) => i.section === 'global');
  const formatItems = items.filter((i) => i.section === 'format');
  const duplexItems = items.filter((i) => i.section === 'duplex');

  const handleResetItem = (item: (typeof items)[number]) => {
    if (item.section === 'global' && item.globalKeys) {
      defaultsCtrl.onResetGlobal(item.globalKeys, item.label);
    } else if (item.section === 'format' && item.formatId && item.formatKeys) {
      defaultsCtrl.onResetFormat(item.formatId, item.formatKeys, item.label);
    } else if (item.section === 'duplex' && item.duplexKeys) {
      defaultsCtrl.onResetDuplex(item.duplexKeys, item.label);
    }
  };

  const renderSection = (title: string, sectionItems: typeof items) => {
    if (sectionItems.length === 0) return null;
    return (
      <div className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#6B6760] dark:text-[#9A9AA6]">
          {title} ({sectionItems.length})
        </h3>
        <div className="rounded-lg border border-[#DDD9CE] dark:border-[#272730] divide-y divide-[#EAE6DC] dark:divide-[#22222B] bg-white dark:bg-[#17171D]">
          {sectionItems.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium text-[#171717] dark:text-[#EDEDEA] truncate">
                  {item.label}
                </div>
                <div className="text-[11px] font-mono-tabular text-[#6B6760] dark:text-[#9696A4]">
                  Моё: <span className="text-[#B4532A] dark:text-[#F09A7A] font-medium">{item.userValueText}</span>
                  {' · '}заводское: {item.factoryValueText}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleResetItem(item)}
                title={`Сбросить «${item.label}» к заводскому`}
                aria-label={`Сбросить «${item.label}» к заводскому`}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md border border-[#DDD9CE] dark:border-[#2E2E38] text-[#4A4741] dark:text-[#C5C5CE] hover:border-[#C85A32] hover:text-[#C85A32] transition-colors shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Сбросить</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-defaults-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/60"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#DDD9CE] dark:border-[#27272E] bg-[#FAF9F6] dark:bg-[#131317] text-[#171717] dark:text-[#EDEDEA] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E6E3DA] dark:border-[#222228] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[#C85A32] shrink-0" />
            <div className="min-w-0">
              <h2 id="user-defaults-modal-title" className="text-base font-semibold leading-tight">
                Мои настройки по умолчанию
              </h2>
              <p className="text-[11px] text-[#6B6760] dark:text-[#9A9AA6] mt-0.5 flex items-center gap-1.5">
                {defaultsCtrl.cloudSynced ? (
                  <>
                    <Cloud className="w-3 h-3 text-[#2E7D6B] dark:text-[#66C7AF] shrink-0" />
                    <span>Сохраняются в вашем Google-аккаунте и локально в браузере</span>
                  </>
                ) : (
                  <>
                    <HardDrive className="w-3 h-3 shrink-0" />
                    <span>Хранятся локально в этом браузере</span>
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки по умолчанию"
            className="p-1.5 rounded-md text-[#6B6760] dark:text-[#9A9AA6] hover:text-[#171717] dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <p className="text-xs leading-relaxed text-[#5C5952] dark:text-[#A4A4B0]">
            Эти значения автоматически подставляются при создании <strong>следующих</strong> проектов (текущие открытые книги не меняются). Поля, кегль и вылет сохраняются отдельно для каждого формата, чтобы настройки A5/A6 не сжимали мини-форматы A8/A9.
          </p>

          {items.length === 0 ? (
            <div className="p-5 rounded-lg border border-dashed border-[#D4CFC2] dark:border-[#2E2E38] bg-[#F4F2EC]/50 dark:bg-[#17171D] text-center space-y-1.5">
              <Bookmark className="w-5 h-5 text-[#928E85] mx-auto" />
              <div className="text-xs font-medium text-[#2E2C28] dark:text-[#DCDCE2]">
                Сейчас используются заводские настройки «Строфы»
              </div>
              <p className="text-[11px] text-[#6B6760] dark:text-[#9696A4] max-w-sm mx-auto">
                Нажмите иконку закладки рядом с любой настройкой во вкладках «Макет и печать», «Спуск полос» или в окне экспорта PDF — либо сохраните текущие параметры проекта целиком ниже.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {renderSection('Глобальные настройки', globalItems)}
              {renderSection('Геометрия по форматам', formatItems)}
              {renderSection('Двусторонняя печать A4', duplexItems)}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-5 py-3.5 border-t border-[#E6E3DA] dark:border-[#222228] bg-[#F4F2EC] dark:bg-[#101014] shrink-0">
          <div className="flex items-center gap-2">
            {items.length > 0 &&
              (!confirmResetAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2E2E38] text-[#A33024] dark:text-[#F28477] hover:bg-[#C43E2F]/10 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Сбросить всё к заводским</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      defaultsCtrl.onResetAll();
                      setConfirmResetAll(false);
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C43E2F] text-white hover:bg-[#A93225] transition-colors cursor-pointer"
                  >
                    Подтвердить сброс
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(false)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-[#DDD9CE] dark:border-[#2E2E38] cursor-pointer"
                  >
                    Отмена
                  </button>
                </div>
              ))}
          </div>

          <div className="flex items-center gap-2">
            {hasActiveProject && (
              <button
                type="button"
                onClick={() => defaultsCtrl.onCaptureCurrentProject()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#C85A32] text-white hover:bg-[#B24B26] transition-colors cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5" />
                <span>Сохранить текущие настройки</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-[#DDD9CE] dark:border-[#2B2B34] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              Готово
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
