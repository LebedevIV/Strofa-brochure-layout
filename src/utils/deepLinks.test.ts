import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeepLinkUrl,
  formatHelpSectionHash,
  formatTabHash,
  getHelpSectionDomId,
  HELP_SECTION_IDS,
  parseAppHash,
  pushUrlHash,
} from './deepLinks';

test('parseAppHash handles empty, unknown, start, and all workspace tabs', () => {
  assert.deepEqual(parseAppHash(''), { kind: 'none' });
  assert.deepEqual(parseAppHash('#'), { kind: 'none' });
  assert.deepEqual(parseAppHash('#unknown-section'), { kind: 'none' });
  assert.deepEqual(parseAppHash('#start'), { kind: 'start', canonicalHash: '#start' });

  for (const tab of ['manuscript', 'editor', 'imposition', 'preview3d', 'projects', 'help'] as const) {
    assert.deepEqual(parseAppHash(formatTabHash(tab)), {
      kind: 'tab',
      tab,
      canonicalHash: `#${tab}`,
    });
  }
  assert.deepEqual(parseAppHash('#HELP'), {
    kind: 'tab',
    tab: 'help',
    canonicalHash: '#help',
  });
});

test('parseAppHash resolves canonical and legacy #help-section-* internal Help anchors', () => {
  for (const id of HELP_SECTION_IDS) {
    const canonical = formatHelpSectionHash(id);
    assert.equal(canonical, `#help-${id}`);
    assert.equal(getHelpSectionDomId(id), `help-${id}`);
    assert.deepEqual(parseAppHash(canonical), {
      kind: 'tab',
      tab: 'help',
      helpSectionId: id,
      canonicalHash: canonical,
    });
    assert.deepEqual(parseAppHash(`#help-section-${id}`), {
      kind: 'tab',
      tab: 'help',
      helpSectionId: id,
      canonicalHash: canonical,
    });
  }

  // Convenience bare aliases
  assert.deepEqual(parseAppHash('#agent-api'), {
    kind: 'tab',
    tab: 'help',
    helpSectionId: 'agent-api',
    canonicalHash: '#help-agent-api',
  });
  assert.deepEqual(parseAppHash('#colophon'), {
    kind: 'tab',
    tab: 'help',
    helpSectionId: 'colophon',
    canonicalHash: '#help-colophon',
  });
  assert.deepEqual(parseAppHash('#shortcuts'), {
    kind: 'tab',
    tab: 'help',
    helpSectionId: 'shortcuts',
    canonicalHash: '#help-shortcuts',
  });
});

test('buildDeepLinkUrl constructs shareable URLs for http(s) and local file:// copies', () => {
  assert.equal(
    buildDeepLinkUrl('#help-walkthrough', {
      origin: 'https://example.com',
      pathname: '/strofa/',
      search: '',
      href: 'https://example.com/strofa/#editor',
    }),
    'https://example.com/strofa/#help-walkthrough'
  );

  assert.equal(
    buildDeepLinkUrl('help-pdf-print', {
      origin: 'https://example.com',
      pathname: '/',
      search: '?ref=share',
      href: 'https://example.com/?ref=share#help',
    }),
    'https://example.com/?ref=share#help-pdf-print'
  );

  assert.equal(
    buildDeepLinkUrl('#help-imposition', {
      origin: 'null',
      pathname: '/Users/demo/strofa.html',
      search: '',
      href: 'file:///Users/demo/strofa.html#old',
    }),
    'file:///Users/demo/strofa.html#help-imposition'
  );
});

test('pushUrlHash uses history.pushState, skips duplicate hashes, and falls back gracefully', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const pushed: string[] = [];
  const replaced: string[] = [];
  const fakeLocation = { hash: '' };

  const mockHistory = {
    pushState: (_s: unknown, _t: string, url: string) => {
      pushed.push(url);
      fakeLocation.hash = url;
    },
    replaceState: (_s: unknown, _t: string, url: string) => {
      replaced.push(url);
      fakeLocation.hash = url;
    },
  };

  (globalThis as { window?: unknown }).window = {
    location: fakeLocation,
    history: mockHistory,
  };

  try {
    pushUrlHash('editor');
    pushUrlHash('#editor'); // duplicate should be skipped
    pushUrlHash('#imposition');
    assert.deepEqual(pushed, ['#editor', '#imposition']);
    assert.deepEqual(replaced, []);

    // Fallback to replaceState when pushState throws (e.g. restricted sandbox)
    mockHistory.pushState = () => {
      throw new Error('SecurityError');
    };
    pushUrlHash('#projects');
    assert.deepEqual(replaced, ['#projects']);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});
