import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateProjectId,
  generateShareCode,
  isSafeRasterImageDataUrl,
  isValidHexColor,
  sanitizeImportedChapbookProject,
  sanitizePageIllustration,
  sanitizePageStyle,
  stripDangerousKeys,
} from './imposition';
import { extractStructuredTextFromDocx } from './bulkImport';
import { createEmptyChapbookProject } from '../data/defaultChapbook';

test('isSafeRasterImageDataUrl allows PNG/JPEG/WEBP/GIF base64 and blocks SVG/HTML/JS/remote URLs', () => {
  assert.equal(isSafeRasterImageDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeRasterImageDataUrl('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isSafeRasterImageDataUrl('data:image/webp;base64,UklGRh4='), true);
  assert.equal(isSafeRasterImageDataUrl('data:image/gif;base64,R0lGODlh'), true);

  assert.equal(isSafeRasterImageDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeRasterImageDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeRasterImageDataUrl('javascript:alert(1)'), false);
  assert.equal(isSafeRasterImageDataUrl('https://evil.example/pixel.png'), false);
  assert.equal(isSafeRasterImageDataUrl('data:image/png;base64,abc<script>'), false);
});

test('sanitizePageIllustration drops unsafe schemes while keeping valid raster vignettes', () => {
  const blocked = sanitizePageIllustration({
    dataUrl: 'data:image/svg+xml;utf8,<svg onload=alert(1)></svg>',
    naturalWidth: 200,
    naturalHeight: 200,
    placement: 'top',
    scalePercent: 60,
    opacity: 1,
  });
  assert.equal(blocked, null);

  const valid = sanitizePageIllustration({
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
    naturalWidth: 320,
    naturalHeight: 240,
    placement: 'bottom',
    scalePercent: 80,
    opacity: 0.9,
    caption: '  Гравюра  ',
  });
  assert.ok(valid);
  assert.equal(valid.caption, 'Гравюра');
});

test('isValidHexColor and sanitizePageStyle strip non-hex style strings', () => {
  assert.equal(isValidHexColor('#FAF7F0'), true);
  assert.equal(isValidHexColor('#123'), true);
  assert.equal(isValidHexColor('#112233AA'), true);
  assert.equal(isValidHexColor('red'), false);
  assert.equal(isValidHexColor('url(https://x)'), false);
  assert.equal(isValidHexColor('#123;color:red'), false);

  const cleaned = sanitizePageStyle({
    textColor: '#1D1B18',
    accentColor: 'url(javascript:1)' as unknown as string,
    backgroundColor: 'expression(alert(1))' as unknown as string,
  });
  assert.equal(cleaned.textColor, '#1D1B18');
  assert.equal(cleaned.accentColor, undefined);
  assert.equal(cleaned.backgroundColor, undefined);
});

test('stripDangerousKeys and sanitizeImportedChapbookProject neutralize prototype pollution and invalid media', () => {
  const rawJson = JSON.parse(
    '{"title":"Сборник","__proto__":{"polluted":true},"nested":{"constructor":{"x":1},"ok":42}}'
  );
  const stripped = stripDangerousKeys(rawJson) as Record<string, unknown>;
  assert.equal(Object.prototype.hasOwnProperty.call(stripped, '__proto__'), false);
  assert.equal(
    Object.prototype.hasOwnProperty.call(stripped.nested as Record<string, unknown>, 'constructor'),
    false
  );
  assert.equal((stripped.nested as Record<string, unknown>).ok, 42);

  const base = createEmptyChapbookProject('Тест', 'Автор', 1, 'local', 'Автор');
  base.settings.paperTint = 'url(https://evil.example/bg.png)';
  base.settings.defaultTextColor = 'invalid';
  base.pages[0].illustration = {
    dataUrl: 'javascript:alert(1)',
    naturalWidth: 100,
    naturalHeight: 100,
    placement: 'top',
    scalePercent: 50,
    opacity: 1,
  };
  const sanitized = sanitizeImportedChapbookProject(base);
  assert.equal(sanitized.settings.paperTint, '#FAF7F0');
  assert.equal(sanitized.settings.defaultTextColor, '#1D1B18');
  assert.equal(sanitized.pages[0].illustration, null);
});

test('generateShareCode and generateProjectId use CSPRNG with expected alphabet and uniqueness', () => {
  const codes = new Set<string>();
  const ids = new Set<string>();
  for (let i = 0; i < 64; i += 1) {
    const code = generateShareCode(8);
    assert.match(code, /^[A-Z0-9]{8}$/);
    codes.add(code);
    const id = generateProjectId();
    assert.match(id, /^chapbook_[a-z0-9]+_[a-f0-9]{16}$/);
    ids.add(id);
  }
  assert.equal(codes.size, 64);
  assert.equal(ids.size, 64);
});

test('extractStructuredTextFromDocx rejects oversized archive buffers before unzipping', () => {
  const oversized = new Uint8Array(20 * 1024 * 1024 + 1);
  assert.throws(() => extractStructuredTextFromDocx(oversized), /слишком большой/i);
});
