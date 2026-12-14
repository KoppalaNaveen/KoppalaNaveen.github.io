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

function createClassList() {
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
    contains: (name) => set.has(name),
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
    alt: '',
    loading: '',
    decoding: '',
    fetchPriority: '',
    href: '',
    download: '',
    target: '',
    rel: '',
    title: '',
    type: '',
    checked: false,
    name: '',
    dataset: {},
    style: { setProperty() {} },
    elements: new Proxy({}, {
      get(target, prop) {
        if (!(prop in target)) target[prop] = createMockElement('input');
        return target[prop];
      }
    }),
    children,
    childNodes: children,
    get options() {
      return children;
    },
    get childElementCount() {
      return children.length;
    },
    parentElement: null,
    classList: createClassList(),
    className: '',
    setAttribute(name, val) {
      const str = String(val);
      attrs.set(name, str);
      if (name === 'href') el.href = str;
      if (name === 'download') el.download = str;
      if (name === 'src') el.src = str;
      if (name === 'aria-pressed') el.ariaPressed = str;
    },
    getAttribute(name) {
      if (name === 'href' && !attrs.has('href') && el.href) return el.href;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === 'src') el.src = '';
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async dispatchEvent(event) {
      const evt = {
        type: event.type,
        button: 0,
        defaultPrevented: false,
        target: el,
        currentTarget: el,
        ...event,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {}
      };
      for (const fn of listeners.get(evt.type) || []) {
        await fn(evt);
      }
      return evt;
    },
    click() {
      return el.dispatchEvent({ type: 'click' });
    },
    append(...nodes) {
      nodes.forEach((n) => {
        if (typeof n === 'string') return;
        if (n.parentElement && n.parentElement !== el) {
          const oldIdx = n.parentElement.children.indexOf(n);
          if (oldIdx >= 0) n.parentElement.children.splice(oldIdx, 1);
        }
        const existingIdx = children.indexOf(n);
        if (existingIdx >= 0) children.splice(existingIdx, 1);
        n.parentElement = el;
        children.push(n);
      });
    },
    prepend(...nodes) {
      [...nodes].reverse().forEach((n) => {
        if (typeof n === 'string') return;
        n.parentElement = el;
        children.unshift(n);
      });
    },
    replaceChildren(...nodes) {
      children.forEach((c) => { if (c && c.parentElement === el) c.parentElement = null; });
      children.length = 0;
      el.append(...nodes);
    },
    remove() {
      if (el.parentElement) {
        const idx = el.parentElement.children.indexOf(el);
        if (idx >= 0) el.parentElement.children.splice(idx, 1);
        el.parentElement = null;
      }
    },
    closest() { return null; },
    _matchSelector(node, sel) {
      if (!node || typeof sel !== 'string') return false;
      if (sel.startsWith('.')) return String(node.className || '').split(/\s+/).includes(sel.slice(1));
      if (sel.startsWith('#')) return node.id === sel.slice(1);
      if (sel === '[data-section-id]') return Boolean(node.dataset && node.dataset.sectionId);
      return node.tagName && node.tagName.toLowerCase() === sel.toLowerCase();
    },
    querySelectorAll(selector) {
      const results = [];
      const selectors = selector.split(',').map((s) => s.trim());
      const visit = (node) => {
        for (const child of node.children || []) {
          if (selectors.some((sel) => {
            if (sel.includes(' ')) {
              const parts = sel.split(/\s+/);
              return el._matchSelector(child, parts[parts.length - 1]);
            }
            return el._matchSelector(child, sel);
          })) {
            results.push(child);
          }
          visit(child);
        }
      };
      visit(el);
      return results;
    },
    querySelector(selector) {
      const all = el.querySelectorAll(selector);
      if (all[0]) return all[0];
      if (!el._fallbackChildren) el._fallbackChildren = new Map();
      if (!el._fallbackChildren.has(selector)) el._fallbackChildren.set(selector, createMockElement('div'));
      return el._fallbackChildren.get(selector);
    },
    scrollIntoView() {},
    focus() {},
    showModal() { el.open = true; },
    close() { el.open = false; }
  };
  return el;
}

function createDomEnv(locationHref = 'https://koppalanaveen.github.io/admin.html') {
  const byId = new Map();
  const root = createMockElement('html');
  const head = createMockElement('head');
  const body = createMockElement('body');
  root.append(head, body);

  const doc = {
    head,
    body,
    documentElement: root,
    getElementById(id) {
      if (!byId.has(id)) {
        const node = createMockElement('div', id);
        byId.set(id, node);
      }
      return byId.get(id);
    },
    createElement(tag) {
      return createMockElement(tag);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text) };
    },
    querySelector(sel) {
      if (sel === 'footer.footer') return byId.get('__footer__') || null;
      return root.querySelector(sel);
    },
    querySelectorAll(sel) {
      if (sel === 'main section.section') {
        const main = doc.getElementById('mainContent');
        const list = [];
        for (const child of main.children) {
          if (String(child.className || '').split(/\s+/).includes('section')) list.push(child);
          for (const nested of child.children || []) {
            if (String(nested.className || '').split(/\s+/).includes('section')) list.push(nested);
          }
        }
        return list;
      }
      if (sel === '#portfolioSectionCards .portfolio-section-card, #managedSections [data-section-id]') {
        return [
          ...doc.getElementById('portfolioSectionCards').children,
          ...doc.getElementById('managedSections').children.filter((c) => c.dataset.sectionId)
        ];
      }
      if (sel === '#sectionsPanel .section-move-btn') {
        return [
          ...doc.getElementById('portfolioSectionCards').querySelectorAll('.section-move-btn'),
          ...doc.getElementById('managedSections').querySelectorAll('.section-move-btn')
        ];
      }
      return root.querySelectorAll(sel);
    }
  };

  const win = {
    location: new URL(locationHref),
    URL,
    Blob,
    FormData,
    Headers,
    document: doc,
    Node: { TEXT_NODE: 3 },
    Option: class Option {
      constructor(text = '', value = '') {
        this.textContent = text;
        this.value = value;
      }
    },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setTimeout,
    clearTimeout,
    addEventListener() {},
    dispatchEvent() {},
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    localStorage: {
      _m: new Map(),
      getItem(k) { return this._m.get(k) ?? null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); }
    },
    sessionStorage: {
      _m: new Map(),
      getItem(k) { return this._m.get(k) ?? null; },
      setItem(k, v) { this._m.set(k, String(v)); },
      removeItem(k) { this._m.delete(k); }
    },
    console
  };
  win.window = win;
  win.globalThis = win;
  return { win, doc, byId };
}

test('PortfolioStore pure section ordering helpers enforce boundaries and isolate archived sections', () => {
  const { win } = createDomEnv();
  vm.runInNewContext(loadScript('portfolio-store.js'), win);

  const normalized = win.PortfolioStore.normalizeBuiltInSectionOrder(
    ['hero', 'projects', 'about', 'learning'],
    ['builtin:learning']
  );
  assert.equal(normalized.active[0], 'hero');
  assert.equal(normalized.active[1], 'projects');
  assert.equal(normalized.active[2], 'about');
  assert.ok(!normalized.active.includes('learning'));
  assert.deepEqual([...normalized.archived], ['learning']);

  assert.equal(win.PortfolioStore.computeMovedOrder(['hero', 'projects', 'about'], 'hero', -1), null);
  assert.equal(win.PortfolioStore.computeMovedOrder(['hero', 'projects', 'about'], 'about', 1), null);
  assert.deepEqual(
    [...win.PortfolioStore.computeMovedOrder(['hero', 'projects', 'about'], 'projects', 1)],
    ['hero', 'about', 'projects']
  );
  assert.equal(win.PortfolioStore.formatSectionSerial(0), '01');
  assert.equal(win.PortfolioStore.formatSectionSerial(10), '11');

  const partitioned = win.PortfolioStore.partitionCustomSections(
    [
      { id: 'c-arch', title: 'Archived', displayOrder: 0 },
      { id: 'c-b', title: 'Beta', displayOrder: 2 },
      { id: 'c-a', title: 'Alpha', displayOrder: 1 }
    ],
    ['custom:c-arch']
  );
  assert.deepEqual(partitioned.active.map((s) => s.id), ['c-a', 'c-b']);
  assert.deepEqual(partitioned.archived.map((s) => s.id), ['c-arch']);
});

test('Admin built-in and custom section cards show serials, move boundaries, filter stability, and prevent duplicate reorder calls', async () => {
  const { win, doc } = createDomEnv('https://koppalanaveen.github.io/admin.html');
  const orderCalls = [];
  let releaseOrderSave = null;

  let mockBundle = {
    projects: [],
    learningEntries: [],
    sections: [
      { id: 'sec-1', sectionKind: 'custom', title: 'Cerifications', type: 'Certification', displayOrder: 0, published: true },
      { id: 'sec-2', sectionKind: 'custom', title: 'Honors', type: 'Achievement', displayOrder: 1, published: false },
      { id: 'sec-arch', sectionKind: 'custom', title: 'Old Archive', type: 'Custom', displayOrder: 2, published: true }
    ],
    sectionEntries: [],
    settings: {
      id: 'portfolio',
      hiddenPortfolioSections: ['about'],
      archivedPortfolioSections: ['builtin:learning', 'custom:sec-arch'],
      builtInSectionOrder: ['hero', 'about', 'skills', 'services', 'projects', 'research', 'experience', 'education', 'resume', 'contact', 'footer', 'learning']
    },
    assets: {}
  };

  win.PortfolioConfig = {
    isCentralizedEnabled: () => true,
    getApiBaseUrl: () => 'https://koppala-naveen-portfolio-api.onrender.com'
  };
  win.PortfolioAuthSession = { getAccessToken: () => 'token' };
  win.PortfolioDefaultSettings = {};
  win.PortfolioResearch = {
    isResearchSection: () => false,
    createManifest: () => ({ sectionIds: [], entryIds: [] })
  };

  win.fetch = async (url, options = {}) => {
    if (url.endsWith('/api/admin/portfolio')) {
      return { ok: true, status: 200, json: async () => structuredClone(mockBundle) };
    }
    if (url.endsWith('/api/admin/sections/order')) {
      const payload = JSON.parse(options.body);
      orderCalls.push(payload);
      await new Promise((resolve) => { releaseOrderSave = resolve; });
      mockBundle.settings.builtInSectionOrder = payload.builtInSectionOrder;
      const rank = new Map(payload.customSectionOrder.map((id, idx) => [id, idx]));
      mockBundle.sections.forEach((sec) => {
        if (rank.has(sec.id)) sec.displayOrder = rank.get(sec.id);
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          builtInSectionOrder: payload.builtInSectionOrder,
          customSectionOrder: payload.customSectionOrder
        })
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  // Mount filter buttons & section containers
  const filtersHost = doc.getElementById('sectionViewFilters');
  for (const key of ['all', 'visible', 'invisible', 'archived']) {
    const btn = createMockElement('button');
    btn.dataset.sectionFilter = key;
    filtersHost.append(btn);
  }
  doc.body.append(
    filtersHost,
    doc.getElementById('portfolioSectionsIndex'),
    doc.getElementById('portfolioSectionCards'),
    doc.getElementById('managedSections'),
    doc.getElementById('managementToast')
  );

  vm.runInNewContext(loadScript('portfolio-store.js'), win);
  vm.runInNewContext(loadScript('portfolio-sections-admin.js'), win);
  vm.runInNewContext(loadScript('portfolio-content-admin.js'), win);
  await new Promise((r) => setTimeout(r, 30));

  const builtInCards = doc.getElementById('portfolioSectionCards').children;
  assert.equal(builtInCards.length, 12);
  assert.equal(builtInCards[0].dataset.sectionId, 'hero');
  assert.equal(builtInCards[0].dataset.sectionSerial, '01');
  assert.equal(builtInCards[10].dataset.sectionId, 'footer');
  assert.equal(builtInCards[10].dataset.sectionSerial, '11');
  // Archived learning stays excluded from active numbering 01..11
  assert.equal(builtInCards[11].dataset.sectionId, 'learning');
  assert.equal(builtInCards[11].dataset.sectionSerial, undefined);

  // Boundary disabled checks on first/last active built-in cards
  const firstMoveBtns = builtInCards[0].querySelectorAll('.section-move-btn');
  assert.equal(firstMoveBtns[0].disabled, true);
  assert.equal(firstMoveBtns[1].disabled, false);
  const lastActiveMoveBtns = builtInCards[10].querySelectorAll('.section-move-btn');
  assert.equal(lastActiveMoveBtns[0].disabled, false);
  assert.equal(lastActiveMoveBtns[1].disabled, true);

  // Click Move Down on 01 (hero) twice rapidly while save is pending -> only 1 API request!
  firstMoveBtns[1].click();
  firstMoveBtns[1].click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(orderCalls.length, 1);
  assert.equal(orderCalls[0].builtInSectionOrder[0], 'about');
  assert.equal(orderCalls[0].builtInSectionOrder[1], 'hero');

  releaseOrderSave();
  await new Promise((r) => setTimeout(r, 30));

  const reorderedBuiltIns = doc.getElementById('portfolioSectionCards').children;
  assert.equal(reorderedBuiltIns[0].dataset.sectionId, 'about');
  assert.equal(reorderedBuiltIns[0].dataset.sectionSerial, '01');
  assert.equal(reorderedBuiltIns[1].dataset.sectionId, 'hero');
  assert.equal(reorderedBuiltIns[1].dataset.sectionSerial, '02');

  // Reorder custom section Cerifications (01) down past Honors (02)
  const customCardsBefore = doc.getElementById('managedSections').children;
  assert.equal(customCardsBefore[0].dataset.sectionSerial, '01');
  assert.equal(customCardsBefore[1].dataset.sectionSerial, '02');
  assert.equal(customCardsBefore[2].dataset.sectionSerial, undefined);
  const customMoveDown = customCardsBefore[0].querySelectorAll('.section-move-btn')[1];
  customMoveDown.click();
  await new Promise((r) => setTimeout(r, 10));
  releaseOrderSave();
  await new Promise((r) => setTimeout(r, 30));

  const customCardsAfter = doc.getElementById('managedSections').children;
  assert.equal(customCardsAfter[0].dataset.sectionId, 'sec-2');
  assert.equal(customCardsAfter[0].dataset.sectionSerial, '01');
  assert.equal(customCardsAfter[1].dataset.sectionId, 'sec-1');
  assert.equal(customCardsAfter[1].dataset.sectionSerial, '02');

  // Switch filter to Visible Sections -> sec-1 (position 02) keeps serial 02 cleanly
  win.PortfolioSectionsAdmin.refreshFilters();
  const filterInvisibleBtn = filtersHost.children[2];
  await filterInvisibleBtn.click();
  const visibleHonors = doc.getElementById('managedSections').children[0];
  assert.equal(visibleHonors.dataset.sectionSerial, '01');
  const heroCard = doc.getElementById('portfolioSectionCards').children[1];
  assert.equal(heroCard.dataset.sectionSerial, '02');
});

test('Public portfolio applies saved section order, deduplicates bundle fetch, uses no-cache, and prioritizes optimized profile photo', async () => {
  const { win, doc } = createDomEnv('https://koppalanaveen.github.io/');
  let apiPortfolioRequests = [];

  // Build real #mainContent children in default index.html order
  const main = doc.getElementById('mainContent');
  for (const [id, eyebrowText] of [
    ['home', null],
    ['about', '01 / ABOUT'],
    ['skills', '02 / TOOLKIT'],
    ['services', '03 / HOW I CAN HELP'],
    ['projects', '04 / SELECTED WORK'],
    ['dynamicSectionsMount', null],
    ['academicProfilesMount', null],
    ['learning', '05 / LEARNING'],
    ['experience', '06 / EXPERIENCE'],
    ['education', '07 / EDUCATION'],
    ['resume', null],
    ['contact', null]
  ]) {
    const sec = doc.getElementById(id);
    sec.tagName = id === 'dynamicSectionsMount' || id === 'academicProfilesMount' ? 'DIV' : 'SECTION';
    sec.className = id === 'dynamicSectionsMount' || id === 'academicProfilesMount' ? '' : 'section';
    if (eyebrowText) {
      const heading = createMockElement('div');
      heading.className = 'section-heading';
      const eb = createMockElement('p');
      eb.className = 'eyebrow';
      eb.textContent = eyebrowText;
      heading.append(eb);
      sec.append(heading);
    }
    main.append(sec);
  }
  doc.body.append(main);

  const remoteBundle = {
    projects: [],
    learningEntries: [],
    sections: [
      { id: 'sec-2', sectionKind: 'custom', title: 'Honors', type: 'Achievement', displayOrder: 0, published: true },
      { id: 'sec-1', sectionKind: 'custom', title: 'Cerifications', type: 'Certification', displayOrder: 1, published: true }
    ],
    sectionEntries: [],
    settings: {
      id: 'portfolio',
      builtInSectionOrder: ['hero', 'projects', 'about', 'skills', 'services', 'research', 'experience', 'education', 'resume', 'contact', 'footer', 'learning']
    },
    profilePhotoId: 'profile-1',
    contactPhotoId: null,
    assets: {
      'profile-1': {
        id: 'profile-1',
        role: 'profile-photo',
        name: 'image.jpg',
        type: 'image/jpeg',
        size: 115540,
        url: 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/orig.jpg',
        optimizedUrl: 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/display.webp'
      }
    }
  };

  win.PortfolioConfig = {
    isCentralizedEnabled: () => true,
    getApiBaseUrl: () => 'https://koppala-naveen-portfolio-api.onrender.com'
  };
  win.PortfolioAuthSession = { getAccessToken: () => '' };
  win.PortfolioSeedProjects = [];
  win.PortfolioDefaultSettings = {};
  win.PortfolioResearch = {
    isResearchSection: () => false,
    isResearchEntry: () => false
  };
  win.fetch = async (url, options = {}) => {
    apiPortfolioRequests.push({ url, cache: options.cache });
    return { ok: true, status: 200, json: async () => structuredClone(remoteBundle) };
  };

  vm.runInNewContext(loadScript('portfolio-store.js'), win);
  vm.runInNewContext(loadScript('portfolio-public.js'), win);
  await new Promise((r) => setTimeout(r, 40));

  // Verify zero duplicate /api/portfolio requests on initial boot and no-cache conditional header mode
  assert.equal(apiPortfolioRequests.length, 1);
  assert.equal(apiPortfolioRequests[0].cache, 'no-cache');

  // Verify DOM section order updated to ['home', 'projects', 'about', ...]
  const orderedIds = main.children.map((el) => el.id);
  assert.deepEqual(orderedIds.slice(0, 6), ['home', 'projects', 'about', 'skills', 'services', 'dynamicSectionsMount']);

  // Verify custom sections rendered inside dynamicSectionsMount in backend saved order
  const dynamicChildren = doc.getElementById('dynamicSectionsMount').children.map(
    (c) => c.dataset.sectionId || c.dataset.builtinSection
  );
  assert.deepEqual(dynamicChildren, ['sec-2', 'sec-1', 'research']);

  // Verify dynamic section numbering matches new order (Projects became 01, About became 02)
  assert.equal(doc.getElementById('projects').querySelector('.eyebrow').textContent, '01 / SELECTED WORK');
  assert.equal(doc.getElementById('about').querySelector('.eyebrow').textContent, '02 / ABOUT');

  // Verify profile photo prefers optimized WebP variant, sets eager high priority, and injects preload hint
  const heroImg = doc.getElementById('profilePhoto');
  assert.equal(heroImg.src, 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/display.webp');
  assert.equal(heroImg.fetchPriority, 'high');
  assert.equal(heroImg.decoding, 'async');
  const preloadLink = doc.head.children.find((node) => node.dataset && node.dataset.dynamicProfilePreload === 'true');
  assert.ok(preloadLink);
  assert.equal(preloadLink.href, heroImg.src);

  // If optimized variant errors, cleanly fall back to preserved original url
  await heroImg.dispatchEvent({ type: 'error' });
  assert.equal(heroImg.src, 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/orig.jpg');
});
