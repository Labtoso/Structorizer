'use strict';

/* .nsd files (XML of the original Structorizer). Every diagram in the file becomes a new tab;
   a "program" becomes the main diagram if the project is still empty.
   Texts: "<-" for assignment, repeat loops hold "until …", for loops "for i <- 1 to 10 step 2". */

// lines are stored as "line 1","line 2" with quotes doubled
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

// import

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

// "<-" and ":=" stay, the editor understands both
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
      // "%" as last label means no default branch; we always have one
      const last = n.cases[n.cases.length - 1];
      if (!last || last.label.trim() === '%') {
        if (last) n.cases.pop();
        n.cases.push({ label: tr('case.default'), auto: true, body: (last && last.body) || [] });
      } else if (!isDefault(last)) {
        // the last branch is the default, whatever its label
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
