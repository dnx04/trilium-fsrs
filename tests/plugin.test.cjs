const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createHarness, loadPackage, REPO_ROOT } = require('./helpers/harness.cjs');

const pkg = loadPackage();
const nodeSha256 = value => crypto.createHash('sha256').update(value, 'utf8').digest('hex');

function treeDefs(prefix, opts = {}) {
  const root = `root_${prefix}`, ui = `ui_${prefix}`, state = `state_${prefix}`, settings = `settings_${prefix}`;
  const defs = [
    { id: root, title: `Flashcards ${prefix}`, type: 'render', mime: '', parentIds: [] },
    { id: ui, title: 'Review UI', type: 'code', mime: 'text/html', content: '', parentIds: [root] },
  ];
  if (opts.state !== null) {
    defs.push({
      id: state, title: 'srs-state', type: 'code', mime: 'application/json',
      content: opts.state === undefined ? '{}' : opts.state, labels: { srsState: '' }, parentIds: [root],
    });
  }
  if (opts.settings !== null) {
    defs.push({
      id: settings, title: 'srs-settings', type: 'code', mime: 'application/json',
      content: opts.settings === undefined ? '{}' : opts.settings, labels: { srsSettings: '' }, parentIds: [root],
    });
  }
  if (opts.libs !== false) {
    defs.push({
      id: `ts_${prefix}`, title: 'ts-fsrs', type: 'code', mime: 'text/javascript',
      content: opts.tsContent === undefined ? pkg.libs['ts-fsrs'] : opts.tsContent,
      labels: { fcLib: 'ts-fsrs' }, parentIds: [root],
    });
    defs.push({
      id: `dom_${prefix}`, title: 'dompurify', type: 'code', mime: 'text/javascript',
      content: opts.domContent === undefined ? pkg.libs.dompurify : opts.domContent,
      labels: { fcLib: 'dompurify' }, parentIds: [root],
    });
    if (opts.optimizer !== false) {
      defs.push({
        id: `opt_${prefix}`, title: 'optimizer', type: 'code', mime: 'text/javascript',
        content: opts.optContent === undefined ? pkg.libs.optimizer : opts.optContent,
        labels: { fcLib: 'optimizer' }, parentIds: [root],
      });
    }
  }
  if (opts.extra) {
    for (const def of opts.extra) {
      const noParents = !def.parentIds || def.parentIds.length === 0;
      if (noParents && def.labels && Object.prototype.hasOwnProperty.call(def.labels, 'flashcards')) {
        defs.push({ ...def, parentIds: [root] });
      } else {
        defs.push(def);
      }
    }
  }
  return { defs, ids: { root, ui, state, settings, ts: `ts_${prefix}`, dom: `dom_${prefix}`, opt: `opt_${prefix}` } };
}

function cardNote(id, content, extra = {}) {
  const { labels = {}, parentIds = [], ...rest } = extra;
  return {
    id, title: 'Cards', type: 'text', mime: 'text/html', content,
    ...rest, labels: { flashcards: '', ...labels }, parentIds,
  };
}

async function open(t, options) {
  const h = createHarness(options);
  if (t && typeof t.after === 'function') t.after(() => h.cleanup());
  const app = await h.load();
  return { h, app };
}

async function withHarness(options, fn) {
  const h = createHarness(options);
  try {
    const app = await h.load();
    return await fn(h, app);
  } finally {
    h.cleanup();
  }
}

function validCardState(over = {}) {
  return {
    state: 2, due: new Date(Date.now() + 864e5).toISOString(), stability: 5, difficulty: 5,
    scheduled_days: 3, elapsed_days: 0, reps: 1, lapses: 0, learning_steps: 0,
    ...over,
  };
}

function legacyHash(s) {
  let x = 0;
  for (const ch of s) x = (x * 31 + ch.codePointAt(0)) | 0;
  return (x >>> 0).toString(36);
}

function loadUmd(code) {
  const m = { exports: {} };
  new Function('module', 'exports', 'define', code)(m, m.exports);
  return m.exports;
}

function assertSanitizedHtml(html, label) {
  assert.doesNotMatch(html, /<(?:script|style|iframe|object|embed|link|meta|base|noscript|template|form|dialog|foreignobject|animate|animatemotion|animatetransform|set)\b/i, label);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, label);
  assert.doesNotMatch(html, /\sstyle\s*=/i, label);
  assert.doesNotMatch(html, /(?:href|src)\s*=\s*["']?\s*(?:javascript|vbscript):/i, label);
  assert.doesNotMatch(html, /data:text\/html/i, label);
}

function assertSanitizedDom($, label) {
  assert.equal($.find('script, style, iframe, object, embed, link, meta, base, noscript, template, form, dialog, foreignObject, animate, animateMotion, animateTransform, set').length, 0, label);
  $.find('*').each((_, el) => {
    for (const attr of el.attributes || []) {
      assert.ok(!/^on/i.test(attr.name), `${label}: event handler ${attr.name}`);
      assert.notEqual(attr.name.toLowerCase(), 'style', `${label}: style attribute`);
      if (/^(?:href|src)$/i.test(attr.name)) {
        assert.ok(!/^(?:javascript|vbscript|data:text\/html)/i.test(attr.value.trim()), `${label}: unsafe URL ${attr.value}`);
      }
    }
  });
}

test('1. card HTML sanitization strips XSS payloads and keeps safe formatting', async t => {
  const malicious = [
    '<p><img src="x" onerror="window.__xss=1"> <b>Bold</b> <em>em</em> <strong>strong</strong> <i>i</i> :: '
    + '<a href="javascript:alert(1)">badlink</a> <a href="https://example.com">goodlink</a> '
    + '<img src="api/images/pic.png" onerror="alert(2)"> <img src="data:image/png;base64,AAAA"> '
    + '<iframe src="https://example.com"></iframe><object data="x"></object><embed src="x">'
    + '<link rel="stylesheet" href="x"><meta http-equiv="refresh" content="0">'
    + '<form action="x"><input></form><dialog>d</dialog>'
    + '<span style="position:fixed">styled</span><style>.x{}</style></p>',
    '<p>Capital {{c1::<b>Paris</b> <svg onload="alert(1)" onbegin="alert(1)">'
    + '<foreignObject><img src=x onerror=alert(1)></foreignObject>'
    + '<animate attributeName="x" onbegin="alert(1)"/><set attributeName="x" to="1"/></svg> '
    + '<math href="javascript:alert(1)"><mtext><img src=x onerror=alert(1)></mtext></math> '
    + '<span class="fc-cloze-inner">ok</span>}} is {{c2::France::hint}}</p>',
    '<p>Multi <script>window.__xss=2</script> <img src="x" onerror="alert(1)"></p><p>?</p>'
    + '<p>Answer <iframe src="javascript:alert(1)"></iframe> <svg><script>alert(1)</script></svg></p>',
  ].join('');
  const { defs, ids } = treeDefs('xss', { extra: [cardNote('cards_xss', malicious)] });
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app, 'plugin should load');
  const cards = app.getCards();
  assert.equal(cards.length, 4);
  for (const card of cards) {
    assertSanitizedHtml(card.front, `card front ${card.id}`);
    assertSanitizedHtml(card.back, `card back ${card.id}`);
  }
  assert.ok(cards.some(c => c.cloze && c.front.includes('class="fc-cloze"')), 'cloze markers should survive sanitization');

  const safeInput = '<p>para</p><b>bold</b><strong>strong</strong><i>i</i><em>em</em>'
    + '<ul><li>ul</li></ul><ol><li>ol</li></ol><code>c</code><pre>pre</pre>'
    + '<table><tr><td>td</td></tr></table><a href="https://example.com">a</a>'
    + '<img src="api/images/ok.png" alt="i">';
  const safe = app.sanitizeCardHtml(safeInput);
  for (const tag of ['p', 'b', 'strong', 'i', 'em', 'ul', 'ol', 'li', 'code', 'pre', 'table', 'tr', 'td', 'a', 'img']) {
    assert.match(safe, new RegExp(`<${tag}[\\s>]`), `safe tag ${tag} should survive`);
  }
  assert.match(safe, /href="https:\/\/example\.com"/);
  assert.match(safe, /src="api\/images\/ok\.png"/);

  const q = app.getQueue();
  for (const [i, card] of cards.entries()) {
    q.splice(0, q.length, card);
    app.render();
    assertSanitizedDom(h.$('.fc-card'), `rendered front card ${i}`);
    if (h.$('.fc-flip').length) h.$('.fc-flip').trigger('click');
    const $cards = h.$('.fc-card');
    assert.ok($cards.length >= 1, 'rendered card should exist');
    $cards.each((_, el) => assertSanitizedDom(h.$(el), `rendered card ${i}`));
    const rendered = $cards.map((_, el) => el.innerHTML).get().join('');
    if (i === 0) {
      for (const snippet of ['<b>Bold</b>', '<strong>strong</strong>', '<i>i</i>', '<em>em</em>',
        '<a href="https://example.com">goodlink</a>', '<img src="api/images/pic.png">',
        '<img src="data:image/png;base64,AAAA">']) {
        assert.ok(rendered.includes(snippet), `safe markup should render: ${snippet}`);
      }
    }
    app.grade(app.Rating.Again);
    await app.getSaving();
  }
  assert.equal(h.window.__xss, undefined);
});

test('2. settings/UI HTML injection is escaped and invalid settings fall back with warnings', async t => {
  const malicious = {
    buttons: '2"><img src=x onerror=alert(1)>',
    newPerDay: '<script>alert(1)</script>',
    maxReviews: '0"><svg onload=alert(1)>',
    retention: '0.9"><img src=x onerror=1>',
    maximumInterval: '36500',
    learningSteps: '1m <img src=x onerror=alert(1)>',
    relearningSteps: '10m',
    weights: '1,2"><img src=x onerror=alert(1)>',
  };
  const { defs, ids } = treeDefs('settings', { settings: JSON.stringify(malicious) });
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);
  assert.equal(app.getS().newPerDay, 20);
  assert.equal(app.getS().maximumInterval, 36500);
  assert.ok(app.getWarnings().length >= 5);
  assert.equal(h.$('.fc-root').find('img, script, svg, iframe').length, 0);
  assert.ok(h.$('.fc-root').text().includes('Invalid setting'));

  h.$('[data-tab="settings"]').trigger('click');
  assert.equal(h.$('.fc-view').find('img, script, svg, iframe, [onerror], [onload]').length, 0);
  assert.equal(h.$('input[data-k="newPerDay"]').val(), '20');
  assert.equal(h.$('input[data-k="maximumInterval"]').val(), '36500');
  assert.equal(h.$('textarea[data-k="weights"]').val(), '');
  assert.ok(h.$('.fc-banner.fc-warn').length >= 1);
  assert.ok(h.$('.fc-banner.fc-warn').text().includes('Invalid setting "buttons"'));

  app.renderSettings({
    ...app.DEFAULTS,
    learningSteps: '"><img src=x onerror=alert(1)>',
    weights: '"><svg onload=alert(1)>',
  }, { text: '<img src=x onerror=alert(1)> hello', cls: 'ok' });
  assert.equal(h.$('.fc-view').find('img, script, svg, iframe, [onerror], [onload]').length, 0);
  assert.ok(h.$('.fc-settings-msg').text().includes('<img src=x onerror=alert(1)> hello'));
  assert.equal(h.$('.fc-settings-msg span.ok').length, 1);

  app.renderSettings({ ...app.DEFAULTS, weights: '<img src=x onerror=alert(1)>' }, { text: 'x', cls: 'bad evil' });
  assert.equal(h.$('.fc-settings-msg span').length, 0);
  assert.equal(h.$('.fc-view').find('img').length, 0);

  await withHarness({
    notes: treeDefs('badjson', { settings: 'not json <img src=x onerror=alert(1)>' }).defs,
    originEntityId: 'root_badjson', startNoteId: 'ui_badjson',
  }, (h2, app2) => {
    assert.ok(app2);
    assert.ok(app2.getWarnings().some(w => /valid JSON/i.test(w)));
    assert.equal(h2.$('.fc-root').find('img, script').length, 0);
  });
});

test('2b. invalid settings input is rejected and the form is restored', async t => {
  const { defs, ids } = treeDefs('badinput');
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);
  h.$('[data-tab="settings"]').trigger('click');
  assert.equal(h.$('input[data-k="newPerDay"]').val(), '20');
  h.$('input[data-k="newPerDay"]').val('999999999').trigger('change');
  assert.equal(h.$('.fc-settings-msg .bad').length, 1);
  assert.match(h.$('.fc-settings-msg').text(), /Not saved/);
  assert.equal(app.getS().newPerDay, 20, 'invalid input does not change settings');
  assert.equal(h.$('input[data-k="newPerDay"]').val(), '20', 'invalid input is reset to the saved value');
});

test('3. scoped note resolution, single-match errors, and library verification', async t => {
  const a = treeDefs('a');
  const b = treeDefs('b', { settings: JSON.stringify({ newPerDay: 5 }), extra: [
    cardNote('cards_b', '<p>Tree B card :: Answer</p>', { parentIds: ['root_b'] }),
  ] });
  const notes = [...a.defs, ...b.defs];
  const { h, app } = await open(t, { notes, originEntityId: b.ids.root, startNoteId: b.ids.ui });
  assert.ok(app);
  assert.equal(app.getStateNoteId(), b.ids.state);
  assert.equal(app.getSettingsNoteId(), b.ids.settings);
  const scopedCalls = h.searchCalls.filter(c => ['#srsState', '#srsSettings', '#fcLib'].includes(c.query));
  assert.equal(scopedCalls.length, 3);
  for (const call of scopedCalls) {
    assert.equal(call.params.ancestorNoteId, b.ids.root);
    assert.equal(call.params.includeArchivedNotes, true);
    assert.equal(call.params.ignoreHoistedNote, true);
  }
  const cardCall = h.searchCalls.find(c => c.query === '#flashcards');
  assert.equal(cardCall.params.includeArchivedNotes, true);
  assert.equal(cardCall.params.ignoreHoistedNote, true);

  app.grade(app.Rating.Good);
  await app.getSaving();
  assert.ok(h.saves.some(s => s.noteId === b.ids.state));
  assert.ok(!h.saves.some(s => s.noteId === a.ids.state));
  assert.equal(h.getNote(a.ids.state).content, '{}');
  assert.notEqual(h.getNote(b.ids.state).content, '{}');

  app.commitSettings({ ...app.getS(), newPerDay: 21 });
  await app.getSavePromise();
  assert.ok(h.saves.some(s => s.noteId === b.ids.settings));
  assert.ok(!h.saves.some(s => s.noteId === a.ids.settings));
  assert.equal(h.getNote(a.ids.settings).content, '{}');

  await withHarness({ notes, originEntityId: b.ids.root, startNoteId: b.ids.ui, searchHonorsAncestor: false }, (h2, app2) => {
    assert.ok(app2, 'JS ancestry filter should isolate tree B even if search ignores ancestorNoteId');
    assert.equal(app2.getStateNoteId(), b.ids.state);
    assert.equal(app2.getSettingsNoteId(), b.ids.settings);
    assert.equal(app2.getS().newPerDay, 5);
  });

  await withHarness({ notes, originEntityId: undefined, startNoteId: b.ids.ui }, (h2, app2) => {
    assert.ok(app2, 'root should resolve by walking ancestors from startNote');
    assert.equal(app2.getStateNoteId(), b.ids.state);
  });

  const duplicateCases = [
    { label: 'duplicate state', mutate: defs => { const x = treeDefs('dup1', { extra: [{ id: 'state_dup1b', title: 'srs-state 2', type: 'code', mime: 'application/json', content: '{}', labels: { srsState: '' }, parentIds: ['root_dup1'] }] }); return x.defs; }, expect: /Multiple srs-state notes/i, root: 'root_dup1', ui: 'ui_dup1' },
    { label: 'duplicate settings', mutate: defs => { const x = treeDefs('dup2', { extra: [{ id: 'settings_dup2b', title: 'srs-settings 2', type: 'code', mime: 'application/json', content: '{}', labels: { srsSettings: '' }, parentIds: ['root_dup2'] }] }); return x.defs; }, expect: /Multiple srs-settings notes/i, root: 'root_dup2', ui: 'ui_dup2' },
    { label: 'missing state', mutate: defs => { const x = treeDefs('miss1', { state: null }); return x.defs; }, expect: /srs-state note .*not found under the Flashcards tree/i, root: 'root_miss1', ui: 'ui_miss1' },
    { label: 'missing settings', mutate: defs => { const x = treeDefs('miss2', { settings: null }); return x.defs; }, expect: /srs-settings note .*not found under the Flashcards tree/i, root: 'root_miss2', ui: 'ui_miss2' },
    { label: 'duplicate fcLib', mutate: defs => { const x = treeDefs('dup3', { extra: [{ id: 'ts_dup3b', title: 'ts-fsrs 2', type: 'code', mime: 'text/javascript', content: pkg.libs['ts-fsrs'], labels: { fcLib: 'ts-fsrs' }, parentIds: ['root_dup3'] }] }); return x.defs; }, expect: /Multiple #fcLib notes with value "ts-fsrs"/i, root: 'root_dup3', ui: 'ui_dup3' },
    { label: 'missing dompurify', mutate: defs => { const x = treeDefs('miss3'); return x.defs.filter(d => d.labels?.fcLib !== 'dompurify'); }, expect: /dompurify library note \(#fcLib=dompurify\) not found under the Flashcards tree/i, root: 'root_miss3', ui: 'ui_miss3' },
    { label: 'missing ts-fsrs', mutate: defs => { const x = treeDefs('miss4'); return x.defs.filter(d => d.labels?.fcLib !== 'ts-fsrs'); }, expect: /ts-fsrs library note \(#fcLib=ts-fsrs\) not found under the Flashcards tree/i, root: 'root_miss4', ui: 'ui_miss4' },
  ];
  for (const item of duplicateCases) {
    await withHarness({ notes: item.mutate(), originEntityId: item.root, startNoteId: item.ui }, (h2, app2) => {
      assert.equal(app2, null, item.label);
      assert.match(h2.$('.fc-root').text(), item.expect, item.label);
    });
  }

  const outside = treeDefs('outside', { tsContent: 'window.__outsidePwned = true; module.exports = {};' });
  const inside = treeDefs('inside', { extra: [cardNote('cards_inside', '<p>Card :: A</p>')] });
  await withHarness({
    notes: [...inside.defs, ...outside.defs], originEntityId: inside.ids.root, startNoteId: inside.ids.ui,
    searchHonorsAncestor: false,
  }, (h2, app2) => {
    assert.ok(app2);
    assert.equal(app2.getCards().length, 1);
    assert.equal(h2.window.__outsidePwned, undefined);
  });

  const missingDomOutside = treeDefs('mdout', { extra: [
    { id: 'outside_dom_mdout', title: 'dompurify outside', type: 'code', mime: 'text/javascript', content: pkg.libs.dompurify, labels: { fcLib: 'dompurify' }, parentIds: [] },
  ] }).defs.filter(d => d.labels?.fcLib !== 'dompurify');
  await withHarness({
    notes: missingDomOutside, originEntityId: 'root_mdout', startNoteId: 'ui_mdout', searchHonorsAncestor: false,
  }, (h2, app2) => {
    assert.equal(app2, null);
    assert.match(h2.$('.fc-root').text(), /dompurify library note .*not found under the Flashcards tree/i);
  });

  for (const [name, opts] of [
    ['ts-fsrs', { tsContent: 'window.__tampered = true; module.exports = { fsrs() {} };' }],
    ['dompurify', { domContent: 'window.__tampered = true; module.exports = { sanitize() {} };' }],
    ['optimizer', { optContent: 'window.__tampered = true; module.exports = function() {};' }],
  ]) {
    const x = treeDefs(`tamper_${name.replace(/[^a-z]/gi, '')}`, opts);
    const expected = nodeSha256(pkg.libs[name]);
    const tampered = name === 'ts-fsrs' ? opts.tsContent : name === 'dompurify' ? opts.domContent : opts.optContent;
    await withHarness({ notes: x.defs, originEntityId: x.ids.root, startNoteId: x.ids.ui }, (h2, app2) => {
      assert.equal(app2, null, `tampered ${name} should be rejected`);
      const text = h2.$('.fc-root').text();
      assert.match(text, new RegExp(`${name.replace('-', '\\-')} library note .*failed integrity verification`, 'i'));
      assert.ok(text.includes(expected), 'expected hash should be shown');
      assert.ok(text.includes(nodeSha256(tampered)), 'actual hash should be shown');
      assert.equal(h2.window.__tampered, undefined);
    });
  }

  await withHarness({
    notes: treeDefs('noopt', { optimizer: false }).defs, originEntityId: 'root_noopt', startNoteId: 'ui_noopt',
  }, (h2, app2) => {
    assert.ok(app2);
    app2.renderSettings();
    assert.equal(h2.$('.fc-opt').length, 0);
  });

  await withHarness({
    notes: treeDefs('disabled').defs, originEntityId: 'root_disabled', startNoteId: 'ui_disabled',
    backendScriptingEnabled: false,
  }, (h2, app2) => {
    assert.equal(app2, null);
    const text = h2.$('.fc-root').text();
    assert.match(text, /Options → Security/);
    assert.match(text, /TRILIUM_SECURITY_BACKEND_SCRIPTING_ENABLED/);
    assert.equal(h2.backendCalls.length, 0);
  });
});

test('4. save queue surfaces escaped errors, retries, and detects revision conflicts', async t => {
  const { defs, ids } = treeDefs('save', { extra: [cardNote('cards_save', '<p>Q1 :: A1</p>')] });
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);

  h.failNextSave(new Error('first failure <img src=x onerror=alert(1)>'), ids.state);
  assert.equal(await app.save(), false);
  let banner = h.$('.fc-save-error');
  assert.notEqual(banner.attr('hidden'), 'hidden');
  assert.equal(banner.find('img').length, 0);
  assert.ok(banner.text().includes('first failure <img src=x onerror=alert(1)>'));
  assert.equal(banner.find('.fc-retry-save').length, 1);
  assert.equal(h.getNote(ids.state).content, '{}');

  assert.equal(await app.save(), true);
  banner = h.$('.fc-save-error');
  assert.equal(banner.attr('hidden'), 'hidden');
  assert.equal(JSON.parse(h.getNote(ids.state).content).rev, 1);
  assert.equal(app.getCurrentRev(), 1);

  h.failNextSave(new Error('queue failure'), ids.state);
  const p1 = app.save();
  const p2 = app.save();
  assert.deepEqual(await Promise.all([p1, p2]), [false, true]);
  assert.equal(JSON.parse(h.getNote(ids.state).content).rev, 2);
  assert.equal(h.$('.fc-save-error').attr('hidden'), 'hidden');

  h.failNextSave(new Error('retry me'), ids.state);
  assert.equal(await app.save(), false);
  assert.notEqual(h.$('.fc-save-error').attr('hidden'), 'hidden');
  h.$('.fc-retry-save').trigger('click');
  assert.equal(await app.getSaving(), true);
  assert.equal(h.$('.fc-save-error').attr('hidden'), 'hidden');
  assert.equal(JSON.parse(h.getNote(ids.state).content).rev, 3);

  const rapid1 = app.save();
  const rapid2 = app.save();
  assert.deepEqual(await Promise.all([rapid1, rapid2]), [true, true]);
  assert.equal(JSON.parse(h.getNote(ids.state).content).rev, 5);

  h.getNote(ids.state).content = JSON.stringify({ rev: 7, schemaVersion: 1, cards: {}, logs: [] });
  assert.equal(await app.save(), false);
  banner = h.$('.fc-save-error');
  assert.notEqual(banner.attr('hidden'), 'hidden');
  assert.match(banner.text(), /Revision conflict/i);
  assert.match(banner.text(), /Reload/i);
  assert.equal(banner.find('.fc-retry-save').length, 1);

  h.getNote(ids.state).content = JSON.stringify({ rev: 5, schemaVersion: 1, cards: { external: validCardState() }, logs: [] });
  assert.equal(await app.save(), false, 'same-revision external write must not be overwritten');
  banner = h.$('.fc-save-error');
  assert.notEqual(banner.attr('hidden'), 'hidden');
  assert.match(banner.text(), /conflict/i);
  assert.equal(JSON.parse(h.getNote(ids.state).content).rev, 5);
  assert.ok(JSON.parse(h.getNote(ids.state).content).cards.external, 'external write should remain intact');

  h.getNote(ids.state).content = JSON.stringify({ rev: 5, schemaVersion: 1, cards: {}, logs: [] }, null, 2);
  assert.equal(await app.save(), true, 'reformatted identical state should not conflict');
  assert.equal(JSON.parse(h.getNote(ids.state).content).rev, 6);
  assert.equal(h.$('.fc-save-error').attr('hidden'), 'hidden');

  app.renderSettings();
  h.failNextSave(new Error('settings failure <img src=x onerror=1>'), ids.settings);
  assert.equal(await app.saveSettings(), false);
  banner = h.$('.fc-save-error');
  assert.notEqual(banner.attr('hidden'), 'hidden');
  assert.equal(banner.find('img').length, 0);
  assert.ok(banner.text().includes('settings failure <img src=x onerror=1>'));

  assert.equal(app.commitSettings({ ...app.getS(), newPerDay: 31 }), null);
  assert.equal(await app.getSavePromise(), true);
  assert.equal(h.$('.fc-save-error').attr('hidden'), 'hidden');
  assert.equal(JSON.parse(h.getNote(ids.settings).content).newPerDay, 31);
});

test('5. validation, scheduling safety, malformed state/settings, and legacy migration', async t => {
  const { defs, ids } = treeDefs('val', { extra: [cardNote('cards_val', '<p>Qv :: Av</p>')] });
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);
  const base = app.DEFAULTS;
  assert.equal(app.checkSettings(base), null);
  const bads = [
    { ...base, buttons: 3 },
    { ...base, buttons: true },
    { ...base, newPerDay: -1 },
    { ...base, newPerDay: 1.5 },
    { ...base, newPerDay: Infinity },
    { ...base, newPerDay: NaN },
    { ...base, newPerDay: 100001 },
    { ...base, maxReviews: -1 },
    { ...base, maxReviews: 1.2 },
    { ...base, retention: 0.69 },
    { ...base, retention: 1 },
    { ...base, retention: NaN },
    { ...base, maximumInterval: 0 },
    { ...base, maximumInterval: 2.5 },
    { ...base, maximumInterval: 365001 },
    { ...base, learningSteps: '1m bad' },
    { ...base, learningSteps: ['1m'] },
    { ...base, weights: '1,2,3' },
    { ...base, weights: [1, 2] },
    { ...base, weights: 'NaN '.repeat(21) },
  ];
  for (const bad of bads) assert.ok(app.checkSettings(bad), `should reject ${JSON.stringify(bad)}`);

  const normalized = app.normalizeSettings({
    buttons: true, newPerDay: 'abc', maxReviews: {}, retention: '1.5', maximumInterval: null,
    learningSteps: 5, relearningSteps: '10m', weights: ['x'], evil: '<img src=x onerror=1>',
  });
  assert.equal(normalized.settings.buttons, 2);
  assert.equal(normalized.settings.newPerDay, 20);
  assert.equal(normalized.settings.maxReviews, 0);
  assert.equal(normalized.settings.retention, 0.9);
  assert.equal(normalized.settings.maximumInterval, 36500);
  assert.equal(normalized.settings.learningSteps, '1m 10m');
  assert.equal(normalized.settings.relearningSteps, '10m');
  assert.equal(normalized.settings.weights, '');
  assert.ok(!('evil' in normalized.settings));
  assert.ok(normalized.warnings.length >= 6);
  const coerced = app.normalizeSettings({ buttons: '4', newPerDay: '25', maxReviews: '0', retention: '0.85', maximumInterval: '100' });
  assert.equal(coerced.settings.buttons, 4);
  assert.equal(coerced.settings.newPerDay, 25);
  assert.equal(coerced.settings.retention, 0.85);
  assert.equal(coerced.settings.maximumInterval, 100);
  assert.ok(app.normalizeSettings(null).warnings.length >= 1);

  const w0 = app.DEFAULT_W.slice();
  w0[20] = 0;
  assert.equal(app.commitSettings({ ...app.getS(), weights: w0.join(', ') }), null);
  assert.ok(app.effectiveWeights()[20] > 0);
  assert.ok(Number.isFinite(app.idealInterval(10)));
  const fsrs = app.buildFsrs(app.getS());
  const next = fsrs.next(app.FSRS.createEmptyCard(new Date()), new Date(), app.Rating.Good).card;
  assert.ok(Number.isFinite(new Date(next.due).getTime()));
  assert.ok(Number.isFinite(next.stability));
  await app.getSavePromise();

  await withHarness({
    notes: treeDefs('badstate', { state: 'not json' }).defs, originEntityId: 'root_badstate', startNoteId: 'ui_badstate',
  }, (h2, app2) => {
    assert.equal(app2, null);
    assert.match(h2.$('.fc-root').text(), /valid JSON/i);
    assert.equal(h2.$('.fc-root').find('img, script').length, 0);
  });
  for (const badState of ['null', '[]']) {
    await withHarness({
      notes: treeDefs('nonobj', { state: badState }).defs, originEntityId: 'root_nonobj', startNoteId: 'ui_nonobj',
    }, (h2, app2) => {
      assert.equal(app2, null);
      assert.match(h2.$('.fc-root').text(), /JSON object/i);
    });
  }
  await withHarness({
    notes: treeDefs('newer', { state: JSON.stringify({ schemaVersion: 2 }) }).defs,
    originEntityId: 'root_newer', startNoteId: 'ui_newer',
  }, (h2, app2) => {
    assert.equal(app2, null);
    assert.match(h2.$('.fc-root').text(), /newer version/i);
  });
  await withHarness({
    notes: treeDefs('badcards', { state: JSON.stringify({ cards: [] }) }).defs,
    originEntityId: 'root_badcards', startNoteId: 'ui_badcards',
  }, (h2, app2) => {
    assert.equal(app2, null);
    assert.match(h2.$('.fc-root').text(), /"cards" field/i);
  });

  const dirtyState = {
    cards: { good: validCardState(), bad1: { state: 9 }, bad2: { state: 2, due: 'not-a-date' } },
    logs: [
      { c: 'good', t: Date.now(), r: 3, s: 2, d: 1000 },
      { c: 'x', t: 'bad', r: 3, s: 2 },
      { c: 'y', t: Date.now(), r: 9, s: 2 },
    ],
  };
  await withHarness({ notes: treeDefs('dirty', { state: JSON.stringify(dirtyState) }).defs, originEntityId: 'root_dirty', startNoteId: 'ui_dirty' }, (h2, app2) => {
    assert.ok(app2);
    assert.deepEqual(Object.keys(app2.getDb().cards), [], 'orphaned state is pruned when no card matches');
    assert.equal(app2.getDb().logs.length, 1);
    assert.ok(app2.getWarnings().some(w => /malformed card/i.test(w)));
    assert.ok(app2.getWarnings().some(w => /malformed review log/i.test(w)));
    h2.$('[data-tab="stats"]').trigger('click');
    assert.ok(h2.$('.fc-view').text().includes('Cards') || h2.$('.fc-tiles').length > 0);
  });

  await withHarness({ notes: treeDefs('defaults', { state: '{}' }).defs, originEntityId: 'root_defaults', startNoteId: 'ui_defaults' }, (h2, app2) => {
    assert.ok(app2);
    assert.equal(app2.getDb().schemaVersion, 1);
    assert.equal(app2.getDb().rev, 0);
    assert.deepEqual(app2.getDb().cards, {});
    assert.deepEqual(app2.getDb().logs, []);
  });

  const clozeContent = '<p>The {{c1::France::country}} is {{c2::Paris}}</p>';
  const oldLine = 'The {{c1::France::country}} is {{c2::Paris}}';
  const oldId = `cards_mig:${legacyHash(`${oldLine}#c1`)}`;
  const migratedState = {
    cards: { [oldId]: validCardState() },
    logs: [
      { c: oldId, t: Date.now(), r: 3, s: 2, d: 1000 },
      { c: 'gone:abc', t: Date.now(), r: 3, s: 2, d: 1000 },
    ],
  };
  const mig = treeDefs('mig', { state: JSON.stringify(migratedState), extra: [cardNote('cards_mig', clozeContent)] });
  await withHarness({ notes: mig.defs, originEntityId: mig.ids.root, startNoteId: mig.ids.ui }, async (h2, app2) => {
    assert.ok(app2);
    await app2.getSaving();
    const cards = app2.getCards();
    assert.equal(cards.length, 2);
    const newId = cards[0].id;
    assert.notEqual(newId, oldId);
    assert.ok(app2.getDb().cards[newId], 'card state should move to the new cloze id');
    assert.equal(app2.getDb().cards[oldId], undefined);
    assert.equal(app2.getDb().logs[0].c, newId);
    assert.equal(app2.getDb().logs[1].c, 'gone:abc', 'review history is kept for optimization');
    const persisted = JSON.parse(h2.getNote(mig.ids.state).content);
    assert.equal(persisted.rev, 1);
    assert.ok(persisted.cards[newId]);
    assert.equal(persisted.logs[0].c, newId);
  });

  const pruneBase = createHarness({
    notes: treeDefs('prune', { extra: [cardNote('cards_prune', '<p>Qlive :: Alive</p>')] }).defs,
    originEntityId: 'root_prune', startNoteId: 'ui_prune',
  });
  const liveId = (await pruneBase.load()).getCards()[0].id;
  pruneBase.cleanup();
  const prunedState = {
    cards: { [liveId]: validCardState(), 'gone:old1': validCardState(), 'gone:old2': validCardState() },
    logs: [
      { c: liveId, t: Date.now(), r: 3, s: 2, d: 1000 },
      { c: 'gone:old1', t: Date.now(), r: 3, s: 2, d: 1000 },
    ],
  };
  const pruned = treeDefs('prune', {
    state: JSON.stringify(prunedState),
    extra: [cardNote('cards_prune', '<p>Qlive :: Alive</p>')],
  });
  await withHarness({ notes: pruned.defs, originEntityId: pruned.ids.root, startNoteId: pruned.ids.ui }, async (h2, app2) => {
    assert.ok(app2);
    await app2.getSaving();
    assert.deepEqual(Object.keys(app2.getDb().cards), [liveId], 'only existing cards keep state');
    assert.equal(app2.getDb().logs.length, 2, 'review logs are retained');
    assert.ok(app2.getWarnings().some(w => /Pruned 2 card state/i.test(w)));
    const persisted = JSON.parse(h2.getNote(pruned.ids.state).content);
    assert.deepEqual(Object.keys(persisted.cards), [liveId]);
    assert.equal(persisted.logs.length, 2);
    assert.ok(persisted.rev >= 1);
  });

  const lockedState = JSON.stringify({
    cards: { 'cards_locked:deadbeef': validCardState() },
    logs: [{ c: 'cards_locked:deadbeef', t: Date.now(), r: 3, s: 2, d: 1000 }],
  });
  const locked = treeDefs('locked', {
    state: lockedState,
    extra: [
      { ...cardNote('cards_locked', '<p>Locked :: Hidden</p>'), contentAvailable: false, getContentThrows: true },
      cardNote('cards_live_locked', '<p>Live :: Card</p>'),
    ],
  });
  await withHarness({ notes: locked.defs, originEntityId: locked.ids.root, startNoteId: locked.ids.ui }, async (h2, app2) => {
    assert.ok(app2);
    await app2.getSaving();
    assert.ok(app2.getDb().cards['cards_locked:deadbeef'], 'state is preserved when a card note is unreadable');
    assert.ok(app2.getWarnings().some(w => /Skipped 1 #flashcards note/i.test(w)));
    assert.equal(h2.saves.filter(s => s.noteId === locked.ids.state).length, 0, 'no state save while skipped notes exist');
  });

  const dupOldId = `cards_dupold:${legacyHash('Q')}`;
  const dupMig = treeDefs('dupold', {
    state: JSON.stringify({ cards: { [dupOldId]: validCardState() }, logs: [{ c: dupOldId, t: Date.now(), r: 3, s: 2, d: 1 }] }),
    extra: [cardNote('cards_dupold', '<p>Q :: A</p><p>Q :: A</p>')],
  });
  await withHarness({ notes: dupMig.defs, originEntityId: dupMig.ids.root, startNoteId: dupMig.ids.ui }, async (h2, app2) => {
    assert.ok(app2);
    await app2.getSaving();
    const [first, second] = app2.getCards();
    assert.ok(first.id !== second.id);
    assert.ok(app2.getDb().cards[first.id]);
    assert.equal(app2.getDb().cards[second.id], undefined);
    assert.equal(app2.getDb().logs[0].c, first.id);
  });
});

test('6. parser identity, cloze stability, sentinel safety, mixed lists, and note filtering', async t => {
  const { defs, ids } = treeDefs('parse');
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);

  const dups = app.parseNote({ noteId: 'n1', title: 'T', content: '<p><b>Q</b> :: A</p><p>Q :: A</p><p>Q :: B</p>' }).cards;
  assert.equal(dups.length, 3);
  assert.equal(new Set(dups.map(c => c.id)).size, 3);
  assert.equal(dups[0].id, `n1:${app.hash('Q')}`);
  assert.equal(new Set(dups.map(c => c.group)).size, 3);
  assert.match(dups[0].front, /<b>Q<\/b>/);

  const literalSuffix = app.parseNote({
    noteId: 'n1b', title: 'T', content: '<p>Q#2 :: natural</p><p>Q :: first</p><p>Q :: duplicate</p>',
  }).cards;
  assert.equal(literalSuffix.length, 3);
  assert.equal(new Set(literalSuffix.map(c => c.id)).size, 3);
  assert.equal(new Set(literalSuffix.map(c => c.group)).size, 3);

  const cloze1 = app.parseNote({ noteId: 'n2', title: 'T', content: '<p>The {{c1::France::country}} is {{c2::Paris}}</p>' }).cards;
  const cloze2 = app.parseNote({ noteId: 'n2', title: 'T', content: '<p>The {{c1::French Republic::nation}} is {{c2::Paris::city}}</p>' }).cards;
  const cloze3 = app.parseNote({ noteId: 'n2', title: 'T', content: '<p>A {{c1::France}} is {{c2::Paris}}</p>' }).cards;
  assert.deepEqual(cloze1.map(c => c.id), cloze2.map(c => c.id));
  assert.deepEqual(cloze1.map(c => c.group), cloze2.map(c => c.group));
  assert.notDeepEqual(cloze1.map(c => c.id), cloze3.map(c => c.id));

  const sentinel = app.parseNote({
    noteId: 'n3', title: 'T', content: '<p>A\uE000B <code>x\uE000::y</code> :: C\uE000D</p>',
  }).cards;
  assert.equal(sentinel.length, 1);
  assert.ok(sentinel[0].front.includes('A\uE000B'));
  assert.ok(sentinel[0].front.includes('x\uE000::y'));
  assert.ok(sentinel[0].back.includes('C\uE000D'));
  assert.ok(!sentinel[0].front.includes('A::B'));
  assert.ok(!sentinel[0].back.includes('C::D'));

  const mixed = app.parseNote({
    noteId: 'n4', title: 'T',
    content: '<ul><li>Q1 :: A1</li><li>not a card</li></ul><p>Question buffer</p><p>?</p><p>Answer buffer</p>',
  }).cards;
  assert.equal(mixed.length, 2);
  assert.equal(mixed[0].front, 'Q1');
  assert.equal(mixed[0].back, 'A1');
  assert.ok(mixed[1].front.includes('Question buffer'));
  assert.ok(mixed[1].back.includes('Answer buffer'));

  const mixedBr = app.parseNote({
    noteId: 'n5', title: 'T', content: '<ul><li>Q2 :: A2<br>not a card either</li></ul>',
  }).cards;
  assert.equal(mixedBr.length, 1);
  assert.equal(mixedBr[0].front, 'Q2');
  assert.equal(mixedBr[0].back, 'A2');
  const allCardsList = app.parseNote({
    noteId: 'n6', title: 'T', content: '<ul><li>Q3 :: A3</li><li>Q4 :: A4</li></ul>',
  }).cards;
  assert.equal(allCardsList.length, 2);

  const filterDefs = treeDefs('filter', { extra: [
    cardNote('n_text', '<p>Included :: yes</p>'),
    cardNote('n_code', '<p>Code :: no</p>', { type: 'code' }),
    cardNote('n_mime', '<p>Markdown :: no</p>', { mime: 'text/markdown' }),
    cardNote('n_locked', '<p>Locked :: no</p>', { contentAvailable: false, getContentThrows: true }),
    cardNote('n_unlocked', '<p>Unlocked :: yes</p>', { contentAvailable: true, protected: true }),
    cardNote('n_binary', new Uint8Array([1, 2, 3])),
  ] });
  await withHarness({ notes: filterDefs.defs, originEntityId: filterDefs.ids.root, startNoteId: filterDefs.ids.ui }, async (h2, app2) => {
    assert.ok(app2);
    const fronts = app2.getCards().map(c => c.front);
    assert.deepEqual(fronts.sort(), ['Included', 'Unlocked']);
    const call = h2.searchCalls.find(c => c.query === '#flashcards');
    assert.equal(call.params.includeArchivedNotes, true);
    assert.equal(call.params.ignoreHoistedNote, true);
  });
});

test('7. optimizer guards, pinned hashes, SHA-256, model-check-compatible exports, and caching', async t => {
  const fakeF = {
    generatorParameters: () => ({ w: Array(21).fill(1) }),
    fsrs: () => ({ next: () => ({ card: { stability: NaN, difficulty: NaN } }) }),
    createEmptyCard: date => ({ due: date }),
    clipParameters: w => Array.from(w),
  };
  const O = loadUmd(pkg.libs.optimizer)(fakeF);
  const seqs = O.prepare([
    { c: 'c1', t: 1, r: 3 }, { c: 'c1', t: 2 * 864e5, r: 3 }, { c: 'c1', t: 5 * 864e5, r: 3 },
  ]);
  const check = O.selfCheck(seqs, Array(21).fill(1), { relearning_steps: ['10m'] });
  assert.equal(check.worst, Infinity);
  assert.equal(Number.isFinite(check.worst), false);

  const { defs, ids } = treeDefs('opt', { extra: [cardNote('cards_opt', '<p>Qo :: Ao</p>')] });
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);
  app.renderSettings();
  const origSelfCheck = app.Opt.selfCheck;
  let crossCalled = false;
  app.Opt.selfCheck = () => ({ worst: NaN, checked: 1 });
  app.Opt.crossValidate = async () => { crossCalled = true; return null; };
  await app.runOptimizer();
  assert.equal(crossCalled, false);
  assert.equal(app.getOpt().running, false);
  assert.match(app.getOpt().msg, /Failed:/);
  assert.match(app.getOpt().msg, /non-finite|differs/i);
  app.Opt.selfCheck = origSelfCheck;

  const pins = {
    'ts-fsrs': { version: '5.4.2', sha256: '59b7444121d0aae5bb969097ed95df38eff4a4f878e459703c63720f6b6a176b', entry: 'Flashcards/ts-fsrs.js' },
    dompurify: { version: '3.5.2', sha256: '4393b00a2550753ce7ea2b54034f88d9a0759242af9d28c4315823ee52aaf4f9', entry: 'Flashcards/dompurify.js' },
  };
  for (const [name, pin] of Object.entries(pins)) {
    const bytes = pkg.entries[pin.entry];
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), pin.sha256);
    assert.equal(app.LIB_PINS[name].version, pin.version);
    assert.equal(app.LIB_PINS[name].sha256, pin.sha256);
  }
  const optimizerBytes = fs.readFileSync(path.join(REPO_ROOT, 'src', 'optimizer.js'));
  const optimizerSha = crypto.createHash('sha256').update(optimizerBytes).digest('hex');
  assert.equal(crypto.createHash('sha256').update(pkg.entries['Flashcards/optimizer.js']).digest('hex'), optimizerSha);
  assert.equal(app.LIB_PINS.optimizer.sha256, optimizerSha);
  assert.doesNotMatch(pkg.reviewJs, /__[A-Z][A-Z0-9_]*__/);
  for (const needle of ['5.4.2', '3.5.2', pins['ts-fsrs'].sha256, pins.dompurify.sha256, optimizerSha]) {
    assert.ok(pkg.reviewJs.includes(needle), `review.js should contain ${needle}`);
    assert.ok(pkg.about.includes(needle), `About note should contain ${needle}`);
  }
  assert.match(pkg.about, /GNU Affero General Public License v3\.0/i);
  assert.match(pkg.about, /Third-party notices/i);

  assert.equal(pkg.meta.appVersion, '0.109.0');
  const root = pkg.meta.files[0];
  const children = root.children;
  const domNote = children.find(c => c.noteId === 'fsrsDomPur01');
  assert.ok(domNote);
  assert.equal(domNote.title, 'dompurify');
  assert.equal(domNote.type, 'code');
  assert.equal(domNote.mime, 'text/javascript');
  assert.equal(domNote.dataFileName, 'dompurify.js');
  assert.ok(domNote.attributes.some(a => a.name === 'fcLib' && a.value === 'dompurify'));
  assert.ok(domNote.attributes.some(a => a.name === 'archived'));
  const tsNote = children.find(c => c.noteId === 'fsrsTsFsrs01');
  const optNote = children.find(c => c.noteId === 'fsrsOptimizr1');
  const stateNote = children.find(c => c.noteId === 'fsrsState001');
  assert.ok(tsNote.notePosition < domNote.notePosition && domNote.notePosition < optNote.notePosition);
  for (const node of [tsNote, optNote]) assert.ok(!node.attributes.some(a => a.name === 'disableVersioning'));
  assert.ok(!stateNote.attributes.some(a => a.name === 'disableVersioning'));
  assert.ok(stateNote.attributes.some(a => a.name === 'versioningLimit' && a.value === '20'));

  for (const value of ['', 'abc', 'héllo 🌍', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), pkg.libs['ts-fsrs']]) {
    assert.equal(app.sha256Hex(value), nodeSha256(value));
  }
  assert.equal(app.sha256Hex(pkg.libs.dompurify), pins.dompurify.sha256);

  let prepareCalls = 0, frozenCalls = 0, evaluateCalls = 0;
  const origPrepare = app.Opt.prepare, origFrozen = app.Opt.frozen, origEvaluate = app.Opt.evaluate;
  app.Opt.prepare = (...args) => { prepareCalls++; return origPrepare(...args); };
  app.Opt.frozen = (...args) => { frozenCalls++; return origFrozen(...args); };
  app.Opt.evaluate = (...args) => { evaluateCalls++; return origEvaluate(...args); };
  app.getOptCache().version = -1;
  app.renderSettings();
  app.renderSettings();
  assert.equal(prepareCalls, 1);
  assert.equal(frozenCalls, 1);
  assert.equal(evaluateCalls, 1);
  app.getOpt().running = true;
  app.getOpt().pct = 10;
  app.updateOpt();
  const optEl = h.$('.fc-opt')[0];
  app.getOpt().pct = 75;
  app.updateOptProgress();
  assert.equal(h.$('.fc-opt')[0], optEl, 'progress updates should not replace the optimizer block');
  assert.equal(h.$('.fc-progress i').css('width'), '75%');
  app.getOpt().running = false;
  app.getCards().forEach(() => {});
  app.grade(app.Rating.Good);
  await app.getSaving();
  app.renderSettings();
  assert.equal(prepareCalls, 2);
  assert.equal(evaluateCalls, 2);
  assert.ok(h.$('.fc-export').length === 1);
});

test('8. packaged format examples and empty-state landing page', async t => {
  const root = pkg.meta.files[0];
  const exNote = root.children.find(c => c.noteId === 'fsrsExamples');
  assert.ok(exNote, 'Examples note should be packaged under Flashcards');
  assert.equal(exNote.title, 'Examples');
  assert.equal(exNote.type, 'text');
  assert.ok(!exNote.attributes.some(a => a.name === 'flashcards'));
  assert.ok(exNote.attributes.some(a => a.name === 'archived'));

  const expectedTitles = [
    'Inline cards', 'Cloze deletions', 'Paragraph separator (::)',
    'Multi-paragraph (?)', 'Lists', 'Lines separated by Shift+Enter',
  ];
  assert.deepEqual(exNote.children.map(c => c.title), expectedTitles);

  const examples = exNote.children.map(c => {
    const labels = Object.fromEntries(c.attributes.filter(a => a.type === 'label').map(a => [a.name, a.value]));
    assert.ok(labels.fcExample, `${c.title} should carry an fcExample label`);
    assert.ok(!Object.prototype.hasOwnProperty.call(labels, 'flashcards'), `${c.title} should not be a card note`);
    assert.ok(Object.prototype.hasOwnProperty.call(labels, 'archived'), `${c.title} should be archived`);
    const content = pkg.entries[`Flashcards/Examples/${c.dataFileName}`];
    assert.ok(content, `missing archive entry for ${c.title}`);
    return { ...c, labels, content: content.toString('utf8') };
  });

  const expectedCounts = [2, 3, 1, 1, 3, 3];
  const { defs, ids } = treeDefs('ex');
  defs.push({
    id: 'fsrsExamples', title: 'Examples', type: 'text', mime: 'text/html',
    content: '', labels: { archived: '' }, parentIds: [ids.root],
  });
  const exampleDefs = examples.map(e => ({
    id: e.noteId, title: e.title, type: 'text', mime: 'text/html', content: e.content,
    labels: e.labels, parentIds: [ids.root, 'fsrsExamples'],
  }));
  const { h, app } = await open(t, { notes: [...defs, ...exampleDefs], originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);
  assert.equal(app.getCards().length, 0, 'untagged examples must not become cards');
  assert.equal(app.getExamples().length, expectedTitles.length);
  assert.deepEqual(app.getExamples().map(x => x.title), expectedTitles);
  assert.deepEqual(app.getExamples().map(x => x.value), ['inline', 'cloze', 'separator', 'question', 'list', 'lines']);

  const links = h.$('.fc-example').map((_, el) => ({ title: h.$(el).text(), id: el.dataset.noteId })).get();
  assert.deepEqual(links.map(x => x.title), expectedTitles);
  h.$('.fc-example').first().trigger('click');
  assert.deepEqual(h.calls.activateNote, [examples[0].noteId]);

  for (const [i, example] of examples.entries()) {
    const parsed = app.parseNote({ noteId: example.noteId, title: example.title, content: example.content }).cards;
    assert.equal(parsed.length, expectedCounts[i], `${example.title} should parse to ${expectedCounts[i]} cards`);
  }

  const withCards = treeDefs('excards', { extra: [cardNote('cards_ex', '<p>Q :: A</p>', { parentIds: ['root_excards'] })] });
  await withHarness({ notes: withCards.defs, originEntityId: withCards.ids.root, startNoteId: withCards.ids.ui }, (h2, app2) => {
    assert.ok(app2);
    assert.equal(h2.$('.fc-example').length, 0, 'landing examples must be hidden when cards exist');
  });
});

test('9. protected notes fail closed without mutating or pruning state', async t => {
  const stateData = JSON.stringify({
    rev: 4, schemaVersion: 1,
    cards: { 'cards_p:deadbeef': validCardState() },
    logs: [{ c: 'cards_p:deadbeef', t: Date.now(), r: 3, s: 2, d: 1000 }],
  });
  const settingsData = JSON.stringify({ newPerDay: 7, retention: 0.85 });

  for (const [label, target, expected] of [
    ['state', 'state', /srs-state.*protected/i],
    ['settings', 'settings', /srs-settings.*protected/i],
    ['library', 'library', /ts-fsrs library.*protected/i],
  ]) {
    const x = treeDefs(`prot_${label}`, { state: stateData, settings: settingsData });
    const h = createHarness({ notes: x.defs, originEntityId: x.ids.root, startNoteId: x.ids.ui });
    const note = h.getNote(target === 'state' ? x.ids.state : target === 'settings' ? x.ids.settings : x.ids.ts);
    note._contentAvailable = false;
    note.content = '';
    try {
      const app = await h.load();
      assert.equal(app, null, `${label}: plugin must not start with locked protected note`);
      assert.match(h.$('.fc-root').text(), expected, `${label}: protected session message`);
      assert.equal(h.saves.length, 0, `${label}: no saves while locked`);
      assert.equal(h.getNote(x.ids.state).content, target === 'state' ? '' : stateData, `${label}: state note unchanged`);
      assert.equal(h.getNote(x.ids.settings).content, target === 'settings' ? '' : settingsData, `${label}: settings note unchanged`);
    } finally {
      h.cleanup();
    }
  }

  const lockedCards = treeDefs('prot_cards', { state: stateData, settings: settingsData, extra: [
    { ...cardNote('cards_p', '<p>Locked :: Hidden</p>'), contentAvailable: false, getContentThrows: true },
  ] });
  await withHarness({ notes: lockedCards.defs, originEntityId: lockedCards.ids.root, startNoteId: lockedCards.ids.ui }, async (h, app) => {
    assert.ok(app);
    await app.getSaving();
    assert.ok(app.getDb().cards['cards_p:deadbeef'], 'state for locked card note is preserved');
    assert.ok(app.getWarnings().some(w => /Skipped 1 #flashcards note/i.test(w)));
    assert.equal(h.saves.filter(s => s.noteId === lockedCards.ids.state).length, 0, 'no state save while locked card notes exist');
  });
});

test('10. card discovery is scoped to the open tree and includes hidden notes', async t => {
  const cardIdFor = async (root, noteId, content) => {
    const probe = treeDefs(root, { extra: [cardNote(noteId, content)] });
    const h = createHarness({ notes: probe.defs, originEntityId: probe.ids.root, startNoteId: probe.ids.ui });
    const app = await h.load();
    const id = app.getCards()[0].id;
    h.cleanup();
    return id;
  };
  const idB = await cardIdFor('probeb', 'cards_b', '<p>B :: B1</p>');
  const aIdA = await cardIdFor('probea', 'cards_a', '<p>A :: A1</p>');
  const stateA = JSON.stringify({ cards: { [aIdA]: validCardState() }, logs: [] });
  const stateB = JSON.stringify({ cards: { [idB]: validCardState() }, logs: [] });
  const a = treeDefs('scopea', { state: stateA, extra: [cardNote('cards_a', '<p>A :: A1</p>')] });
  const b = treeDefs('scopeb', { state: stateB, extra: [cardNote('cards_b', '<p>B :: B1</p>')] });
  await withHarness({
    notes: [...a.defs, ...b.defs], originEntityId: a.ids.root, startNoteId: a.ids.ui, searchHonorsAncestor: false,
  }, async (h, app) => {
    assert.ok(app);
    assert.equal(app.getCards().length, 1, 'only cards belonging to the open tree are loaded');
    assert.equal(app.getCards()[0].noteId, 'cards_a');
    assert.ok(app.getDb().cards[aIdA], 'open tree state is retained');
    await app.getSaving();
    assert.equal(h.getNote(b.ids.state).content, stateB, 'other tree state is not rewritten or pruned');
    assert.ok(!h.saves.some(s => s.noteId === b.ids.state));
    assert.equal(h.getNote(a.ids.state).content, stateA, 'no pruning rewrite needed for open tree');
    const cardCall = h.searchCalls.find(c => c.query === '#flashcards');
    assert.equal(cardCall.params.ancestorNoteId, a.ids.root);
    assert.equal(cardCall.params.includeHiddenNotes, true);
  });

  const hidden = treeDefs('hidden', {
    extra: [
      cardNote('cards_visible', '<p>Visible :: yes</p>'),
      cardNote('cards_hidden', '<p>Hidden :: yes</p>', { hidden: true }),
    ],
  });
  const liveHidden = await (async () => {
    const base = createHarness({ notes: hidden.defs, originEntityId: hidden.ids.root, startNoteId: hidden.ids.ui });
    const app = await base.load();
    const out = app.getCards().map(c => c.id);
    base.cleanup();
    return out;
  })();
  assert.equal(liveHidden.length, 2, 'cards from hidden notes are discovered');
  const hiddenState = JSON.stringify({ cards: Object.fromEntries(liveHidden.map(id => [id, validCardState()])), logs: [] });
  const hiddenTree = treeDefs('hidden', {
    state: hiddenState,
    extra: [
      cardNote('cards_visible', '<p>Visible :: yes</p>'),
      cardNote('cards_hidden', '<p>Hidden :: yes</p>', { hidden: true }),
    ],
  });
  await withHarness({ notes: hiddenTree.defs, originEntityId: hiddenTree.ids.root, startNoteId: hiddenTree.ids.ui }, async (h, app) => {
    assert.ok(app);
    await app.getSaving();
    assert.deepEqual(Object.keys(app.getDb().cards).sort(), [...liveHidden].sort(), 'hidden card state is not pruned');
    assert.equal(h.saves.length, 0, 'hidden card state causes no pruning save');
  });
  await withHarness({
    notes: hiddenTree.defs, originEntityId: hiddenTree.ids.root, startNoteId: hiddenTree.ids.ui, searchHonorsAncestor: false,
  }, async (h, app) => {
    assert.ok(app);
    assert.equal(app.getCards().length, 2, 'hidden notes remain in scope when JavaScript ancestry filtering is used');
  });
});

test('11. same-revision external writes and tampered card HTML are rejected', async t => {
  const { defs, ids } = treeDefs('ext', { extra: [
    cardNote('cards_ext', '<p>Q :: A</p><p>Q :: B</p><p>Q#2 :: literal</p>'
      + '<p><button class="fc-btn fc-defaults">trap</button> <span class="fc-cloze custom" data-r="1" onclick="x()">ok</span> :: answer</p>'),
  ] });
  const { h, app } = await open(t, { notes: defs, originEntityId: ids.root, startNoteId: ids.ui });
  assert.ok(app);

  const cards = app.getCards();
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length, 'card ids are unique');
  assert.equal(new Set(cards.map(c => c.group)).size, cards.length, 'card groups are unique');
  for (const card of cards) {
    assert.doesNotMatch(card.front, /<button|<input|<textarea|<form|<select/i);
    assert.doesNotMatch(card.back, /<button|<input|<textarea|<form|<select/i);
    assert.doesNotMatch(card.front, /data-r|data-k|data-tab|data-note-id|onclick/i);
    assert.doesNotMatch(card.back, /data-r|data-k|data-tab|data-note-id|onclick/i);
    for (const cls of (card.front + card.back).match(/class="([^"]*)"/g) || []) {
      assert.match(cls, /^class="(?:fc-cloze|fc-cloze-inner)"$/, `only plugin cloze classes survive: ${cls}`);
    }
  }
  assert.ok(cards.some(c => c.front.includes('class="fc-cloze"')), 'cloze marker class is kept');

  const before = app.getS().newPerDay;
  const savedBefore = h.saves.length;
  const queueBefore = app.getQueue().length;
  assert.equal(h.$('.fc-card').length, 1, 'review card is rendered');
  h.$('.fc-card').first().html(`<button class="fc-btn fc-defaults">trap</button>
    <button class="fc-btn fc-use">trap</button>
    <form class="fc-field"><input data-k="newPerDay" value="999"></form>
    <button class="fc-btn" data-r="2">trap</button>
    <button class="fc-btn" data-tab="settings">trap</button>
    <a href="#" class="fc-example" data-note-id="evil">trap</a>`);
  h.$('.fc-card .fc-defaults').first().trigger('click');
  h.$('.fc-card [data-k="newPerDay"]').first().val('999').trigger('change');
  h.$('.fc-card .fc-use').first().trigger('click');
  h.$('.fc-card [data-r="2"]').first().trigger('click');
  h.$('.fc-card [data-tab="settings"]').first().trigger('click');
  h.$('.fc-card .fc-example').first().trigger('click');
  await app.getSavePromise();
  await app.getSaving();
  assert.equal(app.getS().newPerDay, before, 'injected card controls cannot change settings');
  assert.equal(h.saves.length, savedBefore, 'injected card controls cannot save');
  assert.deepEqual(h.calls.activateNote, [], 'injected links cannot activate notes');
  assert.equal(app.getQueue().length, queueBefore, 'injected grade buttons cannot grade cards');
  assert.equal(h.$('.fc-tabs [data-tab="review"]').hasClass('active'), true, 'injected tab buttons cannot switch tabs');

  await app.save();
  const currentRev = JSON.parse(h.getNote(ids.state).content).rev;
  const external = { rev: currentRev, schemaVersion: 1, cards: { 'cards_ext:external': validCardState() }, logs: [] };
  h.getNote(ids.state).content = JSON.stringify(external);
  assert.equal(await app.save(), false, 'same-revision external write is not overwritten');
  assert.match(h.$('.fc-save-error').text(), /conflict/i);
  assert.deepEqual(JSON.parse(h.getNote(ids.state).content).cards, external.cards, 'external write remains intact');
  assert.equal(JSON.parse(h.getNote(ids.state).content).rev, currentRev);
});
