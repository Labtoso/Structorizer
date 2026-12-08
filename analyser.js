'use strict';

/* =========================================================
   Analyser: checks the diagram while you edit it and lists what looks wrong
   (as the Analyser of the original Structorizer does). Click a message to
   select its element. Toggle with Diagram → Analyser or F3.
   Uses globals from app.js / codegen.js: project, diagram, childLists, find,
   lines, norm, parseFor, signature, splitTop, mapCode, isDefault, DECL_RE, ASSIGN_RE.
   ========================================================= */

const ANALYSER_KEY = 'structorizer.analyser';
const LOOPS = new Set(['while', 'dowhile', 'for', 'forever']);
const NOT_VARIABLES = new Set(`true false null None True False and or not mod div in to step by until bis
  while for foreach if then else return break continue exit leave input print println printf write writeln
  System Math String Integer Double Number Boolean Array JSON Object len str int float abs round min max
  sqrt pow random range console new Scanner this length undefined NaN Infinity parseInt parseFloat
  eingabe ausgabe output lire leggi out in var let const final auto long short byte double boolean bool
  char string`.split(/\s+/));

/** Names read in an expression (no function names, properties or words inside strings). */
function readNames(text) {
  const code = mapCode(text || '', (t) => t, () => ' ');
  const names = [];
  const re = /(^|[^.\w])([A-Za-z_]\w*)(?!\s*\(|\w)/g;
  let m;
  while ((m = re.exec(code))) if (!NOT_VARIABLES.has(m[2]) && !/^\d/.test(m[2])) names.push(m[2]);
  return names;
}

/** One statement line → { assigned: name | null, reads: [names] } */
function statementNames(line) {
  const s = norm(line);
  const body = s.replace(DECL_RE, '');
  const inc = /^(?:(?:\+\+|--)([A-Za-z_]\w*)|([A-Za-z_]\w*)(?:\+\+|--))$/.exec(body);
  if (inc) { const v = inc[1] || inc[2]; return { assigned: v, reads: [v] }; }
  // element or field of an array / record: "a[i] <- x", "p.x <- 1" (creates it, as in the original)
  const t = /^([A-Za-z_]\w*)((?:\[[^\]]*\]|\.\w+)+)\s*([+\-*/%]?=)(?!=)\s*([\s\S]+)$/.exec(body);
  if (t) return { assigned: t[1], reads: [...readNames(t[2].replace(/\.\w+/g, '')), ...readNames(t[4])] };
  const a = ASSIGN_RE.exec(body);
  if (a) return { assigned: a[1], reads: [...(a[2] !== '=' ? [a[1]] : []), ...readNames(a[3])] };
  if (DECL_RE.test(s)) return { assigned: body.trim(), reads: [] }; // "int x" – exists from here on
  return { assigned: null, reads: readNames(s) };
}

/** Every name assigned somewhere inside these lists (deep). */
function assignedIn(lists) {
  const out = new Set();
  lists.forEach((l) => walkNodes(l, (n) => {
    if (n.disabled) return;
    if (n.type === 'instruction' || n.type === 'call') lines(n.text).forEach((t) => { const a = statementNames(t).assigned; if (a) out.add(a); });
    if (n.type === 'for') { const f = parseFor(n.text); if (f) out.add(f.v || statementNames(f.init || '').assigned); }
  }));
  return out;
}

const someNode = (lists, test) => lists.some((l) => l.some((n) => !n.disabled && (test(n) || someNode(childLists(n), test))));
const jumpKind = (n) => /^(break|continue|return|exit|quit|halt|leave)\b/.exec(norm(n.text))?.[1] || (/System\.exit/.test(n.text) ? 'exit' : 'return');

function analyseProject() {
  const out = []; // { diagram, id, msg }
  const names = project.diagrams.map((d) => signature(d).name);
  const funcs = new Map(project.diagrams.map((d, i) => [names[i], { i, params: signature(d).params }]).filter(([, f]) => f.i > 0));
  // variables are shared by all diagrams: whatever the main program assigns is known in functions
  const globals = assignedIn([project.diagrams[0].body]);

  names.forEach((n, i) => {
    if (i > 0 && names.indexOf(n) !== i) out.push({ diagram: i, id: null, msg: tr('ana.dupName', { name: project.diagrams[i].name }) });
  });

  project.diagrams.forEach((d, di) => {
    const warn = (n, key, params) => out.push({ diagram: di, id: n.id, msg: tr(key, params) });
    const reported = new Set();
    const check = (n, reads, known) => reads.forEach((v) => {
      if (known.has(v) || reported.has(v) || funcs.has(v)) return;
      reported.add(v);
      warn(n, 'ana.undefined', { name: v });
    });

    /** Walk a list with the set of names that surely have a value; returns the set afterwards. */
    function scan(list, known, loopDepth) {
      known = new Set(known);
      let ended = false;
      for (const n of list) {
        if (n.disabled) continue;
        if (ended) { warn(n, 'ana.unreachable'); ended = false; }
        if (n.auto && n.text && !['for', 'jump', 'parallel', 'forever', 'try'].includes(n.type)) warn(n, 'ana.placeholder');
        const placeholder = n.auto && n.type !== 'for';
        switch (n.type) {
          case 'instruction':
          case 'call':
            if (placeholder) break;
            lines(n.text).forEach((l) => {
              const s = statementNames(l);
              check(n, s.reads, known);
              if (s.assigned) known.add(s.assigned);
            });
            if (n.type === 'call') checkCall(n);
            break;
          case 'jump': {
            const kind = jumpKind(n);
            if ((kind === 'break' || kind === 'continue' || kind === 'leave') && !loopDepth) warn(n, 'ana.jumpOutside', { kw: kind });
            const r = /^return\b\s*(.+)$/.exec(norm(n.text));
            if (r) check(n, readNames(r[1]), known);
            ended = true;
            break;
          }
          case 'if': {
            if (!placeholder) check(n, readNames(stripCond(n.text)), known);
            if (!n.yes.length && n.no.length) warn(n, 'ana.emptyYes');
            const a = scan(n.yes, known, loopDepth);
            const b = scan(n.no, known, loopDepth);
            known = new Set([...a].filter((v) => b.has(v)));
            break;
          }
          case 'switch': {
            if (!placeholder) check(n, readNames(n.text), known);
            const seen = new Set();
            n.cases.forEach((c) => {
              if (isDefault(c)) return;
              c.label.split(',').map((l) => l.trim()).filter(Boolean).forEach((l) => {
                if (seen.has(l)) warn(n, 'ana.dupCase', { label: l });
                seen.add(l);
              });
            });
            const results = n.cases.map((c) => scan(c.body, known, loopDepth));
            if (n.cases.some(isDefault)) known = new Set([...results[0]].filter((v) => results.every((r) => r.has(v))));
            break;
          }
          case 'while':
          case 'for':
          case 'dowhile':
          case 'forever':
            known = scanLoop(n, known, loopDepth);
            break;
          case 'try': {
            const a = scan(n.body, known, loopDepth);
            const name = (n.text || '').trim().split(/\s+/).pop();
            const b = scan(n.catch, new Set([...known, ...(name ? [name] : [])]), loopDepth);
            known = scan(n.fin, new Set([...a].filter((v) => b.has(v))), loopDepth);
            break;
          }
          case 'parallel':
            n.threads.forEach((t) => scan(t, known, loopDepth).forEach((v) => known.add(v)));
            break;
        }
      }
      return known;
    }

    function scanLoop(n, known, loopDepth) {
      if (!n.body.length) warn(n, 'ana.emptyBody');
      const jumps = someNode([n.body], (x) => x.type === 'jump' || x.type === 'call');
      if (n.type === 'forever') {
        if (!someNode([n.body], (x) => x.type === 'jump' && jumpKind(x) !== 'continue')) warn(n, 'ana.foreverNoExit');
        return scan(n.body, known, loopDepth + 1);
      }
      if (n.type === 'for') {
        const f = parseFor(n.text);
        const inner = new Set(known);
        if (f?.kind === 'range') {
          check(n, [...readNames(f.from), ...readNames(f.to), ...readNames(f.step)], known);
          if (assignedIn([n.body]).has(f.v)) warn(n, 'ana.forModified', { name: f.v });
          inner.add(f.v);
        } else if (f?.kind === 'in') {
          check(n, readNames(f.iter), known);
          inner.add(f.v);
        } else if (f?.kind === 'c') {
          const init = statementNames(f.init);
          check(n, init.reads, known);
          if (init.assigned) inner.add(init.assigned);
          check(n, readNames(f.cond), inner);
        }
        scan(n.body, inner, loopDepth + 1);
        return f?.v || f?.kind === 'c' ? new Set([...known, ...[...inner].filter((v) => !known.has(v))]) : known;
      }
      const condText = n.type === 'dowhile' ? (untilText(n) ?? n.text) : stripCond(n.text);
      const vars = n.auto ? [] : readNames(condText);
      let after;
      if (n.type === 'dowhile') { after = scan(n.body, known, loopDepth + 1); check(n, vars, after); } else { check(n, vars, known); scan(n.body, known, loopDepth + 1); after = known; }
      const changed = assignedIn([n.body]);
      if (vars.length && !jumps && !vars.some((v) => changed.has(v))) warn(n, 'ana.loopNoChange');
      return after;
    }

    function checkCall(n) {
      const m = /^\s*(?:(?:[A-Za-z_]\w*\s+)?[A-Za-z_]\w*\s*(?:=|:=|<-|←)\s*)?([A-Za-z_][\w.]*)\s*\((.*)\)\s*;?\s*$/.exec(n.text);
      if (!m || m[1].includes('.')) return;
      const f = funcs.get(m[1]);
      if (!f) { if (!NOT_VARIABLES.has(m[1])) warn(n, 'ana.unknownCall', { name: m[1] }); return; }
      const given = splitTop(m[2], ',').filter((a) => a.trim()).length;
      if (given !== f.params.length) warn(n, 'ana.argCount', { name: m[1], n: f.params.length, m: given });
    }

    const start = di === 0 ? new Set() : new Set([...globals, ...signature(d).params]);
    scan(d.body, start, 0);
  });
  return out;
}

const stripCond = (t) => (t || '').replace(/^\s*while\b\s*/i, '');

function analyserOn() {
  try { return localStorage.getItem(ANALYSER_KEY) === '1'; } catch (e) { return false; }
}

function toggleAnalyser() {
  try { localStorage.setItem(ANALYSER_KEY, analyserOn() ? '0' : '1'); } catch (e) { /* ignore */ }
  renderAnalysis();
}

function renderAnalysis() {
  const on = analyserOn();
  const box = $('#analyser');
  box.hidden = !on || !project;
  document.querySelectorAll('[data-action="analyse"]').forEach((b) => b.setAttribute('aria-pressed', String(on)));
  if (box.hidden) return;
  let found = [];
  try { found = analyseProject().filter((w) => w.diagram === project.active); } catch (e) { found = []; }
  const list = $('#anaList');
  list.replaceChildren();
  if (!found.length) {
    const li = document.createElement('li');
    li.className = 'ok';
    li.textContent = tr('ana.ok');
    list.append(li);
    return;
  }
  found.forEach((w) => {
    const li = document.createElement('li');
    const node = w.id && find(w.id)?.node;
    li.textContent = node ? `${(node.text || tr(`el.${node.type}.name`)).split('\n')[0]}: ${w.msg}` : w.msg;
    if (w.id) {
      li.tabIndex = 0;
      li.onclick = () => {
        select(w.id);
        document.querySelector(`#diagram .el[data-id="${w.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      };
      li.onkeydown = (e) => { if (e.key === 'Enter') li.onclick(); };
    }
    list.append(li);
  });
}
