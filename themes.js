(() => {
  const key = 'structorizer.appearance';
  const oledKey = 'structorizer.oled';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const options = ['system', 'studio', 'midnight', 'lagoon', 'orchid', 'ember'];
  // Themes that can be switched to pure black (OLED mode)
  const dark = ['system-dark', 'midnight', 'ember'];
  let chosen = 'system';
  let oled = false;
  try {
    const stored = localStorage.getItem(key);
    oled = localStorage.getItem(oledKey) === 'true';
    if (options.includes(stored)) chosen = stored;
    else if (stored === 'oled') {
      // The former OLED theme is now Midnight with OLED mode on.
      chosen = 'midnight';
      oled = true;
      localStorage.setItem(key, chosen);
      localStorage.setItem(oledKey, 'true');
    }
  } catch { /* Storage can be disabled. */ }

  const resolve = choice => choice === 'system' ? (system.matches ? 'system-dark' : 'system-light') : choice;
  const setOled = (element, theme) => {
    if (oled && dark.includes(theme)) element.dataset.oled = '';
    else delete element.dataset.oled;
  };

  function apply() {
    const root = document.documentElement;
    const theme = resolve(chosen);
    root.dataset.theme = theme;
    setOled(root, theme);
    document.querySelectorAll('[data-choice]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.choice === chosen));
      button.dataset.theme = resolve(button.dataset.choice);
      setOled(button, button.dataset.theme);
    });
    const toggle = document.getElementById('oledToggle');
    if (toggle) {
      const available = dark.includes(theme);
      toggle.checked = oled;
      toggle.disabled = !available;
      toggle.closest('.oled-option').classList.toggle('unavailable', !available);
    }
    const color = getComputedStyle(root).getPropertyValue('--surface').trim();
    if (color) document.querySelector('meta[name="theme-color"]').content = color;
  }

  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    const dialog = document.getElementById('appearance');
    for (const opener of document.querySelectorAll('.appearance-open')) {
      opener.addEventListener('click', () => {
        dialog.showModal();
        dialog.querySelector('[aria-pressed="true"]').focus();
      });
    }
    dialog.addEventListener('click', event => {
      const button = event.target.closest('[data-choice]');
      if (!button) return;
      chosen = button.dataset.choice;
      try { localStorage.setItem(key, chosen); } catch { /* Keep this session's choice. */ }
      apply();
    });
    document.getElementById('oledToggle').addEventListener('change', event => {
      oled = event.target.checked;
      try { localStorage.setItem(oledKey, String(oled)); } catch { /* Keep this session's choice. */ }
      apply();
    });
    apply();
  });
})();
