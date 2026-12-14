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
    classList: null,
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
  el.classList = createClassList(el);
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
      if (byId.has(id)) return byId.get(id);
      const found = root.querySelectorAll(`#${id}`)[0];
      if (found) return found;
      const node = createMockElement('div', id);
      byId.set(id, node);
      return node;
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

test('PortfolioStore global section ordering unifies built-in and custom sections and isolates archived items', () => {
  const { win } = createDomEnv();
  vm.runInNewContext(loadScript('portfolio-store.js'), win);

  const global = win.PortfolioStore.normalizeGlobalSectionOrder(
    null,
    null,
    [
      { id: 'section-cert', sectionKind: 'custom', title: 'Cerifications', displayOrder: 7 },
      { id: 'sec-arch', sectionKind: 'custom', title: 'Old Archive', displayOrder: 0 }
    ],
    ['builtin:learning', 'custom:sec-arch']
  );

  // Active order: 01 hero, 02 about, 03 skills, 04 services, 05 projects, 06 research, 07 Cerifications, 08 experience...
  assert.equal(global.activeIndexMap.get('builtin:hero'), 0);
  assert.equal(global.activeIndexMap.get('builtin:research'), 5);
  assert.equal(global.activeIndexMap.get('custom:section-cert'), 6);
  assert.equal(global.activeIndexMap.get('builtin:experience'), 7);
  assert.equal(global.activeIndexMap.has('builtin:learning'), false);
  assert.equal(global.activeIndexMap.has('custom:sec-arch'), false);
  assert.equal(global.archived.length, 2);
  assert.ok(global.archived.includes('builtin:learning') && global.archived.includes('custom:sec-arch'));

  // Move Cerifications (pos 7) up -> pos 6 (swaps with builtin:research)
  const movedUp = win.PortfolioStore.computeMovedGlobalOrder(
    global.all,
    global.builtIn,
    [{ id: 'section-cert', sectionKind: 'custom', title: 'Cerifications', displayOrder: 7 }],
    ['builtin:learning'],
    'custom:section-cert',
    -1
  );
  assert.equal(movedUp.nextIndex, 5);
  assert.equal(movedUp.sectionOrder[5], 'custom:section-cert');
  assert.equal(movedUp.sectionOrder[6], 'builtin:research');

  // Boundaries
  assert.equal(win.PortfolioStore.computeMovedOrder(['builtin:hero', 'custom:section-cert'], 'builtin:hero', -1), null);
  assert.equal(win.PortfolioStore.computeMovedOrder(['builtin:hero', 'custom:section-cert'], 'custom:section-cert', 1), null);
  assert.equal(win.PortfolioStore.formatSectionSerial(6), '07');
});

test('Admin built-in and custom section cards display true global serial numbers, move across boundaries, and guard concurrent calls', async () => {
  const { win, doc } = createDomEnv('https://koppalanaveen.github.io/admin.html');
  const orderCalls = [];
  let releaseOrderSave = null;

  let mockBundle = {
    projects: [],
    learningEntries: [],
    sections: [
      { id: 'sec-1', sectionKind: 'custom', title: 'Cerifications', type: 'Certification', displayOrder: 7, published: true },
      { id: 'sec-2', sectionKind: 'custom', title: 'Honors', type: 'Achievement', displayOrder: 8, published: false },
      { id: 'sec-arch', sectionKind: 'custom', title: 'Old Archive', type: 'Custom', displayOrder: 9, published: true }
    ],
    sectionEntries: [],
    settings: {
      id: 'portfolio',
      hiddenPortfolioSections: ['about'],
      archivedPortfolioSections: ['builtin:learning', 'custom:sec-arch']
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
      mockBundle.settings.sectionOrder = payload.sectionOrder;
      mockBundle.settings.builtInSectionOrder = payload.builtInSectionOrder;
      const rank = new Map((payload.customSectionOrder || []).map((id, idx) => [id, idx]));
      mockBundle.sections.forEach((sec) => {
        if (rank.has(sec.id)) sec.displayOrder = rank.get(sec.id);
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          sectionOrder: payload.sectionOrder,
          builtInSectionOrder: payload.builtInSectionOrder,
          customSectionOrder: payload.customSectionOrder
        })
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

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
  assert.equal(builtInCards[5].dataset.sectionId, 'research');
  assert.equal(builtInCards[5].dataset.sectionSerial, '06');
  // Positions 07 (Cerifications) and 08 (Honors) are custom sections, so experience starts at 09!
  assert.equal(builtInCards[6].dataset.sectionId, 'experience');
  assert.equal(builtInCards[6].dataset.sectionSerial, '09');
  assert.equal(builtInCards[10].dataset.sectionId, 'footer');
  assert.equal(builtInCards[10].dataset.sectionSerial, '13');
  assert.equal(builtInCards[11].dataset.sectionId, 'learning');
  assert.equal(builtInCards[11].dataset.sectionSerial, undefined);

  // Custom sections MUST start at global position 07, NOT 01!
  const customCardsBefore = doc.getElementById('managedSections').children;
  assert.equal(customCardsBefore[0].dataset.sectionId, 'sec-1');
  assert.equal(customCardsBefore[0].dataset.sectionSerial, '07');
  assert.equal(customCardsBefore[1].dataset.sectionId, 'sec-2');
  assert.equal(customCardsBefore[1].dataset.sectionSerial, '08');
  assert.equal(customCardsBefore[2].dataset.sectionId, 'sec-arch');
  assert.equal(customCardsBefore[2].dataset.sectionSerial, undefined);

  // Boundary checks: hero (01) cannot move up; footer (13) cannot move down; Cerifications (07) can move BOTH up and down
  assert.equal(builtInCards[0].querySelectorAll('.section-move-btn')[0].disabled, true);
  assert.equal(builtInCards[10].querySelectorAll('.section-move-btn')[1].disabled, true);
  const certMoveBtns = customCardsBefore[0].querySelectorAll('.section-move-btn');
  assert.equal(certMoveBtns[0].disabled, false);
  assert.equal(certMoveBtns[1].disabled, false);

  // Move Cerifications (07) UP twice rapidly -> only 1 API call; swaps with Research (06)!
  certMoveBtns[0].click();
  certMoveBtns[0].click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(orderCalls.length, 1);
  assert.equal(orderCalls[0].sectionOrder[5], 'custom:sec-1');
  assert.equal(orderCalls[0].sectionOrder[6], 'builtin:research');

  releaseOrderSave();
  await new Promise((r) => setTimeout(r, 30));

  // Verify BOTH built-in and custom cards updated global serials immediately!
  const builtInsAfterCertUp = doc.getElementById('portfolioSectionCards').children;
  const customAfterCertUp = doc.getElementById('managedSections').children;
  assert.equal(customAfterCertUp[0].dataset.sectionId, 'sec-1');
  assert.equal(customAfterCertUp[0].dataset.sectionSerial, '06');
  assert.equal(builtInsAfterCertUp[5].dataset.sectionId, 'research');
  assert.equal(builtInsAfterCertUp[5].dataset.sectionSerial, '07');
  assert.equal(customAfterCertUp[1].dataset.sectionId, 'sec-2');
  assert.equal(customAfterCertUp[1].dataset.sectionSerial, '08');
  assert.equal(builtInsAfterCertUp[6].dataset.sectionId, 'experience');
  assert.equal(builtInsAfterCertUp[6].dataset.sectionSerial, '09');

  // Now move Research (07) DOWN -> swaps with Honors (08) so Honors becomes 07 and Research becomes 08!
  builtInsAfterCertUp[5].querySelectorAll('.section-move-btn')[1].click();
  await new Promise((r) => setTimeout(r, 10));
  releaseOrderSave();
  await new Promise((r) => setTimeout(r, 30));

  const builtInsAfterResDown = doc.getElementById('portfolioSectionCards').children;
  const customAfterResDown = doc.getElementById('managedSections').children;
  assert.equal(customAfterResDown[1].dataset.sectionId, 'sec-2');
  assert.equal(customAfterResDown[1].dataset.sectionSerial, '07');
  assert.equal(builtInsAfterResDown[5].dataset.sectionId, 'research');
  assert.equal(builtInsAfterResDown[5].dataset.sectionSerial, '08');

  // Filtering preserves true global serials (Invisible keeps Honors at 07 and About at 02)
  await filtersHost.children[2].click();
  assert.equal(customAfterResDown[1].dataset.sectionSerial, '07');
  assert.equal(builtInsAfterResDown[1].dataset.sectionSerial, '02');
});

test('Public portfolio applies unified global order across built-in and custom sections, deduplicates bundle fetch, uses no-cache, and prioritizes optimized profile photo', async () => {
  const { win, doc } = createDomEnv('https://koppalanaveen.github.io/');
  let apiPortfolioRequests = [];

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

  // Move sec-1 (Cerifications) BEFORE research (06) and sec-2 AFTER experience in unified sectionOrder!
  const remoteBundle = {
    projects: [],
    learningEntries: [],
    sections: [
      { id: 'sec-1', sectionKind: 'custom', title: 'Cerifications', type: 'Certification', displayOrder: 0, published: true },
      { id: 'sec-2', sectionKind: 'custom', title: 'Honors', type: 'Achievement', displayOrder: 1, published: true }
    ],
    sectionEntries: [],
    settings: {
      id: 'portfolio',
      archivedPortfolioSections: ['builtin:learning'],
      sectionOrder: [
        'builtin:hero',
        'builtin:projects',
        'builtin:about',
        'builtin:skills',
        'builtin:services',
        'custom:sec-1',
        'builtin:research',
        'builtin:experience',
        'custom:sec-2',
        'builtin:education',
        'builtin:resume',
        'builtin:contact',
        'builtin:footer',
        'builtin:learning'
      ]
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
    if (String(url).includes('/api/portfolio')) {
      apiPortfolioRequests.push({ url, cache: options.cache });
    }
    return { ok: true, status: 200, json: async () => structuredClone(remoteBundle) };
  };

  vm.runInNewContext(loadScript('portfolio-store.js'), win);
  vm.runInNewContext(loadScript('portfolio-public.js'), win);
  await new Promise((r) => setTimeout(r, 40));

  assert.equal(apiPortfolioRequests.length, 1);
  assert.equal(apiPortfolioRequests[0].cache, 'no-cache');

  // Verify exact unified DOM order in #mainContent matches Admin global order
  const orderedIds = main.children.map((el) => el.id);
  assert.deepEqual(orderedIds.slice(0, 10), [
    'home',
    'projects',
    'about',
    'skills',
    'services',
    'portfolio-section-sec-1',
    'dynamicSectionsMount',
    'academicProfilesMount',
    'experience',
    'portfolio-section-sec-2'
  ]);

  // Verify dynamic public section eyebrow numbering matches exact interleaved global order
  assert.equal(doc.getElementById('projects').querySelector('.eyebrow').textContent, '01 / SELECTED WORK');
  assert.equal(doc.getElementById('about').querySelector('.eyebrow').textContent, '02 / ABOUT');
  assert.equal(doc.getElementById('portfolio-section-sec-1').querySelector('.eyebrow').textContent, '05 / CERTIFICATION');
  assert.equal(doc.getElementById('experience').querySelector('.eyebrow').textContent, '07 / EXPERIENCE');
  assert.equal(doc.getElementById('portfolio-section-sec-2').querySelector('.eyebrow').textContent, '08 / ACHIEVEMENT');

  const heroImg = doc.getElementById('profilePhoto');
  assert.equal(heroImg.src, 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/display.webp');
  assert.equal(heroImg.fetchPriority, 'high');
  assert.equal(heroImg.decoding, 'async');
  const preloadLink = doc.head.children.find((node) => node.dataset && node.dataset.dynamicProfilePreload === 'true');
  assert.ok(preloadLink);
  assert.equal(preloadLink.href, heroImg.src);

  await heroImg.dispatchEvent({ type: 'error' });
  assert.equal(heroImg.src, 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/orig.jpg');
});
