const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { TextEncoder, TextDecoder } = require('util');
const { JSDOM } = require('jsdom');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ZIP_PATH = path.join(REPO_ROOT, 'trilium-fsrs.zip');

function readZipEntries(file) {
  const buf = fs.readFileSync(file);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP end-of-central-directory record not found');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  let pos = cdOffset;
  const entries = {};
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('Invalid ZIP central directory entry');
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);
    entries[name] = method === 0 ? Buffer.from(compressed) : zlib.inflateRawSync(compressed);
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

let cachedPackage = null;
function loadPackage({ refresh = false } = {}) {
  if (cachedPackage && !refresh) return cachedPackage;
  if (!fs.existsSync(ZIP_PATH)) {
    try {
      execFileSync('python3', ['build.py', '--offline'], { cwd: REPO_ROOT, stdio: 'pipe' });
    } catch (e) {
      const stderr = e.stderr ? e.stderr.toString() : '';
      throw new Error(`trilium-fsrs.zip is missing and offline build failed (are the pinned caches missing?): ${e.message} ${stderr}`);
    }
  }
  const entries = readZipEntries(ZIP_PATH);
  const get = name => {
    if (!entries[name]) throw new Error(`ZIP entry missing: ${name}`);
    return entries[name];
  };
  cachedPackage = {
    zipPath: ZIP_PATH,
    entries,
    reviewJs: get('Flashcards/Review UI/review.js').toString('utf8'),
    uiHtml: get('Flashcards/Review UI.html').toString('utf8'),
    libs: {
      'ts-fsrs': get('Flashcards/ts-fsrs.js').toString('utf8'),
      dompurify: get('Flashcards/dompurify.js').toString('utf8'),
      optimizer: get('Flashcards/optimizer.js').toString('utf8'),
    },
    meta: JSON.parse(get('!!!meta.json').toString('utf8')),
    about: get('Flashcards/About and licenses.html').toString('utf8'),
  };
  return cachedPackage;
}

function createHarness(options = {}) {
  const pkg = options.pkg || loadPackage();
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="app"></div></body></html>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'http://localhost/',
  });
  const window = dom.window;
  const prevGlobals = {};
  const setGlobal = (name, value) => {
    prevGlobals[name] = Object.getOwnPropertyDescriptor(global, name);
    Object.defineProperty(global, name, { value, configurable: true, writable: true });
  };

  setGlobal('window', window);
  setGlobal('document', window.document);
  const jqueryPath = require.resolve('jquery');
  delete require.cache[jqueryPath];
  const $ = require('jquery');
  setGlobal('DOMParser', window.DOMParser);
  setGlobal('$', $);
  setGlobal('jQuery', $);
  setGlobal('TextEncoder', TextEncoder);
  setGlobal('TextDecoder', TextDecoder);
  setGlobal('Node', window.Node);
  setGlobal('Element', window.Element);
  setGlobal('HTMLElement', window.HTMLElement);
  setGlobal('Event', window.Event);

  const notes = new Map();
  const noteList = [];
  const searchCalls = [];
  const backendCalls = [];
  const calls = { activateNote: [], showError: [], showMessage: [] };
  const saves = [];
  const harness = {
    pkg, window, document: window.document, $, notes, noteList, searchCalls, backendCalls, calls, saves,
    app: null, _failSet: null,
    cleanup() {
      for (const [name, desc] of Object.entries(prevGlobals)) {
        if (desc) Object.defineProperty(global, name, desc);
        else delete global[name];
      }
      dom.window.close();
    },
    failNextSave(error, noteId = null) {
      harness._failSet = { error: error instanceof Error ? error : new Error(String(error)), noteId, remaining: 1 };
    },
    getNote(noteId) { return notes.get(noteId) || null; },
  };

  const defs = options.notes || [];
  for (const def of defs) {
    const noteId = def.noteId || def.id;
    if (!noteId) throw new Error('Note definition has no id');
    const labels = { ...(def.labels || {}) };
    const note = {
      noteId,
      title: def.title || noteId,
      type: def.type || 'code',
      mime: def.mime || 'text/javascript',
      content: def.content === undefined ? '' : def.content,
      isProtected: !!def.protected,
      _contentAvailable: def.contentAvailable !== undefined ? !!def.contentAvailable : true,
      labels,
      isArchived: !!def.archived || ('archived' in labels),
      isHidden: !!def.hidden,
      _parentIds: def.parentIds ? [...def.parentIds] : def.parent ? [def.parent] : [],
      getLabelValue(name) {
        const key = String(name).replace(/^#/, '');
        return Object.prototype.hasOwnProperty.call(labels, key) ? String(labels[key]) : null;
      },
      getContent() {
        if (def.getContentThrows) throw new Error('getContent should not have been called');
        return note.content;
      },
      setContent(content) {
        if (harness._failSet && harness._failSet.remaining > 0
            && (!harness._failSet.noteId || harness._failSet.noteId === noteId)) {
          harness._failSet.remaining--;
          throw harness._failSet.error;
        }
        note.content = content;
        saves.push({ noteId, content });
      },
      getParentNotes() {
        return note._parentIds.map(id => notes.get(id)).filter(Boolean);
      },
      getAncestors() {
        const out = [], seen = new Set();
        const stack = [...note.getParentNotes()];
        while (stack.length) {
          const n = stack.pop();
          if (!n || seen.has(n.noteId)) continue;
          seen.add(n.noteId);
          out.push(n);
          stack.push(...n.getParentNotes());
        }
        return out;
      },
      getAncestorNoteIds() { return note.getAncestors().map(n => n.noteId); },
      hasAncestor(ancestorNoteId) {
        if (noteId === ancestorNoteId) return true;
        return note.getAncestors().some(n => n.noteId === ancestorNoteId);
      },
      isContentAvailable() { return note._contentAvailable; },
    };
    notes.set(noteId, note);
    noteList.push(note);
  }

  const backendEnabled = options.backendScriptingEnabled !== false;
  function matchesLabel(note, query) {
    const m = /^#([A-Za-z0-9_-]+)(?:=(.*))?$/.exec(query);
    if (!m) return false;
    const name = m[1];
    if (!Object.prototype.hasOwnProperty.call(note.labels, name)) return false;
    if (m[2] !== undefined) return String(note.labels[name]) === m[2];
    return true;
  }
  function searchForNotes(query, params = {}) {
    searchCalls.push({ query, params: { ...params } });
    let result = noteList.filter(n => matchesLabel(n, query));
    if (params.includeArchivedNotes === false) result = result.filter(n => !n.isArchived);
    if (!params.includeHiddenNotes) result = result.filter(n => !n.isHidden);
    if (params.ancestorNoteId && options.searchHonorsAncestor !== false) {
      result = result.filter(n => n.hasAncestor(params.ancestorNoteId));
    }
    if (options.hoistedNoteId && !params.ignoreHoistedNote) {
      result = result.filter(n => n.hasAncestor(options.hoistedNoteId));
    }
    return result;
  }

  const api = {
    $container: null,
    startNote: options.startNoteId ? notes.get(options.startNoteId) || null : null,
    originEntity: options.originEntityId ? notes.get(options.originEntityId) || null : null,
    isBackendScriptingEnabled: () => backendEnabled,
    searchForNotes,
    searchForNote(query, params) {
      const found = searchForNotes(query, params);
      return found.length ? found[0] : null;
    },
    getNote(noteId) { return notes.get(noteId) || null; },
    async runOnBackend(func, params = []) {
      backendCalls.push({ func, params: [...params] });
      if (!backendEnabled) throw new Error('Backend script execution is disabled.');
      const source = typeof func === 'string' ? func : func.toString();
      const fn = new Function('api', `return (${source});`)(api);
      return await fn.apply(api, params);
    },
    async activateNote(noteId) { calls.activateNote.push(noteId); },
    showError(msg) { calls.showError.push(msg); },
    showMessage(msg) { calls.showMessage.push(msg); },
  };
  const container = window.document.getElementById('app');
  container.innerHTML = pkg.uiHtml;
  api.$container = $(container);
  harness.api = api;

  const source = `${pkg.reviewJs}\n;return app;`;
  const factory = new Function('api', `return (async () => {\n${source}\n})();`);
  harness.load = async () => {
    harness.app = await factory(api);
    return harness.app;
  };
  return harness;
}

module.exports = { createHarness, loadPackage, readZipEntries, REPO_ROOT, ZIP_PATH };
