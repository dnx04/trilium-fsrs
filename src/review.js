const LEARN_AHEAD_MS = 20 * 60e3;

const $root = api.$container.find('.fc-root');

const esc = value => String(value).replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

function fatal(message) {
  $root.html(`<div class="fc-empty fc-fatal"><h3>Flashcards could not start</h3><p class="bad">${esc(message)}</p></div>`);
}

const LIB_PINS = {
  'ts-fsrs': { version: '__TS_FSRS_VERSION__', sha256: '__TS_FSRS_SHA256__' },
  dompurify: { version: '__DOMPURIFY_VERSION__', sha256: '__DOMPURIFY_SHA256__' },
  optimizer: { version: 'bundled', sha256: '__OPTIMIZER_SHA256__' },
};

const loadUmd = code => { const m = { exports: {} }; new Function('module', 'exports', 'define', code)(m, m.exports, undefined); return m.exports; };

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
function sha256Hex(input) {
  const data = new TextEncoder().encode(typeof input === 'string' ? input : String(input));
  const bitLen = data.length * 8;
  const paddedLen = ((data.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(data);
  buf[data.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(n => n.toString(16).padStart(8, '0')).join('');
}

const app = await (async () => {
  if (typeof api.isBackendScriptingEnabled === 'function' && !api.isBackendScriptingEnabled()) {
    fatal('Backend scripting is disabled. Enable it in desktop Options → Security, or set TRILIUM_SECURITY_BACKEND_SCRIPTING_ENABLED=true for the server, then reload this note.');
    return null;
  }

  let loaded;
  try {
    loaded = await api.runOnBackend(() => {
      const isNote = x => x && typeof x.noteId === 'string' && typeof x.getParentNotes === 'function';
      const isUnder = (note, rootId) => {
        if (!note) return false;
        if (note.noteId === rootId) return true;
        if (typeof note.hasAncestor === 'function') {
          try { return !!note.hasAncestor(rootId); } catch (e) { /* fall through */ }
        }
        const seen = new Set();
        const stack = typeof note.getParentNotes === 'function' ? [...note.getParentNotes()] : [];
        while (stack.length) {
          const n = stack.pop();
          if (!n || seen.has(n.noteId)) continue;
          if (n.noteId === rootId) return true;
          seen.add(n.noteId);
          if (typeof n.getParentNotes === 'function') stack.push(...n.getParentNotes());
        }
        return false;
      };

      let root = isNote(api.originEntity) ? api.originEntity : null;
      if (!root) {
        const start = isNote(api.startNote) ? api.startNote : null;
        const seen = new Set();
        let level = start ? [start] : [];
        for (let depth = 0; level.length && depth < 50 && !root; depth++) {
          const next = [];
          for (const cur of level) {
            if (!cur || seen.has(cur.noteId)) continue;
            seen.add(cur.noteId);
            if (cur.type === 'render') { root = cur; break; }
            if (typeof cur.getParentNotes === 'function') next.push(...cur.getParentNotes());
          }
          level = next;
        }
      }
      if (!root) return { error: 'Could not resolve the Flashcards render note for this script. Open the Flashcards page directly.' };
      const rootId = root.noteId, rootTitle = root.title || 'Flashcards';

      const scopedSearch = query => api.searchForNotes(query, {
        ancestorNoteId: rootId, includeArchivedNotes: true, includeHiddenNotes: true, ignoreHoistedNote: true,
      }).filter(n => isUnder(n, rootId));

      const isUnavailable = note => typeof note.isContentAvailable === 'function' && !note.isContentAvailable();
      const protectedError = (note, desc) =>
        `The ${desc} note "${note.title || note.noteId}" is protected and cannot be read without an unlocked protected session. Unlock the protected session in Trilium and reload the Flashcards note.`;

      const expectOne = (query, label, desc) => {
        const found = scopedSearch(query);
        if (!found.length) return { error: `${desc} note (#${label}) not found under the Flashcards tree. Import the package again or move the note under "${rootTitle}".` };
        if (found.length > 1) return { error: `Multiple ${desc} notes (#${label}) found under the Flashcards tree; expected exactly one.` };
        return { note: found[0] };
      };

      const stateResult = expectOne('#srsState', 'srsState', 'srs-state');
      if (stateResult.error) return { error: stateResult.error };
      const settingsResult = expectOne('#srsSettings', 'srsSettings', 'srs-settings');
      if (settingsResult.error) return { error: settingsResult.error };

      if (isUnavailable(stateResult.note)) return { error: protectedError(stateResult.note, 'srs-state') };
      const stateContent = stateResult.note.getContent();
      if (typeof stateContent !== 'string') {
        return { error: `The srs-state note "${stateResult.note.title || stateResult.note.noteId}" does not contain text content.` };
      }
      if (isUnavailable(settingsResult.note)) return { error: protectedError(settingsResult.note, 'srs-settings') };
      const settingsContent = settingsResult.note.getContent();
      if (typeof settingsContent !== 'string') {
        return { error: `The srs-settings note "${settingsResult.note.title || settingsResult.note.noteId}" does not contain text content.` };
      }

      const libNotes = scopedSearch('#fcLib');
      const knownLibs = ['ts-fsrs', 'dompurify', 'optimizer'];
      const libs = {}, libNoteInfo = {}, seenLibValues = new Set();
      for (const n of libNotes) {
        const value = n.getLabelValue('fcLib');
        if (typeof value !== 'string' || !value) continue;
        if (seenLibValues.has(value)) {
          return { error: `Multiple #fcLib notes with value "${value}" found under the Flashcards tree; expected exactly one.` };
        }
        seenLibValues.add(value);
        if (!knownLibs.includes(value)) continue;
        if (isUnavailable(n)) return { error: protectedError(n, `${value} library`) };
        const content = n.getContent();
        if (typeof content !== 'string') {
          return { error: `The ${value} library note "${n.title || n.noteId}" (#fcLib=${value}) does not contain text content.` };
        }
        libs[value] = content;
        libNoteInfo[value] = { noteId: n.noteId, title: n.title || value };
      }
      for (const required of ['ts-fsrs', 'dompurify']) {
        if (!Object.prototype.hasOwnProperty.call(libs, required)) {
          return { error: `${required} library note (#fcLib=${required}) not found under the Flashcards tree. Import the package again or move the note under "${rootTitle}".` };
        }
      }

      const cardNotesRaw = scopedSearch('#flashcards');
      const notes = [];
      let skippedCardNotes = 0;
      for (const n of cardNotesRaw) {
        if (!n || n.type !== 'text' || n.mime !== 'text/html') continue;
        if (isUnavailable(n)) { skippedCardNotes++; continue; }
        let content;
        try { content = n.getContent(); } catch (e) { skippedCardNotes++; continue; }
        if (typeof content !== 'string') { skippedCardNotes++; continue; }
        notes.push({ noteId: n.noteId, title: n.title, mime: n.mime, content });
      }

      const exampleNotesRaw = scopedSearch('#fcExample');
      const examples = [];
      for (const n of exampleNotesRaw) {
        if (!n || typeof n.noteId !== 'string' || n.type !== 'text' || n.mime !== 'text/html') continue;
        const rawOrder = n.getLabelValue('fcExampleOrder');
        const order = rawOrder === null || rawOrder === undefined || String(rawOrder).trim() === ''
          ? 999 : Number(rawOrder);
        examples.push({
          noteId: n.noteId, title: n.title || 'Example',
          value: n.getLabelValue('fcExample') || '', order: Number.isFinite(order) ? order : 999,
        });
      }
      examples.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

      return {
        rootId, rootTitle,
        stateNoteId: stateResult.note.noteId,
        settingsNoteId: settingsResult.note.noteId,
        stateContent, settingsContent, libs, libNoteInfo, notes, examples, skippedCardNotes,
      };
    });
  } catch (e) {
    fatal(`Could not load the Flashcards data: ${e && e.message ? e.message : String(e)}`);
    return null;
  }
  if (!loaded || loaded.error) {
    fatal(loaded && loaded.error ? loaded.error : 'Could not load the Flashcards data.');
    return null;
  }

  const libCode = {};
  for (const name of ['ts-fsrs', 'dompurify', 'optimizer']) {
    if (!Object.prototype.hasOwnProperty.call(loaded.libs, name)) {
      if (name === 'optimizer') continue;
      fatal(`${name} library note (#fcLib=${name}) not found under the Flashcards tree. Import the package again or restore the library note.`);
      return null;
    }
    const code = loaded.libs[name];
    const info = loaded.libNoteInfo[name] || {};
    const pin = LIB_PINS[name];
    if (typeof code !== 'string') {
      fatal(`The ${name} library note "${info.title || name}" (${info.noteId || 'unknown'}) does not contain text content.`);
      return null;
    }
    const actual = sha256Hex(code);
    if (!pin || actual !== pin.sha256) {
      fatal(`The ${name} library note "${info.title || name}" (${info.noteId || 'unknown'}) failed integrity verification: expected SHA-256 ${pin ? pin.sha256 : 'unknown'}, got ${actual}. The note may be corrupted or tampered with; import the package again or restore the library note.`);
      return null;
    }
    libCode[name] = code;
  }

  let FSRS;
  try { FSRS = loadUmd(libCode['ts-fsrs']); } catch (e) {
    fatal(`Could not load the bundled ts-fsrs library: ${e && e.message ? e.message : String(e)}`);
    return null;
  }
  for (const name of ['fsrs', 'generatorParameters', 'createEmptyCard', 'clipParameters']) {
    if (typeof FSRS[name] !== 'function') {
      fatal(`The bundled ts-fsrs library is invalid or incompatible (missing export "${name}"). Import the package again.`);
      return null;
    }
  }
  if (!FSRS.Rating || typeof FSRS.Rating.Again !== 'number' || typeof FSRS.Rating.Hard !== 'number'
      || typeof FSRS.Rating.Good !== 'number' || typeof FSRS.Rating.Easy !== 'number') {
    fatal('The bundled ts-fsrs library is invalid or incompatible (missing Rating values). Import the package again.');
    return null;
  }
  const { fsrs, generatorParameters, createEmptyCard, Rating, clipParameters } = FSRS;

  let Opt = null;
  if (libCode.optimizer !== undefined) {
    let makeOptimizer;
    try { makeOptimizer = loadUmd(libCode.optimizer); } catch (e) {
      fatal(`Could not load the bundled optimizer library: ${e && e.message ? e.message : String(e)}`);
      return null;
    }
    if (typeof makeOptimizer !== 'function') {
      fatal('The bundled optimizer library is invalid (expected a factory function). Import the package again.');
      return null;
    }
    try { Opt = makeOptimizer(FSRS); } catch (e) {
      fatal(`Could not initialize the bundled optimizer library: ${e && e.message ? e.message : String(e)}`);
      return null;
    }
    if (!Opt || typeof Opt.prepare !== 'function' || typeof Opt.evaluate !== 'function' || typeof Opt.frozen !== 'function'
        || typeof Opt.selfCheck !== 'function' || typeof Opt.optimize !== 'function' || typeof Opt.crossValidate !== 'function') {
      fatal('The bundled optimizer library is invalid (missing required functions). Import the package again.');
      return null;
    }
  }

  let DOMPurify;
  try { DOMPurify = loadUmd(libCode.dompurify); } catch (e) {
    fatal(`Could not load the bundled DOMPurify library: ${e && e.message ? e.message : String(e)}`);
    return null;
  }
  if (!DOMPurify || typeof DOMPurify.sanitize !== 'function') {
    fatal('The bundled DOMPurify library is invalid (missing sanitize function). Import the package again.');
    return null;
  }

  const PURIFY_CONFIG = {
    USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
    ALLOWED_URI_REGEXP: /^(?:(?:https?|ftps?|mailto|evernote|file|gemini|git|gopher|irc|irc6|jabber|magnet|sftp|skype|sms|spotify|steam|svn|tel|smb|zotero|geo|obsidian|logseq|onenote|slack|callto|cid|xmpp|matrix):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
    ADD_ATTR: ['target'],
    ADD_DATA_URI_TAGS: ['img'],
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'noscript', 'template',
                  'form', 'dialog', 'button', 'input', 'select', 'option', 'optgroup', 'textarea', 'label',
                  'fieldset', 'legend', 'datalist', 'output', 'menu', 'foreignObject', 'animate', 'animateMotion',
                  'animateTransform', 'set'],
    FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'onsubmit', 'onreset',
                  'onchange', 'oninput', 'onkeydown', 'onkeyup', 'onkeypress', 'onmousedown', 'onmouseup', 'onmousemove',
                  'onmouseout', 'onmouseenter', 'onmouseleave', 'ondblclick', 'oncontextmenu', 'onwheel', 'ondrag',
                  'ondragend', 'ondragenter', 'ondragleave', 'ondragover', 'ondragstart', 'ondrop', 'onscroll', 'oncopy',
                  'oncut', 'onpaste', 'onanimationend', 'onanimationiteration', 'onanimationstart', 'ontransitionend',
                  'onpointerdown', 'onpointerup', 'onpointermove', 'onpointerover', 'onpointerout', 'onpointerenter',
                  'onpointerleave', 'ontouchstart', 'ontouchend', 'ontouchmove', 'ontouchcancel', 'onbegin', 'onend',
                  'onrepeat', 'form', 'formaction', 'srcdoc', 'popover', 'popovertarget', 'popovertargetaction'],
    RETURN_DOM: false, RETURN_DOM_FRAGMENT: false, WHOLE_DOCUMENT: false,
  };
  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (!node || node.nodeType !== 1 || !node.hasAttribute) return;
    if (node.hasAttribute('class')) {
      const kept = String(node.getAttribute('class')).split(/\s+/).filter(c => c === 'fc-cloze' || c === 'fc-cloze-inner');
      if (kept.length) node.setAttribute('class', [...new Set(kept)].join(' '));
      else node.removeAttribute('class');
    }
    if (node.hasAttribute('id')) node.removeAttribute('id');
  });
  const sanitizeCardHtml = html => DOMPurify.sanitize(String(html ?? ''), PURIFY_CONFIG);

  const isPlainObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const clampN = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

  // ---------- settings ----------
  const DEFAULTS = {
    buttons: 2,
    newPerDay: 20,
    maxReviews: 0,
    retention: 0.9,
    maximumInterval: 36500,
    learningSteps: '1m 10m',
    relearningSteps: '10m',
    weights: '',
  };
  const DEFAULT_W = generatorParameters().w;
  const LIMITS = { newPerDayMax: 100000, maxReviewsMax: 1000000, maximumIntervalMax: 365000, maxStepTokens: 50 };
  const STEP = /^\d+[mhd]$/;
  const words = str => String(str).split(/[\s,\[\]]+/).filter(Boolean);
  function stepsValid(str) {
    if (typeof str !== 'string') return false;
    const w = words(str);
    return w.length <= LIMITS.maxStepTokens && w.every(x => STEP.test(x));
  }
  function weightsValid(str) {
    if (typeof str !== 'string') return false;
    const w = words(str);
    return !w.length || (w.length === DEFAULT_W.length && w.every(x => Number.isFinite(Number(x))));
  }
  function checkSettings(v) {
    if (!isPlainObject(v)) return 'Settings must be an object.';
    if (v.buttons !== 2 && v.buttons !== 4) return 'Answer buttons must be 2 or 4.';
    if (!Number.isInteger(v.newPerDay) || !Number.isFinite(v.newPerDay) || v.newPerDay < 0 || v.newPerDay > LIMITS.newPerDayMax)
      return `New cards per day must be a whole number between 0 and ${LIMITS.newPerDayMax}.`;
    if (!Number.isInteger(v.maxReviews) || !Number.isFinite(v.maxReviews) || v.maxReviews < 0 || v.maxReviews > LIMITS.maxReviewsMax)
      return `Maximum reviews per day must be a whole number between 0 and ${LIMITS.maxReviewsMax} (0 = unlimited).`;
    if (typeof v.retention !== 'number' || !Number.isFinite(v.retention) || v.retention < 0.7 || v.retention > 0.99)
      return 'Desired retention must be a number between 0.70 and 0.99.';
    if (!Number.isInteger(v.maximumInterval) || !Number.isFinite(v.maximumInterval) || v.maximumInterval < 1 || v.maximumInterval > LIMITS.maximumIntervalMax)
      return `Maximum interval must be a whole number between 1 and ${LIMITS.maximumIntervalMax} days.`;
    for (const k of ['learningSteps', 'relearningSteps'])
      if (typeof v[k] !== 'string' || !stepsValid(v[k]))
        return 'Steps look like "1m 10m 1h": a number followed by m, h or d, separated by spaces.';
    if (typeof v.weights !== 'string' || !weightsValid(v.weights))
      return `FSRS weights need exactly ${DEFAULT_W.length} numbers (or leave empty for the defaults).`;
    return null;
  }
  function normalizeSettings(raw) {
    const out = { ...DEFAULTS };
    const warnings = [];
    if (!isPlainObject(raw)) {
      return { settings: out, warnings: ['The srs-settings note did not contain a JSON object; using defaults.'] };
    }
    const coerceNumber = (x, integer) => {
      let n;
      if (typeof x === 'number') n = x;
      else if (typeof x === 'string' && x.trim() !== '') n = Number(x);
      else return NaN;
      return Number.isFinite(n) && (!integer || Number.isInteger(n)) ? n : NaN;
    };
    const validators = {
      buttons: x => { const n = coerceNumber(x, true); return n === 2 || n === 4 ? n : undefined; },
      newPerDay: x => { const n = coerceNumber(x, true); return n >= 0 && n <= LIMITS.newPerDayMax ? n : undefined; },
      maxReviews: x => { const n = coerceNumber(x, true); return n >= 0 && n <= LIMITS.maxReviewsMax ? n : undefined; },
      retention: x => {
        if (typeof x !== 'number' && typeof x !== 'string') return undefined;
        const n = coerceNumber(x, false);
        return n >= 0.7 && n <= 0.99 ? n : undefined;
      },
      maximumInterval: x => { const n = coerceNumber(x, true); return n >= 1 && n <= LIMITS.maximumIntervalMax ? n : undefined; },
      learningSteps: x => typeof x === 'string' && stepsValid(x) ? x : undefined,
      relearningSteps: x => typeof x === 'string' && stepsValid(x) ? x : undefined,
      weights: x => typeof x === 'string' && weightsValid(x) ? x : undefined,
    };
    for (const k of Object.keys(DEFAULTS)) {
      if (!Object.prototype.hasOwnProperty.call(raw, k)) continue;
      const value = validators[k](raw[k]);
      if (value === undefined) {
        warnings.push(`Invalid setting "${k}"; using the default (${DEFAULTS[k] === '' ? 'empty' : DEFAULTS[k]}).`);
      } else {
        out[k] = value;
      }
    }
    return { settings: out, warnings };
  }
  function effectiveWeights(v = S) {
    const raw = words(typeof v.weights === 'string' ? v.weights : '').map(Number);
    if (raw.length === DEFAULT_W.length && raw.every(Number.isFinite))
      return clipParameters(raw, words(typeof v.relearningSteps === 'string' ? v.relearningSteps : '').length, true);
    return DEFAULT_W.slice();
  }
  function buildFsrs(v) {
    const rawW = words(typeof v.weights === 'string' ? v.weights : '').map(Number);
    const w = rawW.length === DEFAULT_W.length && rawW.every(Number.isFinite) ? effectiveWeights(v) : null;
    return fsrs(generatorParameters({
      request_retention: v.retention,
      maximum_interval: v.maximumInterval,
      enable_fuzz: false,
      learning_steps: words(v.learningSteps),
      relearning_steps: words(v.relearningSteps),
      ...(w ? { w } : {}),
    }));
  }

  let settingsWarnings = [];
  let rawSettings = {};
  try { rawSettings = JSON.parse(loaded.settingsContent || '{}'); }
  catch (e) {
    settingsWarnings.push('The srs-settings note did not contain valid JSON; using defaults.');
    rawSettings = {};
  }
  const normalizedSettings = normalizeSettings(rawSettings);
  let S = { ...DEFAULTS, ...normalizedSettings.settings };
  settingsWarnings.push(...normalizedSettings.warnings);
  let f = buildFsrs(S);

  // ---------- state ----------
  let stateWarnings = [];
  let db;
  try {
    db = JSON.parse(loaded.stateContent || '{}');
  } catch (e) {
    fatal(`The srs-state note does not contain valid JSON: ${e && e.message ? e.message : String(e)}`);
    return null;
  }
  if (!isPlainObject(db)) {
    fatal('The srs-state note must contain a JSON object.');
    return null;
  }
  const STATE_SCHEMA_VERSION = 1;
  if (db.schemaVersion === undefined) db.schemaVersion = STATE_SCHEMA_VERSION;
  else if (!Number.isInteger(db.schemaVersion) || db.schemaVersion < 1) {
    fatal('The srs-state note has an invalid schemaVersion.');
    return null;
  } else if (db.schemaVersion > STATE_SCHEMA_VERSION) {
    fatal(`The srs-state note was written by a newer version of trilium-fsrs (schema version ${db.schemaVersion}); update the plugin before opening it.`);
    return null;
  }
  if (db.cards === undefined) db.cards = {};
  else if (!isPlainObject(db.cards)) {
    fatal('The srs-state note has an invalid "cards" field (expected an object).');
    return null;
  }
  if (db.logs === undefined) db.logs = [];
  else if (!Array.isArray(db.logs)) {
    fatal('The srs-state note has an invalid "logs" field (expected an array).');
    return null;
  }
  const isValidDue = d => (typeof d === 'number' || typeof d === 'string') && Number.isFinite(new Date(d).getTime());
  const cleanCards = {};
  let badCards = 0;
  for (const [id, st] of Object.entries(db.cards)) {
    if (!id || !isPlainObject(st) || !Number.isInteger(st.state) || st.state < 0 || st.state > 3
        || !isValidDue(st.due) || typeof st.stability !== 'number' || !Number.isFinite(st.stability)
        || typeof st.difficulty !== 'number' || !Number.isFinite(st.difficulty)
        || typeof st.scheduled_days !== 'number' || !Number.isFinite(st.scheduled_days) || st.scheduled_days < 0) {
      badCards++;
      continue;
    }
    cleanCards[id] = st;
  }
  db.cards = cleanCards;
  if (badCards) stateWarnings.push(`Ignored ${badCards} malformed card state ${badCards === 1 ? 'entry' : 'entries'} in the srs-state note.`);
  const cleanLogs = [];
  let badLogs = 0;
  for (const l of db.logs) {
    if (!isPlainObject(l) || typeof l.c !== 'string' || !l.c || typeof l.t !== 'number' || !Number.isFinite(l.t)
        || !Number.isInteger(l.r) || l.r < 1 || l.r > 4
        || (l.s !== undefined && (!Number.isInteger(l.s) || l.s < 0 || l.s > 3))
        || (l.d !== undefined && (typeof l.d !== 'number' || !Number.isFinite(l.d) || l.d < 0))) {
      badLogs++;
      continue;
    }
    cleanLogs.push(l);
  }
  db.logs = cleanLogs;
  if (badLogs) stateWarnings.push(`Ignored ${badLogs} malformed review log ${badLogs === 1 ? 'entry' : 'entries'} in the srs-state note.`);
  if (db.rev === undefined) db.rev = 0;
  else if (!Number.isInteger(db.rev) || db.rev < 0) {
    stateWarnings.push('Reset the invalid state revision counter to 0.');
    db.rev = 0;
  }

  // ---------- parse notes into cards ----------
  const hash = s => {
    let h = 0xcbf29ce484222325n;
    const bytes = new TextEncoder().encode(String(s));
    for (const b of bytes) {
      h ^= BigInt(b);
      h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
    }
    return h.toString(36);
  };
  const legacyHash = s => { let x = 0; for (const ch of s) x = (x * 31 + ch.codePointAt(0)) | 0; return (x >>> 0).toString(36); };
  const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;
  const SEP_TEXT = /\s::\s/;
  const SEP_HTML = /(?:\s|&nbsp;)::(?:\s|&nbsp;)/;

  const textOf = html => new DOMParser().parseFromString(html, 'text/html').body.textContent.trim();
  function makeMasker(html) {
    const decoded = textOf(html);
    let token = null;
    for (let cp = 0xE000; cp <= 0xF8FF && token === null; cp++) {
      const ch = String.fromCodePoint(cp);
      if (!html.includes(ch) && !decoded.includes(ch)) token = ch;
    }
    if (token === null) {
      for (let cp = 0x100; cp < 0x110000; cp++) {
        if (cp >= 0xD800 && cp <= 0xDFFF) continue;
        const ch = String.fromCodePoint(cp);
        if (!html.includes(ch) && !decoded.includes(ch)) { token = ch; break; }
      }
    }
    if (token === null) token = '\uE000';
    return {
      mask: s => s.replace(/<code[^>]*>[\s\S]*?<\/code>/g, m => m.replaceAll('::', token)),
      unmask: s => s.split(token).join('::'),
    };
  }
  function lineSpecs(src) {
    const text = textOf(src);
    const nums = [...new Set([...src.matchAll(CLOZE)].map(m => m[1]))];
    if (nums.length) {
      const clozeText = textOf(src.replace(CLOZE, (_, k) => `{{c${k}}}`));
      return nums.map(n => {
        const show = hide => src.replace(CLOZE, (_, k, body, hint) =>
          k !== n ? body : `<span class="fc-cloze">${hide ? `[${hint ?? '…'}]` : body}</span>`);
        return {
          key: `${clozeText}#c${n}`, front: show(true), back: show(false), cloze: true,
          group: clozeText, legacyKey: `${text}#c${n}`,
        };
      });
    }
    const { mask, unmask } = makeMasker(src);
    const masked = mask(src), maskedText = textOf(masked);
    if (!SEP_TEXT.test(maskedText)) return null;
    const [front, ...rest] = masked.split(SEP_HTML);
    const key = unmask(maskedText.split(SEP_TEXT)[0]);
    return [{ key, front: unmask(front), back: unmask(rest.join(' :: ')), cloze: false, group: key, legacyKey: key }];
  }
  function isBlankHtml(html) {
    if (textOf(html) !== '') return false;
    return !/<(?:img|svg|math|video|audio|canvas|picture|embed|object|iframe)\b/i.test(html);
  }
  function inlineSpecs(el) {
    if (el.matches('pre')) return null;
    const specs = [];
    for (const line of el.innerHTML.split(/<br\s*\/?>/i)) {
      if (isBlankHtml(line)) continue;
      const lineResult = lineSpecs(line);
      if (lineResult) specs.push(...lineResult);
    }
    return specs.length ? specs : null;
  }
  function listSpecs(el) {
    const specs = [];
    for (const li of el.children) {
      if (!li.matches('li')) continue;
      const itemSpecs = inlineSpecs(li);
      if (itemSpecs) specs.push(...itemSpecs);
    }
    return specs.length ? specs : null;
  }
  function blocksOf(html) {
    const out = [];
    for (const el of new DOMParser().parseFromString(html, 'text/html').body.children) {
      if (!el.matches('p') || !/<br/i.test(el.innerHTML)) { out.push(el); continue; }
      for (const line of el.innerHTML.split(/<br\s*\/?>/i)) {
        const p = el.ownerDocument.createElement('p');
        p.innerHTML = line;
        out.push(p);
      }
    }
    return out;
  }
  function parseNote(note) {
    const html = typeof note.content === 'string' ? note.content : '';
    const noteCards = [];
    const legacyMap = new Map();
    const occurrences = new Map();
    const add = spec => {
      const n = (occurrences.get(spec.key) || 0) + 1;
      occurrences.set(spec.key, n);
      const baseGroup = spec.group ?? spec.key;
      const key = n === 1 ? spec.key : `\u0000duplicate\u0000${hash(spec.key)}\u0000${n}`;
      const groupKey = n === 1 ? baseGroup : `\u0000duplicate\u0000${hash(baseGroup)}\u0000${n}`;
      const id = `${note.noteId}:${hash(key)}`;
      const group = `${note.noteId}:${hash(groupKey)}`;
      const legacyId = `${note.noteId}:${legacyHash(spec.legacyKey ?? spec.key)}`;
      if (!legacyMap.has(legacyId)) legacyMap.set(legacyId, id);
      noteCards.push({
        id, group, noteId: note.noteId, title: note.title,
        front: sanitizeCardHtml(spec.front), back: sanitizeCardHtml(spec.back), cloze: !!spec.cloze,
      });
    };

    let buf = [], back = null;
    let pendingQ = null;
    const flush = () => {
      if (buf.length && back?.length)
        add({
          key: buf.map(b => b.textContent).join('\n'),
          front: buf.map(b => b.outerHTML).join(''),
          back: back.map(b => b.outerHTML).join(''),
        });
      buf = []; back = null;
    };

    for (const b of blocksOf(html)) {
      if (b.matches('hr, h1, h2, h3, h4, h5, h6')) { flush(); pendingQ = null; continue; }
      if (pendingQ) {
        add({ key: pendingQ.textContent, front: pendingQ.outerHTML, back: b.outerHTML });
        pendingQ = null;
        continue;
      }
      if (back !== null) { back.push(b); continue; }
      const t = b.textContent.trim();
      if (t === '::' && buf.length) { pendingQ = buf.pop(); buf = []; continue; }
      if (t === '?' && buf.length) { back = []; continue; }
      const specs = b.matches('ul, ol') ? listSpecs(b) : (!b.matches('pre') ? lineSpecs(b.innerHTML) : null);
      if (specs && specs.length) {
        specs.forEach(add);
        buf = [];
      } else {
        buf.push(b);
      }
    }
    flush();
    return { cards: noteCards, legacyMap };
  }

  const parsedNotes = loaded.notes.map(parseNote);
  const cards = parsedNotes.flatMap(p => p.cards);
  const legacyIdMap = new Map();
  for (const p of parsedNotes) {
    for (const [legacyId, newId] of p.legacyMap) {
      if (!legacyIdMap.has(legacyId)) legacyIdMap.set(legacyId, newId);
    }
  }
  let migrated = false;
  for (const [legacyId, newId] of legacyIdMap) {
    if (legacyId !== newId && !Object.prototype.hasOwnProperty.call(db.cards, newId)
        && Object.prototype.hasOwnProperty.call(db.cards, legacyId)) {
      db.cards[newId] = db.cards[legacyId];
      delete db.cards[legacyId];
      migrated = true;
    }
  }
  for (const l of db.logs) {
    const newId = legacyIdMap.get(l.c);
    if (newId && newId !== l.c) { l.c = newId; migrated = true; }
  }
  const currentCardIds = new Set(cards.map(c => c.id));
  let prunedCards = 0;
  if (!loaded.skippedCardNotes) {
    for (const id of Object.keys(db.cards)) {
      if (!currentCardIds.has(id)) {
        delete db.cards[id];
        prunedCards++;
      }
    }
    if (prunedCards) migrated = true;
  }
  if (prunedCards) stateWarnings.push(`Pruned ${prunedCards} card state ${prunedCards === 1 ? 'entry' : 'entries'} for cards that no longer exist.`);
  if (loaded.skippedCardNotes) stateWarnings.push(`Skipped ${loaded.skippedCardNotes} #flashcards note${loaded.skippedCardNotes === 1 ? '' : 's'} whose content could not be read; card state was not pruned.`);

  const loadWarnings = [...settingsWarnings, ...stateWarnings];

  // ---------- review scheduling ----------
  const DAY = 864e5;
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const daysAgo = n => { const d = dayStart(); d.setDate(d.getDate() - n); return d; };
  const dur = ms => ms < 6e4 ? `${Math.round(ms / 1e3)}s` : ms < 36e5 ? `${Math.round(ms / 6e4)}m` : `${(ms / 36e5).toFixed(1)}h`;

  const FUZZ_RANGES = [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]];
  const MAX_BALANCE_INTERVAL = 90;
  const SIBLING_RAMP = [1.0, 0.8, 0.6, 0.4, 0.2, 0.000001, 0.2, 0.4, 0.6, 0.8, 1.0];
  const fuzzDelta = ivl => ivl < 2.5 ? 0 : FUZZ_RANGES.reduce((d, [from, to, k]) => d + k * Math.max(Math.min(ivl, to) - from, 0), 1);
  function fuzzBounds(ivl, minimum, maximum) {
    minimum = Math.min(minimum, maximum);
    ivl = clampN(ivl, minimum, maximum);
    const d = fuzzDelta(ivl);
    const lower = clampN(Math.round(ivl - d), minimum, maximum);
    let upper = clampN(Math.round(ivl + d), minimum, maximum);
    if (upper === lower && upper > 2 && upper < maximum) upper = lower + 1;
    return [lower, upper];
  }
  function minimumFuzzInterval(ivl, previous, maximum) {
    const upper = fuzzBounds(ivl, 1, maximum)[1];
    if (Math.round(ivl) > previous) return previous + 1;
    return previous <= upper ? previous : 0;
  }
  function idealInterval(stability) {
    const w = effectiveWeights();
    const w20 = w[20];
    if (!(Number.isFinite(w20) && w20 > 0)) return 1;
    const decay = -w20, factor = Math.pow(0.9, 1 / decay) - 1;
    if (!Number.isFinite(factor) || factor === 0) return 1;
    const ivl = stability * (Math.pow(S.retention, 1 / decay) - 1) / factor;
    return Number.isFinite(ivl) ? clampN(ivl, 1, S.maximumInterval) : 1;
  }
  function balance(card, prev, id) {
    if (card.state !== 2) return card;
    const ideal = idealInterval(card.stability);
    const minimum = prev.state === 2 ? minimumFuzzInterval(ideal, prev.scheduled_days, S.maximumInterval) : 1;
    const [lo, hi] = fuzzBounds(ideal, minimum, S.maximumInterval);
    let pick = clampN(Math.round(ideal), minimum, S.maximumInterval);
    if (hi > lo) {
      pick = lo + Math.floor(Math.random() * (hi - lo + 1));
      if (ideal <= MAX_BALANCE_INTERVAL && minimum <= MAX_BALANCE_INTERVAL) {
        const today = dayStart().getTime(), dayIndex = t => Math.round((dayStart(new Date(t)).getTime() - today) / DAY);
        const load = {}, siblingDays = [], group = cards.find(c => c.id === id)?.group;
        for (const c of cards) {
          const st = db.cards[c.id];
          if (c.id === id || !st || st.state === 0) continue;
          const d = dayIndex(st.due);
          load[d] = (load[d] ?? 0) + 1;
          if (group && c.group === group) siblingDays.push(d);
        }
        const modifier = Array(hi - lo + 1).fill(1);
        for (const sd of siblingDays) SIBLING_RAMP.forEach((m, i) => { const t = sd + i - 5 - lo; if (t >= 0 && t < modifier.length) modifier[t] *= m; });
        const weights = modifier.map((m, i) => { const n = load[lo + i] ?? 0; return n === 0 ? 1 : Math.pow(1 / n, 2.15) * Math.pow(1 / (lo + i), 3) * m; });
        let r = Math.random() * weights.reduce((a, b) => a + b, 0), k = 0;
        while (k < weights.length - 1 && r >= weights[k]) { r -= weights[k]; k++; }
        pick = lo + k;
      }
    }
    return { ...card, scheduled_days: pick, due: new Date(Date.now() + pick * DAY) };
  }

  // ---------- queue ----------
  const now = () => new Date();
  let queue = [];
  function buildQueue() {
    const today = new Date().toDateString();
    const todays = db.logs.filter(l => new Date(l.t).toDateString() === today);
    const newToday = todays.filter(l => l.s === 0).length, reviewedToday = todays.length - newToday;
    let due = cards.filter(c => db.cards[c.id] && new Date(db.cards[c.id].due) <= now())
      .sort((a, b) => new Date(db.cards[a.id].due) - new Date(db.cards[b.id].due));
    if (S.maxReviews) due = due.slice(0, Math.max(0, S.maxReviews - reviewedToday));
    const fresh = cards.filter(c => !db.cards[c.id]).slice(0, Math.max(0, S.newPerDay - newToday));
    queue = [...due, ...fresh];
  }
  buildQueue();

  const fmt = ms => ms < 36e5 ? `${Math.max(1, Math.round(ms / 6e4))}m`
    : ms < 864e5 ? `${Math.round(ms / 36e5)}h` : `${Math.round(ms / 864e5)}d`;
  const preview = (prev, r) => {
    const due = new Date(f.next(prev, now(), r).card.due).getTime();
    return Number.isFinite(due) ? fmt(due - Date.now()) : '?';
  };

  // ---------- save queue ----------
  let currentRev = db.rev;
  let lastPersistedState = loaded.stateContent;
  let saving = Promise.resolve();
  let lastFailedSaveKind = null;
  let settingsSavePromise = Promise.resolve(true);

  function warningsHtml() {
    if (!loadWarnings.length) return '';
    return `<div class="fc-banner fc-warn">${loadWarnings.map(w => `<div>${esc(w)}</div>`).join('')}</div>`;
  }
  function msgHtml(msg) {
    if (!msg) return '';
    if (typeof msg === 'string') return esc(msg);
    const text = msg.text ?? '';
    const cls = msg.cls === 'ok' || msg.cls === 'bad' ? msg.cls : '';
    return cls ? `<span class="${cls}">${esc(text)}</span>` : esc(text);
  }
  function showSaveError(err, kind) {
    lastFailedSaveKind = kind;
    const msg = err && err.message ? err.message : String(err);
    const conflict = /(?:revision|save) conflict/i.test(msg);
    const banner = $root.find('.fc-save-error');
    if (!banner.length) return;
    banner.removeAttr('hidden').html(
      `<div class="fc-banner bad"><b>${conflict ? 'Save conflict' : 'Could not save'}:</b> ${esc(msg)} `
      + `<button class="fc-btn fc-retry-save" type="button"><b>Retry</b></button>`
      + (conflict ? ' <span class="fc-reload-hint">Reload this note to load the latest state before trying again.</span>' : '')
      + '</div>');
  }
  function clearSaveError() {
    lastFailedSaveKind = null;
    const banner = $root.find('.fc-save-error');
    if (banner.length) banner.attr('hidden', 'hidden').empty();
  }
  function enqueueSave(kind, task) {
    const run = async () => {
      try {
        await task();
        clearSaveError();
        return true;
      } catch (err) {
        showSaveError(err, kind);
        return false;
      }
    };
    saving = saving.then(run);
    return saving;
  }
  function save() {
    const json = JSON.stringify(db);
    return enqueueSave('state', async () => {
      const expected = currentRev;
      const result = await api.runOnBackend((json, noteId, expectedRev, expectedSnapshot) => {
        const isPlainObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
        const note = api.getNote(noteId);
        if (!note) throw new Error('The srs-state note was not found; it may have been moved or deleted. Reload the Flashcards note.');
        if (typeof note.isContentAvailable === 'function' && !note.isContentAvailable())
          throw new Error('The srs-state note is protected and cannot be saved without an unlocked protected session. Unlock it and retry.');
        const raw = note.getContent();
        if (typeof raw !== 'string')
          throw new Error('The srs-state note does not contain text content.');
        let current;
        try { current = JSON.parse(raw || '{}'); }
        catch (e) { throw new Error('The srs-state note contains invalid JSON and cannot be saved safely.'); }
        if (!current || typeof current !== 'object' || Array.isArray(current))
          throw new Error('The srs-state note does not contain a JSON object.');
        const actualRev = Number.isInteger(current.rev) && current.rev >= 0 ? current.rev : 0;
        if (actualRev !== expectedRev)
          throw new Error('Revision conflict: the srs-state note was changed elsewhere. Reload the Flashcards note before saving again.');
        if (typeof expectedSnapshot === 'string') {
          let previous = null;
          try { previous = JSON.parse(expectedSnapshot || '{}'); }
          catch (e) { /* handled below */ }
          const stable = v => {
            if (Array.isArray(v)) return v.map(stable);
            if (!isPlainObject(v)) return v;
            const out = {};
            for (const key of Object.keys(v).sort()) out[key] = stable(v[key]);
            return out;
          };
          if (!isPlainObject(previous) || JSON.stringify(stable(previous)) !== JSON.stringify(stable(current)))
            throw new Error('Revision conflict: the srs-state note was changed elsewhere. Reload the Flashcards note before saving again.');
        }
        const next = JSON.parse(json);
        if (!next || typeof next !== 'object' || Array.isArray(next))
          throw new Error('The saved state snapshot is invalid.');
        next.rev = expectedRev + 1;
        const serialized = JSON.stringify(next);
        note.setContent(serialized);
        return { rev: next.rev, raw: serialized };
      }, [json, loaded.stateNoteId, expected, lastPersistedState]);
      currentRev = result.rev;
      db.rev = result.rev;
      lastPersistedState = result.raw;
    });
  }
  function saveSettings() {
    const json = JSON.stringify(S);
    return enqueueSave('settings', () => api.runOnBackend((json, noteId) => {
      const note = api.getNote(noteId);
      if (!note) throw new Error('The srs-settings note was not found; it may have been moved or deleted.');
      if (typeof note.isContentAvailable === 'function' && !note.isContentAvailable())
        throw new Error('The srs-settings note is protected and cannot be saved without an unlocked protected session. Unlock it and retry.');
      note.setContent(json);
    }, [json, loaded.settingsNoteId]));
  }

  // ---------- UI ----------
  $root.html(`
    <div class="fc-tabs"><button data-tab="review" class="active">Review</button><button data-tab="stats">Statistics</button><button data-tab="settings">Settings</button></div>
    <div class="fc-save-error" hidden></div>
    <div class="fc-view"></div>`);
  const $view = $root.find('.fc-view');
  if (migrated) save();

  let tab = 'review', flipped = false, shownAt = Date.now();
  const focusRoot = () => {
    const el = $root[0];
    if (!el || typeof el.focus !== 'function') return;
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) { /* ignore */ } }
  };

  const gradeButtons = () => S.buttons === 4
    ? [{ rating: Rating.Again, key: 1, label: 'Again', cls: 'again' }, { rating: Rating.Hard, key: 2, label: 'Hard', cls: 'hard' },
       { rating: Rating.Good, key: 3, label: 'Good', cls: 'good' }, { rating: Rating.Easy, key: 4, label: 'Easy', cls: 'easy' }]
    : [{ rating: Rating.Again, key: 1, label: 'Forgot', cls: 'again' }, { rating: Rating.Good, key: 2, label: 'Remembered', cls: 'good' }];

  const kind = c => { const s = db.cards[c.id]?.state ?? 0; return s === 0 ? 'new' : s === 2 ? 'review' : 'learn'; };

  function render() {
    return tab === 'review' ? renderReview() : tab === 'stats' ? renderStats() : renderSettings();
  }

  function renderNoCards() {
    const list = loaded.examples.map(x =>
      `<li><a href="#" class="fc-example" data-note-id="${esc(x.noteId)}">${esc(x.title)}</a></li>`).join('');
    return $view.html(`${warningsHtml()}<div class="fc-empty fc-onboard">
        <h3>No cards yet</h3>
        <p>Add the <code>#flashcards</code> label to a text note and write cards in it.</p>
        ${list ? `<p>Examples of every supported card format:</p><ul class="fc-example-list">${list}</ul>` : ''}
        <p class="fc-onboard-hint">Open an example and add <code>#flashcards</code> to it, or copy its text into a note that has the label. Then reload this page.</p>
      </div>`);
  }

  function renderReview() {
    const c = queue[0];
    if (!c) {
      if (!cards.length) return renderNoCards();
      const next = cards.map(x => db.cards[x.id]).filter(Boolean).map(x => new Date(x.due) - Date.now()).sort((a, b) => a - b)[0];
      return $view.html(`${warningsHtml()}<div class="fc-empty"><h3>🎉 All done for now</h3>
        <p>${cards.length} cards in total.</p>${next ? `<p>Next card due in ${fmt(Math.max(0, next))}.</p>` : ''}</div>`);
    }
    const n = { new: 0, learn: 0, review: 0 };
    for (const q of queue) n[kind(q)]++;
    const cur = kind(c);
    const prev = db.cards[c.id] ?? createEmptyCard(now());
    $view.html(`${warningsHtml()}
      <div class="fc-top">
        <div class="fc-counts">${['new', 'learn', 'review'].map(k => `<span class="${k} ${k === cur ? 'cur' : ''}" title="${k}">${n[k]}</span>`).join('')}</div>
        <a href="#" class="fc-src"></a>
      </div>
      <div class="fc-card">${flipped && c.cloze ? c.back : c.front}</div>
      ${flipped
        ? `${c.cloze ? '' : `<div class="fc-card">${c.back}</div>`}
           <div class="fc-btns">${gradeButtons().map(b => `
             <button class="fc-btn ${b.cls}" data-r="${b.rating}"><b><kbd>${b.key}</kbd>${b.label}</b><small>${preview(prev, b.rating)}</small></button>`).join('')}
           </div>`
        : `<div class="fc-btns"><button class="fc-btn fc-flip"><b><kbd>space</kbd>Show answer</b></button></div>`}
    `);
    $view.find('.fc-src').text(c.title).on('click', e => { e.preventDefault(); api.activateNote(c.noteId); });
  }

  function grade(rating) {
    const c = queue.shift();
    if (!c) return;
    const prev = db.cards[c.id] ?? createEmptyCard(now());
    const card = balance(f.next(prev, now(), rating).card, prev, c.id);
    db.cards[c.id] = card;
    db.logs.push({ c: c.id, t: Date.now(), r: rating, s: prev.state, d: Math.min(Date.now() - shownAt, 60e3) });
    logsVersion++;
    if (new Date(card.due) - Date.now() < LEARN_AHEAD_MS) queue.push(c);
    flipped = false; shownAt = Date.now();
    render();
    focusRoot();
    save();
  }

  // ---------- statistics ----------
  function bars(items, { cls = '' } = {}) {
    const max = Math.max(1, ...items.map(i => i.parts.reduce((s, [v]) => s + v, 0)));
    return `<div class="fc-bars">${items.map(i => `<div class="fc-bar" title="${esc(i.label)}">${
      i.parts.map(([v, k]) => `<i class="${k || cls}" style="height:${(v / max) * 100}%"></i>`).join('')}</div>`).join('')}</div>`;
  }

  function renderStats() {
    const today = ymd(new Date());
    const daily = {};
    for (const l of db.logs) {
      const d = daily[ymd(new Date(l.t))] ??= { n: 0, again: 0, ms: 0 };
      d.n++; d.ms += l.d ?? 0;
      if (l.r === Rating.Again) d.again++;
    }
    const t = daily[today] ?? { n: 0, again: 0, ms: 0 };

    let streak = 0;
    for (let i = daily[today] ? 0 : 1; daily[ymd(daysAgo(i))]; i++) streak++;

    const recent = db.logs.filter(l => l.s === 2 && l.t > Date.now() - 30 * DAY);
    const retention = recent.length ? Math.round(100 * recent.filter(l => l.r !== Rating.Again).length / recent.length) : null;

    const groups = { New: 0, Learning: 0, Young: 0, Mature: 0 };
    for (const c of cards) {
      const s = db.cards[c.id];
      if (!s || s.state === 0) groups.New++;
      else if (s.state !== 2) groups.Learning++;
      else if (s.scheduled_days < 21) groups.Young++;
      else groups.Mature++;
    }
    const colors = { New: 'var(--fc-blue)', Learning: 'var(--fc-red)', Young: '#8fd3a8', Mature: 'var(--fc-green)' };
    const total = Math.max(1, cards.length);

    const end = dayStart(), first = new Date(end);
    first.setDate(first.getDate() - end.getDay() - 52 * 7);
    const maxDay = Math.max(1, ...Object.values(daily).map(d => d.n));
    let cols = '';
    for (let w = 0; w < 53; w++) {
      let cells = '', label = '';
      for (let i = 0; i < 7; i++) {
        const d = new Date(first); d.setDate(first.getDate() + w * 7 + i);
        if (d > end) { cells += '<u class="off"></u>'; continue; }
        const n = daily[ymd(d)]?.n ?? 0;
        if (i === 0 && d.getDate() <= 7) label = d.toLocaleString(undefined, { month: 'short' });
        cells += `<u class="${n ? 'l' + Math.ceil((n / maxDay) * 4) : ''}" title="${esc(ymd(d))}: ${n} review${n === 1 ? '' : 's'}"></u>`;
      }
      cols += `<div class="fc-hm-col"><em>${esc(label)}</em>${cells}</div>`;
    }
    const yearTotal = Object.entries(daily).filter(([k]) => k >= ymd(first)).reduce((s, [, d]) => s + d.n, 0);
    const activeDays = Object.keys(daily).filter(k => k >= ymd(first)).length;

    const past = [...Array(30)].map((_, i) => {
      const d = daysAgo(29 - i), v = daily[ymd(d)] ?? { n: 0, again: 0 };
      return { label: `${ymd(d)}: ${v.n} reviews, ${v.again} forgotten`, parts: [[v.n - v.again, ''], [v.again, 'again']] };
    });

    const future = Array(30).fill(0), t0 = dayStart().getTime();
    for (const c of cards) {
      const s = db.cards[c.id];
      if (!s || s.state === 0) continue;
      const i = Math.max(0, Math.round((dayStart(new Date(s.due)).getTime() - t0) / DAY));
      if (i < 30) future[i]++;
    }
    const fc = future.map((v, i) => ({ label: `${ymd(new Date(t0 + i * DAY + DAY / 2))}: ${v} due`, parts: [[v, 'fut']] }));

    $view.html(`${warningsHtml()}
      <div class="fc-tiles">
        <div class="fc-tile"><b>${t.n}</b><span>reviewed today${t.n ? ` · ${dur(t.ms)} · ${t.again} forgotten` : ''}</span></div>
        <div class="fc-tile"><b>${streak} day${streak === 1 ? '' : 's'}</b><span>current streak</span></div>
        <div class="fc-tile"><b>${retention === null ? '–' : retention + '%'}</b><span>retention, last 30 days</span></div>
        <div class="fc-tile"><b>${cards.length}</b><span>cards in total</span></div>
      </div>

      <div class="fc-sec"><h4>Reviews per day</h4>
        <div class="fc-heat"><div class="fc-hm">${cols}</div></div>
        <div class="fc-sub">${yearTotal} reviews on ${activeDays} days in the past year</div>
      </div>

      <div class="fc-sec"><h4>Card maturity</h4>
        <div class="fc-stack">${Object.entries(groups).map(([k, v]) => `<i title="${k}: ${v}" style="width:${(v / total) * 100}%;background:${colors[k]}"></i>`).join('')}</div>
        <div class="fc-legend">${Object.entries(groups).map(([k, v]) => `<span style="--k:${colors[k]}">${k} ${v}</span>`).join('')}</div>
        <div class="fc-sub">Young: interval under 21 days. Mature: 21 days or more.</div>
      </div>

      <div class="fc-sec"><h4>Last 30 days</h4>${bars(past)}
        <div class="fc-axis"><span>30 days ago</span><span>today</span></div>
        <div class="fc-legend"><span style="--k:var(--fc-green)">Remembered</span><span style="--k:var(--fc-red)">Forgot</span></div>
      </div>

      <div class="fc-sec"><h4>Due in the next 30 days</h4>${bars(fc)}
        <div class="fc-axis"><span>today (incl. overdue)</span><span>+30 days</span></div>
        <div class="fc-sub">${future[0]} due now or overdue · ${future[1]} tomorrow</div>
      </div>`);
  }

  // ---------- weight optimizer ----------
  const opt = { running: false, cancel: false, pct: 0, msg: '', msgCls: '', result: null };
  const currentWeights = () => effectiveWeights().slice();
  const MIN_REVIEWS = 1000, MIN_Z = 1.5;
  let logsVersion = 0;
  const optCache = { version: -1, seqs: [], frozen: [], evals: new Map() };
  function getOptData() {
    if (!Opt) return optCache;
    if (optCache.version !== logsVersion) {
      optCache.version = logsVersion;
      optCache.seqs = Opt.prepare(db.logs);
      optCache.frozen = Opt.frozen(optCache.seqs);
      optCache.evals = new Map();
    }
    return optCache;
  }
  function optEvaluate(seqs, w) {
    const key = w.join(',');
    let result = optCache.evals.get(key);
    if (!result) {
      result = Opt.evaluate(seqs, w);
      optCache.evals.set(key, result);
    }
    return result;
  }
  const optMsgHtml = () => !opt.msg ? '' : (opt.msgCls === 'bad' ? `<span class="bad">${esc(opt.msg)}</span>` : esc(opt.msg));
  const fixed = (x, digits) => Number.isFinite(x) ? x.toFixed(digits) : '—';

  function optBlock() {
    if (!Opt) return '';
    const data = getOptData();
    const usable = optEvaluate(data.seqs, currentWeights()).n;
    const frozenIdx = data.frozen;
    const r = opt.result;
    const pct = Math.min(100, Math.max(0, Number(opt.pct) || 0));
    return `<div class="fc-sec fc-opt"><h4>Optimize weights</h4>
      <div class="fc-sub" style="margin:0 0 .8em">Fits the FSRS weights to your own review history, following the training procedure of the official FSRS optimizer. You have <b>${esc(usable)}</b> usable reviews
        (reviews of cards at least a day after their previous review). At least ${MIN_REVIEWS} are needed. Each card is held out once (5-fold cross-validation) and the new weights are only offered if they clearly predict those held-out reviews better.
        ${frozenIdx.length ? `Not enough Hard/Easy reviews to fit ${esc(frozenIdx.map(i => 'w' + i).join(', '))}; they stay at their current values.` : 'Every weight can be fitted.'}</div>
      <div class="fc-btns fc-actions" style="margin-top:0">
        <button class="fc-btn fc-run" ${usable < MIN_REVIEWS || opt.running ? 'disabled' : ''}><b>${opt.running ? 'Optimizing…' : 'Optimize'}</b></button>
        ${opt.running ? '<button class="fc-btn again fc-stop"><b>Cancel</b></button>' : ''}
      </div>
      ${opt.running ? `<div class="fc-progress"><i style="width:${pct}%"></i></div>` : ''}
      ${opt.msg ? `<div class="fc-msg">${optMsgHtml()}</div>` : ''}
      ${r ? `<table class="fc-table"><tr><th></th><th>Current</th><th>Optimized</th></tr>
          <tr><td>Log loss (held-out)</td><td>${esc(fixed(r.before.loss, 4))}</td><td>${esc(fixed(r.after.loss, 4))}</td></tr>
          <tr><td>Calibration error</td><td>${esc(fixed(r.before.rmse * 100, 1))}%</td><td>${esc(fixed(r.after.rmse * 100, 1))}%</td></tr></table>
        <div class="fc-sub">Measured on ${esc(r.n)} reviews, each predicted by weights that were fitted without its card. Lower is better.</div>
        ${r.w ? `<div class="fc-btns fc-actions"><button class="fc-btn good fc-use"><b>Use these weights</b></button></div>` : ''}` : ''}
    </div>`;
  }

  function updateOpt() { $view.find('.fc-opt').replaceWith(optBlock()); }
  function updateOptProgress() {
    const $opt = $view.find('.fc-opt');
    if (!$opt.length) return;
    const pct = Math.min(100, Math.max(0, Number(opt.pct) || 0));
    $opt.find('.fc-progress i').css('width', `${pct}%`);
    const $msg = $opt.find('.fc-msg');
    if ($msg.length) $msg.html(optMsgHtml());
  }

  async function runOptimizer() {
    if (!Opt) return;
    const cur = currentWeights(), seqs = getOptData().seqs;
    const steps = { learning_steps: words(S.learningSteps), relearning_steps: words(S.relearningSteps) };
    Object.assign(opt, { running: true, cancel: false, pct: 0, msg: 'Checking the model against ts-fsrs…', msgCls: '', result: null });
    updateOpt();
    await new Promise(r => setTimeout(r));
    try {
      const check = Opt.selfCheck(seqs, cur, steps);
      if (!Number.isFinite(check.worst) || check.worst > 1e-3)
        throw new Error(`the optimizer's model differs from this ts-fsrs version (${Number.isFinite(check.worst) ? check.worst.toExponential(1) : 'non-finite difference'}); refusing to run`);
      const o = { relearnSteps: steps.relearning_steps.length, cancelled: () => opt.cancel };
      opt.msg = 'Cross-validating: each card is held out once…'; opt.msgCls = ''; updateOpt();
      const cv = await Opt.crossValidate(seqs, cur, { ...o, onProgress: f => { opt.pct = f * 85; updateOptProgress(); } });
      if (!cv) { opt.msg = 'Cancelled.'; opt.msgCls = ''; return; }
      const better = cv.improvement > 0 && cv.z >= MIN_Z;
      const stat = `${cv.improvement.toFixed(4)} ± ${cv.se.toFixed(4)} log loss per review (${cv.z.toFixed(1)} standard errors)`;
      if (!better) {
        opt.result = { ...cv, w: null };
        opt.msg = `Not clearly better than your current weights: ${stat}. Need at least ${MIN_Z} standard errors. Nothing was changed.`;
        opt.msgCls = '';
        return;
      }
      opt.msg = 'Better on reviews it was not trained on. Fitting on all your cards…'; opt.msgCls = ''; updateOpt();
      const all = await Opt.optimize(seqs, { ...o, onProgress: (i, n) => { opt.pct = 85 + (i / n) * 15; updateOptProgress(); } });
      if (!all) { opt.msg = 'Cancelled.'; opt.msgCls = ''; return; }
      opt.result = { ...cv, w: all.w };
      opt.msg = `Better on held-out reviews: ${stat}.`;
      opt.msgCls = '';
    } catch (e) {
      opt.msg = `Failed: ${e && e.message ? e.message : String(e)}`;
      opt.msgCls = 'bad';
    } finally {
      opt.running = false;
      updateOpt();
    }
  }

  // ---------- settings tab ----------
  function setSettingsMsg(msg) {
    const $msg = $view.find('.fc-settings-msg');
    if ($msg.length) $msg.html(msgHtml(msg));
  }
  function renderSettings(v = S, msg = 'Changes are saved automatically.') {
    const val = x => esc(x ?? '');
    const num = (k, label, help, attrs = '') => `<label class="fc-field"><span>${label}<small>${help}</small></span>
      <input type="number" data-k="${k}" value="${val(v[k])}" ${attrs}></label>`;
    const txt = (k, label, help) => `<label class="fc-field"><span>${label}<small>${help}</small></span>
      <input type="text" data-k="${k}" value="${val(v[k])}"></label>`;
    const chk = (k, label, help) => `<label class="fc-field fc-check"><input type="checkbox" data-k="${k}" ${v[k] ? 'checked' : ''}>
      <span>${label}<small>${help}</small></span></label>`;
    $view.html(`${warningsHtml()}
      <div class="fc-sec"><h4>Answer buttons</h4>
        <label class="fc-field"><span>Buttons<small>2: Forgot / Remembered. 4: Again / Hard / Good / Easy. Hard and Easy fine-tune the next interval.</small></span>
          <select data-k="buttons" data-num="1"><option value="2" ${v.buttons === 2 ? 'selected' : ''}>2 buttons</option>
            <option value="4" ${v.buttons === 4 ? 'selected' : ''}>4 buttons</option></select></label>
      </div>
      <div class="fc-sec"><h4>Daily limits</h4>
        ${num('newPerDay', 'New cards per day', 'How many unseen cards to introduce each day.', 'min="0" step="1"')}
        ${num('maxReviews', 'Maximum reviews per day', '0 means no limit.', 'min="0" step="1"')}
      </div>
      <div class="fc-sec"><h4>Scheduling (FSRS)</h4>
        ${num('retention', 'Desired retention', 'Chance of remembering a card when it comes due. Higher means more reviews (0.70 – 0.99).', 'min="0.7" max="0.99" step="0.01"')}
        ${num('maximumInterval', 'Maximum interval (days)', 'No card is scheduled further out than this.', 'min="1" step="1"')}
        ${txt('learningSteps', 'Learning steps', 'Delays for a new card, e.g. <code>1m 10m</code>. Empty: go straight to days.')}
        ${txt('relearningSteps', 'Relearning steps', 'Delays after forgetting a review card, e.g. <code>10m</code>.')}
      </div>
      <div class="fc-sec"><h4>Advanced</h4>
        <label class="fc-field fc-wide"><span>FSRS weights<small>${DEFAULT_W.length} numbers, for example from the FSRS optimizer. Empty uses the defaults below.</small></span>
          <textarea data-k="weights" rows="3" placeholder="${esc(DEFAULT_W.join(', '))}">${val(v.weights)}</textarea></label>
      </div>
      ${optBlock()}
      <div class="fc-btns fc-actions">
        <button class="fc-btn fc-defaults"><b>Restore defaults</b></button>
        <button class="fc-btn fc-export"><b>Export backup</b></button>
      </div>
      <div class="fc-msg fc-settings-msg">${msgHtml(msg)}</div>`);
  }

  function readSettings() {
    const v = {};
    $view.find('[data-k]').each((_, el) => {
      const k = el.dataset.k;
      v[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' || el.dataset.num ? Number(el.value) : el.value.trim();
    });
    return v;
  }
  const pickKnown = v => { const out = {}; for (const k of Object.keys(DEFAULTS)) out[k] = v[k]; return out; };

  function commitSettings(v) {
    const candidate = { ...DEFAULTS, ...S, ...pickKnown(v) };
    const err = checkSettings(candidate);
    if (err) return err;
    S = candidate;
    f = buildFsrs(S);
    buildQueue();
    settingsSavePromise = saveSettings();
    return null;
  }

  function exportBackup() {
    const payload = JSON.stringify({
      format: 'trilium-fsrs-backup', exportedAt: new Date().toISOString(), settings: S, state: db,
    }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trilium-fsrs-backup-${ymd(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  const uiEvent = handler => function (e) {
    const target = e.target && typeof e.target.closest === 'function' ? e.target : null;
    if (!target || target.closest('.fc-root') !== $root[0]) return;
    if (target.closest('.fc-card')) return;
    handler.call(this, e);
  };

  $root.on('click', '.fc-opt .fc-run', uiEvent(() => runOptimizer()));
  $root.on('click', '.fc-opt .fc-stop', uiEvent(() => { opt.cancel = true; }));
  $root.on('click', '.fc-opt .fc-use', uiEvent(() => {
    if (!opt.result || !opt.result.w) return;
    const v = readSettings(); v.weights = opt.result.w.join(', ');
    const err = commitSettings(v);
    if (err) { renderSettings(S, { text: `${err} Not saved.`, cls: 'bad' }); return; }
    renderSettings(S, { text: 'Saving…' });
    settingsSavePromise.then(ok => {
      if (tab === 'settings') setSettingsMsg(ok ? { text: 'Weights saved.', cls: 'ok' } : { text: 'Could not save weights.', cls: 'bad' });
    });
  }));
  $root.on('click', '.fc-save-error .fc-retry-save', uiEvent(() => {
    if (lastFailedSaveKind === 'settings') saveSettings(); else save();
  }));

  $root.on('change', '.fc-field [data-k]', uiEvent(function () {
    const err = commitSettings(readSettings());
    if (err) { renderSettings(S, { text: `${err} Not saved.`, cls: 'bad' }); return; }
    setSettingsMsg({ text: 'Saving…' });
    const pending = settingsSavePromise;
    pending.then(ok => {
      if (tab === 'settings') setSettingsMsg(ok ? { text: 'Saved.', cls: 'ok' } : { text: 'Could not save settings.', cls: 'bad' });
    });
    updateOpt();
  }));
  $root.on('click', '.fc-actions .fc-defaults', uiEvent(() => {
    const err = commitSettings({ ...DEFAULTS });
    if (err) { renderSettings(S, { text: err, cls: 'bad' }); return; }
    renderSettings(S, { text: 'Defaults restored. Saving…' });
    settingsSavePromise.then(ok => {
      if (tab === 'settings') setSettingsMsg(ok ? { text: 'Defaults restored and saved.', cls: 'ok' } : { text: 'Defaults restored but could not save.', cls: 'bad' });
    });
  }));
  $root.on('click', '.fc-actions .fc-export', uiEvent(() => exportBackup()));

  $root.on('click', '.fc-tabs [data-tab]', uiEvent(e => {
    tab = e.currentTarget.dataset.tab;
    $root.find('.fc-tabs [data-tab]').removeClass('active').filter(`[data-tab="${tab}"]`).addClass('active');
    render();
    focusRoot();
  }));
  $root.on('click', '.fc-btns .fc-flip', uiEvent(() => { flipped = true; render(); focusRoot(); }));
  $root.on('click', '.fc-example-list .fc-example', uiEvent(e => { e.preventDefault(); api.activateNote(e.currentTarget.dataset.noteId); }));
  $root.on('click', '.fc-btns [data-r]', uiEvent(e => grade(+e.currentTarget.dataset.r)));
  $root.on('keydown', e => {
    if (tab !== 'review' || !queue.length) return;
    if (!flipped && e.key === ' ') { e.preventDefault(); flipped = true; render(); focusRoot(); }
    else if (flipped && e.key === ' ') { e.preventDefault(); grade(Rating.Good); }
    else if (flipped) { const b = gradeButtons().find(x => String(x.key) === e.key); if (b) grade(b.rating); }
  });

  render();
  focusRoot();

  return {
    esc, sha256Hex, LIB_PINS, hash, legacyHash, parseNote, sanitizeCardHtml, checkSettings, normalizeSettings,
    buildFsrs, effectiveWeights, currentWeights, idealInterval, DEFAULTS, DEFAULT_W, FSRS, Opt, Rating,
    getDb: () => db, getS: () => S, getCards: () => cards, getQueue: () => queue, getOpt: () => opt,
    getSaving: () => saving, getSavePromise: () => settingsSavePromise, getWarnings: () => loadWarnings,
    getStateNoteId: () => loaded.stateNoteId, getSettingsNoteId: () => loaded.settingsNoteId,
    getCurrentRev: () => currentRev, getOptCache: () => optCache, getLogsVersion: () => logsVersion,
    getExamples: () => loaded.examples,
    save, saveSettings, commitSettings, readSettings, renderSettings, render, buildQueue, grade,
    optBlock, updateOpt, updateOptProgress, runOptimizer, focusRoot, setSettingsMsg, exportBackup,
  };
})();
