// moves settings from old releases out of cookies and expires those cookies
(() => {
  const preferences = new Map([
    ['structorizer_lang', 'structorizer.language'],
    ['projectTitle', 'projectTitle'], ['projectTtile', 'projectTitle'],
    ['structCode', 'structCode'], ['structCodeReOpen', 'structCodeReOpen'],
  ]);
  const obsolete = new Set([...preferences.keys(), '_ga', '_ga_J8R18F1LH0', 'userKey', 'googtrans']);
  const directory = new URL('.', document.currentScript.src).pathname;
  try {
    for (const entry of document.cookie.split(/;\s*/)) {
      const separator = entry.indexOf('=');
      if (separator < 0) continue;
      const name = entry.slice(0, separator);
      if (!obsolete.has(name)) continue;
      const key = preferences.get(name);
      if (key) {
        try {
          if (localStorage.getItem(key) === null) localStorage.setItem(key, entry.slice(separator + 1));
        } catch { /* ignore */ }
      }
      const domains = ['', '; Domain=' + location.hostname];
      // may have been set on the parent domain
      if (location.hostname === 'struct.labtoso.de' && (name.startsWith('_ga') || name === 'googtrans')) {
        domains.push('; Domain=labtoso.de');
      }
      for (const path of new Set(['/', directory, directory + 'legacy/'])) {
        for (const domain of domains) document.cookie = name + '=; Max-Age=0; Path=' + path + domain;
      }
    }
  } catch { /* ignore */ }
  try {
    localStorage.removeItem('structorizer-consent');
    localStorage.removeItem('structorizer-consent-at');
  } catch { /* ignore */ }
})();
