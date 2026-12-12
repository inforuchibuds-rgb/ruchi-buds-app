// A small stand-in for the Google Apps Script services that apps-script/Fallback.gs
// and Code.gs use, so they can be run locally against a throwaway Postgres.
// rpc_ is replaced by a psql call as the service role. Local testing only.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

function makeGas(opts) {
  const DB = opts.db, PSQL = ['-h', '/var/tmp/pg', '-p', '5433', '-U', 'postgres', '-d', DB, '-At', '-q', '-v', 'ON_ERROR_STOP=1'];
  const sent = [];
  const props = {};
  const cache = {};
  const tz = 'Asia/Kolkata';

  // ---- Utilities ----
  const pad = (n, w) => String(n).padStart(w || 2, '0');
  function partsIn(d) {
    const s = new Date(d.getTime() + 330 * 60000);   // IST
    return { y: s.getUTCFullYear(), M: s.getUTCMonth(), d: s.getUTCDate(), H: s.getUTCHours(), m: s.getUTCMinutes(), u: s.getUTCDay() || 7 };
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const Utilities = {
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, _tz, f) => {
      const p = partsIn(d);
      return f.replace('yyyy', p.y).replace('MMM', MON[p.M]).replace('MM', pad(p.M + 1)).replace('dd', pad(p.d))
        .replace('HH', pad(p.H)).replace('mm', pad(p.m)).replace(/^u$/, String(p.u));
    },
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, s) => Array.from(crypto.createHash(alg).update(s, 'utf8').digest()),
    base64EncodeWebSafe: (b) => Buffer.from(b.map((x) => (x + 256) % 256)).toString('base64url'),
    base64Encode: (b) => Buffer.from(b).toString('base64'),
  };

  // ---- Properties, cache, lock ----
  const PropertiesService = { getScriptProperties: () => ({
    getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); },
    deleteProperty: (k) => { delete props[k]; }, getProperties: () => Object.assign({}, props) }) };
  const CacheService = { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) };
  const LockService = { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => true, releaseLock: () => {} }) };

  // ---- Drive ----
  let nextId = 1;
  const files = {};
  function Blob(bytes, type, name) {
    this.bytes = bytes; this.type = type; this.name = name;
    this.getBytes = () => this.bytes; this.getDataAsString = () => Buffer.from(this.bytes).toString('utf8');
    this.setName = (n) => { this.name = n; return this; }; this.getName = () => this.name;
    this.getAs = (t) => new Blob(this.bytes, t, this.name);
  }
  function File(name, content, type) {
    const id = 'f' + (nextId++);
    const f = { id, name, content, type, trashed: false, sharing: null, editors: [],
      getId: () => id, getName: () => f.name, getUrl: () => 'https://drive.google.com/file/d/' + id + '/view',
      setContent: (t) => { f.content = t; }, setTrashed: (b) => { f.trashed = b; },
      getBlob: () => new Blob(Buffer.from(typeof f.content === 'string' ? f.content : f.content), f.type, f.name),
      setSharing: (a, p) => { f.sharing = [a, p]; }, moveTo: (folder) => { f.parent = folder; },
      getEditors: () => f.editors.map((e) => ({ getEmail: () => e })), getOwner: () => ({ getEmail: () => 'owner@example.com' }),
      addEditor: (e) => { f.editors.push(e); } };
    files[id] = f; return f;
  }
  function Folder(name) {
    const fo = { name, folders: [], files: [] };
    const it = (arr) => { let i = 0; const live = arr.filter((x) => !x.trashed); return { hasNext: () => i < live.length, next: () => live[i++] }; };
    fo.getName = () => name; fo.isTrashed = false;
    fo.getFoldersByName = (n) => it(fo.folders.filter((x) => x.name === n));
    fo.getFolders = () => it(fo.folders);
    fo.createFolder = (n) => { const x = Folder(n); fo.folders.push(x); return x; };
    fo.getFilesByName = (n) => it(fo.files.filter((x) => x.name === n));
    fo.getFiles = () => it(fo.files);
    fo.createFile = (a, b, c) => {
      const f = typeof a === 'string' ? File(a, b, c) : File(a.name, Buffer.from(a.bytes), a.type);
      fo.files.push(f); return f;
    };
    fo.setTrashed = (b) => { fo.trashed = b; };
    return fo;
  }
  const root = Folder('My Drive');
  const DriveApp = { getRootFolder: () => root, getFileById: (id) => files[id], Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' } };

  // ---- Sheets ----
  const sheets = {};
  function Sheet(name) {
    const sh = { name, cells: {}, frozen: 0, filter: null, widths: {}, validations: {}, protections: [] };
    sh.protect = () => { const pr = { warning: false, open: [], desc: '' }; pr.setDescription = (d) => { pr.desc = d; return pr; };
      pr.setWarningOnly = (w) => { pr.warning = w; return pr; }; pr.setUnprotectedRanges = (r) => { pr.open = r; return pr; }; sh.protections.push(pr); return pr; };
    sh.getProtections = () => sh.protections.slice();
    const key = (r, c) => r + ',' + c;
    sh.getName = () => sh.name;
    sh.getLastRow = () => Object.keys(sh.cells).reduce((m, k) => (sh.cells[k] !== '' && sh.cells[k] != null ? Math.max(m, Number(k.split(',')[0])) : m), 0);
    sh.getMaxColumns = () => 40; sh.deleteColumns = () => {};
    sh.clear = () => { sh.cells = {}; return sh; };
    sh.getFilter = () => sh.filter;
    sh.setFrozenRows = (n) => { sh.frozen = n; };
    sh.setRowHeight = () => {}; sh.autoResizeColumns = () => {}; sh.getColumnWidth = () => 100; sh.setColumnWidth = (c, w) => { sh.widths[c] = w; };
    sh.appendRow = (row) => { const r = sh.getLastRow() + 1; row.forEach((v, i) => { sh.cells[key(r, i + 1)] = v; }); };
    sh.getRange = (a, b, nr, nc) => {
      if (typeof a === 'string') { a = 1; b = 1; nr = 1; nc = 1; }
      nr = nr || 1; nc = nc || 1;
      const rng = {
        setValues: (v) => { v.forEach((row, i) => row.forEach((x, j) => { sh.cells[key(a + i, b + j)] = x; })); return rng; },
        setValue: (x) => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) sh.cells[key(a + i, b + j)] = x; return rng; },
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = sh.cells[key(a + i, b + j)]; return v == null ? '' : v; })),
        setFormula: (f) => { sh.cells[key(a, b)] = f; return rng; },
        createFilter: () => { sh.filter = { remove: () => { sh.filter = null; } }; return sh.filter; },
        applyRowBanding: () => rng,
        setDataValidation: (v) => { sh.validations[key(a, b)] = v; return rng; },
        getA1: () => key(a, b),
      };
      ['setBackground', 'setFontColor', 'setFontWeight', 'setFontSize', 'setWrap', 'setNumberFormat', 'setHorizontalAlignment', 'setVerticalAlignment', 'setBorder']
        .forEach((m) => { rng[m] = () => rng; });
      return rng;
    };
    return sh;
  }
  function Spreadsheet(name) {
    const ss = { name, list: [Sheet('Sheet1')] };
    const f = File(name, '', 'sheet'); ss.id = f.id; ss.file = f;
    ss.getId = () => ss.id; ss.getUrl = () => 'https://docs.google.com/spreadsheets/d/' + ss.id;
    ss.getSheetByName = (n) => ss.list.find((s) => s.name === n) || null;
    ss.insertSheet = (n, i) => { const s = Sheet(n); ss.list.splice(i == null ? ss.list.length : i, 0, s); return s; };
    ss.getSheets = () => ss.list.slice();
    ss.deleteSheet = (s) => { ss.list = ss.list.filter((x) => x !== s); };
    ss.setActiveSheet = (s) => { ss.active = s; }; ss.moveActiveSheet = (i) => { ss.list = ss.list.filter((x) => x !== ss.active); ss.list.splice(i - 1, 0, ss.active); };
    sheets[ss.id] = ss; return ss;
  }
  const SpreadsheetApp = { create: (n) => Spreadsheet(n), openById: (id) => { if (!sheets[id]) throw new Error('not found'); return sheets[id]; },
    flush: () => {}, BandingTheme: { LIGHT_GREY: 1 }, BorderStyle: { SOLID: 1 }, ProtectionType: { SHEET: 'SHEET' },
    newDataValidation: () => { const v = { rule: [] }; const b = {};
      ['requireValueInRange', 'requireValueInList', 'requireDate', 'requireNumberGreaterThanOrEqualTo', 'setAllowInvalid', 'setHelpText'].forEach((m) => { b[m] = (...x) => { v.rule.push([m].concat(x)); return b; }; });
      b.build = () => v; return b; } };

  // ---- Mail, URL fetch, Html, Script ----
  const MailApp = { sendEmail: (a, b, c) => { sent.push(typeof a === 'object' ? a : { to: a, subject: b, body: c }); }, getRemainingDailyQuota: () => 100 };
  const UrlFetchApp = { fetch: (url) => {
    if (/wordmark\.png$/.test(url)) { const b = fs.readFileSync(path.join(__dirname, '..', 'assets', 'wordmark.png')); return { getResponseCode: () => 200, getBlob: () => new Blob(Array.from(b), 'image/png', 'wordmark.png') }; }
    if (/export\?format=xlsx/.test(url)) return { getResponseCode: () => 200, getBlob: () => new Blob(Buffer.from('xlsx'), 'application/xlsx', 'x.xlsx') };
    return { getResponseCode: () => 404, getBlob: () => null };
  } };
  const HtmlService = { createHtmlOutput: (html) => ({ getBlob: () => new Blob(Buffer.from(html), 'text/html', 'x.html') }),
    createHtmlOutputFromFile: () => ({ setTitle() { return this; }, addMetaTag() { return this; } }) };
  const ScriptApp = { getOAuthToken: () => 't', getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }) };
  const Session = { getScriptTimeZone: () => tz, getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) };
  const Logger = { log: (m) => { if (opts.verbose) console.log('  [log] ' + m); } };

  // ---- rpc_ through psql, as the Apps Script with the secret key ----
  const sigs = {};
  function sig(name) {
    if (!sigs[name]) {
      const out = execFileSync('psql', PSQL.concat(['-c', "select proretset, coalesce(array_to_string(proargnames, ','), ''), pg_get_function_identity_arguments(oid) from pg_proc where proname = '" + name + "' and pronamespace = 'public'::regnamespace"])).toString().trim().split('|');
      const types = out[2] ? out[2].split(', ').map((x) => x.split(' ').slice(1).join(' ')) : [];
      sigs[name] = { set: out[0] === 't', names: out[1] ? out[1].split(',') : [], types };
    }
    return sigs[name];
  }
  const lit = (v) => (v == null ? 'null' : '$q$' + String(v) + '$q$');
  function rpc_(name, args) {
    const s = sig(name);
    const a = Object.keys(args || {}).map((k) => {
      const t = s.types[s.names.indexOf(k)] || 'text', v = args[k];
      return k + ' => ' + (v == null ? 'null' : lit(typeof v === 'object' ? JSON.stringify(v) : v) + '::' + t);
    }).join(', ');
    const q = s.set ? 'select coalesce(jsonb_agg(r), \'[]\') from ' + name + '(' + a + ') r' : 'select to_jsonb(' + name + '(' + a + '))';
    const sql = "set role service_role; select set_config('request.jwt.claim.role', 'service_role', false); select set_config('request.jwt.claim.sub', '', false);\n" + q;
    let out;
    try { out = execFileSync('psql', PSQL.concat(['-c', sql]), { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim().split('\n').pop(); }
    catch (e) { throw new Error(name + ' failed (400): ' + e.stderr.toString().replace(/^.*ERROR:\s*/s, '').split('\n')[0]); }
    return out ? JSON.parse(out) : null;
  }

  const ctx = { Utilities, PropertiesService, CacheService, LockService, DriveApp, SpreadsheetApp, MailApp, UrlFetchApp, HtmlService, ScriptApp, Session, Logger, console };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'apps-script');
  vm.runInContext(fs.readFileSync(path.join(dir, 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
  vm.runInContext(fs.readFileSync(path.join(dir, 'Fallback.gs'), 'utf8'), ctx, { filename: 'Fallback.gs' });
  vm.runInContext(fs.readFileSync(path.join(dir, 'Books.gs'), 'utf8'), ctx, { filename: 'Books.gs' });
  vm.runInContext(fs.readFileSync(path.join(dir, 'TypeIn.gs'), 'utf8'), ctx, { filename: 'TypeIn.gs' });
  ctx.rpc_ = rpc_;
  ctx.notify_ = (s, b) => sent.push({ to: 'alert', subject: s, body: b });
  return { g: ctx, sent, props, cache, sheets, files, root, sql: (q) => execFileSync('psql', PSQL.concat(['-c', q])).toString().trim() };
}

module.exports = { makeGas };
