// ============================================================================
// NARIUS By Abhinash - customer bill page
//
// This page is intentionally a leaf: one bill, one download button, the cafe
// link and the menu button. No dashboard, navigation, login or settings are
// ever exposed here. The token is a 32-character random public token; internal
// bill IDs and customer phone numbers never reach the browser.
// ============================================================================

(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const token = String(params.get('token') || '').trim();
  let data = null;

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fail(message) {
    const receipt = $('receipt');
    if (receipt) receipt.innerHTML = '<div class="customer-bill-error"><h1>Bill unavailable</h1><p>' + esc(message) + '</p></div>';
    const button = $('download-bill');
    if (button) button.disabled = true;
    const error = $('bill-error');
    if (error) {
      error.hidden = false;
      error.textContent = message;
    }
  }

  function safeUrl(value, fallback) {
    try {
      const url = new URL(String(value || ''), location.href);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch (_) {}
    return fallback;
  }

  function displayUrl(value) {
    try {
      const url = new URL(value);
      return url.host.replace(/^www\./, '') + (url.pathname !== '/' ? url.pathname.replace(/\/$/, '') : '');
    } catch (_) {
      return String(value || '');
    }
  }

  // The customer page and the thermal printer must show the same receipt. The
  // print module already owns the exact ticket CSS, so render its document in
  // an iframe instead of keeping a second, drifting stylesheet on this page.
  function mountReceipt(wrap, html, width) {
    const frame = document.createElement('iframe');
    frame.className = 'bill-receipt-frame';
    frame.title = 'Bill receipt';
    frame.setAttribute('scrolling', 'no');
    frame.style.width = width + 'mm';
    frame.style.height = Math.round(width * 5.8) + 'px';

    const fit = () => {
      try {
        const inner = frame.contentDocument;
        if (!inner || !inner.body) return;
        // Measure the content body only. documentElement.scrollHeight is at
        // least the iframe's own viewport, so using it would lock the frame at
        // its initial estimated height and leave a blank strip under the bill.
        const receipt = inner.querySelector('.receipt');
        const height = Math.max(
          inner.body.scrollHeight,
          Math.ceil(inner.body.getBoundingClientRect().height),
          receipt ? Math.ceil(receipt.getBoundingClientRect().height) : 0
        );
        if (height > 0) frame.style.height = Math.ceil(height + 1) + 'px';
      } catch (_) {}
    };

    frame.addEventListener('load', () => {
      fit();
      try {
        const inner = frame.contentDocument;
        inner.querySelectorAll('img').forEach((img) => {
          if (!img.complete) img.addEventListener('load', fit);
        });
        if (inner.fonts && inner.fonts.ready) inner.fonts.ready.then(fit).catch(() => {});
      } catch (_) {}
    });

    frame.srcdoc = html;
    wrap.innerHTML = '';
    wrap.appendChild(frame);
    return frame;
  }

  function render(bill) {
    data = bill;
    const business = bill.business || {};
    const width = Number(business.receipt_width) === 58 ? 58 : 80;
    const businessName = String(business.business_name || '').trim();
    document.title = 'Bill No. ' + bill.bill_no + (businessName ? ' - ' + businessName : '');

    const wrap = $('receipt');
    const html = window.NariusPrint && typeof window.NariusPrint.receiptHtmlWithQr === 'function'
      // get_public_bill omits the raw token from its payload, so re-attach it
      // for the receipt QR block (the token is already in the URL).
      ? window.NariusPrint.receiptHtmlWithQr({ ...bill, business, public_token: token }, null, { width })
      : '';
    if (!html) {
      fail('The receipt could not be built. Reload the page and try again.');
      return;
    }
    const frame = mountReceipt(wrap, html, width);

    const button = $('download-bill');
    if (button) button.disabled = false;

    const cafeUrl = safeUrl(bill.cafe_menu_url, 'https://greatbelgiumwaffle.netlify.app/');
    const cafeLink = $('cafe-url');
    const menuLink = $('view-menu');
    if (cafeLink) {
      cafeLink.href = cafeUrl;
      cafeLink.textContent = displayUrl(cafeUrl);
    }
    if (menuLink) menuLink.href = cafeUrl;

    if (params.get('print') === '1') autoPrint(frame);
    setupFeedback(bill);
  }

  // One short rating per bill. The RPC only accepts the public token, and the
  // owner is the only account able to read the rows back.
  function setupFeedback(bill) {
    const section = $('bill-feedback');
    if (!section) return;
    section.hidden = false;
    const form = $('feedback-form');
    const status = $('feedback-status');

    if (bill.feedback_submitted) {
      if (form) form.hidden = true;
      if (status) {
        status.hidden = false;
        status.textContent = 'Thanks — feedback for this bill was already recorded.';
      }
      return;
    }

    const stars = Array.from(section.querySelectorAll('[data-rating]'));
    const noteWrap = $('feedback-note-wrap');
    const note = $('feedback-note');
    const submit = $('feedback-submit');
    let chosen = 0;

    const choose = (value) => {
      chosen = value;
      stars.forEach((star) => star.classList.toggle('active', Number(star.dataset.rating) <= value));
      if (noteWrap) noteWrap.hidden = false;
      if (submit) submit.disabled = false;
    };

    stars.forEach((star) => star.addEventListener('click', () => choose(Number(star.dataset.rating))));

    submit?.addEventListener('click', async () => {
      if (!chosen) return;
      submit.disabled = true;
      submit.textContent = 'Sending…';
      try {
        await window.db.submitBillFeedback(token, chosen, note ? note.value : '');
        if (form) form.hidden = true;
        if (status) {
          status.hidden = false;
          status.textContent = 'Thank you — your feedback helps us improve.';
        }
      } catch (error) {
        if (status) {
          status.hidden = false;
          status.textContent = 'Could not send feedback: ' + (error.message || 'please try again.');
        }
        submit.disabled = false;
        submit.textContent = 'Send feedback';
      }
    });
  }

  // Thermal printing is triggered from the receipt document itself, not the
  // customer page around it: the menu, feedback form and download button must
  // never reach the printer. Wait for the logo, QR and fonts so the ticket is
  // never missing ink.
  async function autoPrint(frame) {
    if (!frame) return;
    const waitForLoad = () => new Promise((resolve) => {
      try {
        const inner = frame.contentDocument;
        if (inner && inner.readyState === 'complete') return resolve();
      } catch (_) {}
      frame.addEventListener('load', resolve, { once: true });
    });
    await waitForLoad();
    let inner = null;
    try { inner = frame.contentDocument; } catch (_) {}
    if (!inner) return;
    try {
      if (inner.fonts && inner.fonts.ready) await inner.fonts.ready;
    } catch (_) {}
    await Promise.all(Array.from(inner.images || []).map((img) => (img.complete && img.naturalWidth
      ? Promise.resolve()
      : new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
          setTimeout(resolve, 4000);
        }))));
    setTimeout(() => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch (_) {}
    }, 250);
  }

  async function download() {
    if (!data) return;
    const button = $('download-bill');
    if (button) {
      button.disabled = true;
      button.dataset.label = button.textContent;
      button.textContent = 'Preparing PDF…';
    }
    try {
      const businessName = String((data.business && data.business.business_name) || '')
        .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
      const filename = (businessName || 'NARIUS') + '-Bill-' + data.bill_no + '.pdf';
      const width = Number(data.business && data.business.receipt_width) === 58 ? 58 : 80;
      const { doc } = await window.buildBillPdf({ ...data, public_token: token }, { width });
      doc.save(filename);
    } catch (error) {
      const el = $('bill-error');
      if (el) {
        el.hidden = false;
        el.textContent = 'Could not create the PDF: ' + (error.message || 'please try again.');
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = button.dataset.label || 'DOWNLOAD BILL';
      }
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    $('download-bill')?.addEventListener('click', download);

    if (!token) {
      fail('This bill link is missing its access token. Use the QR code printed on your receipt.');
      return;
    }
    if (!window.supabaseClient) {
      fail('Could not connect. Check your internet connection and reload this page.');
      return;
    }
    try {
      const bill = await window.db.getPublicBill(token);
      if (!bill) throw new Error('This bill link is invalid or no longer available.');
      render(bill);
    } catch (error) {
      fail(error.message || 'This bill could not be loaded.');
    }
  });
})();
