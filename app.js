'use strict';

/* project = { title, active, diagrams: [{ name, body: [node] }] }
   node    = { id, type, text, body?, yes?, no?, cases?: [{ label, body }], threads?,
                    catch?, fin? (try), comment?, color?, disabled?, collapsed?, breakpoint? } */

const STORAGE_KEY = 'structorizer-v2';
const $ = (sel) => document.querySelector(sel);
const IS_TOUCH = navigator.maxTouchPoints > 0;
// iPadOS reports itself as a Mac
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// Code examples are language-neutral; names and descriptions live in i18n.js
const EXAMPLES = {
  while: 'while (a >= 1) {\n  …\n}',
  dowhile: 'do {\n  …\n} while (a >= 1);',
  for: 'for (int i = 1; i <= 10; i++) {\n  …\n}',
  if: 'if (a > b) {\n  …\n} else {\n  …\n}',
  switch: 'switch (x) {\n  case 1: …; break;\n  default: …\n}',
  instruction: 'a = a + 1;',
  jump: 'while (true) {\n  …\n  if (a > 10) break;\n}\nreturn a;',
  parallel: 'Thread t1 = new Thread(() -> { … });\nThread t2 = new Thread(() -> { … });\nt1.start(); t2.start();',
};

let project = null;

window.addEventListener('beforeunload', event => {
  if (!project) return;
  event.preventDefault();
  event.returnValue = true;
});
let selectedId = null;
let extentId = null; // other end of a Shift+click range
let past = [];
let future = [];
let runner = null; // see run.js

// model helpers

const uid = () => Math.random().toString(36).slice(2, 10);

function createNode(type) {
  // auto = still the default text, so it follows the selected language
  const n = { id: uid(), type, text: tr(`el.${type}.text`), auto: true };
  if (['while', 'dowhile', 'for', 'forever'].includes(type)) n.body = [];
  if (type === 'try') { n.body = []; n.catch = []; n.fin = []; }
  if (type === 'if') { n.yes = []; n.no = []; }
  if (type === 'switch') n.cases = [{ label: '1', body: [] }, { label: '2', body: [] }, { label: tr('case.default'), auto: true, body: [] }];
  if (type === 'parallel') n.threads = [[], []];
  return n;
}

function childLists(node) {
  if (node.type === 'try') return [node.body, node.catch, node.fin];
  if (node.body) return [node.body];
  if (node.type === 'if') return [node.yes, node.no];
  if (node.cases) return node.cases.map((c) => c.body);
  if (node.threads) return node.threads;
  return [];
}

// -> { node, list, index }
function find(id, list = diagram().body) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) return { node: list[i], list, index: i };
    for (const l of childLists(list[i])) {
      const r = find(id, l);
      if (r) return r;
    }
  }
  return null;
}

function containsList(node, list) {
  return childLists(node).some((l) => l === list || l.some((n) => containsList(n, list)));
}

const diagram = () => project.diagrams[project.active];

// history & persistence

function snapshot() {
  past.push(JSON.stringify(project));
  if (past.length > 100) past.shift();
  future = [];
}

// text fields: one undo snapshot per focus
function snapshotOnce(input) {
  let taken = false;
  input.addEventListener('focus', () => { taken = false; });
  return () => { if (!taken) { snapshot(); taken = true; } };
}

function commit() {
  document.title = `${project.title} – Structorizer`;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); } catch (e) { /* ignore */ }
  render();
  if (runner?.done) renderRunState(); // stepping back after the end only works while unchanged
}

function undo() {
  if (!past.length) return;
  future.push(JSON.stringify(project));
  project = JSON.parse(past.pop());
  localizeProject(project);
  extentId = null;
  selectedId = null;
  commit();
}

function redo() {
  if (!future.length) return;
  past.push(JSON.stringify(project));
  project = JSON.parse(future.pop());
  localizeProject(project);
  extentId = null;
  selectedId = null;
  commit();
}

function loadProject(p) {
  localizeProject(p);
  project = p;
  project.active = Math.min(project.active || 0, project.diagrams.length - 1);
  extentId = null;
  selectedId = null;
  past = []; future = [];
  commit();
}

function newProject(title) {
  loadProject({
    title: title || '', auto: !title, active: 0,
    diagrams: [{ name: title || '', auto: !title, body: [] }],
  });
}

// projects from before the translations are German and have no auto flags
function localizeProject(p) {
  const de = I18N.de;
  p.auto ??= p.title === de['project.default'];
  if (p.auto) p.title = tr('project.default');
  const walk = (list) => list.forEach((n) => {
    n.auto ??= n.text === de[`el.${n.type}.text`];
    if (n.auto) n.text = tr(`el.${n.type}.text`);
    (n.cases || []).forEach((c) => {
      c.auto ??= c.label === de['case.default'];
      if (c.auto) c.label = tr('case.default');
    });
    childLists(n).forEach(walk);
  });
  p.diagrams.forEach((d) => {
    if (d.auto === undefined) {
      const fn = /^Funktion (\d+)$/.exec(d.name);
      d.auto = d.name === de['diagram.main'] || !!fn;
      if (fn) d.n = Number(fn[1]);
    }
    if (d.auto) d.name = d.n ? tr('diagram.function', { n: d.n }) : tr('diagram.main');
    walk(d.body);
  });
}

function setLanguage(code) {
  lang = code;
  saveLanguage();
  applyLanguage();
  if (project) {
    localizeProject(project);
    commit();
  }
}

function applyLanguage() {
  translatePage();
  updateSidebarToggle();
  $('#langCurrent').textContent = LANGS[lang];
  document.querySelectorAll('#langItems button').forEach((b) => {
    const active = b.dataset.lang === lang;
    b.classList.toggle('active', active);
    b.setAttribute('aria-checked', String(active));
  });
  document.querySelectorAll('#langPicker button').forEach((b) => {
    const active = b.dataset.lang === lang;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', active);
  });
}

// rendering

const targetOf = new WeakMap(); // DOM element -> { list, index } (element or empty sequence)

let selectedSet = new Set(); // one id, or a range of neighbours

function render() {
  closeMovePicker();
  selectedSet = new Set((selection()?.nodes || []).map((n) => n.id));
  renderTabs();
  const d = diagram();
  const root = document.createElement('div');
  root.className = project.active > 0 ? 'struct sub' : 'struct';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = d.name;
  title.title = tr('tab.rename');
  title.ondblclick = () => renameDiagram(project.active);
  const seq = renderSeq(d.body);
  root.append(title, seq);
  $('#diagram').replaceChildren(root);
  layoutDecisions();
  renderProps();
  if (typeof highlightRun === 'function') highlightRun();
  if (typeof renderAnalysis === 'function') renderAnalysis();
}

function renderSeq(list, extraClass = '') {
  const seq = document.createElement('div');
  seq.className = 'seq ' + extraClass;
  targetOf.set(seq, { list, index: list.length });
  if (!list.length) seq.classList.add('empty');
  list.forEach((node, i) => {
    const el = renderNode(node);
    if (i > 0) el.style.borderTop = '1px solid var(--line)';
    targetOf.set(el, { list, index: i });
    seq.append(el);
  });
  return seq;
}

function label(text, cls = 'label') {
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text || ' ';
  return d;
}

function renderNode(node) {
  const el = document.createElement('div');
  el.className = `el ${node.type}`;
  el.dataset.id = node.id;
  el.draggable = true;
  if (selectedSet.has(node.id)) el.classList.add('selected');
  decorate(el, node);

  // collapsed: first line only
  if (node.collapsed && childLists(node).length) {
    el.classList.add('collapsed');
    const first = (node.text || '').split('\n')[0] || tr(`el.${node.type}.name`);
    const l = label(`${first} …`, 'label head');
    l.title = tr('el.collapsedHint');
    el.append(l);
    return el;
  }

  switch (node.type) {
    case 'instruction':
    case 'call':
      el.append(label(node.text));
      break;
    case 'jump': {
      // arrow-shaped left edge: the jump leaves the current block
      const l = label(node.text);
      l.insertAdjacentHTML('afterbegin', '<svg class="jump-mark" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M10 0L0 5L10 10"/></svg>');
      el.append(l);
      break;
    }
    case 'parallel':
      el.append(parallelBar(node.text, 'top'), cols(node.threads), parallelBar('', 'bottom'));
      break;
    case 'while':
    case 'for': {
      const head = label(node.text, 'label head');
      const body = renderSeq(node.body, 'body');
      el.append(head, body);
      break;
    }
    case 'dowhile': {
      const body = renderSeq(node.body, 'body');
      el.append(body, label(node.text, 'label foot'));
      break;
    }
    case 'forever':
      el.append(label(node.text, 'label head'), renderSeq(node.body, 'body'), label('', 'label foot'));
      break;
    case 'try':
      el.append(
        label('try', 'label head kw'),
        renderSeq(node.body, 'body'),
        label(`catch ${node.text}`.trim(), 'label mid kw catch'),
        renderSeq(node.catch, 'body'),
        label('finally', 'label mid kw'),
        renderSeq(node.fin, 'body'),
        label('', 'label foot'),
      );
      break;
    case 'if': {
      const row = cols([node.yes, node.no]);
      addBranchDivider(row, node);
      el.append(
        decisionHead(node.text, [tr('branch.true'), tr('branch.false')]),
        row,
      );
      break;
    }
    case 'switch':
      el.append(
        decisionHead(node.text, node.cases.map((c) => c.label)),
        cols(node.cases.map((c) => c.body)),
      );
      break;
  }
  return el;
}

function decorate(el, node) {
  if (node.color) { el.dataset.color = node.color; el.style.setProperty('--el-color', `#${node.color}`); }
  if (node.disabled) el.classList.add('disabled');
  if (node.breakpoint) el.classList.add('breakpoint');
  if (node.comment) { el.classList.add('has-comment'); el.title = node.comment; }
}

function parallelBar(text, pos) {
  const bar = label(text, `par ${pos}`);
  const d = pos === 'top' ? ['M0 0L10 10', 'M10 0L0 10'] : ['M0 10L10 0', 'M0 0L10 10'];
  bar.insertAdjacentHTML('beforeend',
    `<svg class="l" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="${d[0]}"/></svg>`
    + `<svg class="r" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="${d[1]}"/></svg>`);
  return bar;
}

function decisionHead(text, labels) {
  const head = document.createElement('div');
  head.className = 'head';
  head.innerHTML = '<svg><line/><line/><path/></svg>';
  head.append(label(text, 'cond'));
  labels.forEach((l) => head.append(label(l, 'branch')));
  return head;
}

/* Columns size to their content, so diagonals and branch labels are placed after layout.
   Switch: the diagonals meet at the start of the default (last) column, above a row of
   case labels; every column divider goes up to the diagonal. */
function layoutDecisions(root = document.querySelector('#diagram')) {
  // inner heads first, they can widen the outer ones. repeat until stable, otherwise an
  // outer diagonal keeps the old width and runs past the frame
  const heads = [...root.querySelectorAll('.if > .head, .switch > .head')].reverse();
  for (let pass = 0; pass < 4; pass++) {
    const before = heads.map((h) => h.offsetWidth + 'x' + h.offsetHeight);
    heads.forEach(layoutHead);
    if (heads.every((h, i) => h.offsetWidth + 'x' + h.offsetHeight === before[i])) break;
  }
}

function layoutHead(head) {
  {
    const isSwitch = head.parentElement.classList.contains('switch');
    const row = head.nextElementSibling;
    const cols = [...row.querySelectorAll(':scope > .seq')];
    const branches = [...head.querySelectorAll('.branch')];

    // case columns at least as wide as their label
    if (isSwitch) {
      branches.forEach((b) => { b.style.width = ''; }); // measure natural label width
      cols.forEach((c, i) => { c.style.minWidth = `${Math.min(branches[i].scrollWidth + 14, 240)}px`; });
    }

    const base = head.getBoundingClientRect();
    const w = base.width;
    const h = base.height;
    const edges = cols.map((c) => {
      const r = c.getBoundingClientRect();
      return { left: r.left - base.left, right: r.right - base.left };
    });
    const split = edges[edges.length - 1].left;
    const divider = row.querySelector(':scope > .branch-divider');
    if (divider && w > 0) {
      divider.style.left = split + 'px';
      divider.setAttribute('aria-valuenow', Math.round(100 * split / w));
    }
    const band = isSwitch ? Math.max(...branches.map((b) => b.offsetHeight)) + 6 : 0;
    // keep the condition above both diagonals
    const cond = head.querySelector('.cond');
    const range = document.createRange();
    range.selectNodeContents(cond);
    const t = range.getBoundingClientRect();
    const em = parseFloat(getComputedStyle(head).fontSize) || 16;
    // head at least ~1.6x as wide as the condition, the triangle needs room
    const minW = Math.ceil(t.width * 1.6 + 2 * em);
    if (parseFloat(head.style.minWidth || 0) !== minW) head.style.minWidth = `${minW}px`;
    const below = (isSwitch ? 0 : branches[0]?.offsetHeight || 0); // If: room for "true" / "false"
    let need = Math.max(2.1 * em, t.bottom - base.top + 0.35 * em);
    if (t.width > 0 && w > 0) {
      const xl = t.left - base.left - 0.3 * em;
      const xr = t.right - base.left + 0.3 * em;
      const top = t.bottom - base.top + 0.25 * em;
      if (xl > 0 && xl < split) need = Math.max(need, (top * split) / xl);
      if (xr < w && xr > split) need = Math.max(need, (top * (w - split)) / (w - xr));
      need = Math.min(need, 8 * top); // cap for very wide texts
    }
    const height = Math.ceil(need + Math.max(band, below));
    if (Math.abs(head.offsetHeight - height) > 1) head.style.height = `${height}px`;
    const h2 = head.getBoundingClientRect().height;
    const yMeet = h2 - band;
    const lineY = (x) => (x <= split ? (yMeet * x) / split : yMeet * (1 - (x - split) / (w - split)));

    const [l1, l2, dividers] = head.querySelectorAll('line, path');
    l1.setAttribute('x1', 0); l1.setAttribute('y1', 0); l1.setAttribute('x2', split); l1.setAttribute('y2', yMeet);
    l2.setAttribute('x1', split); l2.setAttribute('y1', yMeet); l2.setAttribute('x2', w); l2.setAttribute('y2', 0);
    dividers.setAttribute('d', isSwitch
      ? edges.slice(1).map((e) => `M${e.left} ${lineY(e.left)}V${h2}`).join('')
      : '');

    branches.forEach((b, i) => {
      if (isSwitch) {
        // centred in its cell of the label row
        b.style.left = `${edges[i].left}px`;
        b.style.width = `${edges[i].right - edges[i].left}px`;
        b.style.right = '';
      } else {
        b.style.left = i === 0 ? '0' : '';
        b.style.right = i === 1 ? '0' : '';
      }
    });
  }
}
// re-measure on resize (web font loaded, sidebar toggled, window resized)
new ResizeObserver(() => layoutDecisions()).observe(document.querySelector('#diagram'));
document.fonts?.ready.then(() => layoutDecisions());

// the proportion is stored on the If node so undo and exports keep it;
// older files have none and size automatically
function addBranchDivider(row, node) {
  const first = row.firstElementChild;
  const grip = document.createElement('div');
  grip.className = 'branch-divider';
  grip.tabIndex = 0;
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  grip.setAttribute('aria-label', tr('branch.resize'));
  grip.title = tr('branch.resize');
  grip.setAttribute('aria-valuemin', '0');
  grip.setAttribute('aria-valuemax', '100');
  row.append(grip);

  // no saved proportion: equal widths where possible, so the tip sits in the middle
  function display(ratio) {
    first.style.flex = Number.isFinite(ratio) && ratio > 0 && ratio < 1
      ? '0 1 ' + (ratio * 100) + '%' : '1 1 0';
    row.children[1].style.flex = '1 1 0';
  }
  display(node.splitRatio);

  let pointer = null;
  let offset = 0;
  let pending = null;
  function preview(x) {
    const bounds = row.getBoundingClientRect();
    const minimum = parseFloat(getComputedStyle(first).minWidth) || 96;
    if (bounds.width <= 2 * minimum) return;
    pending = Math.max(minimum, Math.min(bounds.width - minimum, x - bounds.left)) / bounds.width;
    if (Math.abs(pending - 0.5) < 0.04) pending = 0.5; // snaps to the middle
    display(pending);
    layoutDecisions();
  }
  function finish(keyboard = false) {
    if (pending === null || pending === node.splitRatio) { pending = null; return; }
    snapshot();
    node.splitRatio = pending;
    pending = null;
    commit();
    if (keyboard) document.getElementById(grip.id)?.focus({ preventScroll: true });
  }
  grip.id = 'branch-divider-' + node.id;
  grip.onpointerdown = event => {
    if (event.button !== 0 || pointer !== null) return;
    event.preventDefault();
    event.stopPropagation();
    pointer = event.pointerId;
    offset = event.clientX - first.getBoundingClientRect().right;
    grip.setPointerCapture(pointer);
    grip.classList.add('active');
  };
  grip.onpointermove = event => {
    if (event.pointerId === pointer) preview(event.clientX - offset);
  };
  grip.onpointerup = event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    grip.classList.remove('active');
    finish();
  };
  grip.onlostpointercapture = () => {
    if (pointer === null) return;
    pointer = pending = null;
    grip.classList.remove('active');
    display(node.splitRatio);
    layoutDecisions();
  };
  grip.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 32 : 8;
    preview(first.getBoundingClientRect().right + (event.key === 'ArrowLeft' ? -step : step));
    finish(true);
  };
  // double click resets to the middle
  grip.addEventListener('dblclick', () => {
    if (node.splitRatio === 0.5) return;
    snapshot();
    node.splitRatio = 0.5;
    commit();
  });
  for (const type of ['click', 'dblclick', 'touchstart', 'dragstart']) {
    grip.addEventListener(type, event => {
      event.stopPropagation();
      if (type === 'dragstart') event.preventDefault();
    });
  }
}

function cols(lists) {
  const c = document.createElement('div');
  c.className = 'cols';
  lists.forEach((l) => c.append(renderSeq(l)));
  return c;
}

function renderTabs() {
  const tabs = $('#tabs');
  tabs.replaceChildren();
  project.diagrams.forEach((d, i) => {
    // not a button itself, buttons can't be nested
    const t = document.createElement('div');
    t.className = 'tab' + (i === project.active ? ' active' : '');
    const name = document.createElement('button');
    name.className = 'tab-name';
    name.textContent = d.name;
    name.title = tr('tab.rename');
    name.onclick = () => {
      if (i === project.active) return; // keep the element so a double click can rename
      project.active = i;
      extentId = null;
      selectedId = null;
      commit();
    };
    name.ondblclick = () => renameDiagram(i);
    t.append(name);
    if (i > 0) {
      const x = document.createElement('button');
      x.className = 'x';
      x.textContent = '×';
      x.title = tr('tab.delete', { name: d.name });
      x.setAttribute('aria-label', x.title);
      x.onclick = async () => {
        if (!await ask(tr('ask.deleteDiagram', { name: d.name }), null, tr('common.delete'))) return;
        snapshot();
        project.diagrams.splice(i, 1);
        if (project.active >= i) project.active = Math.max(0, project.active - 1);
        extentId = null;
        selectedId = null;
        commit();
      };
      t.append(x);
    }
    tabs.append(t);
  });
}

// replaces prompt()/confirm(); resolves to the text (or true), null on cancel
function ask(title, value = null, okLabel = 'OK') {
  const dlg = $('#askDialog');
  const input = $('#askInput');
  $('#askTitle').textContent = title;
  $('#askOk').textContent = okLabel;
  input.hidden = value === null;
  input.value = value ?? '';
  dlg.returnValue = '';
  dlg.showModal();
  if (!input.hidden) input.select();
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => {
      if (dlg.returnValue !== 'ok') resolve(null);
      else resolve(input.hidden ? true : input.value.trim() || null);
    }, { once: true });
  });
}

function message(text) {
  const p = document.createElement('p');
  p.textContent = text;
  openInfo(tr('msg.title'), p);
}

async function renameDiagram(i) {
  const d = project.diagrams[i];
  const name = await ask(tr('ask.diagramName'), d.name);
  if (!name || name === d.name) return;
  snapshot();
  d.name = name;
  d.auto = false;
  commit();
}

// properties panel

function renderProps() {
  updateEditActions();
  const hit = selectedId && find(selectedId);
  $('#props').hidden = !hit;
  $('#deleteBtn').disabled = !hit;
  if (!hit) return;
  const block = selection();
  $('#moveUp').disabled = block.index === 0;
  $('#moveDown').disabled = block.index + block.count === block.list.length;
  const node = hit.node;
  $('#propTitle').textContent = tr(`el.${node.type}.name`);
  $('#propLabel').textContent = tr(`field.${node.type}`);
  const text = $('#propText');
  if (document.activeElement !== text) text.value = node.text;

  renderOptions(node);

  const caseBox = $('#caseProps');
  if (node.type === 'parallel') { renderThreadProps(node, caseBox); return; }
  if (node.type !== 'switch') { caseBox.replaceChildren(); return; }
  if (caseBox.contains(document.activeElement)) return;
  caseBox.replaceChildren();
  const heading = document.createElement('div');
  heading.className = 'case-heading';
  heading.textContent = tr('case.heading');
  caseBox.append(heading);
  node.cases.forEach((c, i) => {
    const row = document.createElement('div');
    row.className = 'case-row';
    const inp = document.createElement('input');
    inp.setAttribute('autocapitalize', 'off');
    inp.setAttribute('autocorrect', 'off');
    inp.spellcheck = false;
    inp.value = c.label;
    inp.placeholder = i === node.cases.length - 1 ? tr('case.default') : tr('case.placeholder', { n: i + 1 });
    inp.setAttribute('aria-label', inp.placeholder);
    const snap = snapshotOnce(inp);
    inp.oninput = () => { snap(); c.label = inp.value; c.auto = false; commit(); };
    const rm = document.createElement('button');
    rm.textContent = '−';
    rm.title = tr('case.remove');
    rm.disabled = node.cases.length <= 2;
    rm.onclick = async () => {
      if (c.body.length && !await ask(tr('case.removeAsk', { label: c.label, n: c.body.length }), null, tr('common.remove'))) return;
      snapshot();
      node.cases.splice(i, 1);
      commit();
    };
    row.append(inp, rm);
    caseBox.append(row);
  });
  const add = document.createElement('button');
  add.className = 'small';
  add.textContent = tr('case.add');
  add.onclick = () => {
    snapshot();
    // next free number, inserted before the default case
    const used = node.cases.map((c) => Number(c.label)).filter(Number.isFinite);
    const next = used.length ? Math.max(...used) + 1 : node.cases.length;
    node.cases.splice(node.cases.length - 1, 0, { label: String(next), body: [] });
    commit();
  };
  caseBox.append(add);
}

// same colours as the original's toolbar
const COLORS = ['', 'ff8080', 'ffff80', '80ff80', '80ffff', '0080ff', 'ff80c0', 'c0c0c0', 'ff8000', '8080ff'];

function colorSwatches(current, onPick) {
  return COLORS.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.color = c;
    b.setAttribute('role', 'radio');
    b.title = c ? `#${c}` : tr('opt.noColor');
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-checked', String((current || '') === c));
    if (c) b.style.setProperty('--swatch', `#${c}`);
    b.onclick = () => onPick(c);
    return b;
  });
}

function renderOptions(node) {
  const comment = $('#propComment');
  if (document.activeElement !== comment) comment.value = node.comment || '';
  const nodes = selection()?.nodes || [node];
  const withBody = nodes.filter((n) => childLists(n).length);
  $('#optDisabled').checked = nodes.every((n) => n.disabled);
  $('#optCollapsed').checked = withBody.length > 0 && withBody.every((n) => n.collapsed);
  $('#optCollapsedBox').hidden = !withBody.length;
  $('#optBreakpoint').checked = nodes.every((n) => n.breakpoint);
  const row = $('#colorRow');
  row.setAttribute('aria-label', tr('opt.color'));
  const same = nodes.every((n) => (n.color || '') === (node.color || ''));
  row.replaceChildren(...colorSwatches(same ? node.color : null, (c) => setOption('color', c || undefined)));
}

function setOption(key, value) {
  const sel = selection();
  if (!sel) return;
  const nodes = key === 'collapsed' ? sel.nodes.filter((n) => childLists(n).length) : sel.nodes;
  if (nodes.every((n) => (n[key] ?? undefined) === (value || undefined))) return;
  snapshot();
  nodes.forEach((n) => { if (value) n[key] = value; else delete n[key]; });
  commit();
}

$('#optDisabled').onchange = (e) => setOption('disabled', e.target.checked);
$('#optCollapsed').onchange = (e) => setOption('collapsed', e.target.checked);
$('#optBreakpoint').onchange = (e) => setOption('breakpoint', e.target.checked);
const snapComment = snapshotOnce($('#propComment'));
$('#propComment').addEventListener('input', (e) => {
  const hit = find(selectedId);
  if (!hit) return;
  snapComment();
  if (e.target.value) hit.node.comment = e.target.value; else delete hit.node.comment;
  commit();
});

/** Parallel block: list of threads with remove buttons and "add thread". */
function renderThreadProps(node, box) {
  box.replaceChildren();
  const heading = document.createElement('div');
  heading.className = 'case-heading';
  heading.textContent = tr('thread.heading');
  box.append(heading);
  node.threads.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'case-row thread-row';
    const name = document.createElement('span');
    name.textContent = tr('thread.label', { n: i + 1 });
    const count = document.createElement('small');
    count.textContent = t.length ? `(${t.length})` : '';
    const rm = document.createElement('button');
    rm.textContent = '−';
    rm.title = tr('thread.remove');
    rm.disabled = node.threads.length <= 2;
    rm.onclick = async () => {
      if (t.length && !await ask(tr('thread.removeAsk', { n: i + 1, count: t.length }), null, tr('common.remove'))) return;
      snapshot();
      node.threads.splice(i, 1);
      commit();
    };
    row.append(name, count, rm);
    box.append(row);
  });
  const add = document.createElement('button');
  add.className = 'small';
  add.textContent = tr('thread.add');
  add.onclick = () => { snapshot(); node.threads.push([]); commit(); };
  box.append(add);
}

const snapText = snapshotOnce($('#propText'));
$('#propText').addEventListener('input', (e) => {
  const hit = find(selectedId);
  if (hit) { snapText(); hit.node.text = e.target.value; hit.node.auto = false; commit(); }
});

// selection & deletion

// -> { list, index, count, nodes, node }
function selection() {
  const hit = selectedId && find(selectedId);
  if (!hit) return null;
  const end = extentId && extentId !== selectedId ? hit.list.findIndex((n) => n.id === extentId) : -1;
  const index = end < 0 ? hit.index : Math.min(hit.index, end);
  const count = end < 0 ? 1 : Math.abs(end - hit.index) + 1;
  return { list: hit.list, index, count, nodes: hit.list.slice(index, index + count), node: hit.node };
}

// dragging a selected element drags the whole selection
function blockOf(id) {
  const sel = selection();
  if (sel && sel.nodes.some((n) => n.id === id)) return sel;
  const hit = find(id);
  return hit && { list: hit.list, index: hit.index, count: 1, nodes: [hit.node], node: hit.node };
}

// classes only, a re-render would break double clicks
function markSelection() {
  selectedSet = new Set((selection()?.nodes || []).map((n) => n.id));
  document.querySelectorAll('#diagram .el.selected').forEach((el) => el.classList.remove('selected'));
  selectedSet.forEach((id) => document.querySelector(`#diagram .el[data-id="${id}"]`)?.classList.add('selected'));
}

function select(id) {
  closeMovePicker();
  if (id === selectedId && !extentId) return;
  extentId = null;
  selectedId = id;
  markSelection();
  $('#propText').blur();
  renderProps();
  if (id) $('#props').scrollIntoView({ block: 'nearest' });
}

function extendSelection(id) {
  const hit = selectedId && find(selectedId);
  if (!hit || !hit.list.some((n) => n.id === id)) { select(id); return; }
  closeMovePicker();
  extentId = id === selectedId ? null : id;
  markSelection();
  renderProps();
}

function placeNode(...nodes) {
  const sel = selection();
  if (sel) sel.list.splice(sel.index + sel.count, 0, ...nodes);
  else diagram().body.push(...nodes);
  selectedId = nodes[0].id;
  extentId = nodes.length > 1 ? nodes[nodes.length - 1].id : null;
}

// focus: put the cursor into the sidebar text right away (insert keys); a click or drop only selects
function insertNode(type, before = false, focus = false) {
  snapshot();
  const node = createNode(type);
  const sel = selection();
  if (before && sel) {
    sel.list.splice(sel.index, 0, node);
    selectedId = node.id;
    extentId = null;
  } else placeNode(node);
  commit();
  if (focus) editText(node.id);
}

// copy & paste. kept in localStorage so it works across tabs and reloads

const CLIP_KEY = 'structorizer-clipboard';
let clipboard = null; // JSON of the copied node
try { clipboard = localStorage.getItem(CLIP_KEY); } catch (e) { /* ignore */ }
window.addEventListener('storage', (e) => { if (e.key === CLIP_KEY) { clipboard = e.newValue; updateEditActions(); } });

function cloneNode(node) {
  const copy = JSON.parse(JSON.stringify(node));
  const renew = (n) => { n.id = uid(); childLists(n).forEach((l) => l.forEach(renew)); };
  renew(copy);
  return copy;
}

function copySelected() {
  const sel = selection();
  if (!sel) return false;
  clipboard = JSON.stringify(sel.count > 1 ? sel.nodes : sel.node);
  try { localStorage.setItem(CLIP_KEY, clipboard); } catch (e) { /* ignore */ }
  updateEditActions();
  return true;
}

function cutSelected() {
  if (copySelected()) deleteSelected();
}

function pasteClipboard() {
  if (!clipboard) return;
  let nodes;
  try { nodes = [JSON.parse(clipboard)].flat().map(cloneNode); } catch (e) { return; }
  snapshot();
  placeNode(...nodes);
  commit();
}

function duplicateSelected() {
  const sel = selection();
  if (!sel) return;
  snapshot();
  placeNode(...sel.nodes.map(cloneNode));
  commit();
}

function updateEditActions() {
  const sel = !!(project && selectedId && find(selectedId));
  document.querySelectorAll('[data-action="copy"], [data-action="cut"], [data-action="duplicate"], [data-action="delete"]')
    .forEach((b) => { b.disabled = !sel; });
  document.querySelectorAll('[data-action="paste"]').forEach((b) => { b.disabled = !clipboard; });
}

function deleteSelected() {
  const sel = selection();
  if (!sel) return;
  snapshot();
  sel.list.splice(sel.index, sel.count);
  extentId = null;
  selectedId = null;
  commit();
}

$('#diagram').addEventListener('click', (e) => {
  const el = e.target.closest('.el');
  if (el && e.shiftKey && selectedId) extendSelection(el.dataset.id);
  else select(el ? el.dataset.id : null);
});
// ↑/↓ previous/next, ← parent, → first child, Shift+↑/↓ extends within the branch
function navigate(key, extend) {
  const all = [...document.querySelectorAll('#diagram .el')];
  if (!all.length) return;
  const cur = selectedId && document.querySelector(`#diagram .el[data-id="${selectedId}"]`);
  if (!cur) { select(all[0].dataset.id); return; }
  if (extend && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const sel = selection();
    const endIdx = sel.list.findIndex((n) => n.id === (extentId || selectedId));
    const next = sel.list[endIdx + (key === 'ArrowUp' ? -1 : 1)];
    if (next) extendSelection(next.id);
    return;
  }
  let target = null;
  if (key === 'ArrowUp') target = all[all.indexOf(cur) - 1];
  else if (key === 'ArrowDown') target = all[all.indexOf(cur) + 1];
  else if (key === 'ArrowLeft') target = cur.parentElement.closest('.el');
  else target = cur.querySelector('.el');
  if (!target) return;
  select(target.dataset.id);
  target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function editSelected() {
  if (selectedId) editText(selectedId);
}

function expandAll() {
  const nodes = [];
  walkNodes(diagram().body, (n) => { if (n.collapsed) nodes.push(n); });
  if (!nodes.length) return;
  snapshot();
  nodes.forEach((n) => delete n.collapsed);
  commit();
}

$('#diagram').addEventListener('dblclick', (e) => {
  const el = e.target.closest('.el');
  const empty = e.target.closest('.seq.empty');
  if (empty && (!el || el.contains(empty))) { // empty branch: add a new instruction
    const target = targetOf.get(empty);
    if (!target) return;
    snapshot();
    const node = createNode('instruction');
    target.list.splice(0, 0, node);
    selectedId = node.id;
    extentId = null;
    commit();
    editText(node.id);
    return;
  }
  if (!el) return;
  select(el.dataset.id);
  editSelected();
});

// editing happens in the sidebar: double click, Enter or a new element put the cursor into its text field
const MULTILINE = new Set(['instruction', 'call']); // Enter adds a line there, elsewhere it finishes

function editText(id) {
  if (!id || !find(id)) return;
  if (selectedId !== id || extentId) {
    extentId = null;
    selectedId = id;
    markSelection();
  }
  renderProps();
  if (document.body.classList.contains('collapsed')) {
    document.body.classList.remove('collapsed');
    updateSidebarToggle();
  }
  const ta = $('#propText');
  $('#props').scrollIntoView({ block: 'nearest' });
  ta.focus({ preventScroll: true });
  ta.select();
}

$('#propText').addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const node = find(selectedId)?.node;
  const done = e.key === 'Escape'
    || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (!e.shiftKey && !MULTILINE.has(node?.type))));
  if (!done) return;
  e.preventDefault();
  e.stopPropagation();
  e.target.blur();
});

$('#canvas').addEventListener('click', (e) => { if (e.target.id === 'canvas') select(null); });
$('#deleteBtn').onclick = deleteSelected;
$('#moveUp').onclick = () => nudge(-1);
$('#moveDown').onclick = () => nudge(1);
$('#movePick').onclick = () => (movePicking ? closeMovePicker() : startMovePicker());

// index is the destination before removal, also within the same list
function canMove(src, list, index) {
  if (!src || src.nodes.some((n) => containsList(n, list))) return false;
  return src.list !== list || index < src.index || index > src.index + src.count;
}

function moveBlock(src, list, index) {
  if (!canMove(src, list, index)) return;
  snapshot();
  src.list.splice(src.index, src.count);
  if (src.list === list && src.index < index) index -= src.count;
  list.splice(index, 0, ...src.nodes);
  selectedId = src.nodes[0].id;
  extentId = src.count > 1 ? src.nodes[src.count - 1].id : null;
  commit();
  $('#diagram .el.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function nudge(direction) {
  const src = selection();
  if (!src) return;
  const to = direction > 0 ? src.index + src.count + 1 : src.index - 1;
  if (to < 0 || to > src.list.length) return;
  moveBlock(src, src.list, to);
}

// "Move …" in the context menu, mostly for touch. Esc cancels
let movePicking = false;
function setMovePickButton(on) {
  const button = $('#movePick');
  button.setAttribute('aria-pressed', String(on));
  button.textContent = tr(on ? 'common.cancel' : 'move.pick');
}

function closeMovePicker() {
  if (!movePicking) return;
  movePicking = false;
  setMovePickButton(false);
  document.querySelectorAll('#diagram .move-slot').forEach(slot => slot.remove());
  layoutDecisions();
}

function startMovePicker() {
  closeMovePicker();
  const src = selection();
  if (!src) return;
  movePicking = true;
  setMovePickButton(true);
  for (const seq of document.querySelectorAll('#diagram .seq')) {
    const { list } = targetOf.get(seq);
    const siblings = [...seq.children];
    for (let index = 0; index <= list.length; index++) {
      if (!canMove(src, list, index)) continue;
      const slot = document.createElement('button');
      slot.className = 'move-slot';
      slot.textContent = tr('move.here');
      slot.onclick = event => {
        event.stopPropagation();
        moveBlock(src, list, index);
      };
      seq.insertBefore(slot, siblings[index] || null);
    }
  }
  layoutDecisions();
  const first = $('#diagram .move-slot');
  if (first) first.focus({ preventScroll: true });
  else closeMovePicker();
}

// context menu (right click / long press)

function focusSelected() {
  document.querySelector(`#diagram .el[data-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('#canvas').focus?.({ preventScroll: true });
}

function toggleOption(key) {
  const sel = selection();
  if (!sel) return;
  const nodes = key === 'collapsed' ? sel.nodes.filter((n) => childLists(n).length) : sel.nodes;
  setOption(key, !nodes.every((n) => n[key]));
}

const INSERT_TYPES = ['instruction', 'if', 'switch', 'for', 'while', 'dowhile', 'forever', 'call', 'jump', 'parallel', 'try'];
const INSERT_KEYS = { instruction: 'F5', if: 'F6', for: 'F7', while: 'F8', dowhile: 'F9', switch: 'F10', call: 'F11', jump: 'F12', try: 'Ctrl+F5', parallel: 'Ctrl+F6', forever: 'Ctrl+F7' };

// submenus are fixed so the main menu may scroll; keep them inside the window
function placeSub(wrap) {
  if (matchMedia('(pointer: coarse)').matches) return;
  const list = wrap.querySelector('.ctx-list');
  const r = wrap.getBoundingClientRect();
  const w = list.offsetWidth || 240;
  const h = list.offsetHeight || 380;
  const right = r.right + 4 + w <= innerWidth - 8;
  list.style.left = `${right ? r.right + 4 : Math.max(8, r.left - w - 4)}px`;
  list.style.top = `${Math.max(8, Math.min(r.top - 6, innerHeight - h - 8))}px`;
}

function closeContextMenu() {
  const menu = $('#ctxMenu');
  if (menu.hidden) return;
  menu.hidden = true;
  menu.replaceChildren();
}

function openContextMenu(x, y, byKeyboard = false) {
  const sel = selection();
  if (!sel || (runner && !runner.done)) return;
  closeMovePicker();
  const menu = $('#ctxMenu');
  menu.replaceChildren();
  const nodes = sel.nodes;
  const all = (key) => (key === 'collapsed' ? nodes.filter((n) => childLists(n).length) : nodes).every((n) => n[key]);
  const item = (label, run, { key = '', disabled = false, checked = null } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', checked === null ? 'menuitem' : 'menuitemcheckbox');
    if (checked !== null) b.setAttribute('aria-checked', String(checked));
    b.disabled = disabled;
    b.innerHTML = '<span class="ctx-check" aria-hidden="true"></span><span class="ctx-label"></span><kbd></kbd>';
    b.querySelector('.ctx-label').textContent = label;
    b.querySelector('kbd').textContent = key;
    b.onclick = (e) => { e.stopPropagation(); closeContextMenu(); run(); };
    return b;
  };
  const sep = () => document.createElement('hr');
  const submenu = (label, before) => {
    const wrap = document.createElement('div');
    wrap.className = 'ctx-sub';
    const head = item(label, () => {});
    head.setAttribute('aria-haspopup', 'menu');
    head.querySelector('kbd').remove();
    head.insertAdjacentHTML('beforeend', '<span class="ctx-arrow" aria-hidden="true">›</span>');
    head.onclick = (e) => {
      e.stopPropagation();
      menu.querySelectorAll('.ctx-sub.open').forEach((o) => { if (o !== wrap) o.classList.remove('open'); });
      wrap.classList.toggle('open');
      placeSub(wrap);
      if (wrap.classList.contains('open')) list.scrollIntoView({ block: 'nearest' });
    };
    wrap.addEventListener('mouseenter', () => placeSub(wrap));
    const list = document.createElement('div');
    list.className = 'ctx-list';
    list.setAttribute('role', 'menu');
    INSERT_TYPES.forEach((t) => list.append(item(tr(`el.${t}.name`), () => insertNode(t, before), { key: (before ? 'Shift+' : '') + INSERT_KEYS[t] })));
    wrap.append(head, list);
    return wrap;
  };
  const hasBody = nodes.some((n) => childLists(n).length);
  const first = sel.index === 0;
  const last = sel.index + sel.count === sel.list.length;
  menu.append(
    item(tr('action.cut'), cutSelected, { key: 'Ctrl+X' }),
    item(tr('action.copy'), copySelected, { key: 'Ctrl+C' }),
    item(tr('action.paste'), pasteClipboard, { key: 'Ctrl+V', disabled: !clipboard }),
    item(tr('action.duplicate'), duplicateSelected, { key: 'Ctrl+D' }),
    sep(),
    submenu(tr('ctx.addBefore'), true),
    submenu(tr('ctx.addAfter'), false),
    sep(),
    item(tr('ctx.edit'), editSelected, { key: 'Enter', disabled: sel.count > 1 }),
    item(tr('action.delete'), deleteSelected, { key: tr('key.delete') }),
    sep(),
    item(tr('move.up').replace(/\s*\(.*\)$/, ''), () => nudge(-1), { key: 'Ctrl+↑', disabled: first }),
    item(tr('move.down').replace(/\s*\(.*\)$/, ''), () => nudge(1), { key: 'Ctrl+↓', disabled: last }),
    item(tr('ctx.move'), startMovePicker),
    sep(),
  );
  if (hasBody) menu.append(item(tr(all('collapsed') ? 'ctx.expand' : 'ctx.collapse'), () => toggleOption('collapsed'), { key: all('collapsed') ? 'Num +' : 'Num −' }));
  menu.append(
    item(tr('opt.disabled'), () => toggleOption('disabled'), { key: 'Ctrl+7', checked: all('disabled') }),
    item(tr('opt.breakpoint'), () => toggleOption('breakpoint'), { key: 'Ctrl+Shift+B', checked: all('breakpoint') }),
    sep(),
  );
  const colors = document.createElement('div');
  colors.className = 'opt-colors ctx-colors';
  colors.setAttribute('role', 'radiogroup');
  colors.setAttribute('aria-label', tr('opt.color'));
  const current = nodes.every((n) => (n.color || '') === (nodes[0].color || '')) ? nodes[0].color : null;
  colors.append(...colorSwatches(current, (c) => { closeContextMenu(); setOption('color', c || undefined); }));
  menu.append(colors);

  menu.hidden = false;
  const place = () => { // offset sizes: the opening animation must not affect the measurement
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
  };
  place();
  requestAnimationFrame(place);
  if (byKeyboard) menu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  else menu.focus({ preventScroll: true });
}

$('#diagram').addEventListener('contextmenu', (e) => {
  const el = e.target.closest('.el');
  if (!el) return;
  e.preventDefault();
  if (!selectedSet.has(el.dataset.id)) select(el.dataset.id);
  openContextMenu(e.clientX, e.clientY);
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#ctxMenu')) closeContextMenu(); }, true);
addEventListener('resize', closeContextMenu);
$('#canvas').addEventListener('scroll', closeContextMenu);
$('#ctxMenu').addEventListener('keydown', (e) => {
  const items = [...$('#ctxMenu').querySelectorAll('button:not(:disabled)')].filter((b) => b.offsetParent);
  const i = items.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeContextMenu(); focusSelected(); return; }
  if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Enter', ' ', 'Tab'].includes(e.key)) { e.stopPropagation(); closeContextMenu(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); e.stopPropagation();
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
  } else if (e.key === 'ArrowRight' && document.activeElement?.getAttribute('aria-haspopup')) {
    e.preventDefault(); e.stopPropagation();
    const sub = document.activeElement.parentElement;
    sub.classList.add('open');
    sub.querySelector('.ctx-list button')?.focus();
  } else if (e.key === 'ArrowLeft' && document.activeElement?.closest('.ctx-list')) {
    e.preventDefault(); e.stopPropagation();
    const sub = document.activeElement.closest('.ctx-sub');
    sub.classList.remove('open');
    sub.querySelector('button').focus();
  }
});

// drag & drop

let dragData = null;      // { type } for new elements or { id } for moves
let dropTarget = null;    // { list, index }
let indicator = null;     // element currently showing the insertion marker

document.querySelectorAll('.tool').forEach((tool) => {
  tool.addEventListener('dragstart', (e) => {
    if (touch) { e.preventDefault(); return; }
    closeMovePicker();
    dragData = { type: tool.dataset.type };
    e.dataTransfer.setData('text/plain', tool.dataset.type);
    e.dataTransfer.effectAllowed = 'copy';
    document.body.classList.add('dragging');
  });
  // click: insert after the selection (Shift: before) and edit
  tool.addEventListener('click', (e) => insertNode(tool.dataset.type, e.shiftKey));
  tool.addEventListener('contextmenu', (e) => { e.preventDefault(); showElementInfo(tool.dataset.type); });
});

$('#diagram').addEventListener('dragstart', (e) => {
  const el = e.target.closest('.el');
  if (!el || touch) { e.preventDefault(); return; }
  closeMovePicker();
  dragData = { id: el.dataset.id };
  e.dataTransfer.setData('text/plain', el.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
  const ids = blockOf(el.dataset.id).nodes.map((n) => n.id);
  setTimeout(() => {
    if (dragData?.id === el.dataset.id) ids.forEach((id) => document.querySelector(`#diagram .el[data-id="${id}"]`)?.classList.add('dragged'));
  });
  document.body.classList.add('dragging');
});

function clearIndicator() {
  if (indicator) {
    indicator.style.boxShadow = '';
    indicator.classList.remove('empty-over', 'end-over');
  }
  indicator = null;
}

function seqOf(list) {
  return [...document.querySelectorAll('#diagram .seq')].find((q) => targetOf.get(q)?.list === list);
}

function columnAt(row, x) {
  const seqs = [...row.querySelectorAll(':scope > .seq')];
  return seqs.find((q) => x < q.getBoundingClientRect().right) || seqs[seqs.length - 1];
}

/* drop on a head, bar or foot: upper half = before the element, lower half of a head = top of
   the branch under the pointer, upper half of a foot = end of the last branch */
function dropOnPart(el, part, x, y) {
  const t = targetOf.get(el);
  const r = part.getBoundingClientRect();
  const upper = y < r.top + r.height / 2;
  const node = find(el.dataset.id)?.node;
  const before = { list: t.list, index: t.index };
  const after = { list: t.list, index: t.index + 1 };
  if (!node || el.classList.contains('collapsed') || !childLists(node).length) return upper ? before : after;
  const lists = childLists(node);
  const row = part.nextElementSibling?.classList.contains('cols') ? part.nextElementSibling
    : part.previousElementSibling?.classList.contains('cols') ? part.previousElementSibling : null;
  const pick = (fallback) => (row ? targetOf.get(columnAt(row, x)).list : fallback);
  if (part.matches('.head, .par.top')) {
    if (upper) return before;
    return { list: pick(lists[0]), index: 0 };
  }
  if (part.matches('.foot, .par.bottom')) {
    if (!upper) return after;
    const list = pick(lists[lists.length - 1]);
    return { list, index: list.length };
  }
  if (part.matches('.mid')) { // try: "catch" / "finally" bar → top of the part below it
    const list = targetOf.get(part.nextElementSibling).list;
    return { list, index: 0 };
  }
  return upper ? before : after;
}

// shows the marker, returns false if the drop is not allowed
function updateDrop(under, clientX, clientY) {
  if (!dragData) return false;
  const empty = under.closest('.seq.empty');
  // free space below a sequence appends to it
  const end = !empty && under.matches('.seq') ? under : null;
  const el = !end && !empty && under.closest('.el');
  let target = null;
  if (empty || end) target = { ...targetOf.get(empty || end) };
  else if (el) {
    const part = under.closest('.el > .label, .el > .head, .el > .foot, .el > .par');
    if (part && part.parentElement === el && childLists(find(el.dataset.id)?.node || {}).length) {
      target = dropOnPart(el, part, clientX, clientY);
    } else {
      const t = targetOf.get(el);
      const r = el.getBoundingClientRect();
      target = { list: t.list, index: t.index + (clientY > r.top + r.height / 2 ? 1 : 0) };
    }
  }
  if (!target) { clearIndicator(); dropTarget = null; return false; }

  // a node can't be dropped into itself
  if (dragData.id) {
    const src = blockOf(dragData.id);
    if (!canMove(src, target.list, target.index)) {
      clearIndicator(); dropTarget = null; return false;
    }
  }
  dropTarget = target;
  // empty branch lights up, otherwise a bar above / below the neighbour
  const seq = seqOf(target.list);
  const items = seq ? [...seq.children].filter((c) => c.classList.contains('el')) : [];
  let mark = seq;
  let shadow = '';
  if (items.length && target.index < items.length) { mark = items[target.index]; shadow = 'inset 0 4px 0 var(--accent)'; }
  else if (items.length) { mark = items[items.length - 1]; shadow = 'inset 0 -4px 0 var(--accent)'; }
  if (indicator !== mark) clearIndicator();
  indicator = mark;
  if (!mark) return true;
  if (!items.length) mark.classList.add('empty-over');
  else mark.style.boxShadow = shadow;
  return true;
}

$('#diagram').addEventListener('dragover', (e) => {
  if (updateDrop(e.target, e.clientX, e.clientY)) e.preventDefault();
});

$('#diagram').addEventListener('dragleave', e => {
  if (!dragData || e.currentTarget.contains(e.relatedTarget)) return;
  clearIndicator();
  dropTarget = null;
});

$('#diagram').addEventListener('drop', (e) => {
  e.preventDefault();
  updateDrop(e.target, e.clientX, e.clientY);
  performDrop();
});

function performDrop() {
  if (!dragData || !dropTarget) { endDrag(); return; }
  const { list, index } = dropTarget;
  const data = dragData;
  endDrag();
  if (data.id) { moveBlock(blockOf(data.id), list, index); return; }
  snapshot();
  const node = createNode(data.type);
  list.splice(index, 0, node);
  extentId = null;
  selectedId = node.id;
  commit();
}

function endDrag() {
  clearIndicator();
  dragData = null;
  dropTarget = null;
  document.body.classList.remove('dragging');
  document.querySelectorAll('.dragged').forEach((d) => d.classList.remove('dragged'));
}
document.addEventListener('dragend', endDrag);

// touch. native drag & drop is unreliable with fingers: hold to drag, palette items
// can also be slid sideways (vertical = scroll). drop logic is shared with the mouse

const LONG_PRESS = 300; // ms
let touch = null; // { data, source, slide, x0, y0, x, y, timer, started, ghost }

function touchPick(e, data, source, slide) {
  if (e.touches.length !== 1 || touch) return;
  const t = e.touches[0];
  touch = { data, source, slide, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, started: false };
  // otherwise iOS starts its own drag
  touch.wasDraggable = source.draggable;
  source.draggable = false;
  touch.timer = setTimeout(beginTouchDrag, LONG_PRESS);
}

function beginTouchDrag() {
  closeMovePicker();
  clearTimeout(touch.timer);
  touch.started = true;
  dragData = touch.data;
  document.body.classList.add('dragging');
  const r = touch.source.getBoundingClientRect();
  const ghost = document.createElement('div');
  const block = touch.data.id && blockOf(touch.data.id);
  ghost.textContent = block ? block.nodes.map((n) => n.text.split('\n')[0]).join(' · ') : touch.source.textContent;
  ghost.classList.remove('selected');
  ghost.classList.add('touch-ghost');
  ghost.style.width = `${Math.min(r.width, 320)}px`;
  document.body.append(ghost);
  touch.ghost = ghost;
  if (touch.data.id) touch.source.classList.add('dragged');
  navigator.vibrate?.(10);
  moveTouchDrag();
  requestAnimationFrame(autoScroll);
}

function moveTouchDrag() {
  const { x, y, ghost } = touch;
  // above the finger so it stays visible
  ghost.style.left = `${x - 24}px`;
  ghost.style.top = `${y - ghost.offsetHeight - 18}px`;
  const under = document.elementFromPoint(x, y);
  if (under && $('#diagram').contains(under)) updateDrop(under, x, y);
  else { clearIndicator(); dropTarget = null; }
}

function autoScroll() {
  if (!touch?.started) return;
  const c = $('#canvas');
  const r = c.getBoundingClientRect();
  const edge = 56;
  const step = (d) => Math.round(Math.max(0, edge - d) / 4);
  const inside = touch.x > r.left && touch.x < r.right && touch.y > r.top - edge && touch.y < r.bottom + edge;
  if (inside) {
    const dx = step(r.right - touch.x) - step(touch.x - r.left);
    const dy = step(r.bottom - touch.y) - step(touch.y - r.top);
    if (dx || dy) { c.scrollBy(dx, dy); moveTouchDrag(); }
  }
  requestAnimationFrame(autoScroll);
}

function releaseTouch() {
  if (!touch) return;
  clearTimeout(touch.timer);
  touch.ghost?.remove();
  touch.source.draggable = touch.wasDraggable;
  touch = null;
}

document.querySelectorAll('.tool').forEach((tool) => {
  tool.addEventListener('touchstart', (e) => touchPick(e, { type: tool.dataset.type }, tool, true), { passive: true });
});
$('#diagram').addEventListener('touchstart', (e) => {
  const el = e.target.closest('.el');
  if (el) touchPick(e, { id: el.dataset.id }, el, false);
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (!touch) return;
  const t = e.touches[0];
  touch.x = t.clientX;
  touch.y = t.clientY;
  if (!touch.started) {
    const dx = touch.x - touch.x0;
    const dy = touch.y - touch.y0;
    if (Math.hypot(dx, dy) < 10) return;
    if (touch.slide && Math.abs(dx) > Math.abs(dy) * 1.5) beginTouchDrag();
    else { releaseTouch(); return; } // the finger is scrolling
  }
  if (e.cancelable) e.preventDefault();
  moveTouchDrag();
}, { passive: false });

document.addEventListener('touchend', (e) => {
  if (!touch) return;
  const started = touch.started;
  const still = started && touch.data.id && Math.hypot(touch.x - touch.x0, touch.y - touch.y0) < 10;
  const at = { x: touch.x, y: touch.y, id: touch.data.id };
  releaseTouch();
  if (still) { // long press = right click
    e.preventDefault();
    endDrag();
    if (!selectedSet.has(at.id)) select(at.id);
    openContextMenu(at.x, at.y);
  } else if (started) {
    e.preventDefault(); // no click after a drag
    performDrop();
  }
}, { passive: false });

document.addEventListener('touchcancel', () => {
  if (touch?.started) endDrag();
  releaseTouch();
});

// iOS Safari only applies :active when a touch listener exists
document.addEventListener('touchstart', () => {}, { passive: true });

// no long-press callout / magnifier on draggables
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest?.('.tool')) e.preventDefault();
});

// double tap = double click, dispatched in touchend so the keyboard can open
let lastTap = null;
let syntheticDblAt = 0;
document.addEventListener('touchend', (e) => {
  if (e.defaultPrevented || e.changedTouches.length !== 1) { lastTap = null; return; }
  const t = e.changedTouches[0];
  const now = Date.now();
  if (lastTap && lastTap.target === e.target && now - lastTap.time < 400
      && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 30) {
    lastTap = null;
    if (!e.target.closest('#diagram, .tab-name, .struct')) return;
    e.preventDefault(); // keep the focus from the double click
    syntheticDblAt = now;
    e.target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY }));
  } else {
    lastTap = { target: e.target, time: now, x: t.clientX, y: t.clientY };
  }
}, { passive: false });
// skip the browser's own dblclick if we already sent one
document.addEventListener('dblclick', (e) => {
  if (e.isTrusted && Date.now() - syntheticDblAt < 800) e.stopImmediatePropagation();
}, true);

// code export, see codegen.js

function showCode() {
  const body = document.createElement('div');
  const tabs = document.createElement('div');
  tabs.className = 'code-tabs';
  const box = document.createElement('div');
  box.className = 'code-box';
  const pre = document.createElement('pre');
  const langs = { java: 'Java', python: 'Python' };
  const show = (lang) => {
    try {
      pre.textContent = generate(lang);
    } catch (e) {
      pre.textContent = `// ${e.message}`;
    }
    copy.textContent = tr('code.copy');
    tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.lang === lang));
  };
  const copy = document.createElement('button');
  copy.className = 'copy-btn';
  Object.entries(langs).forEach(([k, v]) => {
    const b = document.createElement('button');
    b.textContent = v;
    b.dataset.lang = k;
    b.onclick = () => show(k);
    tabs.append(b);
  });
  copy.onclick = () => {
    navigator.clipboard?.writeText(pre.textContent).then(() => { copy.textContent = tr('code.copied'); });
  };
  box.append(pre, copy);
  body.append(tabs, box);
  show('java');
  openInfo(tr('action.code'), body);
}

// files & image

function download(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.standalone && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function saveFile() {
  const data = JSON.stringify({ app: 'structorizer', version: 2, project }, null, 2);
  download(new Blob([data], { type: 'application/json' }), `${project.title}.struct`);
}

$('#fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (/\.nsd$/i.test(file.name) || /^\s*<\?xml|^\s*<root\b/.test((await file.text()).slice(0, 200))) {
      $('#startDialog').close();
      importNsd(await file.text());
      return;
    }
    const data = JSON.parse(await file.text());
    const p = data.project || data;
    if (!Array.isArray(p.diagrams)) throw new Error('format');
    $('#startDialog').close();
    loadProject(p);
  } catch (err) {
    message(tr('msg.badFile'));
  }
});

// dialogs

function openInfo(title, content) {
  $('#infoTitle').textContent = title;
  $('#infoBody').replaceChildren(content);
  $('#infoDialog').showModal();
}
$('#infoDialog [data-close]').onclick = () => $('#infoDialog').close();
$('#infoDialog').addEventListener('click', (e) => { if (e.target.id === 'infoDialog') e.target.close(); });

function showElementInfo(type) {
  const div = document.createElement('div');
  div.innerHTML = `<p><b></b></p><p></p><div></div><pre></pre>
    <p class="hint"></p><button class="insert-btn"></button>`;
  const [name, info, hint] = div.querySelectorAll('b, p:nth-of-type(2), .hint');
  name.textContent = `${tr(`el.${type}.name`)}:`;
  info.textContent = tr(`el.${type}.info`);
  hint.textContent = tr('info.tip');
  div.querySelector('div').textContent = tr('info.example');
  div.querySelector('pre').textContent = EXAMPLES[type] || `${tr('el.call.text')};`;
  const insert = div.querySelector('.insert-btn');
  insert.textContent = tr('info.insert');
  insert.onclick = () => { $('#infoDialog').close(); insertNode(type); };
  openInfo(tr('info.title'), div);
}

function showHelp() {
  const div = document.createElement('div');
  const keys = ['edit', 'drag', 'insert', 'select', 'move', 'nav', 'keys', 'copy', 'run', 'tabs', 'save', 'nsd'];
  if (IS_TOUCH) keys.splice(3, 0, 'touch');
  const items = keys.map((k) => `<li>${tr(`help.${k}`)}</li>`).join('');
  div.innerHTML = `
    <p>${tr('help.intro')}</p>
    <ul>${items}</ul>`;
  openInfo(tr('help.title'), div);
}

function showAbout() {
  const div = document.createElement('div');
  div.className = 'about';
  const points = ['about.p1', 'about.p2', 'about.p3', 'about.p4'].map((k) => `<li>${tr(k)}</li>`).join('');
  div.innerHTML = `
    <div class="about-head">
      <span class="logo about-logo" aria-hidden="true"></span>
      <div><h2>Structorizer</h2><p>${tr('about.tagline')}</p></div>
    </div>
    <p class="about-lead">${tr('about.lead')}</p>
    <ul class="about-points">${points}</ul>
    <footer class="about-foot">
      <span>${tr('about.local')}</span>
      <a href="https://labtoso.de/impressum" target="_blank" rel="noopener">${tr('action.imprint')} ↗</a>
    </footer>`;
  openInfo(tr('action.about'), div);
}

// start dialog
function showStart() {
  let last = null;
  try { last = localStorage.getItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  $('#lastBtn').disabled = !last;
  $('#newTitle').value = '';
  $('#createBtn').disabled = true;
  $('#startDialog').showModal();
}
$('#newTitle').addEventListener('input', (e) => { $('#createBtn').disabled = !e.target.value.trim(); });
$('#newTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.value.trim()) $('#createBtn').click(); });
$('#createBtn').onclick = () => {
  $('#startDialog').close();
  newProject($('#newTitle').value.trim());
};
$('#openBtn').onclick = () => $('#fileInput').click();
$('#samplesBtn').onclick = () => showSamples();
$('#lastBtn').onclick = () => {
  try {
    loadProject(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    $('#startDialog').close();
  } catch (e) { message(tr('msg.lastFailed')); }
};
$('#startDialog').addEventListener('close', () => {
  saveLanguage(); // starting confirms the shown language
  if (!project) newProject();
});

// language: buttons in the start dialog, dropdown in the menu bar
Object.entries(LANGS).forEach(([code, name]) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name;
  b.dataset.lang = code;
  b.onclick = () => setLanguage(code);
  $('#langPicker').append(b);
  const item = document.createElement('button');
  item.type = 'button';
  item.setAttribute('role', 'menuitemradio');
  item.dataset.lang = code;
  item.innerHTML = '<span></span><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 6.5 5 9l4.5-5.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  item.firstChild.textContent = name;
  item.onclick = () => setLanguage(code);
  $('#langItems').append(item);
});

// menus, tabs & shortcuts

const actions = {
  new: showStart,
  samples: () => showSamples(),
  open: () => $('#fileInput').click(),
  save: saveFile,
  code: showCode,
  image: () => openImageExport(),
  undo, redo,
  delete: deleteSelected,
  copy: copySelected,
  cut: cutSelected,
  paste: pasteClipboard,
  duplicate: duplicateSelected,
  info: showHelp,
  about: () => showAbout(),
  run: () => startRun(),
  analyse: () => toggleAnalyser(),
  edit: editSelected,
  expandAll,
};

document.querySelectorAll('.menu').forEach((menu) => {
  menu.querySelector('.menu-title').addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.classList.contains('open');
    document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
    if (!open) menu.classList.add('open');
  });
  menu.addEventListener('mouseenter', () => {
    if (document.querySelector('.menu.open') && !menu.classList.contains('open')) {
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      menu.classList.add('open');
    }
  });
});
document.addEventListener('click', () => document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open')));
// commands that don't change the diagram work during a run, anything else stops it
const RUN_SAFE_ACTIONS = new Set(['save', 'code', 'image', 'info', 'about', 'copy', 'analyse', 'run']);
document.querySelectorAll('[data-action]').forEach((b) => {
  b.onclick = () => {
    if (runner && !runner.done && !RUN_SAFE_ACTIONS.has(b.dataset.action)) stopRun();
    actions[b.dataset.action]();
  };
});

$('#addTab').onclick = async () => {
  const n = project.diagrams.length;
  const suggested = tr('diagram.function', { n });
  const name = await ask(tr('ask.functionName'), suggested);
  if (!name) return;
  snapshot();
  project.diagrams.push(name === suggested ? { name, auto: true, n, body: [] } : { name, auto: false, body: [] });
  project.active = project.diagrams.length - 1;
  extentId = null;
  selectedId = null;
  commit();
};

function updateSidebarToggle() {
  const collapsed = document.body.classList.contains('collapsed');
  const button = $('#collapseBtn');
  button.title = tr(collapsed ? 'sidebar.expand' : 'sidebar.collapse');
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-expanded', String(!collapsed));
}
$('#collapseBtn').onclick = () => {
  document.body.classList.toggle('collapsed');
  updateSidebarToggle();
};

// selected page text keeps the browser's copy
const hasTextSelection = () => !!window.getSelection()?.toString();

document.addEventListener('keydown', (e) => {
  if (!$('#ctxMenu').hidden && !e.target.closest?.('#ctxMenu')) closeContextMenu();
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  const dialogOpen = document.querySelector('dialog[open]');
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (project) saveFile(); return; }
  if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); $('#fileInput').click(); return; }
  if (typing || dialogOpen || !project || e.target.closest?.('dialog')) return;
  if (e.key === 'Escape' && movePicking) {
    closeMovePicker();
    return;
  }
  if (selectedId && (e.altKey || mod) && !(e.altKey && mod) && !e.shiftKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault();
    nudge(e.key === 'ArrowUp' ? -1 : 1);
    return;
  }
  if (runner && !runner.done) { // while running only step / stop
    if (e.key === 'Escape') stopRun();
    else if (e.key === 'F10' || e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); $('#runStep').click(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); stepBack(); }
    return;
  }
  // finished or failed run: ← steps back, nothing else
  if (runner && e.key === 'ArrowLeft' && !mod && canStepBack()) { e.preventDefault(); stepBack(); return; }
  if (mod && e.key === 'Enter') { e.preventDefault(); startRun(); return; }
  if (e.key === 'F3') { e.preventDefault(); toggleAnalyser(); return; }
  if (e.key === 'F1') { e.preventDefault(); showHelp(); return; }
  // F5 instruction, F6 If, F7 For, F8 While, F9 Repeat, F10 Case, F11 call, F12 jump,
  // Ctrl+F5 try, Ctrl+F6 parallel, Ctrl+F7 endless loop; Shift inserts before
  const insertKey = (mod ? { F5: 'try', F6: 'parallel', F7: 'forever' } : { F5: 'instruction', F6: 'if', F7: 'for', F8: 'while', F9: 'dowhile', F10: 'switch', F11: 'call', F12: 'jump' })[e.key];
  if (insertKey) { e.preventDefault(); insertNode(insertKey, e.shiftKey, true); return; }
  // focused buttons, links and dividers keep their keys
  const onControl = document.activeElement?.closest?.('button, a, [role=separator], [tabindex]');
  if (!onControl && !mod && !e.altKey && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    navigate(e.key, e.shiftKey);
    return;
  }
  if (!onControl && e.key === 'Enter' && selectedId) { e.preventDefault(); editSelected(); return; }
  if (selectedId && mod && e.key === '7') { e.preventDefault(); toggleOption('disabled'); return; }
  if (selectedId && mod && e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleOption('breakpoint'); return; }
  if (selectedId && !mod && e.code === 'NumpadSubtract') { e.preventDefault(); setOption('collapsed', true); return; }
  if (selectedId && !mod && e.code === 'NumpadAdd') { e.preventDefault(); setOption('collapsed', false); return; }
  if (e.key === 'ContextMenu' && selectedId) {
    e.preventDefault();
    const r = document.querySelector(`#diagram .el[data-id="${selectedId}"]`)?.getBoundingClientRect();
    if (r) openContextMenu(r.left + 24, r.top + 18, true);
    return;
  }
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  else if (mod && e.key.toLowerCase() === 'c' && !hasTextSelection()) { if (copySelected()) e.preventDefault(); }
  else if (mod && e.key.toLowerCase() === 'x' && !hasTextSelection()) { e.preventDefault(); cutSelected(); }
  else if (mod && e.key.toLowerCase() === 'v') { e.preventDefault(); pasteClipboard(); }
  else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
  else if (e.key === 'Escape') select(null);
});

// boot
// stop iOS zooming into focused fields (pinch zoom still works)
if (IS_IOS) {
  const vp = document.querySelector('meta[name="viewport"]');
  vp.content += ', maximum-scale=1';
}
// no autocapitalise ("While") / autocorrect in code fields
document.querySelectorAll('#askInput, #newTitle, #propText').forEach((f) => {
  f.setAttribute('autocapitalize', 'off');
  f.setAttribute('autocorrect', 'off');
  f.spellcheck = false;
});
// iOS greys out unknown types like .struct
if (IS_IOS) $('#fileInput').removeAttribute('accept');
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ });
}
applyLanguage();
showStart();
