/* ============================================
   Main JS — EY보컬스튜디오
   Zero dependencies
   ============================================ */

(function () {
  'use strict';

  const EVENT_URL = 'https://popnjfhuuqwmgvrmehdp.supabase.co/rest/v1/rpc/log_site_event';
  const PUBLIC_KEY = 'sb_publishable_BxoZks4s73GQuRg_afcJTg_RyVwAN1D';
  const liveHost = /^(www\.)?eyvocal\.com$/.test(location.hostname);
  let sectionTracking = false;
  const params = new URLSearchParams(location.search);
  let internal = false;
  let visitId = null;
  let attribution = {};
  let geo = {};
  let pendingPageView = false;
  let pageViewTimer;

  function createVisitId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }

  try {
    if (params.get('ey_internal') === '1') localStorage.setItem('ey_internal', '1');
    if (params.get('ey_internal') === '0') localStorage.removeItem('ey_internal');
    internal = !liveHost || localStorage.getItem('ey_internal') === '1';
    if (internal) localStorage.setItem('va-disable', 'true');
    else if (params.get('ey_internal') === '0') localStorage.removeItem('va-disable');
    if (!internal) {
      visitId = sessionStorage.getItem('ey_visit_id') || createVisitId();
      sessionStorage.setItem('ey_visit_id', visitId);
      attribution = JSON.parse(sessionStorage.getItem('ey_visit_attribution') || 'null') || {
        utm_source: params.get('utm_source'),
        utm_medium: params.get('utm_medium'),
        utm_campaign: params.get('utm_campaign')
      };
      sessionStorage.setItem('ey_visit_attribution', JSON.stringify(attribution));
    }
  } catch (_) {
    // Storage may be disabled; keep this page usable and avoid persistent identifiers.
    internal = !liveHost || params.get('ey_internal') === '1';
    if (!internal) visitId = createVisitId();
  }

  // Vercel's documented beforeSend hook also excludes internal page views.
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  window.va('beforeSend', function (event) { return internal ? null : event; });

  function flushPageView() {
    if (!pendingPageView) return;
    pendingPageView = false;
    clearTimeout(pageViewTimer);
    sendEvent('page_view');
  }

  function initVisit() {
    if (internal || !visitId) return;
    pendingPageView = true;
    pageViewTimer = setTimeout(flushPageView, 800);
    window.addEventListener('pagehide', flushPageView);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) flushPageView();
    });
    function cleanGeo(value) {
      const result = {};
      ['country', 'region', 'city'].forEach(function (key, i) {
        if (value && typeof value[key] === 'string' && value[key].trim()) {
          result[key] = value[key].trim().slice(0, [2, 10, 60][i]);
        }
      });
      return result;
    }
    try {
      const cached = sessionStorage.getItem('ey_visit_geo');
      if (cached !== null) {
        const record = JSON.parse(cached);
        if (record.visit === visitId) {
          geo = cleanGeo(record.geo);
          flushPageView();
          return;
        }
      }
      // Record the attempt before fetching so failure/reload never retries this visit.
      sessionStorage.setItem('ey_visit_geo', JSON.stringify({visit: visitId, geo: {}}));
    } catch (_) { /* Storage can be unavailable; this document still attempts only once. */ }
    fetch('/api/geo').then(function (response) {
      if (!response.ok) throw new Error('geo unavailable');
      return response.json();
    }).then(function (value) {
      geo = cleanGeo(value);
      try { sessionStorage.setItem('ey_visit_geo', JSON.stringify({visit: visitId, geo: geo})); } catch (_) {}
      flushPageView();
    }).catch(flushPageView);
  }

  function logEvent(event, section, meta) {
    if (internal || !visitId) return;
    flushPageView();
    sendEvent(event, section, meta);
  }

  function sendEvent(event, section, meta) {
    if (internal || !visitId) return;
    let referrerHost = null;
    try {
      if (document.referrer) {
        const host = new URL(document.referrer).hostname.toLowerCase();
        if (host !== 'eyvocal.com' && host !== 'www.eyvocal.com') referrerHost = host;
      }
    } catch (_) { /* Invalid referrer is omitted. */ }
    const width = window.innerWidth;
    const payload = {
      p_visit_id: visitId,
      p_event: event,
      p_path: location.pathname,
      p_referrer_host: referrerHost,
      p_utm_source: attribution.utm_source || null,
      p_utm_medium: attribution.utm_medium || null,
      p_utm_campaign: attribution.utm_campaign || null,
      p_device: width < 768 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop'
    };
    // Keep the legacy eight-key body; extension arguments are sent only when populated.
    ['country', 'region', 'city'].forEach(function (key) {
      if (geo[key]) payload['p_' + key] = geo[key];
    });
    if (section) payload.p_section = section;
    const cleanedMeta = meta && cleanMeta(event, meta);
    if (cleanedMeta && Object.keys(cleanedMeta).length) payload.p_meta = cleanedMeta;
    try {
      fetch(EVENT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: PUBLIC_KEY, Authorization: 'Bearer ' + PUBLIC_KEY },
        body: JSON.stringify(payload),
        keepalive: true
      }).catch(function () {});
    } catch (_) { /* Statistics must never affect the page. */ }
  }

  // This deferred bundle already has the full page. Do not wait for later analytics scripts.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once: true});
  else init();

  function init() {
    initVisit();
    initSectionTracking();
    initTrackedLinks();
    document.querySelectorAll('iframe, input, textarea, select').forEach(function (el) {
      el.setAttribute('data-clarity-mask', 'true');
    });
    initNav();
    initFloatingContact();
    initReviews();
    initInquiry();

    var yearEl = document.getElementById('current-year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
  }

  // Only explicit attributes enable the new recorder. No text/input/coordinate reads.
  function sectionOf(element) {
    const parent = element && element.closest('[data-track-section]');
    const key = parent && parent.getAttribute('data-track-section');
    return /^[a-z][a-z0-9-]{0,23}$/.test(key || '') ? key : null;
  }

  function cleanMeta(event, meta) {
    let clean = {};
    if (event === 'page_leave') {
      const dwell = {};
      Object.keys(meta.dwell || {}).slice(0, 12).forEach(function (key) {
        const seconds = Math.floor(meta.dwell[key]);
        if (/^[a-z][a-z0-9-]{0,23}$/.test(key) && seconds > 0 && Number.isFinite(seconds)) {
          dwell[key] = seconds;
        }
      });
      clean = {
        max_scroll_pct: Math.max(0, Math.min(100, Math.floor(meta.max_scroll_pct || 0))),
        last_section: /^[a-z][a-z0-9-]{0,23}$/.test(meta.last_section || '') ? meta.last_section : null,
        dwell: dwell,
        total_s: Math.max(0, Math.floor(meta.total_s || 0))
      };
    } else if (typeof meta.target === 'string') {
      clean.target = meta.target.slice(0, 120);
    }
    return new TextEncoder().encode(JSON.stringify(clean)).length <= 1024 ? clean : null;
  }

  function clickTarget(control) {
    const explicit = control.getAttribute('data-track');
    if (/^[a-z][a-z0-9-]{0,63}$/.test(explicit || '')) return explicit;
    const href = control.getAttribute('href') || '';
    if (href.startsWith('tel:')) return 'phone';
    if (!href) return null;
    try {
      const url = new URL(href, location.href);
      if (!/^https?:$/.test(url.protocol)) return null;
      if (url.origin === location.origin) {
        return /^#[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(url.hash) ? url.hash : url.pathname.slice(0, 120);
      }
      return (url.hostname + url.pathname.split('/').slice(0, 4).join('/')).slice(0, 120);
    } catch (_) { return null; }
  }

  function initTrackedLinks() {
    document.addEventListener('click', function (event) {
      const control = event.target instanceof Element && event.target.closest('a[href], button');
      if (!control) return;
      const href = control.getAttribute('href') || '';
      if (event.defaultPrevented && href.startsWith('https://open.kakao.com/')) return;
      const section = sectionOf(control);
      const target = clickTarget(control);
      const meta = sectionTracking && target ? {target: target} : null;
      if (href === '#booking' || href.includes('booking.naver.com/')) logEvent('booking_click', section, meta);
      else if (href.startsWith('tel:')) logEvent('phone_click', section, meta);
      else if (href.startsWith('https://open.kakao.com/')) logEvent('kakao_click', section, meta);
      else if (control.getAttribute('data-track') === 'chat-open') logEvent('chat_open', section, meta);
      else if (sectionTracking && section && target) logEvent('link_click', section, {target: target});
    });
  }

  function initSectionTracking() {
    const sections = Array.from(document.querySelectorAll('[data-track-section]')).filter(function (el) { return sectionOf(el); });
    if (internal || !visitId || !sections.length || !window.IntersectionObserver) return;
    sectionTracking = true;
    let saved = {};
    try { saved = JSON.parse(sessionStorage.getItem('ey_section_stats') || '{}') || {}; } catch (_) { /* optional storage */ }
    const seen = new Set(Array.isArray(saved.seen) ? saved.seen : []);
    const faqs = new Set(Array.isArray(saved.faqs) ? saved.faqs : []);
    let left = saved.left === true;
    function persist() {
      try { sessionStorage.setItem('ey_section_stats', JSON.stringify({seen: Array.from(seen), faqs: Array.from(faqs), left: left})); } catch (_) { /* optional storage */ }
    }
    const dwell = {};
    const started = performance.now();
    let visibleSince = document.hidden ? null : started;
    let visibleMs = 0;
    let current = [];
    let currentSince = started;
    let lastSection = sectionOf(sections[0]);
    let maxScroll = 0;
    const timers = new Map();
    const qualified = new Set();
    function sample() {
      const now = performance.now();
      if (visibleSince !== null) current.forEach(function (key) { dwell[key] = (dwell[key] || 0) + now - currentSince; });
      currentSince = now;
      if (document.hidden) { current = []; return; }
      const middle = window.innerHeight / 2;
      current = [];
      sections.forEach(function (el) {
        const rect = el.getBoundingClientRect();
        if (rect.top <= middle && rect.bottom > middle) current.push(sectionOf(el));
      });
      if (current.length) lastSection = current[current.length - 1];
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      maxScroll = Math.max(maxScroll, scrollable > 0 ? Math.min(100, window.scrollY / scrollable * 100) : 100);
    }
    function cancelViews() {
      timers.forEach(function (id) { clearTimeout(id); });
      timers.clear();
      qualified.clear();
    }
    function observeSections() {
      cancelViews();
      if (viewObserver) viewObserver.disconnect();
      // Include each exact visibility threshold; ratios alone must not assume fixed section heights.
      viewObserver = new IntersectionObserver(function (entries) {
        sample();
        entries.forEach(function (entry) {
          const el = entry.target;
          const key = sectionOf(el);
          const required = entry.boundingClientRect.height < window.innerHeight ? entry.boundingClientRect.height * 0.6 : window.innerHeight * 0.4;
          const enough = entry.isIntersecting && entry.intersectionRect.height + 0.5 >= required;
          if (enough && !document.hidden) qualified.add(el);
          else { qualified.delete(el); clearTimeout(timers.get(el)); timers.delete(el); }
          if (enough && !document.hidden && !seen.has(key) && !timers.has(el)) {
            timers.set(el, setTimeout(function () {
              timers.delete(el);
              const rect = el.getBoundingClientRect();
              const visible = Math.min(rect.bottom, window.innerHeight) - Math.max(0, rect.top);
              const minimum = rect.height < window.innerHeight ? rect.height * 0.6 : window.innerHeight * 0.4;
              if (!document.hidden && qualified.has(el) && visible + 0.5 >= minimum && !seen.has(key)) {
                seen.add(key); persist(); logEvent('section_view', key);
              }
            }, 1000));
          }
        });
      }, {threshold: Array.from(new Set([0, 1].concat(sections.map(function (el) {
        const height = el.getBoundingClientRect().height;
        return height > 0 && height >= window.innerHeight ? window.innerHeight * 0.4 / height : 0.6;
      }))))});
      sections.forEach(function (el) { viewObserver.observe(el); });
    }
    let viewObserver;
    // A one-pixel observation band tracks the centre without a scroll listener.
    let centreObserver;
    function observeCentre() {
      if (centreObserver) centreObserver.disconnect();
      const top = Math.floor(window.innerHeight / 2);
      centreObserver = new IntersectionObserver(sample, {rootMargin: '-' + top + 'px 0px -' + (window.innerHeight - top - 1) + 'px 0px', threshold: 0});
      sections.forEach(function (el) { centreObserver.observe(el); });
    }
    let progressObserver;
    let progressMarkers;
    function updateProgress() {
      if (document.hidden) return;
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      maxScroll = Math.max(maxScroll, scrollable > 0 ? Math.min(100, window.scrollY / scrollable * 100) : 100);
    }
    function observeProgress() {
      if (progressObserver) progressObserver.disconnect();
      if (!progressMarkers) {
        progressMarkers = document.createElement('div');
        progressMarkers.setAttribute('aria-hidden', 'true');
        progressMarkers.setAttribute('data-clarity-mask', 'true');
        progressMarkers.style.cssText = 'position:absolute;top:0;left:0;width:1px;height:0;opacity:0;pointer-events:none';
        document.body.appendChild(progressMarkers);
      }
      while (progressMarkers.firstChild) progressMarkers.removeChild(progressMarkers.firstChild);
      const scrollable = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const step = scrollable / 100;
      // Contiguous 1%-bands cross a one-pixel viewport-top observation line.
      // Even a jump within one tall section records its maximum before scrolling back.
      progressObserver = new IntersectionObserver(updateProgress, {
        rootMargin: '0px 0px -' + Math.max(0, window.innerHeight - 1) + 'px 0px', threshold: 0
      });
      for (let i = 0; i < 100; i++) {
        const marker = document.createElement('span');
        marker.style.cssText = 'position:absolute;left:0;width:1px;top:' + Math.floor(i * step) + 'px;height:' + Math.max(1, Math.ceil(step) + 1) + 'px';
        progressMarkers.appendChild(marker);
        progressObserver.observe(marker);
      }
      updateProgress();
    }
    function leave() {
      // Accrue the last visible interval before document.hidden prevents sampling.
      const now = performance.now();
      if (visibleSince !== null) current.forEach(function (key) { dwell[key] = (dwell[key] || 0) + now - currentSince; });
      current = []; currentSince = now;
      if (visibleSince !== null) visibleMs += now - visibleSince;
      visibleSince = null;
      cancelViews();
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      maxScroll = Math.max(maxScroll, scrollable > 0 ? Math.min(100, window.scrollY / scrollable * 100) : 100);
      if (left) return;
      left = true; persist();
      const seconds = {};
      Object.keys(dwell).forEach(function (key) { const n = Math.floor(dwell[key] / 1000); if (n > 0) seconds[key] = n; });
      logEvent('page_leave', lastSection, {max_scroll_pct: maxScroll, last_section: lastSection, dwell: seconds, total_s: Math.floor(visibleMs / 1000)});
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) leave();
      else { visibleSince = performance.now(); currentSince = visibleSince; sample(); observeSections(); }
    });
    window.addEventListener('pagehide', leave);
    window.addEventListener('resize', function () { sample(); observeSections(); observeCentre(); observeProgress(); });
    // ResizeObserver also handles FAQ/image layout changes.
    if (window.ResizeObserver) new ResizeObserver(function () { sample(); observeSections(); observeCentre(); observeProgress(); }).observe(document.body);
    document.querySelectorAll('details[data-track]').forEach(function (details) {
      details.addEventListener('toggle', function () {
        const key = details.getAttribute('data-track');
        const section = sectionOf(details);
        if (details.open && section && /^faq-[1-9]$/.test(key || '') && !faqs.has(key)) {
          faqs.add(key); persist(); logEvent('faq_open', section, {target: key});
        }
      });
    });
    sample(); observeSections(); observeCentre(); observeProgress();
  }

  function initNav() {
    const toggle = document.querySelector('.nav__toggle');
    const menu = document.querySelector('.nav__mobile');
    const disclosure = toggle && toggle.closest('details');
    if (!disclosure || !menu) return;
    const links = Array.from(menu.querySelectorAll('a[href]'));
    const header = toggle.closest('header');
    const backdrop = document.querySelector('.nav-backdrop');
    const content = document.querySelectorAll('main, footer');

    function setOpen(open, returnFocus) {
      disclosure.open = open;
      if (backdrop) backdrop.hidden = !open;
      content.forEach(function (element) { element.inert = open; });
      document.body.classList.toggle('nav-open', open);
      toggle.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
      if (open && links.length) links[0].focus({preventScroll: true});
      if (!open && returnFocus) toggle.focus({preventScroll: true});
    }
    // The native disclosure works even if the bundle is late or fails to load.
    toggle.addEventListener('click', function (event) {
      event.preventDefault();
      setOpen(!disclosure.open, disclosure.open);
    });
    header.addEventListener('click', function (event) {
      if (disclosure.open && event.target.closest('a[href]') &&
          !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        // Unlock the destination before the browser follows its native fragment link.
        setOpen(false, false);
      }
    });
    if (backdrop) backdrop.addEventListener('click', function () { setOpen(false, true); });
    document.addEventListener('keydown', function (event) {
      if (!disclosure.open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false, true);
      } else if (event.key === 'Tab' && links.length) {
        const last = links[links.length - 1];
        if (event.shiftKey && document.activeElement === toggle) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          toggle.focus();
        }
      }
    });
    function closeMenu() {
      if (disclosure.open) setOpen(false, false);
    }
    const desktop = window.matchMedia('(min-width: 781px)');
    if (disclosure.open) {
      const target = document.activeElement;
      const followed = target && target.id && location.hash === '#' + target.id &&
        links.some(function (link) { return link.hash === location.hash; });
      setOpen(!followed && !desktop.matches && toggle.getBoundingClientRect().top >= 0, false);
      // A reload can restore the old top position over a native jump made before this script ran.
      if (followed && window.scrollY > 0) {
        window.addEventListener('load', function () {
          requestAnimationFrame(function () {
            if (window.scrollY === 0 && document.activeElement === target &&
                location.hash === '#' + target.id) target.scrollIntoView();
          });
        }, {once: true});
      }
    }
    function closeOnDesktop(event) {
      if (event.matches) closeMenu();
    }
    if (desktop.addEventListener) desktop.addEventListener('change', closeOnDesktop);
    else desktop.addListener(closeOnDesktop);
    window.addEventListener('hashchange', closeMenu);
    window.addEventListener('pagehide', closeMenu);
  }

  function initReviews() {
    const lead = document.getElementById('featured-voice');
    const grid = document.getElementById('review-grid');
    const pager = document.querySelector('.voice-pager');
    const view = document.querySelector('.voice-view');
    if (!lead || !grid) return;
    const stories = Array.from(document.querySelectorAll('[data-review]'));
    const count = stories.length;
    let index = 0;
    if (pager && count > 1 && lead.replaceChildren && grid.replaceChildren) {
      const label = pager.querySelector('.voice-count');
      pager.querySelectorAll('[data-step]').forEach(function (button) {
        button.addEventListener('click', function () {
          index = (index + Number(button.dataset.step) + count) % count;
          lead.replaceChildren(stories[index]);
          grid.replaceChildren(...stories.filter(function (_, i) { return i !== index; }));
          label.textContent = (index + 1) + ' / ' + count;
        });
      });
      pager.hidden = false;
    }

    // Keep the original image links usable even without script or native dialog support.
    if (!view || typeof view.showModal !== 'function') return;
    const scroll = view.querySelector('.voice-scroll');
    const preview = view.querySelector('.voice-preview');
    const original = view.querySelector('.voice-open');
    if (!preview || !original || !scroll.replaceChildren) return;
    const heading = view.querySelector('h2');
    const close = view.querySelector('.voice-close');
    const zoom = view.querySelector('.voice-zoom');
    let opener, pending, timeout;
    function setSize(large) {
      scroll.classList.toggle('is-large', large);
      zoom.setAttribute('aria-pressed', String(large));
      zoom.textContent = large ? '화면에 맞추기' : '크게 보기';
      scroll.scrollTop = 0;
      scroll.scrollLeft = 0;
    }
    // Keep readable text in the dialog until the selected image has dimensions.
    // A late response from another review must never replace the current one.
    function loadReview(url, excerpt, backup) {
      const image = new Image();
      pending = image;
      image.alt = '네이버 리뷰 원본. ' + excerpt;
      image.onload = function () {
        if (pending !== image || !view.open) return;
        clearTimeout(timeout);
        pending = null;
        scroll.replaceChildren(image);
        setSize(false);
        zoom.hidden = false;
      };
      function failed() {
        if (pending !== image || !view.open) return;
        clearTimeout(timeout);
        pending = null;
        if (backup) {
          loadReview(backup, excerpt);
        } else {
          preview.querySelector('p').textContent = '원본을 열 수 없어요. 위 글은 후기 발췌입니다.';
        }
      }
      image.onerror = failed;
      timeout = setTimeout(failed, 6000);
      image.src = url;
    }
    document.querySelectorAll('.voice-source').forEach(function (source) {
      const story = stories.find(function (entry) {
        return entry.querySelector('.voice-source').getAttribute('href') === source.getAttribute('href');
      });
      if (!story) return;
      source.setAttribute('aria-haspopup', 'dialog');
      source.addEventListener('click', function (event) {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        opener = source;
        heading.textContent = story.querySelector('.voice-topic').textContent;
        const quote = story.querySelector('blockquote');
        const excerpt = Array.from(quote.querySelectorAll('.voice-line'), function (line) {
          return line.textContent.trim();
        }).join('\n') || quote.textContent.trim();
        const png = source.href.replace(/-840\.webp$/, '.png');
        original.href = png;
        preview.querySelector('blockquote').textContent = excerpt;
        preview.querySelector('p').textContent = '후기 발췌 · 원본을 불러오는 중이에요.';
        scroll.replaceChildren(preview);
        zoom.hidden = true;
        setSize(false);
        view.showModal();
        event.preventDefault();
        loadReview(source.href, excerpt, png !== source.href ? png : null);
      });
    });
    close.addEventListener('click', function () { view.close(); });
    zoom.addEventListener('click', function () {
      setSize(!scroll.classList.contains('is-large'));
    });
    view.addEventListener('click', function (event) {
      if (event.target !== view) return;
      const box = view.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) view.close();
    });
    view.addEventListener('close', function () {
      if (view.open) return;
      pending = null;
      clearTimeout(timeout);
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    });
  }

  function initInquiry() {
    const sheet = document.querySelector('.ask');
    if (!sheet || typeof sheet.showModal !== 'function') return;
    const direct = sheet.querySelector('.ask-direct');
    const triggers = document.querySelectorAll('a[data-track][href^="https://open.kakao.com/"]');
    const field = sheet.querySelector('#ask-message');
    const slots = sheet.querySelector('.ask-slots');
    const choices = Array.from(slots.querySelectorAll('input'));
    const reset = sheet.querySelector('.ask-reset');
    const help = sheet.querySelector('#ask-help');
    const status = sheet.querySelector('.ask-status');
    const action = sheet.querySelector('.ask-copy');
    const helpText = help.textContent;
    const directText = direct.textContent;
    const phrases = [
      '체험 레슨은 언제 가능할까요?',
      '평일 낮에 체험 레슨이 가능한 시간이 있을까요?',
      '평일 퇴근 후에 체험 레슨이 가능한 시간이 있을까요?',
      '평일 낮이나 퇴근 후에 체험 레슨이 가능한 시간이 있을까요?',
      '주말에 체험 레슨이 가능한 시간이 있을까요?',
      '평일 낮이나 주말에 체험 레슨이 가능한 시간이 있을까요?',
      '평일 퇴근 후나 주말에 체험 레슨이 가능한 시간이 있을까요?',
      '평일 낮이나 퇴근 후, 주말 중에 체험 레슨이 가능한 시간이 있을까요?'
    ];
    let trigger, autoText, busy = false, generation = 0;
    function resize() {
      field.style.height = 'auto';
      field.style.height = Math.min(field.scrollHeight + 3, 320) + 'px';
    }
    function refresh() {
      const custom = field.value !== autoText;
      slots.disabled = busy || custom;
      field.readOnly = busy;
      reset.hidden = !custom;
      reset.disabled = busy;
      action.disabled = busy || !field.value.trim();
      help.textContent = custom ? '직접 고친 문구를 유지하고 있어요.' : helpText;
    }
    function clearStatus() {
      direct.textContent = directText;
      status.textContent = '';
    }
    function draft() {
      const mask = choices.reduce(function (bits, choice) {
        return choice.checked ? bits | Number(choice.value) : bits;
      }, 0);
      autoText = '안녕하세요! ' + phrases[mask];
      field.value = autoText;
      clearStatus();
      refresh();
      resize();
    }
    triggers.forEach(function (anchor) {
      anchor.setAttribute('aria-haspopup', 'dialog');
      anchor.addEventListener('click', function (event) {
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        trigger = anchor;
        direct.href = trigger.href;
        direct.dataset.track = trigger.dataset.track;
        sheet.dataset.trackSection = sectionOf(trigger) || '';
        sheet.showModal();
        event.preventDefault();
        sheet.scrollTop = 0;
        if (autoText === undefined) draft();
        else { clearStatus(); refresh(); resize(); }
      });
    });
    sheet.querySelector('.ask-close').addEventListener('click', function () { sheet.close(); });
    sheet.addEventListener('click', function (event) {
      if (event.target !== sheet) return;
      const r = sheet.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right ||
          event.clientY < r.top || event.clientY > r.bottom) sheet.close();
    });
    function cancelCopy() { generation++; busy = false; refresh(); }
    sheet.addEventListener('close', function () {
      cancelCopy();
      if (trigger && trigger.isConnected) trigger.focus({ preventScroll: true });
    });
    window.addEventListener('pagehide', cancelCopy);
    direct.addEventListener('click', cancelCopy);
    slots.addEventListener('change', draft);
    field.addEventListener('input', function () { clearStatus(); refresh(); resize(); });
    reset.addEventListener('click', function () { draft(); field.focus(); });
    window.addEventListener('resize', function () { if (sheet.open) resize(); });

    action.addEventListener('click', async function () {
      if (busy || !field.value.trim()) return;
      const current = ++generation;
      busy = true;
      clearStatus();
      refresh();
      try {
        await navigator.clipboard.writeText(field.value.trim());
      } catch (_) {
        if (current !== generation || !sheet.open) return;
        busy = false;
        refresh();
        status.textContent = '자동 복사가 안 돼서 문구를 선택했어요. 직접 복사한 뒤 아래에서 카톡을 열어 주세요.';
        direct.textContent = '카톡 열기';
        field.focus();
        field.select();
        return;
      }
      if (current !== generation || !sheet.open) return;
      busy = false;
      refresh();
      status.textContent = '복사했어요. 카톡이 열리지 않으면 아래 버튼을 눌러 주세요.';
      direct.textContent = '카톡 다시 열기';
      // Only count an outbound action. Draft text and time choices never enter a URL or event.
      const target = clickTarget(trigger);
      logEvent('kakao_click', sectionOf(trigger), sectionTracking && target ? {target: target} : null);
      window.location.assign(direct.href);
    });
  }

  function initFloatingContact() {
    const controls = document.querySelectorAll('.kakao-launch, .mobile-contact');
    const actions = document.querySelectorAll('[data-contact-actions]');
    if (!controls.length || !actions.length || !window.IntersectionObserver) return;

    const phone = window.matchMedia('(max-width: 1068px)');
    const header = document.querySelector('.header-0');
    let observer;
    function observeActions() {
      if (observer) observer.disconnect();
      const visible = new Set();
      // Leave room for the sticky desktop header or the phone's fixed action bar.
      const topInset = header && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0;
      const bottomInset = phone.matches ? 64 : 0;
      observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5) visible.add(entry.target);
          else visible.delete(entry.target);
        });
        controls.forEach(function (control) { control.hidden = visible.size > 0; });
      }, {threshold: [0, 0.5], rootMargin: '-' + topInset + 'px 0px -' + bottomInset + 'px 0px'});
      actions.forEach(function (group) { observer.observe(group); });
    }
    observeActions();
    if (phone.addEventListener) phone.addEventListener('change', observeActions);
    else phone.addListener(observeActions);
  }
})();
