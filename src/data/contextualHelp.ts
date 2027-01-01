import type { HelpSectionId } from '../utils/deepLinks';

export interface ContextualHelpEntry {
  id: string;
  title: string;
  summary: string;
  tip?: string;
  sectionId: HelpSectionId;
  sectionLabel: string;
}

/**
 * Curated list of non-trivial concepts where a subtle `?` button adds real clarity.
 * Obvious actions (Undo/Redo, Export, Close, Save) intentionally omit `?` to avoid UI clutter.
 */
export const CONTEXTUAL_HELP: Readonly<Record<string, ContextualHelpEntry>> = {
  creepMode: {
    id: 'creepMode',
    title: 'Компенсация сползания (creep)',
    summary:
      'Чем толще тетрадка, тем сильнее внутренние листы выступают за обрез после сгиба. Режим «Подрезка ширины» (Model 2) аккуратно сужает внутренние полосы к сгибу, сохраняя ровные внешние поля.',
    tip: 'Для тонких брошюр на 1–3 листа можно оставить сползание 0 мм.',
    sectionId: 'imposition',
    sectionLabel: 'Спуск полос и сгиб',
  },
  resizeStrategy: {
    id: 'resizeStrategy',
    title: 'Стратегия изменения формата',
    summary:
      'При переходе на меньший или больший размер страницы режим «Переверстка» (reflow) пересчитывает отступы и кегль под новый лист, а «Дополнение полей» сохраняет вёрстку, меняя лишь свободные поля.',
    sectionId: 'imposition',
    sectionLabel: 'Спуск полос и сгиб',
  },
  nupCutMode: {
    id: 'nupCutMode',
    title: 'Общий рез и вылет под обрез',
    summary:
      '«Общий рез» ставит копии вплотную, чтобы разделять их одним движением резака. «С вылетом» добавляет зазор и запас цвета по периметру — удобно, если фон или иллюстрация уходят в край.',
    tip: 'Сохранённые значения вылета и зазора не теряются при переключении режимов.',
    sectionId: 'imposition',
    sectionLabel: 'Спуск полос и сгиб',
  },
  cutLineGapPt: {
    id: 'cutLineGapPt',
    title: 'Шаг точек линии реза',
    summary:
      'Управляет расстоянием между точками или штрихами линии реза (в пунктах). Меньший шаг делает пунктир плотным и заметным для точного реза по линейке, но ненавязчивым при сгибе.',
    sectionId: 'imposition',
    sectionLabel: 'Спуск полос и сгиб',
  },
  printerMarginMm: {
    id: 'printerMarginMm',
    title: 'Непечатные поля принтера',
    summary:
      'Почти каждый домашний принтер не может печатать вплотную к краю A4. Укажите реальный отступ вашего принтера (обычно 4–6 мм) — его удобно измерить через пробный лист «Тест полей принтера».',
    sectionId: 'pdf-print',
    sectionLabel: 'PDF и печать A4',
  },
  edgeAsCut: {
    id: 'edgeAsCut',
    title: 'Поля принтера как поля страниц',
    summary:
      'Раскладка прижимается к краю A4 (0 мм): заводские края листа становятся готовыми обрезами, а непечатные поля принтера превращаются в белые поля страниц.',
    tip: 'Перед печатью проверьте предупреждения безопасности края (90° поворот, колонтитулы, рамки, фон).',
    sectionId: 'pdf-print',
    sectionLabel: 'PDF и печать A4',
  },
  pageMarginOverride: {
    id: 'pageMarginOverride',
    title: 'Индивидуальные поля страницы',
    summary:
      'Переопределение полей для конкретной страницы защищает её от глобальных правок макета (подсвечивается на листе ярким маркером). Чтобы снова наследовать поля книги, нажмите «↺».',
    sectionId: 'editor',
    sectionLabel: 'Редактор и типографика',
  },
  bleedMm: {
    id: 'bleedMm',
    title: 'Вылет под обрез (bleed)',
    summary:
      'Дополнительный запас фона или картинки за линией чистового обреза (обычно 2–3 мм), чтобы при небольшой неточности ножа на краю не появилась белая полоса.',
    sectionId: 'prepress-3d',
    sectionLabel: 'Допечатная подготовка и 3D',
  },
  duplexPrinting: {
    id: 'duplexPrinting',
    title: 'Двусторонняя печать A4',
    summary:
      'При ручном дуплексе «сначала лица, затем обороты» удобно переложить всю стопку один раз. Ориентация переворота по короткому краю (short-edge) используется для альбомного листа A4.',
    sectionId: 'pdf-print',
    sectionLabel: 'PDF и печать A4',
  },
  duplexCalibration: {
    id: 'duplexCalibration',
    title: 'Калибровка сдвига оборота (X/Y)',
    summary:
      'Механизм подачи бумаги почти всегда смещает оборот на 0,5–2 мм. Напечатайте лист 1 с метками ▸/⊕, измерьте сдвиг и введите поправку в миллиметрах, чтобы лица и обороты совпали точно.',
    sectionId: 'pdf-print',
    sectionLabel: 'PDF и печать A4',
  },
  accessMode: {
    id: 'accessMode',
    title: 'Белый список и открытый режим',
    summary:
      'В режиме «Только белый список» создавать новые облачные проекты могут только администратор и перечисленные email с включённым флагом. В «Открытом» — любой вошедший с подтверждённым Google-аккаунтом.',
    tip: 'Владельцы уже созданных проектов сохраняют доступ к ним в любом режиме.',
    sectionId: 'cloud-snapshots',
    sectionLabel: 'Облако и снимки',
  },
  publicSnapshotVsInvite: {
    id: 'publicSnapshotVsInvite',
    title: 'Публичный снимок (#view) vs приглашение (#join)',
    summary:
      'Ссылка #view — это снимок только для чтения (вход не нужен, обновляется вручную владельцем). Ссылка #join даёт живой доступ к проекту с выбранной ролью (редактор, верстальщик или читатель).',
    sectionId: 'cloud-snapshots',
    sectionLabel: 'Облако и снимки',
  },
  anonymousGuestInvite: {
    id: 'anonymousGuestInvite',
    title: 'Гостевой вход без Google',
    summary:
      'Позволяет соавтору зайти по приглашению только по имени (через Firebase Anonymous Auth). Для работы в консоли Firebase должен быть включён провайдер Anonymous.',
    sectionId: 'cloud-snapshots',
    sectionLabel: 'Облако и снимки',
  },
  sheetCount: {
    id: 'sheetCount',
    title: 'Физические листы и кратность 4',
    summary:
      'Один сложенный пополам лист образует 4 страницы микрокнижки. При изменении числа листов задняя обложка автоматически переносится на последнюю страницу.',
    sectionId: 'imposition',
    sectionLabel: 'Спуск полос и сгиб',
  },
  paperTint: {
    id: 'paperTint',
    title: 'Цвет фона бумаги и печать на Ч/Б принтере',
    summary:
      'Оттенок бумаги сразу виден на разворотах редактора (по умолчанию тёплый кремовый #FAF7F0). Для чёрно-белого принтера включите в экспорте галочку «Белая бумага при печати PDF» — фон станет чисто белым, а светлый текст автоматически переведётся в тёмный.',
    sectionId: 'pdf-print',
    sectionLabel: 'PDF и печать A4',
  },
  autoPageCount: {
    id: 'autoPageCount',
    title: 'Автоматическое число страниц',
    summary:
      'В режиме «Авто по разрывам» (включён по умолчанию для новых сборников) объём книги сам подстраивается под число разделителей --- (кратно 4 страницам), без ручного выбора числа листов заранее.',
    sectionId: 'bulk-import',
    sectionLabel: 'Рукопись и импорт',
  },
  fontLivePreview: {
    id: 'fontLivePreview',
    title: 'Живой предпросмотр шрифтов',
    summary:
      'На ПК наведение курсора или стрелки ↑/↓ в каталоге сразу примеряют шрифт на живом развороте, а выделенный фрагмент текста подставляется как образец. На смартфоне выбор сначала показывается в нижней шторке с кнопкой «Применить».',
    sectionId: 'editor',
    sectionLabel: 'Редактор и типографика',
  },
  byoFirebase: {
    id: 'byoFirebase',
    title: 'Своя база Firebase без форка',
    summary:
      'Можно подключить собственный проект Firebase прямо в браузере (хранится только в localStorage этого устройства, не передаётся в URL и отключается на file://). Серверные AI-функции используют только конфигурацию владельца хоста.',
    sectionId: 'cloud-snapshots',
    sectionLabel: 'Облако и снимки',
  },
};

export type ContextualHelpKey = keyof typeof CONTEXTUAL_HELP;
