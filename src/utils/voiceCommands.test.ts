import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSpeechRecognitionSupported,
  joinSmartSplitSegments,
  parseLocalVoiceCommand,
} from './voiceCommands';

test('parseLocalVoiceCommand handles breaks without confusing remove vs insert', () => {
  assert.deepEqual(parseLocalVoiceCommand('Вставь разрыв страницы'), { kind: 'insert_break' });
  assert.deepEqual(parseLocalVoiceCommand('разрыв'), { kind: 'insert_break' });
  assert.deepEqual(parseLocalVoiceCommand('новая страница'), { kind: 'insert_break' });

  assert.deepEqual(parseLocalVoiceCommand('Убери разрыв'), { kind: 'remove_break' });
  assert.deepEqual(parseLocalVoiceCommand('Удали ближайший разрыв страницы'), {
    kind: 'remove_break',
  });
  assert.deepEqual(parseLocalVoiceCommand('Объедини страницы'), { kind: 'remove_break' });
});

test('parseLocalVoiceCommand handles undo/redo, apply, AI split, and theme', () => {
  assert.deepEqual(parseLocalVoiceCommand('Отмени действие'), { kind: 'undo' });
  assert.deepEqual(parseLocalVoiceCommand('Повтори'), { kind: 'redo' });
  assert.deepEqual(parseLocalVoiceCommand('Верни'), { kind: 'redo' });
  assert.deepEqual(parseLocalVoiceCommand('Примени в макет'), { kind: 'apply_manuscript' });
  assert.deepEqual(parseLocalVoiceCommand('Разбей стихи по смыслу'), { kind: 'ai_split' });
  assert.deepEqual(parseLocalVoiceCommand('Умная разбивка'), { kind: 'ai_split' });
  assert.deepEqual(parseLocalVoiceCommand('Включи тёмную тему'), {
    kind: 'set_theme',
    theme: 'dark',
  });
  assert.deepEqual(parseLocalVoiceCommand('светлая тема'), {
    kind: 'set_theme',
    theme: 'light',
  });
});

test('parseLocalVoiceCommand handles tabs, page numbers (digits & words), and exports', () => {
  assert.deepEqual(parseLocalVoiceCommand('Открой рукопись'), {
    kind: 'navigate_tab',
    tab: 'manuscript',
  });
  assert.deepEqual(parseLocalVoiceCommand('редактор'), {
    kind: 'navigate_tab',
    tab: 'editor',
  });
  assert.deepEqual(parseLocalVoiceCommand('спуск полос'), {
    kind: 'navigate_tab',
    tab: 'imposition',
  });
  assert.deepEqual(parseLocalVoiceCommand('покажи 3D буклет'), {
    kind: 'navigate_tab',
    tab: 'preview3d',
  });
  assert.deepEqual(parseLocalVoiceCommand('проекты'), {
    kind: 'navigate_tab',
    tab: 'projects',
  });
  assert.deepEqual(parseLocalVoiceCommand('справка'), {
    kind: 'navigate_tab',
    tab: 'help',
  });

  assert.deepEqual(parseLocalVoiceCommand('Перейди на страницу 7'), {
    kind: 'navigate_page',
    pageNumber: 7,
  });
  assert.deepEqual(parseLocalVoiceCommand('страница пять'), {
    kind: 'navigate_page',
    pageNumber: 5,
  });
  assert.deepEqual(parseLocalVoiceCommand('пятая страница'), {
    kind: 'navigate_page',
    pageNumber: 5,
  });

  assert.deepEqual(parseLocalVoiceCommand('Экспортируй PDF'), {
    kind: 'export',
    format: 'pdf',
  });
  assert.deepEqual(parseLocalVoiceCommand('Сохрани в ворд'), {
    kind: 'export',
    format: 'docx',
  });
  assert.deepEqual(parseLocalVoiceCommand('Скачай HTML'), {
    kind: 'export',
    format: 'html',
  });
});

test('parseLocalVoiceCommand falls back to unknown on free-form instructions', () => {
  const res = parseLocalVoiceCommand('Сделай формат А7 и увеличь поля');
  assert.equal(res.kind, 'unknown');
  if (res.kind === 'unknown') {
    assert.equal(res.transcript, 'Сделай формат А7 и увеличь поля');
  }
});

test('joinSmartSplitSegments sanitizes delimiter and skips blanks', () => {
  assert.equal(
    joinSmartSplitSegments(['  Стих 1\r\nстрока 2  ', '', '   ', 'Стих 2'], '///\nbad'),
    'Стих 1\nстрока 2\n\n/// bad\n\nСтих 2'
  );
  assert.equal(joinSmartSplitSegments(['   '], '---'), '');
  assert.equal(joinSmartSplitSegments(null, '---'), '');
});

test('isSpeechRecognitionSupported detects standard and webkit constructors', () => {
  assert.equal(isSpeechRecognitionSupported({} as Window), false);
  assert.equal(
    isSpeechRecognitionSupported({ webkitSpeechRecognition: function () {} } as unknown as Window),
    true
  );
});
