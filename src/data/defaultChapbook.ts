import type {
  BookletSettings,
  ChapbookPage,
  ChapbookProject,
  PaperFormatId,
} from '../types/chapbook';
import {
  createBlankPage,
  generateProjectId,
  generateShareCode,
  getRecommendedSettingsForFormat,
} from '../utils/imposition';
import {
  CURRENT_CUT_LINE_STYLE_VERSION,
  DEFAULT_DOTTED_LINE,
  getActiveDefaultCutLinePreset,
} from '../utils/cutLinePresets';

export const DEFAULT_BOOKLET_SETTINGS: BookletSettings = {
  formatId: 'a5-half',
  sheetWidthMm: 210,
  sheetHeightMm: 148,
  sheetCount: 10, // 10 folded A5 sheets = 40 A6 pages
  marginTopMm: 13,
  marginBottomMm: 14,
  marginInnerMm: 13,
  marginOuterMm: 10,
  creepPerSheetMm: 0.2,
  bleedMm: 3,
  showCropMarks: true,
  showFoldLine: true,
  showPageNumbers: true,
  cutLineStyle: DEFAULT_DOTTED_LINE.style,
  cutLineWidthPt: DEFAULT_DOTTED_LINE.widthPt,
  cutLineGapPt: DEFAULT_DOTTED_LINE.gapPt,
  cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
  headerText: 'Шёпот бумаги',
  footerText: '',
  paperTint: '#FAF7F0',
  defaultFont: 'Cormorant Garamond',
  defaultFontSizePt: 10.5,
  defaultLineHeight: 1.48,
  defaultTextColor: '#1D1B18',
};

function resolveInitialCutLineSettings(): Pick<
  BookletSettings,
  'cutLineStyle' | 'cutLineWidthPt' | 'cutLineGapPt' | 'cutLineStyleVersion'
> {
  const savedDefault = getActiveDefaultCutLinePreset();
  if (savedDefault) {
    return {
      cutLineStyle: savedDefault.style,
      cutLineWidthPt: savedDefault.widthPt,
      cutLineGapPt: savedDefault.gapPt,
      cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
    };
  }
  return {
    cutLineStyle: DEFAULT_DOTTED_LINE.style,
    cutLineWidthPt: DEFAULT_DOTTED_LINE.widthPt,
    cutLineGapPt: DEFAULT_DOTTED_LINE.gapPt,
    cutLineStyleVersion: CURRENT_CUT_LINE_STYLE_VERSION,
  };
}

const SEED_POEMS: Partial<Record<number, Omit<ChapbookPage, 'pageNumber'>>> = {
  1: {
    kind: 'cover',
    title: 'ШЁПОТ БУМАГИ',
    epigraph: 'Стихотворения в карманном переплёте',
    body: 'А. Соколов',
    footerNote: 'Петербург · 2026',
    style: {
      fontFamily: 'Cormorant Garamond',
      titleFontSizePt: 20,
      fontSizePt: 11,
      align: 'center',
      verticalAlign: 'center',
      ornament: 'frame',
      showPageNumber: false,
      showHeader: false,
      letterSpacingEm: 0.08,
      accentColor: '#A64624',
    },
  },
  2: {
    kind: 'blank',
    title: '',
    epigraph: '',
    body: '',
    footerNote: '',
    style: {
      showPageNumber: false,
      showHeader: false,
      ornament: 'none',
    },
  },
  3: {
    kind: 'title',
    title: 'Шёпот бумаги',
    epigraph: 'Избранные листки для чтения у окна',
    body: 'Тетрадь первая\nОсень — зима',
    footerNote: 'Издание в десять сгибов',
    style: {
      fontFamily: 'Cormorant Garamond',
      titleFontSizePt: 18,
      fontSizePt: 10.5,
      align: 'center',
      verticalAlign: 'center',
      ornament: 'fleuron',
      showPageNumber: false,
      showHeader: false,
    },
  },
  4: {
    kind: 'epigraph',
    title: '',
    epigraph: '«Бумага помнит тепло ладони дольше,\nчем город помнит шаг прохожего.»',
    body: 'Посвящается тем, кто носит стихи\nв нагрудном кармане пальто.',
    footerNote: '',
    style: {
      fontFamily: 'EB Garamond',
      fontSizePt: 10,
      align: 'center',
      verticalAlign: 'center',
      ornament: 'diamond',
      showPageNumber: false,
      showHeader: false,
    },
  },
  5: {
    kind: 'poem',
    title: 'Фонарщик на Мойке',
    epigraph: '',
    body: `Когда туман спускается на мост,
И стынет медь на гранях парапета,
Зажги мне свет, как самый тихий тост
За уходящий берег бабьего лета.

Вода несёт обрывки фонарей,
Листает ветер жёлтые страницы,
И в переулке старых типографий
Ещё не спят свинцовые ресницы.

Мы сложим лист — и выйдет тихий дом,
Где каждая строка согрета сгибом,
А за окном серебряным дождём
Осенний вечер дышит над заливом.`,
    footerNote: 'Октябрь',
    style: {
      fontFamily: 'Cormorant Garamond',
      fontSizePt: 10.5,
      lineHeight: 1.46,
      align: 'left',
      ornament: 'asterism',
    },
  },
  6: {
    kind: 'poem',
    title: 'Ночной трамвай',
    epigraph: '',
    body: `По рельсам спит железная река,
Вагон звенит, как ложка в подстаканнике,
И тянутся ночные облака
За тихим светом в замерзающем окне.

Кондуктор отрывает мне билет —
Шершавый лоскуток чужой судьбы,
Где шестизначный выцветает след
От остановки до лесной избы.

А впереди — неясный поворот,
Где фонари качаются на нитке,
И кто-то на стекле ладонью трёт
Две строчки из забытой открытки.`,
    footerNote: '',
    style: {
      fontFamily: 'Lora',
      fontSizePt: 9.8,
      lineHeight: 1.5,
      align: 'left',
      ornament: 'rule',
    },
  },
  7: {
    kind: 'poem',
    title: 'Чай с бергамотом',
    epigraph: '',
    body: `Над чашкой вьётся тонкая резьба
Прозрачного, почти живого пара.
Часы идут. Молчит моя изба.
В углу чернеет старая гитара.

Не торопи вечерние слова —
Пусть остывают медленно, как угли.
Пока шумит последняя листва,
Все острые углы становятся округлы.

И если снег придёт под самый свет,
Укроет сад белейшею тетрадью,
Мы обведём его неспешный след
Простым пером с негромкой благодатью.`,
    footerNote: 'Ноябрь',
    style: {
      fontFamily: 'EB Garamond',
      fontSizePt: 10.5,
      lineHeight: 1.48,
      align: 'left',
      ornament: 'asterism',
      dropCap: true,
    },
  },
  8: {
    kind: 'poem',
    title: 'Письмо без адреса',
    epigraph: 'Из дорожной записной книжки',
    body: `Пишу тебе на краешке стола,
Где лампа чертит жёлтую границу.
Здесь тишина, как чистая зола,
Ложится на открытую страницу.

За шторами шумит далёкий порт,
Гудки уходят в стылую прохладу,
И время, словно бережный натюрморт,
Расставило тени вдоль фасада.

Не отвечай. Достаточно прочесть
И сложить лист по линии сгиба —
В простом конверте уместилась весть,
Которой раньше не было, но — жива.`,
    footerNote: '',
    style: {
      fontFamily: 'Playfair Display',
      fontSizePt: 9.6,
      lineHeight: 1.52,
      align: 'left',
      ornament: 'diamond',
    },
  },
  9: {
    kind: 'poem',
    title: 'Первый иней',
    epigraph: '',
    body: `Утром трава стала звонкой, как стекло,
Ветер прошёл — и рассыпался бисер.
В сером окне наконец рассвело,
Небо раскрылось, как чистый эскиз.

Выйди на крыльцо, послушай тишину:
Каждая ветка в серебряной нити.
Осень сдаёт золотую казну
Тихой, прозрачной, безмолвной свите.`,
    footerNote: 'Декабрь',
    style: {
      fontFamily: 'Literata',
      fontSizePt: 10,
      lineHeight: 1.52,
      align: 'center',
      verticalAlign: 'center',
      ornament: 'fleuron',
    },
  },
  10: {
    kind: 'poem',
    title: 'Заметки на полях',
    epigraph: '',
    body: `У книжки малой — лёгкое дыханье:
Десяток сложенных листов А5.
В ней поместились встречи и прощанья,
И всё, что страшно вслух пересказать.

Шуршит бумага, тёплая от рук,
Блестит в корешке тонкая скрепка —
Так замыкается неспешный круг,
В котором слово держится так крепко.`,
    footerNote: '',
    style: {
      fontFamily: 'Marck Script',
      fontSizePt: 12.5,
      lineHeight: 1.45,
      align: 'center',
      verticalAlign: 'center',
      ornament: 'rule',
    },
  },
  11: {
    kind: 'poem',
    title: 'Типографская краска',
    epigraph: '',
    body: `Пахнет свежестью свинца и льна,
Резак оставил ровную кромку.
На белом поле каждая волна
Ложится чётко, тихо и негромко.

Два миллиметра вылета под нож,
Полмиллиметра — бережно на сгиб,
Чтобы в ладони, в сумерки и дождь,
Ни слог, ни запятая не погиб.`,
    footerNote: '',
    style: {
      fontFamily: 'PT Serif',
      fontSizePt: 10,
      lineHeight: 1.5,
      align: 'left',
      ornament: 'asterism',
    },
  },
  12: {
    kind: 'poem',
    title: 'Почтовый ящик',
    epigraph: '',
    body: `Синий металл на углу переулка,
В щели — дыханье чужих городов.
Поезд уходит протяжно и гулко
Мимо огней и заснеженных крыш.

Вложи туда маленькую тетрадь —
Без марки, без штемпеля, без числа.
Кто-то сумеет её отыскать
И дочитать до самого тепла.`,
    footerNote: '',
    style: {
      fontFamily: 'JetBrains Mono',
      fontSizePt: 8.6,
      lineHeight: 1.58,
      align: 'left',
      ornament: 'rule',
    },
  },
  39: {
    kind: 'colophon',
    title: 'Выходные данные',
    epigraph: '',
    body: `А. Соколов\n«Шёпот бумаги»\n\nФормат издания: A6 (105 × 148 мм)\nПечатный лист: A5, 10 листов в накидку\nОбъём: 40 страниц\n\nСвёрстано в веб-студии «Строфа»\nТираж: 50 нумерованных экземпляров`,
    footerNote: 'Экземпляр № _____',
    style: {
      fontFamily: 'Cormorant Garamond',
      fontSizePt: 9.2,
      lineHeight: 1.45,
      align: 'center',
      verticalAlign: 'bottom',
      ornament: 'rule',
      showPageNumber: false,
      showHeader: false,
    },
  },
  40: {
    kind: 'cover',
    title: '',
    epigraph: '',
    body: '«Стихи должны помещаться\nв ладони и в кармане.»',
    footerNote: 'СТРОФА · 2026',
    style: {
      fontFamily: 'Cormorant Garamond',
      fontSizePt: 10.5,
      lineHeight: 1.5,
      align: 'center',
      verticalAlign: 'center',
      ornament: 'diamond',
      showPageNumber: false,
      showHeader: false,
    },
  },
};

export function createSeedChapbookProject(ownerId = 'local', ownerName = 'Автор'): ChapbookProject {
  const totalPages = DEFAULT_BOOKLET_SETTINGS.sheetCount * 4;
  const pages: ChapbookPage[] = [];

  for (let num = 1; num <= totalPages; num += 1) {
    const seed = SEED_POEMS[num];
    if (seed) {
      pages.push({ pageNumber: num, ...seed });
    } else {
      pages.push(createBlankPage(num));
    }
  }

  return {
    id: generateProjectId(),
    title: 'Шёпот бумаги',
    subtitle: 'Стихотворения в карманном переплёте',
    author: 'А. Соколов',
    ownerId,
    ownerName,
    shareCode: generateShareCode(8),
    isShared: false,
    settings: { ...DEFAULT_BOOKLET_SETTINGS, ...resolveInitialCutLineSettings() },
    pages,
    isCloud: false,
    updatedAtMs: Date.now(),
  };
}

export function createEmptyChapbookProject(
  title: string,
  author: string,
  sheetCount = 10,
  ownerId = 'local',
  ownerName = 'Автор',
  formatId: PaperFormatId = 'a5-half',
  customSheetSize?: { widthMm: number; heightMm: number }
): ChapbookProject {
  const safeSheets = Math.min(25, Math.max(1, Math.round(sheetCount)));
  const totalPages = safeSheets * 4;
  const recommended = getRecommendedSettingsForFormat(formatId);
  const nextSettings: BookletSettings = {
    ...DEFAULT_BOOKLET_SETTINGS,
    ...resolveInitialCutLineSettings(),
    ...recommended,
    formatId,
    sheetCount: safeSheets,
    headerText: title || 'Новый сборник',
    ...(formatId === 'custom' && customSheetSize
      ? {
          sheetWidthMm: Math.min(600, Math.max(45, customSheetSize.widthMm)),
          sheetHeightMm: Math.min(600, Math.max(45, customSheetSize.heightMm)),
        }
      : {}),
  };
  const coverTitleSize = Math.max(
    6.5,
    Math.round(nextSettings.defaultFontSizePt * 1.9 * 2) / 2
  );
  const colophonFontSize = Math.max(
    3.5,
    Math.round(nextSettings.defaultFontSizePt * 0.88 * 2) / 2
  );
  const pages: ChapbookPage[] = [];

  for (let num = 1; num <= totalPages; num += 1) {
    if (num === 1) {
      pages.push({
        pageNumber: 1,
        kind: 'cover',
        title: title.toUpperCase() || 'НОВЫЙ СБОРНИК',
        epigraph: 'Стихотворения',
        body: author || 'Автор',
        footerNote: String(new Date().getFullYear()),
        style: {
          titleFontSizePt: coverTitleSize,
          align: 'center',
          verticalAlign: 'center',
          ornament: 'frame',
          showPageNumber: false,
          showHeader: false,
        },
      });
    } else if (num === totalPages - 1) {
      pages.push({
        pageNumber: num,
        kind: 'colophon',
        title: 'Выходные данные',
        epigraph: '',
        body: `${author || 'Автор'}\n«${title || 'Новый сборник'}»\n\nСвёрстано в студии «Строфа»`,
        footerNote: 'Экземпляр № _____',
        style: {
          fontSizePt: colophonFontSize,
          align: 'center',
          verticalAlign: 'bottom',
          ornament: 'rule',
          showPageNumber: false,
          showHeader: false,
        },
      });
    } else if (num === totalPages) {
      pages.push({
        pageNumber: num,
        kind: 'cover',
        title: '',
        epigraph: '',
        body: '',
        footerNote: 'СТРОФА',
        style: {
          align: 'center',
          verticalAlign: 'bottom',
          ornament: 'diamond',
          showPageNumber: false,
          showHeader: false,
        },
      });
    } else {
      pages.push(createBlankPage(num));
    }
  }

  return {
    id: generateProjectId(),
    title: title || 'Новый сборник',
    subtitle: 'Стихотворения',
    author: author || 'Автор',
    ownerId,
    ownerName,
    shareCode: generateShareCode(8),
    isShared: false,
    settings: nextSettings,
    pages,
    isCloud: false,
    updatedAtMs: Date.now(),
  };
}
