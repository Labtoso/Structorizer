/* Design: light or dark mode, an accent colour (a preset or any colour from the picker)
   and the canvas background. Dark mode always uses the same very dark grey.
   Stored in localStorage; runs before the page is drawn so nothing flashes. */
(() => {
  const KEY = 'structorizer.design';
  const PRESETS = [
    { name: 'Studio', color: '#4154be' }, { name: 'Midnight', color: '#7776d9' },
    { name: 'Lagoon', color: '#007366' }, { name: 'Orchid', color: '#963b83' },
    { name: 'Ember', color: '#b85c34' }, { name: 'Slate', color: '#446671' },
    { name: 'Forest', color: '#297854' }, { name: 'Ruby', color: '#c0364a' },
  ];
  const BACKGROUNDS = ['plain', 'dots', 'grid', 'paper', 'iso', 'aurora'];
  const system = matchMedia('(prefers-color-scheme: dark)');

  let state = { mode: 'system', accent: '#4154be', bg: 'dots' };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) state = { ...state, ...saved };
    else { // earlier versions stored a theme name
      const old = localStorage.getItem('structorizer.appearance');
      const map = { studio: ['light', '#4154be'], midnight: ['dark', '#7776d9'], lagoon: ['light', '#007366'], orchid: ['light', '#963b83'], ember: ['dark', '#b85c34'], oled: ['dark', '#297854'] };
      if (map[old]) state = { ...state, mode: map[old][0], accent: map[old][1] };
    }
  } catch { /* storage can be disabled */ }

  if (state.bg === 'lines') state.bg = 'paper'; // "lined" was replaced by the paper texture
  if (!BACKGROUNDS.includes(state.bg)) state.bg = 'dots';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* keep for this session */ } };

  /* ---------- colour helpers ---------- */
  const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgbToHex = (r, g, b) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  function hsvToHex(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return rgbToHex(f(5) * 255, f(3) * 255, f(1) * 255);
  }
  function hexToHsv(hex) {
    const [r, g, b] = hexToRgb(hex).map((x) => x / 255);
    const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, max ? d / max : 0, max];
  }
  const luminance = (hex) => {
    const c = hexToRgb(hex).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const validHex = (s) => /^#[0-9a-f]{6}$/i.test(s);

  function apply() {
    const root = document.documentElement;
    const dark = state.mode === 'dark' || (state.mode === 'system' && system.matches);
    root.dataset.mode = dark ? 'dark' : 'light';
    root.dataset.bg = BACKGROUNDS.includes(state.bg) ? state.bg : 'dots';
    root.style.setProperty('--brand', state.accent);
    // text on accent-coloured buttons stays readable for light custom colours too
    root.style.setProperty('--on-accent', luminance(state.accent) > 0.45 ? '#16181c' : '#ffffff');
    const surface = getComputedStyle(root).getPropertyValue('--surface').trim();
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && surface) meta.content = surface;
    syncDialog();
  }

  /* ---------- dialog ---------- */
  let picker = null;

  function syncDialog() {
    const dlg = document.getElementById('appearance');
    if (!dlg) return;
    dlg.querySelectorAll('[data-mode-choice]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modeChoice === state.mode)));
    dlg.querySelectorAll('[data-bg]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bg === state.bg)));
    const preset = PRESETS.some((p) => p.color === state.accent.toLowerCase());
    dlg.querySelectorAll('[data-accent]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.accent === state.accent.toLowerCase())));
    const custom = dlg.querySelector('.accent-custom');
    if (custom) {
      custom.setAttribute('aria-pressed', String(!preset));
      custom.style.setProperty('--swatch', preset ? '' : state.accent);
    }
    if (picker) picker.sync();
  }

  function setAccent(hex) {
    state.accent = hex.toLowerCase();
    save();
    apply();
  }

  /** Colour picker: saturation / brightness field, hue bar and a hex field. */
  function buildPicker(box) {
    const field = box.querySelector('.cp-field');
    const fieldDot = field.querySelector('i');
    const hue = box.querySelector('.cp-hue');
    const hueDot = hue.querySelector('i');
    const hexInput = box.querySelector('.cp-hex');
    const preview = box.querySelector('.cp-preview');
    let [h, s, v] = hexToHsv(state.accent);

    function draw(push) {
      const hex = hsvToHex(h, s, v);
      field.style.setProperty('--hue', `hsl(${h} 100% 50%)`);
      fieldDot.style.left = `${s * 100}%`;
      fieldDot.style.top = `${(1 - v) * 100}%`;
      hueDot.style.left = `${(h / 360) * 100}%`;
      preview.style.background = hex;
      if (document.activeElement !== hexInput) hexInput.value = hex;
      if (push) setAccent(hex);
    }
    function drag(el, onMove) {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        const move = (ev) => {
          const r = el.getBoundingClientRect();
          onMove(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)));
          draw(true);
        };
        move(e);
        el.onpointermove = move;
        el.onpointerup = () => { el.onpointermove = null; };
      });
    }
    drag(field, (x, y) => { s = x; v = 1 - y; });
    drag(hue, (x) => { h = x * 360; });
    field.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.1 : 0.02;
      if (e.key === 'ArrowLeft') s = Math.max(0, s - step); else if (e.key === 'ArrowRight') s = Math.min(1, s + step);
      else if (e.key === 'ArrowUp') v = Math.min(1, v + step); else if (e.key === 'ArrowDown') v = Math.max(0, v - step); else return;
      e.preventDefault(); draw(true);
    });
    hue.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 30 : 5;
      if (e.key === 'ArrowLeft') h = (h + 360 - step) % 360; else if (e.key === 'ArrowRight') h = (h + step) % 360; else return;
      e.preventDefault(); draw(true);
    });
    hexInput.addEventListener('input', () => {
      let t = hexInput.value.trim();
      if (!t.startsWith('#')) t = `#${t}`;
      if (/^#[0-9a-f]{3}$/i.test(t)) t = `#${[...t.slice(1)].map((c) => c + c).join('')}`;
      if (!validHex(t)) return;
      [h, s, v] = hexToHsv(t);
      draw(false);
      setAccent(t);
    });
    hexInput.addEventListener('blur', () => draw(false));
    draw(false);
    return { sync() { if (hsvToHex(h, s, v) !== state.accent) { [h, s, v] = hexToHsv(state.accent); draw(false); } } };
  }

  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    const dlg = document.getElementById('appearance');
    const presets = dlg.querySelector('.accent-presets');
    PRESETS.forEach((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'accent-swatch';
      b.dataset.accent = p.color;
      b.title = p.name;
      b.setAttribute('aria-label', p.name);
      b.style.setProperty('--swatch', p.color);
      presets.append(b);
    });
    const custom = document.createElement('button');
    custom.type = 'button';
    custom.className = 'accent-swatch accent-custom';
    custom.dataset.i18nTitle = 'appearance.custom';
    presets.append(custom);

    picker = buildPicker(dlg.querySelector('.color-picker'));
    for (const opener of document.querySelectorAll('.appearance-open')) {
      opener.addEventListener('click', () => { dlg.showModal(); dlg.querySelector('[data-mode-choice][aria-pressed="true"]')?.focus(); });
    }
    dlg.addEventListener('click', (e) => {
      const mode = e.target.closest('[data-mode-choice]');
      const bg = e.target.closest('[data-bg]');
      const accent = e.target.closest('[data-accent]');
      if (mode) state.mode = mode.dataset.modeChoice;
      else if (bg) state.bg = bg.dataset.bg;
      else if (accent) state.accent = accent.dataset.accent;
      else if (e.target.closest('.accent-custom')) { dlg.querySelector('.cp-hex').focus(); return; }
      else return;
      save();
      apply();
    });
    apply();
  });
})();
