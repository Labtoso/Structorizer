'use strict';

// Native <select> lists look different in every browser. Each select gets a button and a list
// in the app's own menu style; the select stays in the DOM (hidden) and keeps the value.
(() => {
  const chevron = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const check = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.2 5.8 10 11 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const popover = typeof HTMLElement.prototype.showPopover === 'function';
  let openOne = null;

  function enhance(select) {
    if (select.dataset.enhanced) return;
    select.dataset.enhanced = '1';
    const wrap = document.createElement('span');
    wrap.className = 'cselect';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cselect-button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = '<span class="cselect-value"></span>' + chevron;
    const list = document.createElement('div');
    list.className = 'cselect-list';
    list.setAttribute('role', 'listbox');
    if (popover) list.popover = 'manual';
    select.before(wrap);
    wrap.append(select, button, list);
    select.classList.add('cselect-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    if (select.id) {
      const label = document.querySelector(`label[for="${select.id}"]`) || select.closest('label');
      if (label) label.addEventListener('click', e => { if (e.target === label || !wrap.contains(e.target)) { e.preventDefault(); button.focus(); } });
    }

    const sync = () => {
      const option = select.selectedOptions[0];
      button.querySelector('.cselect-value').textContent = option ? option.textContent : '';
      button.disabled = select.disabled;
    };

    function build() {
      list.replaceChildren(...[...select.options].map((option, index) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.setAttribute('role', 'option');
        item.dataset.index = index;
        item.disabled = option.disabled;
        const active = index === select.selectedIndex;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', active);
        item.innerHTML = `<span></span><small></small>${check}`;
        item.firstChild.textContent = option.textContent;
        item.children[1].textContent = option.dataset.hint || '';
        return item;
      }));
    }

    function place() {
      const r = button.getBoundingClientRect();
      list.style.minWidth = r.width + 'px';
      const height = list.offsetHeight;
      const below = innerHeight - r.bottom - 8;
      const top = height > below && r.top > below ? r.top - height - 6 : r.bottom + 6;
      list.style.top = Math.max(8, top) + 'px';
      list.style.left = Math.min(r.left, innerWidth - list.offsetWidth - 8) + 'px';
    }

    function open() {
      if (button.disabled) return;
      if (openOne) openOne();
      build();
      wrap.classList.add('open');
      button.setAttribute('aria-expanded', 'true');
      if (popover) list.showPopover();
      place();
      (list.querySelector('.active') || list.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
      openOne = close;
    }

    function close(focusButton) {
      if (!wrap.classList.contains('open')) return;
      wrap.classList.remove('open');
      button.setAttribute('aria-expanded', 'false');
      if (popover && list.matches(':popover-open')) list.hidePopover();
      if (openOne === close) openOne = null;
      if (focusButton) button.focus({ preventScroll: true });
    }

    function choose(index) {
      if (index !== select.selectedIndex) {
        select.selectedIndex = index;
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sync();
      close(true);
    }

    button.addEventListener('click', () => wrap.classList.contains('open') ? close() : open());
    button.addEventListener('keydown', e => {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); open(); }
    });
    list.addEventListener('click', e => {
      const item = e.target.closest('button[data-index]');
      if (item && !item.disabled) choose(Number(item.dataset.index));
    });
    list.addEventListener('keydown', e => {
      const items = [...list.querySelectorAll('button:not(:disabled)')];
      const at = items.indexOf(document.activeElement);
      let next = null;
      if (e.key === 'ArrowDown') next = items[Math.min(items.length - 1, at + 1)];
      else if (e.key === 'ArrowUp') next = items[Math.max(0, at - 1)];
      else if (e.key === 'Home') next = items[0];
      else if (e.key === 'End') next = items[items.length - 1];
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      else if (e.key === 'Tab') { close(); return; }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); document.activeElement.click(); return; }
      else return;
      e.preventDefault();
      e.stopPropagation();
      next?.focus();
    });

    select.addEventListener('change', sync);
    // Translations replace the option texts; keep the button label in step.
    new MutationObserver(sync).observe(select, { subtree: true, childList: true, characterData: true, attributes: true });
    // Setting select.value from code fires no event, so look again whenever the select's dialog opens.
    const dialog = select.closest('dialog');
    if (dialog) new MutationObserver(() => { if (dialog.open) sync(); else close(); }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
    sync();
  }

  document.addEventListener('pointerdown', e => {
    if (openOne && !e.target.closest('.cselect')) openOne();
  }, true);
  addEventListener('resize', () => openOne && openOne());
  document.addEventListener('scroll', e => { if (openOne && !e.target.closest?.('.cselect-list')) openOne(); }, true);

  const run = () => document.querySelectorAll('select').forEach(enhance);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  window.enhanceSelects = run;
})();
