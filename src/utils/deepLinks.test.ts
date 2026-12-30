import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeepLinkUrl,
  formatHelpSectionHash,
  formatTabHash,
  getHelpSectionDomId,
  HELP_SECTION_IDS,
  isSafeProjectId,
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

test('formatTabHash and parseAppHash support safe case-sensitive #tab?project=<id> routing', () => {
  assert.equal(isSafeProjectId('chapbook_AbC_123-xyz'), true);
  assert.equal(isSafeProjectId(''), false);
  assert.equal(isSafeProjectId('bad id'), false);
  assert.equal(isSafeProjectId('../secret'), false);
  assert.equal(isSafeProjectId('<script>alert(1)</script>'), false);
  assert.equal(isSafeProjectId('a'.repeat(129)), false);

  assert.equal(formatTabHash('manuscript', 'chapbook_AbC_123'), '#manuscript?project=chapbook_AbC_123');
  assert.equal(formatTabHash('editor', 'chapbook_AbC_123'), '#editor?project=chapbook_AbC_123');
  assert.equal(formatTabHash('imposition', 'chapbook_AbC_123'), '#imposition?project=chapbook_AbC_123');
  assert.equal(formatTabHash('preview3d', 'chapbook_AbC_123'), '#preview3d?project=chapbook_AbC_123');

  // Non-project tabs and invalid IDs omit ?project=
  assert.equal(formatTabHash('help', 'chapbook_AbC_123'), '#help');
  assert.equal(formatTabHash('projects', 'chapbook_AbC_123'), '#projects');
  assert.equal(formatTabHash('editor', '../oops'), '#editor');
  assert.equal(formatTabHash('editor', null), '#editor');

  // Case preservation + ignoring extra PII/unknown query params
  assert.deepEqual(
    parseAppHash('#EDITOR?project=chapbook_AbC_123&user=alice@example.com&uid=12345'),
    {
      kind: 'tab',
      tab: 'editor',
      projectId: 'chapbook_AbC_123',
      canonicalHash: '#editor?project=chapbook_AbC_123',
    }
  );

  // Invalid project IDs are dropped cleanly without breaking tab navigation
  assert.deepEqual(parseAppHash('#manuscript?project=%3Cscript%3Ealert(1)%3C%2Fscript%3E'), {
    kind: 'tab',
    tab: 'manuscript',
    canonicalHash: '#manuscript',
  });

  // Non-project tabs ignore ?project=
  assert.deepEqual(parseAppHash('#help?project=chapbook_AbC_123'), {
    kind: 'tab',
    tab: 'help',
    canonicalHash: '#help',
  });
  assert.deepEqual(parseAppHash('#projects?project=chapbook_AbC_123'), {
    kind: 'tab',
    tab: 'projects',
    canonicalHash: '#projects',
  });
  assert.deepEqual(parseAppHash('#start?project=chapbook_AbC_123'), {
    kind: 'start',
    canonicalHash: '#start',
  });

  // Invite & public view hashes stay handled separately
  assert.deepEqual(parseAppHash('#join?project=chapbook_AbC_123&key=secretkey'), { kind: 'none' });
  assert.deepEqual(parseAppHash('#view?key=secretviewkey'), { kind: 'none' });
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
