'use strict';

/* Step-through run. Element texts (simple Java/C/Python/JS) are rewritten to JS and evaluated
   with the program's variables as scope. All diagrams share one set of variables; a call
   element runs the diagram with that name, e.g. "max(a, b)". Uses globals from app.js. */

const AsyncFunction = (async () => {}).constructor;
const MAX_STEPS = 100000;
const SPEEDS = [1200, 600, 250, 60, 0]; // ms between steps
const PLACEHOLDER_TYPES = new Set(['while', 'dowhile', 'if', 'switch', 'instruction', 'call']);

// break / continue / return / exit
class Jump {
  constructor(kind, value) { this.kind = kind; this.value = value; }
}
class RunError extends Error {
  constructor(message, node) { super(message); this.node = node; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// text → JavaScript

const TYPES = 'int|long|short|byte|double|float|boolean|bool|char|String|string|var|let|const|final|auto|Integer|Double|Scanner';

function outsideStrings(code, fn) {
  return code.split(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/).map((part, i) => (i % 2 ? part : fn(part))).join('');
}

function toJs(code) {
  // calls of function diagrams inside expressions ("k * fact(k - 1)") get awaited
  const fns = project.diagrams.slice(1).map((d) => signature(d).name);
  const fnCall = fns.length ? new RegExp(`(^|[^.\\w])(${fns.join('|')})\\s*\\(`, 'g') : null;
  return outsideStrings(code.trim().replace(/;\s*$/, ''), (t) => (fnCall ? t.replace(fnCall, '$1await $2(') : t)
    // declarations: "int a = 1" → "a = 1"
    .replace(new RegExp(`\\b(?:${TYPES})(?:\\s*\\[\\s*\\])?\\s+(?=[A-Za-z_]\\w*\\s*(?:=|;|,|$))`, 'g'), '')
    .replace(/:=|←|<-/g, '=')
    .replace(/≠|<>/g, '!=').replace(/≤/g, '<=').replace(/≥/g, '>=')
    .replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\b/g, '!')
    .replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null')
    .replace(/\bmod\b/g, '%')
    .replace(/([\w)\]]+)\s+div\s+([\w(]+)/g, 'Math.trunc($1 / $2)')
    .replace(/\b(?:[A-Za-z_]\w*\.)*(?:nextLine|readLine|next)\s*\(/g, 'await inputText(')
    .replace(/\b(?:[A-Za-z_]\w*\.)*(?:nextInt|nextDouble|nextFloat|nextLong)\s*\(/g, 'await inputNumber(')
    .replace(/\b(input|eingabe|lire|leggi)\s*\(/gi, 'await $1('));
}

// printf / String.format
function format(f, args) {
  let i = 0;
  return String(f).replace(/%(-?\d*)(?:\.(\d+))?([dfsn%])/g, (m, w, prec, type) => {
    if (type === '%') return '%';
    if (type === 'n') return '\n';
    const v = args[i++];
    let s = type === 'f' ? Number(v).toFixed(prec ?? 6) : type === 'd' ? String(Math.trunc(v)) : show(v);
    const width = Math.abs(Number(w) || 0);
    if (s.length < width) s = w.startsWith('-') ? s.padEnd(width) : s.padStart(width);
    return s;
  });
}

function show(v, quoted = false) {
  if (typeof v === 'string') return quoted ? JSON.stringify(v) : v;
  if (v === undefined) return '–';
  if (Array.isArray(v)) return `[${v.map((x) => show(x, true)).join(', ')}]`;
  if (v && typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return String(v); } }
  return String(v);
}

const autoNumber = (s) => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : s);

// replay the recorded value, or make() a new one and record it
function recorded(list, pos, make) {
  return pos < list.length ? list[pos] : (list[pos] = make());
}

// inputs and random numbers are recorded on R so stepping back (a replay) gets the same values
function makeScope(vars, R) {
  const println = (...a) => print(a.map((x) => show(x)).join(' ') + '\n');
  const out = {
    println,
    print: (...a) => print(a.map((x) => show(x)).join(' ')),
    printf: (f, ...a) => print(format(f, a)),
  };
  const ask = async (p, kind) => {
    const v = (await askInput(p, R)) ?? '';
    if (kind === 'number') {
      if (!Number.isFinite(Number(v)) || v.trim() === '') throw new RunError(tr('run.notNumber', { value: v }));
      return Number(v);
    }
    return kind === 'text' ? v : autoNumber(v);
  };
  const input = (p) => ask(p, 'auto');
  const random = () => recorded(R.randoms, R.randomPos++, Math.random);
  // Math with a recorded random(); the rest doesn't use `this`, so inheriting is fine
  const math = Object.create(Math, { random: { value: random } });
  const builtins = {
    Math: math, Number, Boolean, Array, JSON, Object, parseInt, parseFloat, isNaN, isFinite,
    undefined, NaN, Infinity,
    String: Object.assign((x) => String(x), { valueOf: (x) => String(x), format: (f, ...a) => format(f, a) }),
    Integer: { parseInt: (s) => parseInt(s, 10), MAX_VALUE: 2147483647, MIN_VALUE: -2147483648 },
    Double: { parseDouble: parseFloat },
    System: { out, in: {}, exit: () => { throw new Jump('exit'); } },
    Scanner: class {},
    console: { log: println },
    print: println, println, printf: out.printf, ausgabe: println, output: println, write: out.print, writeln: println,
    input, eingabe: input, lire: input, leggi: input,
    inputText: (p) => ask(p, 'text'), inputNumber: (p) => ask(p, 'number'),
    len: (x) => x.length, str: (x) => show(x),
    // Structorizer built-ins, 1-based like Pascal
    length: (x) => x.length, copy: (s, i, n) => String(s).substr(i - 1, n), pos: (sub, s) => String(s).indexOf(sub) + 1,
    uppercase: (s) => String(s).toUpperCase(), lowercase: (s) => String(s).toLowerCase(), sqr: (x) => x * x, trunc: Math.trunc, int: (x) => Math.trunc(Number(x)), float: Number,
    abs: Math.abs, round: Math.round, min: Math.min, max: Math.max, sqrt: Math.sqrt, pow: Math.pow, random,
    range: (a, b, s = 1) => {
      if (b === undefined) { b = a; a = 0; }
      const r = [];
      for (let i = a; s > 0 ? i < b : i > b; i += s) r.push(i);
      return r;
    },
  };
  // parameters live in their own frame so recursion works
  const frame = () => R.frames[R.frames.length - 1];
  return new Proxy(vars, {
    has: (t, k) => typeof k === 'string', // never fall through to window
    get: (t, k) => {
      if (typeof k !== 'string') return undefined;
      const f = frame();
      if (f && Object.hasOwn(f, k)) return f[k];
      if (Object.hasOwn(t, k)) return t[k];
      const idx = functionIndex(k);
      if (idx > 0) return (...args) => callFunction(idx, args);
      if (Object.hasOwn(builtins, k)) return builtins[k];
      throw new RunError(tr('run.undefinedVar', { name: k }));
    },
    set: (t, k, v) => {
      const f = frame();
      if (f && Object.hasOwn(f, k)) f[k] = v;
      else t[k] = v;
      return true;
    },
  });
}

// evaluation

const compiled = new Map();

function compile(src, node) {
  let fn = compiled.get(src);
  if (!fn) {
    try {
      fn = new AsyncFunction('__s', `with (__s) { ${src} }`);
    } catch (e) {
      throw new RunError(tr('run.syntax', { text: node.text.trim() }), node);
    }
    compiled.set(src, fn);
  }
  return fn;
}

async function callCompiled(fn, node) {
  try {
    return await fn(runner.scope);
  } catch (e) {
    if (e instanceof Jump) throw e;
    if (e instanceof RunError) { e.node ??= node; throw e; }
    throw new RunError(e.message, node);
  }
}

function execText(text, node) {
  return callCompiled(compile(lines(text).map(toJs).join(';\n'), node), node);
}

function evalText(text, node) {
  return callCompiled(compile(`return (${toJs(eqCompare(text))});`, node), node);
}

// execution: each element is yielded just before it runs, loops yield before every check

async function* execList(list) {
  for (const n of list) yield* execNode(n);
}

// returns 'break' when the loop should end
async function* loopBody(list) {
  try {
    yield* execList(list);
  } catch (e) {
    if (e instanceof Jump && e.kind === 'break') return 'break';
    if (e instanceof Jump && e.kind === 'continue') return 'continue';
    throw e;
  }
  return null;
}

async function* execNode(n) {
  if (n.disabled) return; // skip disabled elements
  if (n.auto && PLACEHOLDER_TYPES.has(n.type)) {
    yield n;
    throw new RunError(tr('run.placeholder'), n);
  }
  switch (n.type) {
    case 'instruction':
      yield n;
      await execText(n.text, n);
      break;
    case 'call':
      yield n;
      yield* callNode(n);
      break;
    case 'jump':
      yield n;
      await jump(n);
      break;
    case 'while':
      for (;;) {
        yield n;
        if (!await evalText(stripKeyword(n.text, 'while'), n)) break;
        if ((yield* loopBody(n.body)) === 'break') break;
      }
      break;
    case 'dowhile': {
      // repeat-until ends when the condition is true
      const u = untilCondition(n.text);
      for (;;) {
        if ((yield* loopBody(n.body)) === 'break') break;
        yield n;
        const c = await evalText(u ?? stripKeyword(n.text, 'while'), n);
        if (u !== null ? c : !c) break;
      }
      break;
    }
    case 'forever':
      for (;;) {
        yield n;
        if ((yield* loopBody(n.body)) === 'break') break;
      }
      break;
    case 'try':
      yield n;
      yield* tryNode(n);
      break;
    case 'for':
      yield* forLoop(n);
      break;
    case 'if':
      yield n;
      yield* execList(await evalText(n.text, n) ? n.yes : n.no);
      break;
    case 'switch': {
      yield n;
      const v = await evalText(n.text, n);
      yield* execList(await pickCase(n, v));
      break;
    }
    case 'parallel':
      yield n;
      yield* parallel(n);
      break;
  }
}

// "until …" / "bis …" condition of a do-while, or null
function untilCondition(text) {
  const m = /^\s*(?:until|bis|jusqu'à|finché non)\b\s*([\s\S]*)$/i.exec(text || '');
  return m ? m[1] : null;
}

// strip a leading "while" as in "while (a > 0)" (texts from the original)
function stripKeyword(text, kw) {
  return (text || '').replace(new RegExp(`^\\s*${kw}\\b\\s*`, 'i'), '');
}

// a run error goes to catch with the message in the variable; jumps aren't errors and
// only pass through finally
async function* tryNode(n) {
  try {
    yield* execList(n.body);
  } catch (e) {
    if (e instanceof Jump || e.fatal || !(e instanceof Error)) throw e;
    const name = (n.text || '').trim().split(/\s+/).pop();
    if (/^[A-Za-z_]\w*$/.test(name || '')) runner.scope[name] = e.message;
    yield* execList(n.catch);
  } finally {
    // after catch, or on the way out of a jump
    if (n.fin.length && runner) yield* execList(n.fin);
  }
}

async function* forLoop(n) {
  yield n;
  const f = parseFor(n.text);
  if (!f) throw new RunError(tr('run.badFor'), n);
  const vars = runner.vars;
  if (f.kind === 'c') {
    if (f.init) await execText(f.init, n);
    for (;;) {
      if (f.cond && !await evalText(f.cond, n)) break;
      if ((yield* loopBody(n.body)) === 'break') break;
      yield n;
      if (f.update) await execText(f.update, n);
    }
  } else if (f.kind === 'range') {
    const to = Number(await evalText(f.to, n));
    const step = Number(await evalText(f.step, n));
    if (!step) throw new RunError(tr('run.badFor'), n);
    vars[f.v] = Number(await evalText(f.from, n));
    while (step > 0 ? vars[f.v] <= to : vars[f.v] >= to) {
      if ((yield* loopBody(n.body)) === 'break') break;
      yield n;
      vars[f.v] += step;
    }
  } else {
    const items = await evalText(f.iter, n);
    if (items == null || typeof items[Symbol.iterator] !== 'function') throw new RunError(tr('run.badFor'), n);
    for (const x of [...items]) {
      vars[f.v] = x;
      if ((yield* loopBody(n.body)) === 'break') break;
      yield n;
    }
  }
}

async function pickCase(n, v) {
  for (const c of n.cases) {
    if (isDefault(c)) continue;
    for (const part of c.label.split(',')) {
      let x;
      try { x = await evalText(part, n); } catch (e) { x = part.trim(); } // plain words compare as text
      // eslint-disable-next-line eqeqeq
      if (x == v) return c.body;
    }
  }
  return n.cases.find(isDefault)?.body || [];
}

// threads take turns, one element each
async function* parallel(n) {
  let gens = n.threads.map((t) => execList(t));
  while (gens.length) {
    for (const g of [...gens]) {
      const r = await g.next();
      if (r.done) gens = gens.filter((x) => x !== g);
      else yield r.value;
    }
  }
}

async function jump(n) {
  const t = n.text.trim().replace(/;$/, '');
  const m = /^(break|continue|return|exit|quit|halt|leave)\b\s*(.*)$/i.exec(t);
  let kind = m ? m[1].toLowerCase() : /System\.exit/.test(t) ? 'exit' : 'return';
  if (kind === 'leave') kind = 'break';
  if (kind === 'break' || kind === 'continue') throw new Jump(kind);
  if (kind === 'return') throw new Jump('return', m && m[2] ? await evalText(m[2], n) : undefined);
  throw new Jump('exit');
}

function functionIndex(name) {
  return project.diagrams.findIndex((d, i) => i > 0 && signature(d).name === name);
}

function pushFrame(idx, values) {
  const R = runner;
  if (R.depth > 200) throw Object.assign(new RunError(tr('run.tooDeep')), { fatal: true });
  const { params } = signature(project.diagrams[idx]);
  R.frames.push(Object.fromEntries(params.map((p, i) => [p, values[i]])));
  R.depth++;
}

function popFrame(R) {
  R.depth--;
  R.frames.pop();
}

async function* callNode(n) {
  const m = /^\s*(?:(?:[A-Za-z_]\w*\s+)?([A-Za-z_]\w*)\s*=\s*)?([A-Za-z_]\w*)\s*\((.*)\)\s*;?\s*$/.exec(n.text);
  const idx = m ? functionIndex(m[2]) : -1;
  if (idx < 0) { await execText(n.text, n); return; } // not one of our diagrams
  const values = [];
  for (const a of splitTop(m[3], ',').filter((x) => x.trim())) values.push(await evalText(a, n));
  const R = runner;
  try { pushFrame(idx, values); } catch (e) { e.node = n; throw e; }
  let value;
  try {
    yield* execList(project.diagrams[idx].body);
  } catch (e) {
    if (e instanceof Jump && e.kind === 'return') value = e.value;
    else throw e;
  } finally {
    popFrame(R);
  }
  if (m[1]) R.scope[m[1]] = value; // local if it is a parameter
}

// call inside an expression: runs to the end within the current step
async function callFunction(idx, values) {
  const R = runner;
  pushFrame(idx, values);
  try {
    const g = execList(project.diagrams[idx].body);
    for (;;) {
      if (++R.inner > MAX_STEPS) throw Object.assign(new RunError(tr('run.tooMany', { n: MAX_STEPS })), { fatal: true });
      if ((await g.next()).done) break;
    }
  } catch (e) {
    if (e instanceof Jump && e.kind === 'return') return e.value;
    throw e;
  } finally {
    popFrame(R);
  }
  return undefined;
}

async function* program(list) {
  try {
    yield* execList(list);
  } catch (e) {
    if (!(e instanceof Jump)) throw e; // return / exit / stray break
  }
}

// runner

// on replay a recorded answer is reused instead of asking again
async function askInput(promptText, R) {
  if (R.inputPos < R.inputs.length) return R.inputs[R.inputPos++];
  const v = await ask(promptText ? show(promptText) : tr('run.input'), '');
  if (runner === R) R.inputs[R.inputPos++] = v;
  return v;
}

function print(text) {
  if (!runner) return;
  runner.out += text;
  if (runner.replaying) return; // written once the replay is done
  showOutput();
}

function showOutput() {
  const o = $('#runOutput');
  o.textContent = runner.out;
  o.scrollTop = o.scrollHeight;
}

// rec: earlier runner whose recorded inputs / random numbers are reused (stepping back)
function newRunner(home, owner, source, rec) {
  const vars = {};
  const R = {
    home, owner, source, vars, scope: null, gen: null, steps: 0, depth: 0,
    playing: false, busy: false, done: false, replaying: false, current: null, error: null, out: '', prev: {},
    inputs: rec ? rec.inputs : [], randoms: rec ? rec.randoms : [], inputPos: 0, randomPos: 0,
    frames: [], inner: 0, // function frames; steps inside expression calls
  };
  R.scope = makeScope(vars, R);
  R.gen = program(project.diagrams[home].body);
  return R;
}

function startRun() {
  stopRun();
  const home = project.active;
  const owner = new Map(); // element id → diagram index
  project.diagrams.forEach((d, i) => {
    const walk = (l) => l.forEach((n) => { owner.set(n.id, i); childLists(n).forEach(walk); });
    walk(d.body);
  });
  // stepping back after the end only works while unchanged
  runner = newRunner(home, owner, JSON.stringify(project.diagrams), null);
  select(null);
  document.body.classList.add('running');
  $('#runPanel').hidden = false;
  $('#runOutput').textContent = '';
  step();
}

function canStepBack() {
  const R = runner;
  if (!R || R.busy || R.steps < 2) return false;
  return !R.done || JSON.stringify(project.diagrams) === R.source;
}

// generators can't be rewound, so stepping back replays the run quietly up to the step before
async function stepBack() {
  const old = runner;
  if (!old) return;
  if (old.playing) {
    pause();
    renderRunState();
    while (runner === old && old.busy) await sleep(20); // let the current step finish
    if (runner !== old) return;
  }
  if (!canStepBack()) { renderRunState(); return; }
  const target = old.steps - 1;
  old.busy = true;
  // finally blocks of the old generator still use the global runner
  await old.gen.return().catch(() => {});
  if (runner !== old) return; // stopped or restarted meanwhile
  const R = newRunner(old.home, old.owner, old.source, old);
  R.busy = R.replaying = true;
  runner = R;
  let error = null;
  try {
    while (R.steps < target) {
      // for the "changed" marks
      if (R.steps === target - 1) R.prev = varSnapshot(visibleVars(R));
      R.steps++;
      const r = await R.gen.next();
      if (runner !== R) return; // stopped during the replay
      if (r.done) { R.current = null; break; } // shouldn't happen
      R.current = r.value;
    }
  } catch (e) {
    error = e;
  }
  if (runner !== R) return;
  R.busy = R.replaying = false;
  select(null);
  document.body.classList.add('running');
  showOutput();
  if (error) failRun(error);
  else if (!R.current) finishRun();
  else { showStep(); renderRunState(); }
}

// quiet: no redraw (full speed)
async function step(quiet = false) {
  const R = runner;
  if (!R || R.done || R.busy) return;
  R.busy = true;
  const inputsBefore = R.inputPos;
  try {
    if (++R.steps > MAX_STEPS) throw new RunError(tr('run.tooMany', { n: MAX_STEPS }), R.current);
    const r = await R.gen.next();
    if (runner !== R) return; // stopped while waiting for input
    if (r.done) finishRun();
    else {
      R.current = r.value;
      // stop just before a breakpoint
      if (R.playing && r.value.breakpoint && !R.replaying) {
        R.playing = false;
        R.atBreakpoint = true;
        showStep();
      } else if (!quiet) showStep();
    }
  } catch (e) {
    if (runner === R) {
      // an answer given in the failing step is asked again after stepping back
      R.inputs.length = Math.min(R.inputs.length, inputsBefore);
      failRun(e);
    }
  } finally {
    R.busy = false;
  }
  if (!quiet && runner === R) renderRunState();
}

async function play() {
  const R = runner;
  if (!R || R.done) return;
  R.playing = !R.playing;
  renderRunState();
  while (runner === R && R.playing && !R.done) {
    const delay = SPEEDS[Number($('#runSpeed').value)];
    if (delay) {
      await step();
      await sleep(delay);
    } else {
      const until = performance.now() + 30;
      while (runner === R && R.playing && !R.done && !R.busy && performance.now() < until) await step(true);
      if (runner === R && !R.done) { showStep(); renderRunState(); }
      await sleep(0);
      while (runner === R && R.busy) await sleep(30); // waiting for input
    }
  }
}

function pause() {
  if (runner) runner.playing = false;
}

function finishRun() {
  runner.done = true;
  runner.playing = false;
  runner.current = null;
  document.body.classList.remove('running');
  backHome();
  renderRunState();
}

function failRun(e) {
  runner.done = true;
  runner.playing = false;
  runner.error = e instanceof RunError ? e.message : String(e?.message || e);
  runner.current = e?.node || runner.current;
  document.body.classList.remove('running');
  showStep();
  renderRunState();
}

function backHome() {
  if (project.active !== runner.home) {
    project.active = runner.home;
    render();
  } else highlightRun();
}

// variables and output stay visible until the next run
function stopRun() {
  if (!runner) return;
  const R = runner;
  R.playing = false;
  R.gen?.return().catch(() => {});
  if (!R.done) {
    R.done = true;
    R.current = null;
    document.body.classList.remove('running');
    backHome();
  }
  runner = null;
  $('#runBack').disabled = true;
  highlightRun();
}

function closeRun() {
  stopRun();
  $('#runPanel').hidden = true;
}

function showStep() {
  const node = runner?.current;
  if (node) {
    const idx = runner.owner.get(node.id);
    if (idx !== undefined && idx !== project.active) {
      project.active = idx;
      render(); // calls highlightRun
    } else highlightRun();
  } else highlightRun();
  renderVars();
}

// also called after every render
function highlightRun() {
  document.querySelectorAll('#diagram .run-current, #diagram .run-error')
    .forEach((e) => e.classList.remove('run-current', 'run-error'));
  const node = runner?.current;
  if (!node) return;
  const el = document.querySelector(`#diagram .el[data-id="${node.id}"]`);
  const part = el?.querySelector(':scope > .label, :scope > .head, :scope > .par') || el;
  if (!part) return;
  part.classList.add(runner.error ? 'run-error' : 'run-current');
  part.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function renderVars() {
  if (!runner) return;
  const table = $('#runVars');
  const vars = visibleVars(runner);
  const names = Object.keys(vars);
  table.replaceChildren();
  if (!names.length) {
    const empty = document.createElement('caption');
    empty.textContent = tr('run.noVars');
    table.append(empty);
  }
  names.forEach((k) => {
    const v = show(vars[k], true);
    const tr_ = table.insertRow();
    if (runner.prev[k] !== v) tr_.className = 'changed';
    tr_.insertCell().textContent = k;
    tr_.insertCell().textContent = v;
  });
  runner.prev = varSnapshot(vars);
}

function visibleVars(R) {
  return { ...R.vars, ...R.frames[R.frames.length - 1] };
}

function varSnapshot(vars) {
  return Object.fromEntries(Object.keys(vars).map((k) => [k, show(vars[k], true)]));
}

function renderRunState() {
  const R = runner;
  const active = R && !R.done;
  $('#runStep').disabled = !active;
  $('#runPlay').disabled = !active;
  $('#runBack').disabled = !canStepBack();
  $('#runPlay').querySelector('span').textContent = tr(R?.playing ? 'run.pause' : 'run.play');
  $('#runPlay').querySelector('i').textContent = R?.playing ? '⏸' : '▶';
  const status = $('#runStatus');
  status.className = 'run-status';
  if (!R) {
    status.textContent = tr('run.stopped');
  } else if (R.error) {
    status.classList.add('error');
    status.textContent = R.error;
  } else if (R.done) {
    status.classList.add('done');
    status.textContent = tr('run.done', { n: R.steps - 1 });
  } else {
    status.textContent = tr('run.stepN', { n: R.steps });
    if (R.atBreakpoint) status.textContent = `${tr('run.breakpoint')} ${status.textContent}`;
  }
  if (R) R.atBreakpoint = false;
}

$('#runBtn').onclick = startRun;
$('#runBack').onclick = stepBack;
$('#runStep').onclick = () => { if (runner?.playing) pause(); else step(); };
$('#runPlay').onclick = play;
$('#runRestart').onclick = startRun;
$('#runClose').onclick = closeRun;
$('#runSpeed').oninput = () => { try { localStorage.setItem('structorizer-run-speed', $('#runSpeed').value); } catch (e) { /* ignore */ } };
try { $('#runSpeed').value = localStorage.getItem('structorizer-run-speed') ?? '2'; } catch (e) { /* ignore */ }
