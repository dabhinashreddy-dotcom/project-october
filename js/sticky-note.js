// ============================================================================
// NARIUS By Abhinash - global sticky note
// A small, movable, resizable note that lives on every protected page. It is
// intentionally local-only: nothing is written to Supabase, so it can never
// mix one staff member's note with another's or leak into business records.
// ============================================================================

(function () {
  'use strict';

  const STORAGE_PREFIX = 'narius_sticky_note_v1';
  const MAX_TEXT = 4000;
  const MIN_WIDTH = 220;
  const MIN_HEIGHT = 150;

  const state = {
    open: false,
    minimized: false,
    text: '',
    left: null,
    top: null,
    width: 300,
    height: 240,
    z: 100
  };

  let root = null;
  let toggleButton = null;
  let saveTimer = null;
  let zCounter = 100;
  let drag = null;
  let resize = null;

  function storageKey() {
    let user = '';
    try {
      user = window.getCurrentUserId ? (window.getCurrentUserId() || '') : '';
    } catch (_) {
      user = '';
    }
    return STORAGE_PREFIX + ':' + (user || 'device');
  }

  function load() {
    try {
      const raw = localStorage.getItem(storageKey());
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      state.text = typeof saved.text === 'string' ? saved.text.slice(0, MAX_TEXT) : '';
      state.open = saved.open === true;
      state.minimized = saved.minimized === true;
      state.width = Math.max(MIN_WIDTH, Number(saved.width) || 300);
      state.height = Math.max(MIN_HEIGHT, Number(saved.height) || 240);
      state.left = Number.isFinite(Number(saved.left)) && saved.left !== null ? Number(saved.left) : null;
      state.top = Number.isFinite(Number(saved.top)) && saved.top !== null ? Number(saved.top) : null;
    } catch (_) {}
  }

  function saveNow() {
    try {
      localStorage.setItem(storageKey(), JSON.stringify({
        text: state.text,
        open: state.open,
        minimized: state.minimized,
        width: state.width,
        height: state.height,
        left: state.left,
        top: state.top
      }));
    } catch (_) {}
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 350);
  }

  function clampToViewport() {
    const margin = 8;
    const width = Math.min(state.width, Math.max(MIN_WIDTH, window.innerWidth - margin * 2));
    const height = Math.min(state.height, Math.max(MIN_HEIGHT, window.innerHeight - margin * 2));
    state.width = width;
    state.height = height;
    if (state.left == null) state.left = window.innerWidth - width - 18;
    if (state.top == null) state.top = window.innerHeight - height - 18;
    state.left = Math.max(margin, Math.min(state.left, window.innerWidth - width - margin));
    state.top = Math.max(margin, Math.min(state.top, window.innerHeight - height - margin));
  }

  function applyLayout() {
    if (!root) return;
    clampToViewport();
    root.style.width = state.width + 'px';
    root.style.height = state.minimized ? 'auto' : state.height + 'px';
    root.style.left = state.left + 'px';
    root.style.top = state.top + 'px';
    root.style.zIndex = String(state.z);
    root.classList.toggle('is-minimized', state.minimized);
    root.hidden = !state.open;
    if (toggleButton) {
      toggleButton.classList.toggle('is-active', state.open);
      toggleButton.setAttribute('aria-expanded', state.open ? 'true' : 'false');
    }
  }

  function bringToFront() {
    // Keep the note above page content and the POS cart sheet, but below
    // modals (z-index 150) so a dialog is never covered by a personal note.
    zCounter = Math.min(145, Math.max(zCounter + 1, 101));
    state.z = zCounter;
    if (root) root.style.zIndex = String(state.z);
  }

  function setOpen(open) {
    state.open = open;
    if (open) bringToFront();
    applyLayout();
    if (open) {
      const textarea = root && root.querySelector('textarea');
      if (textarea && !state.minimized) textarea.focus();
    }
    saveNow();
  }

  function buildButton() {
    if (document.getElementById('sticky-note-toggle')) {
      toggleButton = document.getElementById('sticky-note-toggle');
      return;
    }
    const target = document.querySelector('.pos-workspace-actions') ||
      document.querySelector('.nav-actions');
    if (!target) return;

    toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.id = 'sticky-note-toggle';
    toggleButton.className = 'btn btn-icon sticky-note-toggle';
    toggleButton.title = 'Sticky note';
    toggleButton.setAttribute('aria-label', 'Open sticky note');
    toggleButton.setAttribute('aria-expanded', 'false');
    toggleButton.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M4 4h11l5 5v11H4z"/><path d="M15 4v5h5"/><path d="M8 13h8M8 17h5"/></svg>';
    toggleButton.addEventListener('click', () => setOpen(!state.open));

    if (target.classList.contains('pos-workspace-actions')) target.appendChild(toggleButton);
    else target.insertBefore(toggleButton, target.firstChild);
  }

  function buildPanel() {
    if (document.getElementById('sticky-note')) {
      root = document.getElementById('sticky-note');
      return;
    }
    root = document.createElement('section');
    root.id = 'sticky-note';
    root.className = 'sticky-note';
    root.setAttribute('aria-label', 'Sticky note');
    root.hidden = true;
    root.innerHTML =
      '<div class="sticky-note-head" data-drag>' +
      '<span class="sticky-note-title">Sticky note</span>' +
      '<div class="sticky-note-controls">' +
      '<button type="button" class="sticky-note-btn" data-minimize aria-label="Minimize note" title="Minimize">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg></button>' +
      '<button type="button" class="sticky-note-btn" data-close aria-label="Close note" title="Close">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>' +
      '</div></div>' +
      '<div class="sticky-note-body">' +
      '<textarea maxlength="' + MAX_TEXT + '" placeholder="Jot a quick note for this shift…" aria-label="Sticky note text"></textarea>' +
      '</div>' +
      '<div class="sticky-note-foot"><span>Saved on this device</span><span class="sticky-note-count">0</span></div>' +
      '<div class="sticky-note-resize" data-resize aria-hidden="true"></div>';
    document.body.appendChild(root);

    const textarea = root.querySelector('textarea');
    textarea.value = state.text;
    const counter = root.querySelector('.sticky-note-count');
    const updateCount = () => {
      if (counter) counter.textContent = String(textarea.value.length);
    };
    updateCount();

    textarea.addEventListener('input', () => {
      state.text = textarea.value.slice(0, MAX_TEXT);
      updateCount();
      scheduleSave();
    });
    textarea.addEventListener('blur', saveNow);
    textarea.addEventListener('pointerdown', (event) => {
      // Never start a drag from inside the editor.
      event.stopPropagation();
    });

    root.querySelector('[data-minimize]')?.addEventListener('click', () => {
      state.minimized = !state.minimized;
      applyLayout();
      if (!state.minimized) root.querySelector('textarea')?.focus();
      saveNow();
    });
    root.querySelector('[data-close]')?.addEventListener('click', () => setOpen(false));

    root.addEventListener('pointerdown', (event) => {
      if (event.target.closest('textarea, button, [data-resize]')) return;
      bringToFront();
      if (!event.target.closest('[data-drag]')) return;
      beginDrag(event);
    });

    root.addEventListener('pointerdown', bringToFront);

    root.querySelector('[data-resize]')?.addEventListener('pointerdown', beginResize);

    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') setOpen(false);
    });
  }

  function beginDrag(event) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: state.left,
      top: state.top
    };
    document.body.classList.add('sticky-note-dragging');
    window.addEventListener('pointermove', onDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  function onDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const margin = 8;
    state.left = Math.max(margin, Math.min(drag.left + (event.clientX - drag.startX), window.innerWidth - state.width - margin));
    state.top = Math.max(margin, Math.min(drag.top + (event.clientY - drag.startY), window.innerHeight - state.height - margin));
    if (root) {
      root.style.left = state.left + 'px';
      root.style.top = state.top + 'px';
    }
  }

  function endDrag() {
    drag = null;
    document.body.classList.remove('sticky-note-dragging');
    window.removeEventListener('pointermove', onDrag);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    saveNow();
  }

  function beginResize(event) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    bringToFront();
    resize = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      width: state.width,
      height: state.height
    };
    document.body.classList.add('sticky-note-resizing');
    window.addEventListener('pointermove', onResize);
    window.addEventListener('pointerup', endResize);
    window.addEventListener('pointercancel', endResize);
  }

  function onResize(event) {
    if (!resize || event.pointerId !== resize.pointerId) return;
    state.width = Math.max(MIN_WIDTH, Math.min(
      resize.width + (event.clientX - resize.startX),
      window.innerWidth - state.left - 8
    ));
    state.height = Math.max(MIN_HEIGHT, Math.min(
      resize.height + (event.clientY - resize.startY),
      window.innerHeight - state.top - 8
    ));
    if (root) {
      root.style.width = state.width + 'px';
      root.style.height = state.height + 'px';
    }
  }

  function endResize() {
    resize = null;
    document.body.classList.remove('sticky-note-resizing');
    window.removeEventListener('pointermove', onResize);
    window.removeEventListener('pointerup', endResize);
    window.removeEventListener('pointercancel', endResize);
    applyLayout();
    saveNow();
  }

  function mount() {
    if (!document.body) return;
    buildButton();
    buildPanel();
    load();
    if (root) {
      const textarea = root.querySelector('textarea');
      if (textarea && textarea.value !== state.text) textarea.value = state.text;
      const counter = root.querySelector('.sticky-note-count');
      if (counter) counter.textContent = String((textarea ? textarea.value : state.text).length);
    }
    applyLayout();
    window.addEventListener('resize', () => {
      if (!state.open) return;
      applyLayout();
    });
    window.addEventListener('beforeunload', saveNow);
  }

  window.NariusSticky = { mount, open: () => setOpen(true), close: () => setOpen(false) };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
