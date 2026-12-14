// ============================================================================
// NARIUS By Abhinash - global floating calculator
// A small, movable, resizable calculator that lives on every protected page.
// Position, size and open state are stored per user on this device only; it
// never reads or writes business data and never interferes with billing forms.
// ============================================================================

(function () {
  'use strict';

  const STORAGE_PREFIX = 'narius_calculator_v1';
  const MIN_WIDTH = 230;
  const MIN_HEIGHT = 300;
  const DEFAULT_WIDTH = 300;
  const DEFAULT_HEIGHT = 380;

  const state = {
    open: false,
    left: null,
    top: null,
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    z: 118
  };

  // Calculator engine state.
  let display = '0';
  let accumulator = null;
  let operator = null;
  let waitingForOperand = false;
  let hasError = false;

  let root = null;
  let toggleButton = null;
  let displayEl = null;
  let expressionEl = null;
  let saveTimer = null;
  let zCounter = 118;
  let drag = null;
  let resize = null;
  let mounted = false;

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
      state.open = saved.open === true;
      state.width = Math.max(MIN_WIDTH, Number(saved.width) || DEFAULT_WIDTH);
      state.height = Math.max(MIN_HEIGHT, Number(saved.height) || DEFAULT_HEIGHT);
      state.left = Number.isFinite(Number(saved.left)) && saved.left !== null ? Number(saved.left) : null;
      state.top = Number.isFinite(Number(saved.top)) && saved.top !== null ? Number(saved.top) : null;
      state.z = Math.max(101, Math.min(145, Number(saved.z) || state.z));
      zCounter = state.z;
    } catch (_) {}
  }

  function saveNow() {
    try {
      localStorage.setItem(storageKey(), JSON.stringify({
        open: state.open,
        width: state.width,
        height: state.height,
        left: state.left,
        top: state.top,
        z: state.z
      }));
    } catch (_) {}
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  }

  function clampToViewport() {
    const margin = 8;
    const availableWidth = Math.max(MIN_WIDTH, window.innerWidth - margin * 2);
    const availableHeight = Math.max(MIN_HEIGHT, window.innerHeight - margin * 2);
    state.width = Math.min(state.width, availableWidth);
    state.height = Math.min(state.height, availableHeight);
    if (state.left == null) state.left = margin;
    if (state.top == null) state.top = window.innerHeight - state.height - 18;
    state.left = Math.max(margin, Math.min(state.left, window.innerWidth - state.width - margin));
    state.top = Math.max(margin, Math.min(state.top, window.innerHeight - state.height - margin));
  }

  function bringToFront() {
    // Above page cards and the POS cart sheet, below dialogs (z-index 150).
    zCounter = Math.min(145, Math.max(zCounter + 1, 119));
    state.z = zCounter;
    if (root) root.style.zIndex = String(state.z);
  }

  function applyLayout() {
    if (!root) return;
    clampToViewport();
    root.style.width = state.width + 'px';
    root.style.height = state.height + 'px';
    root.style.left = state.left + 'px';
    root.style.top = state.top + 'px';
    root.style.zIndex = String(state.z);
    root.hidden = !state.open;
    if (toggleButton) {
      toggleButton.classList.toggle('is-active', state.open);
      toggleButton.setAttribute('aria-expanded', state.open ? 'true' : 'false');
    }
  }

  function setOpen(open) {
    state.open = open;
    if (open) bringToFront();
    applyLayout();
    if (open) {
      render();
      const target = displayEl || root;
      if (target) {
        try { target.focus({ preventScroll: true }); } catch (_) {}
      }
    }
    saveNow();
  }

  // ------------------------------------------------------------- calculator

  function formatNumber(value) {
    if (!Number.isFinite(value)) return '';
    const rounded = Number(value.toPrecision(12));
    const text = String(rounded);
    if (text.length <= 14) return text;
    return rounded.toExponential(6).replace(/\.?0+e/, 'e');
  }

  function expressionText() {
    if (accumulator == null || !operator) return '';
    return formatNumber(accumulator) + ' ' + operator;
  }

  function updateDisplayClasses() {
    if (!displayEl) return;
    displayEl.classList.toggle('is-long', display.length > 9);
    displayEl.classList.toggle('is-xlong', display.length > 13);
  }

  function render() {
    if (displayEl) displayEl.textContent = display;
    if (expressionEl) expressionEl.textContent = hasError ? 'Error' : expressionText();
    updateDisplayClasses();
  }

  function resetAll() {
    display = '0';
    accumulator = null;
    operator = null;
    waitingForOperand = false;
    hasError = false;
    render();
  }

  function fail() {
    display = 'Cannot divide by zero';
    accumulator = null;
    operator = null;
    waitingForOperand = true;
    hasError = true;
    render();
  }

  function calculate(a, b, op) {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '×': return a * b;
      case '÷': return b === 0 ? null : a / b;
      default: return b;
    }
  }

  function inputDigit(digit) {
    if (hasError) resetAll();
    if (waitingForOperand) {
      display = digit;
      waitingForOperand = false;
    } else if (display === '0') {
      display = digit;
    } else if (display === '-0') {
      display = '-' + digit;
    } else if (display.replace('-', '').replace('.', '').length < 13) {
      display += digit;
    }
    render();
  }

  function inputDot() {
    if (hasError) resetAll();
    if (waitingForOperand) {
      display = '0.';
      waitingForOperand = false;
    } else if (!display.includes('.')) {
      display += '.';
    }
    render();
  }

  function inputOperator(nextOperator) {
    if (hasError) return;
    const value = Number(display);
    if (!Number.isFinite(value)) return;
    if (operator && waitingForOperand) {
      // Changing the pending operator replaces it.
      operator = nextOperator;
      render();
      return;
    }
    if (accumulator == null) {
      accumulator = value;
    } else if (operator) {
      const result = calculate(accumulator, value, operator);
      if (result == null) return fail();
      accumulator = Number(result.toPrecision(12));
      display = formatNumber(accumulator);
    }
    operator = nextOperator;
    waitingForOperand = true;
    render();
  }

  function inputEquals() {
    if (hasError) return;
    if (!operator || accumulator == null) return;
    const value = Number(display);
    const result = calculate(accumulator, value, operator);
    if (result == null) return fail();
    display = formatNumber(result);
    accumulator = null;
    operator = null;
    waitingForOperand = true;
    render();
  }

  function inputPercent() {
    if (hasError) return;
    const value = Number(display);
    if (!Number.isFinite(value)) return;
    let percentValue = value / 100;
    if (operator && accumulator != null && !waitingForOperand) {
      // 200 + 10% behaves like 200 + 20, matching common desk calculators.
      percentValue = accumulator * (value / 100);
    }
    display = formatNumber(percentValue);
    waitingForOperand = false;
    render();
  }

  function inputBackspace() {
    if (hasError) return resetAll();
    if (waitingForOperand) return;
    if (display.length <= 1 || (display.length === 2 && display.startsWith('-'))) {
      display = '0';
    } else {
      display = display.slice(0, -1);
      if (display === '-' || display === '') display = '0';
    }
    render();
  }

  function toggleSign() {
    if (hasError) resetAll();
    if (waitingForOperand) {
      display = '-0';
      waitingForOperand = false;
    } else if (display !== '0') {
      display = display.startsWith('-') ? display.slice(1) : '-' + display;
    }
    render();
  }

  // --------------------------------------------------------------- markup

  function buildButton() {
    if (document.getElementById('calculator-toggle')) {
      toggleButton = document.getElementById('calculator-toggle');
      return;
    }
    const target = document.querySelector('.pos-workspace-actions') ||
      document.querySelector('.nav-actions');
    if (!target) return;

    toggleButton = document.createElement('button');
    toggleButton.type = 'button';
    toggleButton.id = 'calculator-toggle';
    toggleButton.className = 'btn btn-icon calculator-toggle';
    toggleButton.title = 'Calculator';
    toggleButton.setAttribute('aria-label', 'Open calculator');
    toggleButton.setAttribute('aria-expanded', 'false');
    toggleButton.innerHTML =
      '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="4" y="2.5" width="16" height="19" rx="3"/>' +
      '<path d="M8 7h8M8 11h1M12 11h1M16 11h1M8 15h1M12 15h1M16 15h1M8 19h1M12 19h1M16 19h1"/></svg>';
    toggleButton.addEventListener('click', () => setOpen(!state.open));

    // Sit directly beside the sticky-note icon in whichever header hosts it.
    const sticky = document.getElementById('sticky-note-toggle');
    if (sticky && sticky.parentElement === target) {
      sticky.insertAdjacentElement('afterend', toggleButton);
    } else if (target.classList.contains('pos-workspace-actions')) {
      target.appendChild(toggleButton);
    } else {
      target.insertBefore(toggleButton, target.firstChild);
    }
  }

  function key(label, attrs, extraClass) {
    return '<button type="button" class="calc-key' + (extraClass ? ' ' + extraClass : '') + '" ' +
      attrs + '>' + label + '</button>';
  }

  function buildPanel() {
    if (document.getElementById('calculator')) {
      root = document.getElementById('calculator');
      return;
    }
    root = document.createElement('section');
    root.id = 'calculator';
    root.className = 'narius-calc';
    root.setAttribute('aria-label', 'Calculator');
    root.setAttribute('role', 'dialog');
    root.tabIndex = -1;
    root.hidden = true;
    root.innerHTML =
      '<div class="calc-head" data-drag>' +
      '<span class="calc-title">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="4" y="2.5" width="16" height="19" rx="3"/><path d="M8 7h8M8 11h1M12 11h1M16 11h1M8 15h1M12 15h1M16 15h1M8 19h1M12 19h1M16 19h1"/></svg>' +
      'Calculator</span>' +
      '<div class="calc-controls">' +
      '<button type="button" class="calc-head-btn" data-close aria-label="Close calculator" title="Close">' +
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
      '</button></div></div>' +
      '<div class="calc-body">' +
      '<div class="calc-expression" aria-hidden="true"></div>' +
      '<div class="calc-display" tabindex="0" aria-live="polite" aria-atomic="true" aria-keyshortcuts="0 1 2 3 4 5 6 7 8 9 + - * / % Enter Backspace" title="Type numbers and symbols (+ − × ÷ %), Enter to calculate, Backspace to delete">0</div>' +
      '<div class="calc-keypad">' +
      key('AC', 'data-action="clear" aria-label="Clear"', 'calc-key-fn') +
      key('⌫', 'data-action="backspace" aria-label="Backspace"', 'calc-key-fn') +
      key('%', 'data-action="percent" aria-label="Percentage"', 'calc-key-fn') +
      key('÷', 'data-op="÷" aria-label="Divide"', 'calc-key-op') +
      key('7', 'data-digit="7"') + key('8', 'data-digit="8"') + key('9', 'data-digit="9"') +
      key('×', 'data-op="×" aria-label="Multiply"', 'calc-key-op') +
      key('4', 'data-digit="4"') + key('5', 'data-digit="5"') + key('6', 'data-digit="6"') +
      key('−', 'data-op="-" aria-label="Subtract"', 'calc-key-op') +
      key('1', 'data-digit="1"') + key('2', 'data-digit="2"') + key('3', 'data-digit="3"') +
      key('+', 'data-op="+" aria-label="Add"', 'calc-key-op') +
      key('±', 'data-action="sign" aria-label="Toggle sign"', 'calc-key-sign') +
      key('0', 'data-digit="0"') +
      key('.', 'data-action="decimal" aria-label="Decimal point"') +
      key('=', 'data-action="equals" aria-label="Equals"', 'calc-key-eq') +
      '</div>' +
      '<div class="calc-foot"><span>Type keys · drag · resize</span><span class="calc-brand">NARIUS</span></div>' +
      '</div>' +
      '<div class="calc-resize" data-resize aria-hidden="true"></div>';
    document.body.appendChild(root);

    displayEl = root.querySelector('.calc-display');
    expressionEl = root.querySelector('.calc-expression');

    root.querySelector('[data-close]')?.addEventListener('click', () => setOpen(false));

    root.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const digit = button.dataset.digit;
      const op = button.dataset.op;
      const action = button.dataset.action;
      if (digit != null) inputDigit(digit);
      else if (op) inputOperator(op);
      else if (action === 'clear') resetAll();
      else if (action === 'backspace') inputBackspace();
      else if (action === 'percent') inputPercent();
      else if (action === 'decimal') inputDot();
      else if (action === 'sign') toggleSign();
      else if (action === 'equals') inputEquals();
    });

    root.addEventListener('pointerdown', (event) => {
      bringToFront();
      if (event.target.closest('button, [data-resize]')) return;
      if (!event.target.closest('[data-drag]')) return;
      beginDrag(event);
    });

    root.querySelector('[data-resize]')?.addEventListener('pointerdown', beginResize);

    render();
  }

  // ------------------------------------------------------------- keyboard

  function isEditableTarget(target) {
    if (!target || !target.closest) return false;
    return !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  }

  // Numbers and math symbols work from the physical keyboard while the
  // calculator is open, but never while the cashier is typing in a form field,
  // so billing inputs keep every keystroke.
  function handleKeydown(event) {
    if (!state.open) return;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;

    const target = event.target;
    const inside = !!root && root.contains(target);
    const editable = isEditableTarget(target);

    if (event.key === 'Escape') {
      if (inside || !editable) {
        event.preventDefault();
        setOpen(false);
      }
      return;
    }

    if (editable) return;
    // A dialog above the calculator keeps its own keyboard handling.
    if (document.body.classList.contains('modal-open')) return;
    // Let focused calculator buttons activate with Enter/Space natively.
    if (inside && target.closest && target.closest('button') &&
        (event.key === 'Enter' || event.key === ' ')) return;

    const k = event.key;
    if (/^[0-9]$/.test(k)) {
      event.preventDefault();
      inputDigit(k);
      return;
    }

    const actions = {
      '+': () => inputOperator('+'),
      '-': () => inputOperator('-'),
      '−': () => inputOperator('-'),
      '*': () => inputOperator('×'),
      'x': () => inputOperator('×'),
      'X': () => inputOperator('×'),
      '×': () => inputOperator('×'),
      '/': () => inputOperator('÷'),
      '÷': () => inputOperator('÷'),
      '%': () => inputPercent(),
      '=': () => inputEquals(),
      'Enter': () => inputEquals(),
      'Backspace': () => inputBackspace(),
      'Delete': () => resetAll(),
      'c': () => resetAll(),
      'C': () => resetAll(),
      '.': () => inputDot(),
      ',': () => inputDot()
    };

    const action = actions[k];
    if (action) {
      event.preventDefault();
      action();
    }
  }

  // ----------------------------------------------------------- interactions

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
    document.body.classList.add('calculator-dragging');
    window.addEventListener('pointermove', onDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  function onDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const margin = 8;
    state.left = Math.max(margin, Math.min(
      drag.left + (event.clientX - drag.startX),
      window.innerWidth - state.width - margin
    ));
    state.top = Math.max(margin, Math.min(
      drag.top + (event.clientY - drag.startY),
      window.innerHeight - state.height - margin
    ));
    if (root) {
      root.style.left = state.left + 'px';
      root.style.top = state.top + 'px';
    }
  }

  function endDrag() {
    drag = null;
    document.body.classList.remove('calculator-dragging');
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
    document.body.classList.add('calculator-resizing');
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
    document.body.classList.remove('calculator-resizing');
    window.removeEventListener('pointermove', onResize);
    window.removeEventListener('pointerup', endResize);
    window.removeEventListener('pointercancel', endResize);
    applyLayout();
    saveNow();
  }

  function mount() {
    if (!document.body || mounted) return;
    mounted = true;
    buildButton();
    buildPanel();
    load();
    applyLayout();
    window.addEventListener('resize', () => {
      if (!state.open) return;
      applyLayout();
    });
    document.addEventListener('keydown', handleKeydown);
    window.addEventListener('beforeunload', saveNow);
  }

  window.NariusCalculator = { mount, open: () => setOpen(true), close: () => setOpen(false) };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
