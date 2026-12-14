import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadFile(relPath) {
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

  let innerValue = '';
  let maxLengthValue = -1;

  const el = {
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    required: false,
    rows: 0,
    min: '',
    textContent: '',
    checked: false,
    type: '',
    name: '',
    open: false,
    dataset: {},
    style: {
      height: '',
      setProperty() {}
    },
    children,
    childNodes: children,
    parentElement: null,
    className: '',
    classList: null,
    get isConnected() {
      return true;
    },
    get value() {
      return innerValue;
    },
    set value(next) {
      const str = next == null ? '' : String(next);
      // Simulate real browser <textarea maxlength="N"> / <input maxlength="N"> truncation
      // when maxlength attribute is present (and test ensures Experience description has none).
      innerValue = maxLengthValue > 0 ? str.slice(0, maxLengthValue) : str;
    },
    get maxLength() {
      return maxLengthValue;
    },
    set maxLength(limit) {
      const parsed = Number(limit);
      maxLengthValue = Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : -1;
      if (maxLengthValue >= 0) attrs.set('maxlength', String(maxLengthValue));
      else attrs.delete('maxlength');
    },
    get scrollHeight() {
      if (el.tagName !== 'TEXTAREA') return 0;
      const lines = Math.max(1, innerValue.split('\n').length + Math.floor(innerValue.length / 72));
      return lines * 24;
    },
    get elements() {
      const byName = Object.create(null);
      const collect = (node) => {
        if (node.name) byName[node.name] = node;
        for (const child of node.children || []) collect(child);
      };
      collect(el);
      return new Proxy(byName, {
        get(target, prop) {
          if (prop in target) return target[prop];
          return undefined;
        }
      });
    },
    setAttribute(name, val) {
      const str = String(val);
      attrs.set(name, str);
      if (name === 'maxlength') {
        const parsed = Number(str);
        maxLengthValue = Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : -1;
      }
      if (name === 'href') el.href = str;
      if (name === 'src') el.src = str;
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === 'maxlength') maxLengthValue = -1;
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
    prepend(...nodes) {
      for (const n of [...nodes].reverse()) {
        if (!n) continue;
        if (typeof n === 'string') {
          children.unshift({ nodeType: 3, textContent: n, children: [] });
        } else {
          n.parentElement = el;
          children.unshift(n);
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
      el.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {}, currentTarget: el, target: el });
    },
    closest() {
      return null;
    },
    setCustomValidity(msg) {
      el._validity = String(msg || '');
    },
    reportValidity() {
      return !el._validity && (!el.required || Boolean(el.value));
    },
    showModal() {
      el.open = true;
    },
    close() {
      el.open = false;
      el.dispatchEvent({ type: 'close' });
    },
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        for (const child of node.children || []) {
          if (!child.tagName) continue;
          const matchTag = /^[a-z][a-z0-9]*$/i.test(selector) && child.tagName === selector.toUpperCase();
          const matchClass = selector.startsWith('.') && child.classList && child.classList.contains(selector.slice(1));
          const matchId = selector.startsWith('#') && child.id === selector.slice(1);
          if (matchTag || matchClass || matchId) results.push(child);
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
    focus() {}
  };
  el.classList = createClassList(el);
  return el;
}

function createDom(locationHref) {
  const byId = new Map();
  const root = createMockElement('html');
  const head = createMockElement('head');
  const body = createMockElement('body');
  root.append(head, body);

  const registerTree = (node) => {
    if (node.id) byId.set(node.id, node);
    for (const child of node.children || []) {
      if (child.tagName) registerTree(child);
    }
  };

  const doc = {
    head,
    body,
    documentElement: root,
    activeElement: null,
    getElementById(id) {
      const found = root.querySelectorAll(`#${id}`)[0];
      if (found) return found;
      if (byId.has(id)) return byId.get(id);
      const created = createMockElement('div', id);
      byId.set(id, created);
      body.append(created);
      return created;
    },
    createElement(tag) {
      return createMockElement(tag);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text), children: [] };
    },
    querySelectorAll(sel) {
      return root.querySelectorAll(sel);
    },
    querySelector(sel) {
      if (sel === 'footer.footer') return doc.getElementById('footer');
      return root.querySelector(sel);
    },
    addEventListener(type, fn) {
      if (!winListeners.has(`doc:${type}`)) winListeners.set(`doc:${type}`, []);
      winListeners.get(`doc:${type}`).push(fn);
    },
    register(node) {
      body.append(node);
      registerTree(node);
      return node;
    }
  };

  class MockFormData {
    constructor(form) {
      this._entries = new Map();
      for (const control of [...form.querySelectorAll('input'), ...form.querySelectorAll('textarea'), ...form.querySelectorAll('select')]) {
        if (!control.name) continue;
        // Real browser FormData normalizes textarea newlines to CRLF on submission
        const val = control.tagName === 'TEXTAREA'
          ? String(control.value || '').replace(/\r?\n/g, '\r\n')
          : String(control.value || '');
        this._entries.set(control.name, val);
      }
    }
    get(key) {
      return this._entries.has(key) ? this._entries.get(key) : null;
    }
  }

  const winListeners = new Map();
  const win = {
    location: new URL(locationHref),
    URL,
    Blob,
    FormData: MockFormData,
    navigator: {},
    requestAnimationFrame: (fn) => fn(),
    confirm: () => true,
    matchMedia: () => ({ matches: false }),
    scrollTo() {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of winListeners.get(event.type) || []) fn(event);
    },
    setTimeout,
    clearTimeout,
    queueMicrotask
  };
  win.window = win;
  win.document = doc;
  return { win, doc };
}

function buildAdminSessionContext(dbState, savedPayloads) {
  const { win, doc } = createDom('https://koppalanaveen.github.io/admin.html');

  const dialog = doc.register(createMockElement('dialog', 'contentRecordDialog'));
  const form = createMockElement('form', 'contentRecordForm');
  const fields = createMockElement('div', 'contentRecordFields');
  const error = createMockElement('p', 'contentRecordError');
  form.append(fields, error);
  dialog.append(form);
  doc.register(dialog);

  // Register controls and forms expected by portfolio-content-admin.js
  for (const id of [
    'addSkillGroupButton',
    'addServiceButton',
    'addExperienceButton',
    'addEducationButton',
    'saveSkillsButton',
    'cancelSkillsButton',
    'addFooterLinkButton',
    'cancelFooterSettingsButton',
    'backToPortfolioSectionsButton',
    'backToBuiltInSectionsButton',
    'tab-sections',
    'closeContentRecordButton',
    'cancelContentRecordButton'
  ]) {
    doc.register(createMockElement('button', id));
  }
  const registerFormWithFields = (formId, names) => {
    const f = createMockElement('form', formId);
    for (const n of names) {
      const inp = createMockElement('input');
      inp.name = n;
      f.append(inp);
    }
    doc.register(f);
  };
  registerFormWithFields('servicesHeadingForm', ['headingPrimary', 'headingAccent', 'subtitle', 'ctaLabel', 'ctaHref']);
  registerFormWithFields('experienceHeadingForm', ['headingPrimary', 'headingAccent', 'subtitle']);
  registerFormWithFields('educationHeadingForm', ['headingPrimary', 'headingAccent']);
  registerFormWithFields('footerSettingsForm', ['copyrightTemplate', 'backToTopLabel']);
  doc.register(createMockElement('div', 'managedExperience'));

  win.PortfolioDefaultSettings = {
    experience: [],
    services: [],
    education: [],
    skills: [],
    footerLinks: [],
    builtInSectionOrder: []
  };

  win.PortfolioStore = {
    async getPortfolioSettings() {
      return structuredClone(dbState.settings);
    },
    async getStoredPortfolioSettings() {
      return structuredClone(dbState.settings);
    },
    async savePortfolioSettings(next) {
      const cloned = structuredClone(next);
      savedPayloads.push(cloned);
      dbState.settings = cloned;
      return cloned;
    },
    async listProjects() {
      return [];
    },
    async listLearning() {
      return [];
    },
    async listSections() {
      return [];
    },
    async listSectionEntries() {
      return [];
    },
    async getResume() {
      return null;
    },
    async listAssets() {
      return [];
    },
    normalizeGlobalSectionOrder() {
      return {
        active: [],
        archived: [],
        all: [],
        activeIndexMap: new Map()
      };
    },
    formatSectionSerial(index) {
      return String(index + 1).padStart(2, '0');
    }
  };

  const sandbox = {
    window: win,
    document: doc,
    PortfolioStore: win.PortfolioStore,
    PortfolioDefaultSettings: win.PortfolioDefaultSettings,
    FormData: win.FormData,
    URL,
    Blob,
    navigator: win.navigator,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    BroadcastChannel: undefined,
    Event: class MockEvent {
      constructor(type) {
        this.type = type;
      }
    },
    CustomEvent: class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(loadFile('portfolio-content-admin.js'), sandbox);
  return { win, doc };
}

function extractRenderedText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return String(node.textContent || '');
  if (!node.children || !node.children.length) return String(node.textContent || '');
  return node.children.map((child) => extractRenderedText(child)).join('');
}

function buildPublicContext(dbState) {
  const pub = createDom('https://koppalanaveen.github.io/');
  pub.doc.register(createMockElement('div', 'experienceTimeline'));
  pub.doc.register(createMockElement('div', 'educationTimeline'));
  pub.win.PortfolioDefaultSettings = {
    fullName: 'Koppala Naveen',
    experience: [],
    education: [],
    services: [],
    skills: [],
    builtInSectionOrder: []
  };
  pub.win.PortfolioStore = {
    async initialize() {},
    invalidateRemoteCache() {},
    resolveAssetUrl(asset) {
      return asset && asset.url || '';
    },
    bindCrossOriginDownload() {},
    async getPortfolioSettings() {
      return structuredClone(dbState.settings);
    },
    async listProjects() {
      return [];
    },
    async listLearning() {
      return [];
    },
    async listSections() {
      return [];
    },
    async listSectionEntries() {
      return [];
    },
    async getProfilePhoto() {
      return null;
    },
    async getContactPhoto() {
      return null;
    },
    async getResume() {
      return null;
    },
    async getAsset() {
      return null;
    },
    normalizeGlobalSectionOrder() {
      return {
        active: [],
        archived: [],
        all: [],
        activeIndexMap: new Map()
      };
    },
    formatSectionSerial(index) {
      return String(index + 1).padStart(2, '0');
    }
  };
  const pubSandbox = {
    window: pub.win,
    document: pub.doc,
    PortfolioStore: pub.win.PortfolioStore,
    PortfolioDefaultSettings: pub.win.PortfolioDefaultSettings,
    PortfolioSeedProjects: [],
    URL,
    Blob,
    navigator: pub.win.navigator,
    console,
    setTimeout,
    clearTimeout,
    queueMicrotask,
    IntersectionObserver: undefined,
    BroadcastChannel: undefined,
    Event: class MockEvent {
      constructor(type) {
        this.type = type;
      }
    },
    CustomEvent: class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    }
  };
  vm.createContext(pubSandbox);
  vm.runInContext(loadFile('portfolio-public.js'), pubSandbox);
  return pub;
}

function buildLongInternshipDescription() {
  const header = [
    '## Full-Stack Development Intern — Infosys Springboard',
    '',
    'Worked as a **Full-Stack Development Intern** collaborating across product, backend API design, and database schema evolution.',
    '',
    '### Key Contributions & Engineering Impact:',
    '- Designed RESTful FastAPI endpoints with Pydantic v2 validation & structured JSON responses.',
    '- Built responsive Vanilla JS + CSS modules without sacrificing accessibility or latency.',
    '- Integrated PostgreSQL migrations, Alembic versioning, and automated `pytest` + `node --test` suites.',
    '- Special characters & Unicode check: — · ✓ 🚀 中文 & < > " \' % $ # @ (100% preserved).',
    ''
  ].join('\n');

  const blocks = [];
  for (let i = 1; i <= 32; i += 1) {
    blocks.push(
      `Paragraph ${i}: Delivered sprint module #${i} covering end-to-end API error handling, rate limiting, ` +
      'audit logging, SQL query optimization, and frontend form reliability across desktop & mobile browsers.\n' +
      `- Bullet ${i}.1: Verified zero silent truncation on multi-paragraph inputs.\n` +
      `- Bullet ${i}.2: Confirmed exact UTF-8 round-trip for Markdown \`code\` and **bold** text.`
    );
  }
  return `${header}\n${blocks.join('\n\n')}`;
}

test('Experience description supports >5,000-char multi-paragraph paste, save, reload, re-edit, and public display without truncation', async () => {
  const longDescription = buildLongInternshipDescription();
  assert.ok(longDescription.length > 5000, `Expected >5000 chars, got ${longDescription.length}`);

  const dbState = {
    settings: {
      experience: [],
      services: [],
      education: [],
      skills: [],
      footerLinks: []
    }
  };
  const savedPayloads = [];

  // 1. Open Admin Dashboard and add a new Experience record
  const session1 = buildAdminSessionContext(dbState, savedPayloads);
  await new Promise((r) => setTimeout(r, 20));

  session1.doc.getElementById('addExperienceButton').click();
  const dialog1 = session1.doc.getElementById('contentRecordDialog');
  const form1 = session1.doc.getElementById('contentRecordForm');
  assert.equal(dialog1.open, true);

  const descriptionField = form1.elements.description;
  assert.equal(descriptionField.tagName, 'TEXTAREA');
  assert.equal(descriptionField.hasAttribute('maxlength'), false, 'Experience description must not set maxlength');
  assert.equal(descriptionField.maxLength, -1);

  // Fill form fields & simulate pasting CRLF clipboard text (like Windows/Word/ChatGPT)
  form1.elements.role.value = 'Full-Stack Development Intern';
  form1.elements.organization.value = 'Infosys Springboard';
  form1.elements.startDate.value = '2026-06-29';
  form1.elements.endDate.value = '2026-08-21';

  const clipboardTextWithCrlf = longDescription.replace(/\n/g, '\r\n');
  descriptionField.value = clipboardTextWithCrlf.replace(/\r\n?/g, '\n');
  descriptionField.dispatchEvent({ type: 'paste', currentTarget: descriptionField, target: descriptionField });
  descriptionField.dispatchEvent({ type: 'input', currentTarget: descriptionField, target: descriptionField });
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(descriptionField.value, longDescription);
  assert.equal(descriptionField.value.length, longDescription.length);
  assert.equal(descriptionField.style.height, '360px', 'Auto-resize expands up to comfortable max-height');

  // Submit form -> verify API save payload receives complete description without CRLF bloat or truncation
  form1.dispatchEvent({ type: 'submit', preventDefault() {}, currentTarget: form1, target: form1 });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(savedPayloads.length, 1);
  assert.equal(savedPayloads[0].experience.length, 1);
  assert.equal(savedPayloads[0].experience[0].description, longDescription);
  assert.equal(savedPayloads[0].experience[0].description.length, longDescription.length);
  assert.equal(dbState.settings.experience[0].description, longDescription);
  assert.equal(dialog1.open, false);

  // 2. Simulate full Admin Dashboard page reload in a fresh context and open the same record for editing
  const session2 = buildAdminSessionContext(dbState, savedPayloads);
  await new Promise((r) => setTimeout(r, 20));

  const cards = session2.doc.getElementById('managedExperience').querySelectorAll('.content-managed-record');
  assert.equal(cards.length, 1);
  const editButton = cards[0].querySelectorAll('button').find((btn) => btn.textContent === 'Edit');
  assert.ok(editButton, 'Expected Edit button on Experience card');
  editButton.click();

  const dialog2 = session2.doc.getElementById('contentRecordDialog');
  const form2 = session2.doc.getElementById('contentRecordForm');
  assert.equal(dialog2.open, true);
  assert.equal(form2.elements.description.value, longDescription);
  assert.equal(form2.elements.description.value.length, longDescription.length);

  // Edit role & append an extra paragraph, verify complete text is preserved
  const appendedParagraph = '\n\nFinal evaluation: Completed all milestones ahead of schedule — 100% verified.';
  const updatedDescription = `${longDescription}${appendedParagraph}`;
  form2.elements.role.value = 'Full-Stack Development Intern (Verified)';
  form2.elements.description.value = updatedDescription;
  form2.elements.description.dispatchEvent({ type: 'input', currentTarget: form2.elements.description });
  form2.dispatchEvent({ type: 'submit', preventDefault() {}, currentTarget: form2, target: form2 });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(savedPayloads.length, 2);
  assert.equal(dbState.settings.experience[0].role, 'Full-Stack Development Intern (Verified)');
  assert.equal(dbState.settings.experience[0].description, updatedDescription);
  assert.equal(dbState.settings.experience[0].description.length, updatedDescription.length);

  // 3. Render the public portfolio Experience timeline with portfolio-public.js
  const pub = buildPublicContext(dbState);
  await new Promise((r) => setTimeout(r, 30));

  const timelineItems = pub.doc.getElementById('experienceTimeline').querySelectorAll('.experience-item');
  assert.equal(timelineItems.length, 1);
  assert.equal(timelineItems[0].querySelectorAll('.experience-description').length, 0, 'Original Experience card must remain compact without inline full description');
  const summaryEl = timelineItems[0].querySelector('.experience-summary');
  assert.ok(summaryEl, 'Expected short summary inside compact Experience card');
  const toggleBtn = timelineItems[0].querySelector('.card-expand-toggle');
  assert.ok(toggleBtn, 'Expected View Details button on public Experience card');
  assert.equal(toggleBtn.getAttribute('aria-haspopup'), 'dialog');
  toggleBtn.click();

  const modalOverlay = pub.doc.getElementById('portfolioDetailsModal');
  assert.ok(modalOverlay && modalOverlay.hidden === false, 'Expected centered details modal to open');
  assert.equal(pub.doc.body.style.overflow, 'hidden');
  assert.equal(timelineItems[0].querySelectorAll('.experience-description').length, 0, 'Original card must not expand inline when modal opens');

  const renderedDescription = modalOverlay.querySelector('.experience-description');
  assert.ok(renderedDescription, 'Expected .experience-description inside modal body');
  assert.ok(renderedDescription.querySelectorAll('h4').length >= 2, 'Expected Markdown headings rendered as <h4>');
  assert.ok(renderedDescription.querySelectorAll('strong').length >= 1, 'Expected **bold** rendered as <strong>');
  assert.ok(renderedDescription.querySelectorAll('ul').length >= 1, 'Expected bullet items rendered as <ul>');
  assert.ok(renderedDescription.querySelectorAll('li').length >= 60, 'Expected all bullet list items preserved');
  assert.ok(renderedDescription.querySelectorAll('code').length >= 1, 'Expected inline `code` rendered cleanly');
  const fullRenderedText = extractRenderedText(renderedDescription);
  assert.ok(fullRenderedText.includes('Full-Stack Development Intern — Infosys Springboard'));
  assert.ok(fullRenderedText.includes('Paragraph 32:'));
  assert.ok(fullRenderedText.includes('Bullet 32.2:'));
  assert.ok(fullRenderedText.includes('Final evaluation: Completed all milestones ahead of schedule — 100% verified.'));
  pub.doc.getElementById('portfolioDetailsModalClose').click();
  assert.equal(modalOverlay.hidden, true);
  assert.equal(pub.doc.body.style.overflow, '');

  // 4. Confirm public-redesign.css styles .experience-description and centered details modal cleanly
  const publicCss = loadFile('public-redesign.css');
  assert.match(
    publicCss,
    /body\.public-portfolio\s+\.experience-item\s+\.experience-description\s+ul,[^\{]*body\.public-portfolio\s+\.details-modal-body\s+\.experience-description\s+ol/s,
    'Experience description and modal must style bullet and numbered lists cleanly'
  );
  assert.match(
    publicCss,
    /body\.public-portfolio\s+\.details-modal-overlay\s*\{[^}]*position:\s*fixed;[^}]*display:\s*grid;[^}]*place-items:\s*center;/s,
    'Shared details modal overlay must center cleanly in the viewport'
  );
});

test('Public portfolio Experience renders Markdown safely (bold, italic, ul, ol, paragraphs, line breaks, plain text, and XSS protection) and persists across refresh', async () => {
  const markdownDescription = [
    '**Core Engineering Contributions**',
    '',
    'Built *responsive* APIs with **FastAPI** and *clean* SQL queries.\nPreserved soft line breaks cleanly.',
    '',
    '- Designed REST endpoints for **User Auth**',
    '- Automated *PostgreSQL* schema migrations',
    '',
    '1. First milestone completed',
    '2. Second milestone with **bold verification**',
    '',
    'Safety check: <script>window.__xss = true;</script> & <img src="x" onerror="alert(1)"> `snake_case_var`.'
  ].join('\n');

  const existingPlainTextRecord = {
    id: 'experience-machine-learning-internship-2025',
    role: 'Machine Learning Internship',
    organization: 'Retech Solutions Pvt. Ltd.',
    date: 'JANUARY 2025',
    description: 'Practical exposure to Python-based Machine Learning concepts and ML_pipeline development.',
    displayOrder: 1,
    published: true
  };

  const dbState = {
    settings: {
      experience: [],
      services: [],
      education: [],
      skills: [],
      footerLinks: []
    }
  };
  const savedPayloads = [];

  // 1. Add and save via Admin Dashboard
  const adminSession = buildAdminSessionContext(dbState, savedPayloads);
  await new Promise((r) => setTimeout(r, 20));
  adminSession.doc.getElementById('addExperienceButton').click();
  const form = adminSession.doc.getElementById('contentRecordForm');
  form.elements.role.value = 'Software Engineer Intern';
  form.elements.organization.value = 'Example Tech';
  form.elements.startDate.value = '2026-07-01';
  form.elements.endDate.value = '2026-09-01';
  form.elements.description.value = markdownDescription;
  form.dispatchEvent({ type: 'submit', preventDefault() {}, currentTarget: form, target: form });
  await new Promise((r) => setTimeout(r, 20));

  dbState.settings.experience.push(existingPlainTextRecord);

  // 2. Open public portfolio & verify formatted Markdown + existing record
  const firstLoad = buildPublicContext(dbState);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(firstLoad.win.__xss, undefined);

  const items1 = firstLoad.doc.getElementById('experienceTimeline').querySelectorAll('.experience-item');
  assert.equal(items1.length, 2);

  assert.equal(items1[0].querySelectorAll('.experience-description').length, 0);
  items1[0].querySelector('.card-expand-toggle').click();
  const modal1 = firstLoad.doc.getElementById('portfolioDetailsModal');
  assert.equal(modal1.hidden, false);
  const desc1 = modal1.querySelector('.experience-description');
  assert.ok(desc1);
  assert.deepEqual(
    desc1.querySelectorAll('strong').map((el) => extractRenderedText(el)),
    ['Core Engineering Contributions', 'FastAPI', 'User Auth', 'bold verification']
  );
  assert.deepEqual(
    desc1.querySelectorAll('em').map((el) => extractRenderedText(el)),
    ['responsive', 'clean', 'PostgreSQL']
  );
  assert.equal(desc1.querySelectorAll('ul').length, 1);
  assert.deepEqual(
    desc1.querySelector('ul').querySelectorAll('li').map((el) => extractRenderedText(el)),
    ['Designed REST endpoints for User Auth', 'Automated PostgreSQL schema migrations']
  );
  assert.equal(desc1.querySelectorAll('ol').length, 1);
  assert.deepEqual(
    desc1.querySelector('ol').querySelectorAll('li').map((el) => extractRenderedText(el)),
    ['First milestone completed', 'Second milestone with bold verification']
  );
  assert.equal(desc1.querySelectorAll('p').length, 3);
  assert.ok(desc1.querySelectorAll('br').length >= 1, 'Single newline inside paragraph must render as <br>');
  assert.deepEqual(
    desc1.querySelectorAll('code').map((el) => extractRenderedText(el)),
    ['snake_case_var']
  );

  // Security: zero raw HTML elements injected
  assert.equal(desc1.querySelectorAll('script').length, 0);
  assert.equal(desc1.querySelectorAll('img').length, 0);
  const renderedPlain = extractRenderedText(desc1);
  assert.ok(renderedPlain.includes('<script>window.__xss = true;</script>'));
  assert.ok(renderedPlain.includes('<img src="x" onerror="alert(1)">'));

  // Backward compatibility: existing Machine Learning internship plain-text description renders cleanly in modal
  firstLoad.doc.getElementById('portfolioDetailsModalClose').click();
  items1[1].querySelector('.card-expand-toggle').click();
  const mlDesc = modal1.querySelector('.experience-description');
  assert.ok(mlDesc);
  assert.equal(mlDesc.querySelectorAll('p').length, 1);
  assert.equal(mlDesc.querySelectorAll('em').length, 0, 'Snake_case underscores must not trigger italics');
  assert.equal(
    extractRenderedText(mlDesc),
    'Practical exposure to Python-based Machine Learning concepts and ML_pipeline development.'
  );

  // 3. Simulate full public page refresh & verify formatting persists identically
  const secondLoad = buildPublicContext(dbState);
  await new Promise((r) => setTimeout(r, 30));
  const items2 = secondLoad.doc.getElementById('experienceTimeline').querySelectorAll('.experience-item');
  assert.equal(items2.length, 2);
  items2[0].querySelector('.card-expand-toggle').click();
  const desc2 = secondLoad.doc.getElementById('portfolioDetailsModal').querySelector('.experience-description');
  assert.equal(desc2.querySelector('ul').querySelectorAll('li').length, 2);
  assert.equal(desc2.querySelector('ol').querySelectorAll('li').length, 2);
  assert.equal(desc2.querySelectorAll('strong').length, 4);
  assert.equal(desc2.querySelectorAll('em').length, 3);
});
