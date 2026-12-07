'use strict';

/* =========================================================
   .nsd files (the XML format of the original Structorizer).
   Open: every diagram of the file is added to the project as a new tab
   (a "program" becomes the main diagram when the project is still empty).
   Save: the current diagram is written as one .nsd file.
   Texts use the original's conventions: "<-" for assignment, a repeat loop
   holds its "until" condition, a for loop "for i <- 1 to 10 step 2".
   Uses globals from app.js / codegen.js.
   ========================================================= */

/* The original stores the lines of a text as "line 1","line 2" (quotes doubled inside). */
function parseCommaText(s) {
  if (!s) return [];
  const out = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === '"') {
      let cur = '';
      i++;
      while (i < s.length) {
        if (s[i] === '"' && s[i + 1] === '"') { cur += '"'; i += 2; } else if (s[i] === '"') { i++; break; } else cur += s[i++];
      }
      out.push(cur);
      while (i < s.length && s[i] !== ',') i++;
      i++;
    } else {
      const j = s.indexOf(',', i);
      out.push(s.slice(i, j < 0 ? s.length : j));
      i = j < 0 ? s.length : j + 1;
    }
  }
  return out;
}

const commaText = (lines) => lines.map((l) => `"${l.replace(/"/g, '""')}"`).join(',');
const xmlAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');

/* ---------------- import ---------------- */

function nsdToProject(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('xml');
  const roots = [...doc.getElementsByTagName('root')].filter((r) => !r.parentElement || r.parentElement.tagName !== 'qPara');
  if (!roots.length) throw new Error('format');
  return roots.map((r) => ({
    name: parseCommaText(r.getAttribute('text')).join(' ').trim() || tr('diagram.main'),
    program: (r.getAttribute('type') || 'program') === 'program',
    comment: parseCommaText(r.getAttribute('comment')).join('\n'),
    body: nsdChildren(childTag(r, 'children')),
  }));
}

const childTag = (el, name) => [...(el?.children || [])].find((c) => c.tagName === name);
const childTags = (el, name) => [...(el?.children || [])].filter((c) => c.tagName === name);

function nsdChildren(container) {
  return [...(container?.children || [])].map(nsdElement).filter(Boolean);
}

/** Text from the original's syntax: "<-" and ":=" stay (the editor understands both). */
const nsdText = (el) => parseCommaText(el.getAttribute('text')).join('\n');

function nsdElement(el) {
  const tag = el.tagName;
  const base = (type, text) => {
    const n = { id: uid(), type, text, auto: false };
    const comment = parseCommaText(el.getAttribute('comment')).join('\n').trim();
    if (comment) n.comment = comment;
    const color = (el.getAttribute('color') || '').toLowerCase();
    if (color && color !== 'ffffff') n.color = color;
    if (el.getAttribute('disabled') === '1') n.disabled = true;
    return n;
  };
  switch (tag) {
    case 'instruction': return base('instruction', nsdText(el));
    case 'call': return base('call', nsdText(el));
    case 'jump': return base('jump', nsdText(el) || 'break');
    case 'alternative': {
      const n = base('if', nsdText(el).replace(/^\s*if\b\s*/i, ''));
      n.yes = nsdChildren(childTag(el, 'qTrue'));
      n.no = nsdChildren(childTag(el, 'qFalse'));
      return n;
    }
    case 'case': {
      const lines = parseCommaText(el.getAttribute('text'));
      const n = base('switch', (lines[0] || '').replace(/^\s*case\b\s*/i, ''));
      const bodies = childTags(el, 'qCase').map(nsdChildren);
      const labels = lines.slice(1);
      n.cases = labels.map((label, i) => ({ label, body: bodies[i] || [] }));
      // "%" as the last label: no default branch in the original; this editor always has one
      const last = n.cases[n.cases.length - 1];
      if (!last || last.label.trim() === '%') {
        if (last) n.cases.pop();
        n.cases.push({ label: tr('case.default'), auto: true, body: (last && last.body) || [] });
      } else if (!isDefault(last)) {
        // in the original the last branch is always the default one, whatever its label says
        Object.assign(last, { label: tr('case.default'), auto: true });
      }
      if (n.cases.length < 2) n.cases.unshift({ label: '1', body: [] });
      return n;
    }
    case 'for': {
      const style = el.getAttribute('style');
      const v = el.getAttribute('counterVar');
      let text = nsdText(el);
      if (style === 'COUNTER' && v) {
        const step = (el.getAttribute('stepConst') || '1').trim();
        text = `${v} <- ${el.getAttribute('startValue')} to ${el.getAttribute('endValue')}${step && step !== '1' ? ` step ${step}` : ''}`;
      } else {
        text = text.replace(/^\s*(?:for\s*each|foreach|for)\b\s*/i, '');
      }
      const n = base('for', text);
      n.body = nsdChildren(childTag(el, 'qFor'));
      return n;
    }
    case 'while': {
      const n = base('while', nsdText(el).replace(/^\s*while\b\s*/i, ''));
      n.body = nsdChildren(childTag(el, 'qWhile'));
      return n;
    }
    case 'repeat': {
      const cond = nsdText(el).replace(/^\s*until\b\s*/i, '');
      const n = base('dowhile', `until ${cond}`);
      n.body = nsdChildren(childTag(el, 'qRepeat'));
      return n;
    }
    case 'forever': {
      const n = base('forever', '');
      n.body = nsdChildren(childTag(el, 'qForever'));
      return n;
    }
    case 'try': {
      const n = base('try', nsdText(el) || 'e');
      n.body = nsdChildren(childTag(el, 'qTry'));
      n.catch = nsdChildren(childTag(el, 'qCatch'));
      n.fin = nsdChildren(childTag(el, 'qFinally'));
      return n;
    }
    case 'parallel': {
      const n = base('parallel', '');
      n.threads = childTags(el, 'qPara').map((q) => {
        const root = childTag(q, 'root');
        return nsdChildren(root ? childTag(root, 'children') : q);
      });
      while (n.threads.length < 2) n.threads.push([]);
      return n;
    }
    default: return null;
  }
}

/** Add the diagrams of an .nsd file to the project (as in the Arranger of the original). */
function importNsd(xml) {
  const diagrams = nsdToProject(xml);
  const empty = !project || (project.diagrams.length === 1 && !project.diagrams[0].body.length);
  if (!project) newProject(diagrams[0].name);
  snapshot();
  diagrams.forEach((d, i) => {
    const entry = { name: d.name, auto: false, body: d.body };
    if (d.comment) entry.comment = d.comment;
    if (empty && i === 0 && d.program) {
      project.diagrams[0] = entry;
      if (project.auto) { project.title = d.name; project.auto = false; }
    } else project.diagrams.push(entry);
  });
  project.active = empty && diagrams[0].program ? 0 : project.diagrams.length - diagrams.length;
  selectedId = null;
  extentId = null;
  commit();
  if (!empty || !diagrams[0].program) message(tr('msg.nsdImported', { n: diagrams.length }));
}

/* ---------------- export ---------------- */

function nsdAttrs(n) {
  const comment = n.comment ? commaText(n.comment.split('\n')) : '';
  return `comment="${xmlAttr(comment)}" color="${n.color || 'ffffff'}" disabled="${n.disabled ? 1 : 0}"`;
}

function nsdList(list, ind, tag) {
  const p = '\t'.repeat(ind);
  const inner = list.map((n) => nsdNode(n, ind + 1)).join('');
  return `${p}<${tag}>\n${inner}${p}</${tag}>\n`;
}

const nsdTextAttr = (t) => xmlAttr(commaText((t || '').split('\n')));

function nsdNode(n, ind) {
  const p = '\t'.repeat(ind);
  const text = n.auto && !['for', 'jump'].includes(n.type) ? '' : n.text;
  switch (n.type) {
    case 'instruction':
    case 'call':
    case 'jump':
      return `${p}<${n.type} text="${nsdTextAttr(text)}" ${nsdAttrs(n)}${n.type === 'instruction' ? ' rotated="0"' : ''}></${n.type}>\n`;
    case 'if':
      return `${p}<alternative text="${nsdTextAttr(text)}" ${nsdAttrs(n)}>\n${nsdList(n.yes, ind + 1, 'qTrue')}${nsdList(n.no, ind + 1, 'qFalse')}${p}</alternative>\n`;
    case 'switch': {
      const labels = n.cases.map((c) => (isDefault(c) && c === n.cases[n.cases.length - 1] ? 'default' : c.label));
      const body = n.cases.map((c) => nsdList(c.body, ind + 1, 'qCase')).join('');
      return `${p}<case text="${xmlAttr(commaText([text, ...labels]))}" ${nsdAttrs(n)}>\n${body}${p}</case>\n`;
    }
    case 'for': {
      const f = parseFor(n.text);
      let attrs = '';
      let t = n.text;
      if (f?.kind === 'range') {
        t = `for ${f.v} <- ${f.from} to ${f.to}${f.step !== '1' ? ` step ${f.step}` : ''}`;
        attrs = `counterVar="${xmlAttr(f.v)}" startValue="${xmlAttr(f.from)}" endValue="${xmlAttr(f.to)}" stepConst="${xmlAttr(f.step)}" style="COUNTER"`;
      } else if (f?.kind === 'in') {
        t = `foreach ${f.v} in ${f.iter}`;
        attrs = `counterVar="${xmlAttr(f.v)}" startValue="" stepConst="" style="TRAVERSAL" insep="in"`;
      } else {
        attrs = 'style="FREETEXT"';
      }
      return `${p}<for text="${nsdTextAttr(t)}" ${attrs} ${nsdAttrs(n)}>\n${nsdList(n.body, ind + 1, 'qFor')}${p}</for>\n`;
    }
    case 'while':
      return `${p}<while text="${nsdTextAttr(text)}" ${nsdAttrs(n)}>\n${nsdList(n.body, ind + 1, 'qWhile')}${p}</while>\n`;
    case 'dowhile': {
      // the original only has repeat-until: "while c" becomes "until not (c)"
      const u = untilText(n);
      const t = u !== null ? u : text ? `not (${text})` : '';
      return `${p}<repeat text="${nsdTextAttr(t)}" ${nsdAttrs(n)}>\n${nsdList(n.body, ind + 1, 'qRepeat')}${p}</repeat>\n`;
    }
    case 'forever':
      return `${p}<forever ${nsdAttrs(n)}>\n${nsdList(n.body, ind + 1, 'qForever')}${p}</forever>\n`;
    case 'try':
      return `${p}<try text="${nsdTextAttr(text)}" ${nsdAttrs(n)}>\n${nsdList(n.body, ind + 1, 'qTry')}${nsdList(n.catch, ind + 1, 'qCatch')}${nsdList(n.fin, ind + 1, 'qFinally')}${p}</try>\n`;
    case 'parallel':
      return `${p}<parallel text="${nsdTextAttr(String(n.threads.length))}" ${nsdAttrs(n)}>\n${n.threads.map((t) => nsdList(t, ind + 1, 'qPara')).join('')}${p}</parallel>\n`;
  }
  return '';
}

function diagramToNsd(d, isMain) {
  const today = new Date().toISOString().slice(0, 10);
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + `<root xmlns:nsd="https://structorizer.fisch.lu" version="3.32" preRepeat="until" postFor="to" preReturn="return" postForIn="in" preWhile="while" output="OUTPUT" input="INPUT" preFor="for" preExit="exit" preLeave="leave" ignoreCase="true" preForIn="foreach" stepFor="step" created="${today}" changed="${today}" text="${nsdTextAttr(d.name)}" comment="${xmlAttr(d.comment ? commaText(d.comment.split('\n')) : '')}" color="ffffff" type="${isMain ? 'program' : 'sub'}" style="nice">\n`
    + nsdList(d.body, 1, 'children')
    + '</root>\n';
}

function saveNsd() {
  if (!project) return;
  const d = diagram();
  const xml = diagramToNsd(d, project.active === 0);
  const name = (signature(d).name || 'diagram').replace(/[\\/:*?"<>|]+/g, '_');
  download(new Blob([xml], { type: 'application/xml' }), `${name}.nsd`);
}
