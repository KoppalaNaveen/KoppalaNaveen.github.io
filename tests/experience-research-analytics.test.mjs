import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadScript(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function createClassList(owner) {
  const set = new Set();
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    toggle: (name, force) => {
      if (force === undefined) {
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      }
      if (force) set.add(name);
      else set.delete(name);
      return Boolean(force);
    },
    contains: (name) => set.has(name) || (owner && String(owner.className || '').split(/\s+/).includes(name)),
    toArray: () => [...set]
  };
}

function createMockElement(tagName = 'div', id = '') {
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  if (id) attrs.set('id', id);

  const el = {
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    textContent: '',
    value: '',
    src: '',
    href: '',
    download: '',
    target: '',
    rel: '',
    title: '',
    type: '',
    checked: false,
    name: '',
    colSpan: 1,
    scrollTop: 0,
    tabIndex: 0,
    dataset: {},
    style: { overflow: '', setProperty() {} },
    children,
    childNodes: children,
    parentElement: null,
    className: '',
    classList: null,
    get childElementCount() {
      return children.filter((c) => c && c.tagName).length;
    },
    get options() {
      return children;
    },
    setAttribute(name, val) {
      const str = String(val);
      attrs.set(name, str);
      if (name === 'href') el.href = str;
      if (name === 'aria-pressed') el.ariaPressed = str;
    },
    getAttribute(name) {
      if (name === 'href' && !attrs.has('href') && el.href) return el.href;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    removeAttribute(name) {
      attrs.delete(name);
    },
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        if (typeof n === 'string') {
          children.push({ nodeType: 3, textContent: n, children: [] });
          el.textContent += n;
        } else {
          n.parentElement = el;
          children.push(n);
        }
      }
    },
    replaceChildren(...nodes) {
      children.length = 0;
      el.textContent = '';
      el.append(...nodes);
    },
    remove() {
      if (el.parentElement && Array.isArray(el.parentElement.children)) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
      }
      el.parentElement = null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      const list = listeners.get(event.type) || [];
      if (!event.currentTarget) event.currentTarget = el;
      if (!event.target) event.target = el;
      for (const fn of list) fn(event);
    },
    click() {
      el.dispatchEvent({
        type: 'click',
        preventDefault() {},
        stopPropagation() {},
        currentTarget: el,
        target: el
      });
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (cur._match && cur._match(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    _match(selector) {
      return selector.split(',').map((s) => s.trim()).some((sel) => {
        if (/^[a-z][a-z0-9]*$/i.test(sel)) return el.tagName === sel.toUpperCase();
        if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
        if (sel.startsWith('#')) return el.id === sel.slice(1);
        return false;
      });
    },
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        for (const child of node.children || []) {
          if (!child.tagName) continue;
          if (child._match(selector)) results.push(child);
          visit(child);
        }
      };
      visit(el);
      return results;
    },
    querySelector(selector) {
      const first = el.querySelectorAll(selector)[0];
      if (first) return first;
      if (!el._fallbackChildren) el._fallbackChildren = new Map();
      if (!el._fallbackChildren.has(selector)) el._fallbackChildren.set(selector, createMockElement('div'));
      return el._fallbackChildren.get(selector);
    },
    focus() {
      if (el._ownerDoc) el._ownerDoc.activeElement = el;
    }
  };
  el.classList = createClassList(el);
  return el;
}

function extractText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return String(node.textContent || '');
  if (!node.children || !node.children.length) return String(node.textContent || '');
  return node.children.map((c) => extractText(c)).join('');
}

function createPublicDom(urlHref = 'https://koppalanaveen.github.io/') {
  const byId = new Map();
  const root = createMockElement('html');
  const head = createMockElement('head');
  const body = createMockElement('body');
  root.append(head, body);
  const listeners = new Map();
  const storageMap = new Map();
  const sessionMap = new Map();
  let cookieJar = '';

  const register = (node) => {
    body.append(node);
    const indexIds = (n) => {
      n._ownerDoc = doc;
      if (n.id) byId.set(n.id, n);
      for (const c of n.children || []) if (c.tagName) indexIds(c);
    };
    indexIds(node);
    return node;
  };

  const doc = {
    head,
    body,
    documentElement: root,
    activeElement: null,
    get cookie() {
      return cookieJar;
    },
    set cookie(val) {
      const [pair] = String(val).split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) return;
      const k = pair.slice(0, eq).trim();
      const v = pair.slice(eq + 1).trim();
      const parts = cookieJar ? cookieJar.split('; ').filter(Boolean) : [];
      const next = parts.filter((entry) => !entry.startsWith(`${k}=`));
      if (v && !/Max-Age=0/i.test(val)) next.push(`${k}=${v}`);
      cookieJar = next.join('; ');
    },
    getElementById(id) {
      const found = root.querySelectorAll(`#${id}`)[0];
      if (found) return found;
      if (byId.has(id)) return byId.get(id);
      const node = createMockElement('div', id);
      register(node);
      return node;
    },
    createElement(tag) {
      const created = createMockElement(tag);
      created._ownerDoc = doc;
      return created;
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text), children: [] };
    },
    querySelector(sel) {
      if (sel === 'footer.footer') return doc.getElementById('footer');
      return root.querySelector(sel);
    },
    querySelectorAll(sel) {
      if (sel === 'main section.section' || sel === '#mainContent section.section') {
        return doc.getElementById('mainContent').children.filter((c) => c.classList && c.classList.contains('section'));
      }
      return root.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!listeners.has(`doc:${type}`)) listeners.set(`doc:${type}`, []);
      listeners.get(`doc:${type}`).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(`doc:${event.type}`) || []) fn(event);
    }
  };

  const main = register(createMockElement('main', 'mainContent'));
  for (const [id, tag] of [
    ['experience', 'section'],
    ['experienceTimeline', 'div'],
    ['educationTimeline', 'div'],
    ['dynamicSectionsMount', 'div'],
    ['footerCopyright', 'p']
  ]) {
    const el = createMockElement(tag, id);
    if (tag === 'section') el.classList.add('section');
    if (id === 'experienceTimeline') {
      doc.getElementById('experience').append(el);
    } else if (id === 'dynamicSectionsMount' || id === 'experience') {
      main.append(el);
      register(el);
      continue;
    }
    register(el);
  }
  const footerEl = register(createMockElement('footer', 'footer'));
  footerEl.append(doc.getElementById('footerCopyright'));

  const win = {
    location: new URL(urlHref),
    URL,
    Blob,
    navigator: { doNotTrack: '0' },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    sessionStorage: {
      getItem: (k) => (sessionMap.has(k) ? sessionMap.get(k) : null),
      setItem: (k, v) => sessionMap.set(k, String(v)),
      removeItem: (k) => sessionMap.delete(k)
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) || []) fn(event);
    },
    setTimeout,
    clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined
  };
  win.window = win;
  win.document = doc;
  return { win, doc, storageMap };
}

test('Experience and Research cards render compact initially and expand/collapse cleanly without mutating records', async () => {
  const { win, doc } = createPublicDom();
  const trackCalls = [];
  win.PortfolioConfig = {
    isCentralizedEnabled: () => true,
    getApiBaseUrl: () => 'https://koppala-naveen-portfolio-api.onrender.com'
  };
  win.PortfolioDefaultSettings = {
    fullName: 'Koppala Naveen',
    experience: [
      {
        id: 'exp-1',
        role: 'Full-Stack Development Intern',
        organization: 'Infosys Springboard',
        startDate: '2026-06-29',
        endDate: '2026-08-21',
        description: [
          'Selected for the **Infosys Springboard Virtual Internship 7.0**, an 8-week virtual internship.',
          '',
          '**Key Contributions:**',
          '- Built REST APIs using FastAPI and PostgreSQL',
          '- Implemented Role-Based Access Control (RBAC)',
          '',
          '**Technologies:** Python, FastAPI, PostgreSQL, JavaScript'
        ].join('\n'),
        displayOrder: 0,
        published: true
      },
      {
        id: 'exp-2',
        role: 'Machine Learning Internship',
        organization: 'Retech Solutions Pvt. Ltd.',
        date: 'JANUARY 2025',
        description: 'Practical exposure to Python-based Machine Learning concepts and ML pipeline development.',
        displayOrder: 1,
        published: true
      }
    ],
    education: [],
    services: [],
    skills: []
  };
  win.PortfolioSeedProjects = [];
  win.fetch = async (url, options = {}) => {
    if (String(url).includes('/api/analytics/track')) {
      trackCalls.push(JSON.parse(options.body));
      return { ok: true, status: 200, json: async () => ({ recorded: true, visitor_id: 'vid_1234567890abcdef' }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        settings: win.PortfolioDefaultSettings,
        projects: [],
        learning: [],
        sections: [
          {
            id: 'sec-research',
            title: 'Research & Publications',
            heading: 'Research & publications.',
            type: 'Research',
            published: true,
            displayOrder: 0
          }
        ],
        sectionEntries: [
          {
            id: 'paper-1',
            sectionId: 'sec-research',
            title: 'Square2Sanctuary: Your Personalized House Plan Generator',
            shortDescription: 'Automated floor plan optimization using architectural constraints and ML.',
            tags: ['Architecture AI', 'Floor Plans'],
            details: {
              authors: 'Ravi Kumar Tenali, Koppala Naveen',
              publicationDate: '2026-06-02',
              publicationYear: '2026',
              researchDomain: 'Lecture Notes in Networks and Systems',
              paperType: 'Journal',
              publicationName: 'ICICC',
              conferenceJournal: 'Scopus - Springer Nature Switzerland',
              publisherUrl: 'https://link.springer.com/chapter/example',
              scopusDocumentUrl: 'https://www.scopus.com/record/display.uri?eid=example'
            },
            externalLinks: [],
            supplementaryAssetIds: [],
            displayOrder: 0,
            published: true
          },
          {
            id: 'paper-2',
            sectionId: 'sec-research',
            title: 'Secondary Research Study',
            shortDescription: 'Second paper abstract.',
            details: {
              authors: 'Koppala Naveen',
              publicationYear: '2025',
              paperType: 'Conference',
              doi: '10.1000/test-doi'
            },
            externalLinks: [],
            supplementaryAssetIds: [],
            displayOrder: 1,
            published: true
          }
        ],
        assets: {},
        resume: null
      })
    };
  };

  const sandbox = vm.createContext({
    window: win,
    document: doc,
    navigator: win.navigator,
    PortfolioDefaultSettings: win.PortfolioDefaultSettings,
    PortfolioSeedProjects: win.PortfolioSeedProjects,
    PortfolioConfig: win.PortfolioConfig,
    fetch: win.fetch,
    Headers: globalThis.Headers,
    URL,
    Blob,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } }
  });
  vm.runInContext(loadScript('portfolio-store.js'), sandbox);
  vm.runInContext(loadScript('portfolio-research.js'), sandbox);
  vm.runInContext(loadScript('portfolio-public.js'), sandbox);
  await new Promise((r) => setTimeout(r, 80));

  // Verify Experience cards start compact cleanly without inline full description
  const expItems = doc.getElementById('experienceTimeline').querySelectorAll('.experience-item');
  assert.equal(expItems.length, 2);
  const expSummary1 = expItems[0].querySelector('.experience-summary');
  const expBtn1 = expItems[0].querySelector('.card-expand-toggle');
  const expBtn2 = expItems[1].querySelector('.card-expand-toggle');

  assert.ok(expSummary1 && !expSummary1.hidden);
  assert.ok(extractText(expSummary1).includes('Infosys Springboard Virtual Internship 7.0'));
  assert.equal(expItems[0].querySelectorAll('.experience-description').length, 0);
  assert.equal(expBtn1.textContent, 'View Details');
  assert.equal(expBtn1.getAttribute('aria-haspopup'), 'dialog');

  // Clicking View Details opens centered shared modal without expanding card 1 or 2 inline
  expBtn1.click();
  const modal = doc.getElementById('portfolioDetailsModal');
  const dialog = modal.querySelector('.details-modal');
  assert.ok(modal && modal.hidden === false);
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.equal(doc.documentElement.style.overflow, 'hidden');
  assert.equal(doc.body.style.overflow, 'hidden');
  assert.equal(doc.activeElement, doc.getElementById('portfolioDetailsModalClose'));
  assert.equal(expItems[0].querySelectorAll('.experience-description').length, 0, 'Experience card must remain compact inline');
  assert.equal(doc.getElementById('portfolioDetailsModalTitle').textContent, 'Full-Stack Development Intern');
  assert.equal(doc.getElementById('portfolioDetailsModalSubtitle').textContent, 'Infosys Springboard');
  assert.equal(modal.querySelectorAll('li').length, 2);
  assert.ok(extractText(modal).includes('Technologies: Python, FastAPI, PostgreSQL, JavaScript'));

  // Closing via Escape restores background scroll and focus to trigger button
  doc.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
  assert.equal(modal.hidden, true);
  assert.equal(doc.documentElement.style.overflow, '');
  assert.equal(doc.body.style.overflow, '');
  assert.equal(doc.activeElement, expBtn1);

  // Verify Research cards start compact (title + year/paperType + View Details only, single Research section)
  const researchSections = doc.getElementById('dynamicSectionsMount').querySelectorAll('.is-research-section');
  assert.equal(researchSections.length, 1);
  assert.equal(researchSections[0].dataset.builtinSection, 'research');
  assert.equal(researchSections[0].dataset.dynamicCustomSection, undefined);

  const researchCards = doc.getElementById('dynamicSectionsMount').querySelectorAll('.research-paper-card');
  assert.equal(researchCards.length, 2);
  const paper1Meta = researchCards[0].querySelector('.research-compact-meta');
  const paper1Btn = researchCards[0].querySelector('.card-expand-toggle');
  assert.equal(extractText(paper1Meta), '2026 · Journal');
  assert.equal(researchCards[0].querySelectorAll('.research-abstract-block').length, 0, 'Abstract must not render inline');
  assert.equal(researchCards[0].querySelectorAll('.dynamic-meta-list').length, 0, 'Metadata grid must not render inline');
  assert.equal(researchCards[0].querySelectorAll('.dynamic-entry-links').length, 0, 'Links must not render inline');

  // Clicking Research View Details opens the SAME centered modal with complete abstract, metadata & links
  paper1Btn.click();
  assert.equal(doc.querySelectorAll('#portfolioDetailsModal').length, 1, 'Must reuse single shared modal element');
  assert.equal(modal.hidden, false);
  assert.equal(doc.getElementById('portfolioDetailsModalTitle').textContent, 'Square2Sanctuary: Your Personalized House Plan Generator');
  assert.ok(extractText(modal).includes('Automated floor plan optimization'));
  assert.ok(extractText(modal).includes('Ravi Kumar Tenali, Koppala Naveen'));
  const linkLabels = modal.querySelector('.dynamic-entry-links').querySelectorAll('a').map((a) => a.textContent);
  assert.ok(linkLabels.includes('View publication'));
  assert.ok(linkLabels.includes('Scopus document'));
  assert.equal(researchCards[0].querySelectorAll('.research-abstract-block').length, 0, 'Paper card remains compact while modal is open');

  // Backdrop click closes modal cleanly
  modal.querySelector('.details-modal-backdrop').click();
  assert.equal(modal.hidden, true);
  assert.equal(doc.body.style.overflow, '');

  // Clicking second Research card opens its independent details via footer Done close button
  researchCards[1].querySelector('.card-expand-toggle').click();
  assert.equal(modal.hidden, false);
  assert.equal(doc.getElementById('portfolioDetailsModalTitle').textContent, 'Secondary Research Study');
  doc.getElementById('portfolioDetailsModalDone').click();
  assert.equal(modal.hidden, true);
  void expBtn2;

  // Verify non-blocking analytics fired cleanly once (without duplicating on settings event)
  assert.equal(trackCalls.length, 1);
  assert.equal(trackCalls[0].event_type, 'page_view');
  assert.equal(trackCalls[0].source, 'public');
  assert.match(trackCalls[0].visitor_id, /^vid_[A-Za-z0-9_-]{16,60}$/);

  win.dispatchEvent({ type: 'portfolio:settings-updated' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(trackCalls.length, 1, 'Settings reload must not create duplicate page views');
});

test('Public analytics excludes /admin.html, respects opt-out/DNT, and isolates tracking failures', async () => {
  // 1. Admin path exclusion
  const adminDom = createPublicDom('https://koppalanaveen.github.io/admin.html');
  adminDom.doc.body.classList.add('admin-page');
  const adminTrackCalls = [];
  adminDom.win.PortfolioConfig = { isCentralizedEnabled: () => false, getApiBaseUrl: () => 'http://127.0.0.1:8000' };
  adminDom.win.PortfolioDefaultSettings = { experience: [], education: [], services: [], skills: [] };
  adminDom.win.PortfolioSeedProjects = [];
  adminDom.win.fetch = async (url) => {
    adminTrackCalls.push(url);
    throw new Error('Analytics offline');
  };
  const adminSandbox = vm.createContext({
    window: adminDom.win,
    document: adminDom.doc,
    navigator: adminDom.win.navigator,
    PortfolioDefaultSettings: adminDom.win.PortfolioDefaultSettings,
    PortfolioSeedProjects: [],
    PortfolioConfig: adminDom.win.PortfolioConfig,
    fetch: adminDom.win.fetch,
    Headers: globalThis.Headers,
    URL,
    Blob,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } }
  });
  vm.runInContext(loadScript('portfolio-public.js'), adminSandbox);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(adminTrackCalls.length, 0, 'Admin path must never send public analytics tracking');

  // 2. Opt-out & tracking error isolation + clean footer fallback on public site
  const pubDom = createPublicDom('https://koppalanaveen.github.io/');
  const footerCountEl = pubDom.doc.getElementById('footerVisitorCountText');
  footerCountEl.textContent = 'Visitors —';
  pubDom.win.PortfolioConfig = { isCentralizedEnabled: () => false, getApiBaseUrl: () => 'http://127.0.0.1:8000' };
  pubDom.win.PortfolioDefaultSettings = { experience: [{ id: 'e', role: 'Intern', description: 'Work', published: true }], education: [], services: [], skills: [] };
  pubDom.win.PortfolioSeedProjects = [];
  let attemptedTrack = 0;
  let attemptedSummary = 0;
  pubDom.win.fetch = async (url) => {
    if (String(url).includes('/api/analytics/public-summary')) attemptedSummary += 1;
    else attemptedTrack += 1;
    throw new Error('Network error');
  };
  const pubSandbox = vm.createContext({
    window: pubDom.win,
    document: pubDom.doc,
    navigator: pubDom.win.navigator,
    PortfolioDefaultSettings: pubDom.win.PortfolioDefaultSettings,
    PortfolioSeedProjects: [],
    PortfolioConfig: pubDom.win.PortfolioConfig,
    fetch: pubDom.win.fetch,
    Headers: globalThis.Headers,
    URL,
    Blob,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } }
  });
  vm.runInContext(loadScript('portfolio-public.js'), pubSandbox);
  await new Promise((r) => setTimeout(r, 50));

  // Public content and fallback visitor label rendered cleanly even when analytics failed
  assert.equal(attemptedTrack, 1);
  assert.ok(attemptedSummary >= 1);
  assert.equal(footerCountEl.textContent, 'Visitors —');
  assert.equal(pubDom.doc.getElementById('experienceTimeline').querySelectorAll('.experience-item').length, 1);

  // Privacy notice banner & Opt out button are completely removed from the public footer DOM/HTML/CSS
  assert.equal(pubDom.doc.getElementById('footer').querySelectorAll('#footerPrivacyNotice').length, 0);
  assert.equal(pubDom.doc.getElementById('footer').querySelectorAll('.footer-privacy-toggle').length, 0);
  const indexHtml = loadScript('index.html');
  assert.doesNotMatch(indexHtml, /Privacy-first analytics:|Opt out/i);
  assert.match(indexHtml, /id="footerVisitorCounter"/);
  const redesignCss = loadScript('public-redesign.css');
  assert.doesNotMatch(redesignCss, /\.footer-privacy-note|\.footer-privacy-toggle/);

  // Existing localStorage / DNT opt-out preference still prevents tracking without footer UI
  const optedOutDom = createPublicDom('https://koppalanaveen.github.io/');
  optedOutDom.storageMap.set('kn_portfolio_analytics_optout', '1');
  let optedOutTrackCalls = 0;
  let optedOutSummaryCalls = 0;
  optedOutDom.win.PortfolioConfig = { isCentralizedEnabled: () => false, getApiBaseUrl: () => 'http://127.0.0.1:8000' };
  optedOutDom.win.PortfolioDefaultSettings = { experience: [], education: [], services: [], skills: [] };
  optedOutDom.win.PortfolioSeedProjects = [];
  optedOutDom.win.fetch = async (url) => {
    if (String(url).includes('/api/analytics/track')) optedOutTrackCalls += 1;
    if (String(url).includes('/api/analytics/public-summary')) optedOutSummaryCalls += 1;
    return { ok: true, status: 200, json: async () => ({ unique_visitors: 1245 }) };
  };
  vm.runInContext(loadScript('portfolio-public.js'), vm.createContext({
    window: optedOutDom.win,
    document: optedOutDom.doc,
    navigator: optedOutDom.win.navigator,
    PortfolioDefaultSettings: optedOutDom.win.PortfolioDefaultSettings,
    PortfolioSeedProjects: [],
    PortfolioConfig: optedOutDom.win.PortfolioConfig,
    fetch: optedOutDom.win.fetch,
    Headers: globalThis.Headers,
    URL,
    Blob,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } }
  }));
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(optedOutTrackCalls, 0, 'Opted-out preference must still block analytics tracking');
  assert.ok(optedOutSummaryCalls >= 1);
  assert.equal(optedOutDom.doc.getElementById('footerVisitorCountText').textContent, '1,245 Visitors');
});

test('Footer live visitor counter formats counts, refreshes after tracking, pauses when hidden, and avoids duplicate views', async () => {
  const { win, doc } = createPublicDom('https://koppalanaveen.github.io/');
  const countEl = doc.getElementById('footerVisitorCountText');
  countEl.textContent = 'Visitors —';
  doc.hidden = false;
  doc.visibilityState = 'visible';

  win.PortfolioConfig = { isCentralizedEnabled: () => false, getApiBaseUrl: () => 'http://127.0.0.1:8000' };
  win.PortfolioDefaultSettings = { experience: [], education: [], services: [], skills: [] };
  win.PortfolioSeedProjects = [];

  let backendUniqueVisitors = 1245;
  let trackCount = 0;
  let summaryCount = 0;
  const scheduledIntervals = [];
  const clearedTimers = [];

  win.setTimeout = (fn, ms, ...args) => {
    if (ms === 45000) {
      const id = 9000 + scheduledIntervals.length + 1;
      scheduledIntervals.push({ id, fn, ms });
      return id;
    }
    return globalThis.setTimeout(fn, ms, ...args);
  };
  win.clearTimeout = (id) => {
    if (id > 9000) clearedTimers.push(id);
    else globalThis.clearTimeout(id);
  };

  win.fetch = async (url) => {
    if (String(url).includes('/api/analytics/track')) {
      trackCount += 1;
      backendUniqueVisitors += 1;
      return { ok: true, status: 200, json: async () => ({ recorded: true, visitor_id: 'vid_live_counter_12345' }) };
    }
    if (String(url).includes('/api/analytics/public-summary')) {
      summaryCount += 1;
      return { ok: true, status: 200, json: async () => ({ unique_visitors: backendUniqueVisitors }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  vm.runInContext(loadScript('portfolio-public.js'), vm.createContext({
    window: win,
    document: doc,
    navigator: win.navigator,
    PortfolioDefaultSettings: win.PortfolioDefaultSettings,
    PortfolioSeedProjects: [],
    PortfolioConfig: win.PortfolioConfig,
    fetch: win.fetch,
    Headers: globalThis.Headers,
    URL,
    Blob,
    console,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } }
  }));
  await new Promise((r) => setTimeout(r, 60));

  // Initial track recorded + summary refreshed cleanly without duplicating page_view
  assert.equal(trackCount, 1);
  assert.ok(summaryCount >= 2);
  assert.equal(countEl.textContent, '1,246 Visitors');
  assert.ok(scheduledIntervals.length >= 1);

  // Periodic tick refreshes count without issuing any new tracking event
  backendUniqueVisitors = 1250;
  const activeTimer = scheduledIntervals[scheduledIntervals.length - 1];
  await activeTimer.fn();
  assert.equal(countEl.textContent, '1,250 Visitors');
  assert.equal(trackCount, 1, 'Refreshing visitor counter must not create page_view tracking');

  // Hiding tab pauses periodic refresh cleanly
  const countBeforeHide = scheduledIntervals.length;
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  assert.ok(clearedTimers.length >= 1, 'Timer must pause when tab becomes hidden');
  assert.equal(scheduledIntervals.length, countBeforeHide);

  // Returning to visible tab resumes periodic refresh without duplicating track calls
  backendUniqueVisitors = 1251;
  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(scheduledIntervals.length > countBeforeHide, 'Polling resumes when returning to visible tab');
  assert.equal(trackCount, 1);
});

test('Footer counter refreshes immediately after page_view even when pre-track summary is still in flight', async () => {
  const { win, doc } = createPublicDom('https://koppalanaveen.github.io/');
  const countEl = doc.getElementById('footerVisitorCountText');
  countEl.textContent = 'Visitors —';
  doc.hidden = false;
  doc.visibilityState = 'visible';

  win.PortfolioConfig = { isCentralizedEnabled: () => false, getApiBaseUrl: () => 'http://127.0.0.1:8000' };
  win.PortfolioDefaultSettings = { experience: [], education: [], services: [], skills: [] };
  win.PortfolioSeedProjects = [];

  let releasePreTrackSummary;
  const preTrackGate = new Promise((resolve) => {
    releasePreTrackSummary = resolve;
  });

  let summaryCalls = 0;
  let pageViewCalls = 0;
  let currentBackendCount = 2;

  win.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.includes('/api/analytics/public-summary')) {
      summaryCalls += 1;
      if (summaryCalls === 1) {
        await preTrackGate;
        return { ok: true, status: 200, json: async () => ({ unique_visitors: 2 }) };
      }
      return { ok: true, status: 200, json: async () => ({ unique_visitors: currentBackendCount }) };
    }
    if (target.includes('/api/analytics/track')) {
      const payload = JSON.parse(init.body || '{}');
      if (payload.event_type === 'page_view') {
        pageViewCalls += 1;
        currentBackendCount = 3;
      }
      return { ok: true, status: 200, json: async () => ({ recorded: true, visitor_id: 'vid_race_test_123456' }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  vm.runInContext(loadScript('portfolio-public.js'), vm.createContext({
    window: win,
    document: doc,
    navigator: win.navigator,
    PortfolioDefaultSettings: win.PortfolioDefaultSettings,
    PortfolioSeedProjects: [],
    PortfolioConfig: win.PortfolioConfig,
    fetch: win.fetch,
    Headers: globalThis.Headers,
    URL,
    Blob,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, i = {}) { this.type = t; this.detail = i.detail; } }
  }));

  await new Promise((r) => setTimeout(r, 30));
  assert.equal(pageViewCalls, 1);
  assert.equal(summaryCalls, 1);

  // Release slow initial pre-track summary (which returns 2); forced post-track summary must immediately update to 3
  releasePreTrackSummary();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(pageViewCalls, 1, 'Must never create duplicate page_view calls to refresh the counter');
  assert.equal(summaryCalls, 2, 'Must follow slow pre-track summary with forced post-track summary');
  assert.equal(countEl.textContent, '3 Visitors');
});

test('Admin Analytics panel loads aggregated metrics, supports date filters, and shows clean empty state', async () => {
  const docMap = new Map();
  const root = createMockElement('html');
  const body = createMockElement('body');
  root.append(body);
  const register = (el) => {
    body.append(el);
    if (el.id) docMap.set(el.id, el);
    return el;
  };
  const doc = {
    body,
    documentElement: root,
    getElementById(id) {
      if (docMap.has(id)) return docMap.get(id);
      return register(createMockElement('div', id));
    },
    createElement: (tag) => createMockElement(tag),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t), children: [] }),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    querySelector: (sel) => root.querySelector(sel)
  };

  for (const id of [
    'tab-analytics',
    'analyticsMetrics',
    'analyticsStatus',
    'analyticsEmptyState',
    'analyticsDetailsGrid',
    'analyticsDailyChart',
    'analyticsChartRangeLabel',
    'analyticsMonthlyTableBody',
    'analyticsTopSectionsList',
    'analyticsWindowNote',
    'analyticsStartDate',
    'analyticsEndDate',
    'refreshAnalyticsButton'
  ]) {
    doc.getElementById(id);
  }
  const rangeForm = register(createMockElement('form', 'analyticsCustomRangeForm'));
  const btn7 = register(createMockElement('button'));
  btn7.classList.add('analytics-range-btn');
  btn7.dataset.analyticsDays = '7';
  const btn30 = register(createMockElement('button'));
  btn30.classList.add('analytics-range-btn');
  btn30.dataset.analyticsDays = '30';

  const queries = [];
  let mockOverview = {
    total_views: 0,
    estimated_unique_visitors: 0,
    today_visitors: 0,
    today_views: 0,
    month_visitors: 0,
    month_views: 0,
    returning_visitors: 0,
    period_views: 0,
    period_unique_visitors: 0,
    period_returning_visitors: 0,
    start_date: '2026-11-15',
    end_date: '2026-12-14',
    has_data: false,
    tracking_window_note: 'Unique visitors count distinct anonymous first-party browser IDs per UTC day.',
    daily: [],
    monthly: [],
    top_sections: []
  };

  const win = {
    location: new URL('https://koppalanaveen.github.io/admin.html'),
    document: doc,
    PortfolioConfig: { isCentralizedEnabled: () => true, getApiBaseUrl: () => 'http://127.0.0.1:8000' },
    PortfolioStore: {
      async getAnalyticsOverview(params) {
        queries.push(params);
        return structuredClone(mockOverview);
      }
    }
  };
  win.window = win;
  const analyticsSandbox = vm.createContext({
    window: win,
    document: doc,
    PortfolioConfig: win.PortfolioConfig,
    PortfolioStore: win.PortfolioStore,
    Intl,
    console
  });
  vm.runInContext(loadScript('portfolio-analytics-admin.js'), analyticsSandbox);

  // 1. Empty state
  doc.getElementById('tab-analytics').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(doc.getElementById('analyticsEmptyState').hidden, false);
  assert.equal(doc.getElementById('analyticsEmptyState').textContent, 'No visitor data collected yet.');
  assert.equal(doc.getElementById('analyticsDetailsGrid').hidden, true);

  // 2. Populated state + date filter click
  mockOverview = {
    total_views: 42,
    estimated_unique_visitors: 19,
    today_visitors: 4,
    today_views: 7,
    month_visitors: 19,
    month_views: 42,
    returning_visitors: 6,
    period_views: 15,
    period_unique_visitors: 9,
    period_returning_visitors: 3,
    start_date: '2026-12-08',
    end_date: '2026-12-14',
    has_data: true,
    tracking_window_note: 'Privacy-safe note.',
    daily: [
      { date: '2026-12-13', page_views: 8, unique_visitors: 5, returning_visitors: 1 },
      { date: '2026-12-14', page_views: 7, unique_visitors: 4, returning_visitors: 2 }
    ],
    monthly: [{ month: '2026-12', page_views: 42, unique_visitors: 19, returning_visitors: 6 }],
    top_sections: [{ target: '/', label: 'Portfolio Home', event_type: 'page_view', view_count: 42 }]
  };

  btn7.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(queries[1].days, 7);
  assert.equal(doc.getElementById('analyticsEmptyState').hidden, true);
  assert.equal(doc.getElementById('analyticsDetailsGrid').hidden, false);
  const metricValues = doc.getElementById('analyticsMetrics').querySelectorAll('strong').map((s) => s.textContent);
  assert.deepEqual(metricValues, ['42', '19', '4', '19', '6']);
  assert.equal(doc.getElementById('analyticsMonthlyTableBody').querySelectorAll('tr').length, 1);
  assert.equal(doc.getElementById('analyticsTopSectionsList').querySelectorAll('li').length, 1);
  assert.ok(rangeForm);
});

test('Research & Publications section with legacy sectionKind="custom" is classified as built-in everywhere and never duplicates Custom Sections', async () => {
  const { win, doc } = createPublicDom();
  const settingsData = {
    sectionOrder: [
      'builtin:hero',
      'builtin:projects',
      'builtin:research',
      'custom:section-cert-1',
      'custom:section-research-legacy'
    ],
    archivedPortfolioSections: ['builtin:learning'],
    hiddenPortfolioSections: []
  };
  const sectionsData = [
    {
      id: 'section-research-legacy',
      sectionKind: 'custom',
      title: 'Research & Publications',
      type: 'Research',
      published: true,
      displayOrder: 1
    },
    {
      id: 'section-cert-1',
      sectionKind: 'custom',
      title: 'Cerifications',
      type: 'Certification',
      published: true,
      displayOrder: 7
    }
  ];
  const entriesData = [
    {
      id: 'research-paper-1',
      sectionId: 'section-research-legacy',
      title: 'Square2Sanctuary: Your Personalized House Plan Generator',
      shortDescription: 'Original research paper preserved intact.',
      details: { authors: 'Naveen K', publicationYear: '2026', paperType: 'Journal' },
      published: true,
      displayOrder: 0
    }
  ];

  win.PortfolioConfig = { isCentralizedEnabled: () => false, getApiBaseUrl: () => '' };
  win.PortfolioDefaultSettings = {};
  win.PortfolioSeedProjects = [];
  const sandbox = vm.createContext({
    window: win,
    document: doc,
    navigator: win.navigator,
    PortfolioDefaultSettings: win.PortfolioDefaultSettings,
    PortfolioSeedProjects: [],
    PortfolioConfig: win.PortfolioConfig,
    URL,
    Blob,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask
  });
  vm.runInContext(loadScript('portfolio-research.js'), sandbox);
  vm.runInContext(loadScript('portfolio-store.js'), sandbox);

  const normalized = win.PortfolioStore.normalizeGlobalSectionOrder(
    settingsData.sectionOrder,
    [],
    sectionsData,
    settingsData.archivedPortfolioSections
  );
  assert.equal(normalized.all.includes('custom:section-research-legacy'), false);
  assert.equal(normalized.all.includes('custom:section-cert-1'), true);
  assert.equal(normalized.all.includes('builtin:research'), true);

  // Verify portfolio-sections-admin renders ONLY Cerifications in Custom Sections
  for (const id of [
    'sectionsPanel',
    'managedSections',
    'customSectionsSummary',
    'deleteSectionSelect',
    'deleteSectionStatus',
    'deleteSectionAction',
    'reviewDeleteSectionButton',
    'allSectionsCount',
    'visibleSectionsCount',
    'invisibleSectionsCount',
    'archivedSectionsCount',
    'archivePortfolioSectionButton',
    'portfolioSectionArchiveStatus',
    'managedSectionEntries',
    'archiveSectionDialog',
    'deleteSectionDialog',
    'sectionPublicationDialog',
    'sectionEditorDialog',
    'sectionEntryEditorDialog',
    'sectionPreviewDialog',
    'sectionForm',
    'sectionEntryForm'
  ]) {
    doc.getElementById(id);
  }
  const admStore = {
    listSections: async () => structuredClone(sectionsData),
    listSectionEntries: async () => structuredClone(entriesData),
    getPortfolioSettings: async () => structuredClone(settingsData),
    getAsset: async () => null,
    normalizeGlobalSectionOrder: win.PortfolioStore.normalizeGlobalSectionOrder,
    formatSectionSerial: win.PortfolioStore.formatSectionSerial
  };
  const admDoc = {
    ...doc,
    getElementById(id) {
      const el = doc.getElementById(id);
      el.showModal = () => {};
      el.close = () => {};
      return el;
    },
    querySelectorAll: (sel) => doc.querySelectorAll(sel),
    querySelector: (sel) => doc.querySelector(sel)
  };
  const sectionsAdminSandbox = vm.createContext({
    window: { ...win, PortfolioStore: admStore, PortfolioResearch: win.PortfolioResearch },
    document: admDoc,
    PortfolioStore: admStore,
    PortfolioResearch: win.PortfolioResearch,
    FormData: class { constructor() {} get() { return ''; } },
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
    URL,
    console,
    setTimeout,
    clearTimeout
  });
  // Ensure optional event bindings in portfolio-sections-admin have elements
  for (const id of [
    'addSectionButton', 'addSectionEntryButton', 'sectionCoverInput',
    'openDeleteSectionDialogButton', 'cancelDeleteSectionButton', 'reviewDeleteSectionButton',
    'archivePortfolioSectionButton', 'cancelArchiveSectionButton', 'confirmArchiveSectionButton',
    'cancelSectionPublicationButton', 'confirmSectionPublicationButton', 'backToSectionsButton',
    'backToPortfolioSectionsButton', 'closeSectionPreviewButton', 'deleteSectionFromDetailButton',
    'toggleSectionPublicationButton'
  ]) {
    admDoc.getElementById(id);
  }
  const customContainer = admDoc.createElement('div');
  customContainer.classList.add('portfolio-custom-sections');
  customContainer.append(admDoc.getElementById('managedSections'));
  admDoc.body.append(customContainer);

  vm.runInContext(loadScript('portfolio-sections-admin.js'), sectionsAdminSandbox);
  await new Promise((r) => setTimeout(r, 25));

  const customCards = doc.getElementById('managedSections').querySelectorAll('.management-record');
  assert.equal(customCards.length, 1, 'Custom Sections must contain ONLY genuine custom sections (Cerifications), never duplicate Research');
  assert.equal(customCards[0].dataset.sectionId, 'section-cert-1');
  assert.equal(
    doc.getElementById('customSectionsSummary').textContent.startsWith('1 custom section'),
    true
  );
});
