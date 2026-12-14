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

function createClassList(el) {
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
    href: '',
    download: '',
    target: '',
    rel: '',
    title: '',
    files: [],
    dataset: {},
    style: {
      setProperty() {}
    },
    children,
    childNodes: children,
    classList: null,
    setAttribute(name, val) {
      const str = String(val);
      attrs.set(name, str);
      if (name === 'href') el.href = str;
      if (name === 'download') el.download = str;
      if (name === 'src') el.src = str;
    },
    getAttribute(name) {
      if (name === 'href' && !attrs.has('href') && el.href) return el.href;
      if (name === 'download' && !attrs.has('download') && el.download) return el.download;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === 'href') el.href = '';
      if (name === 'download') el.download = '';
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
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
        target: el,
        currentTarget: el,
        ...event,
        preventDefault() {
          this.defaultPrevented = true;
        }
      };
      for (const fn of listeners.get(evt.type) || []) {
        await fn(evt);
      }
      return evt;
    },
    click() {
      el.clickedCount = (el.clickedCount || 0) + 1;
      el.clickedSnapshots.push({ href: el.href, download: el.download });
    },
    clickedCount: 0,
    clickedSnapshots: [],
    append(...nodes) {
      children.push(...nodes);
    },
    replaceChildren(...nodes) {
      children.length = 0;
      children.push(...nodes);
    },
    remove() {},
    closest() {
      return null;
    },
    querySelector(selector) {
      if (!el._queried) el._queried = new Map();
      if (!el._queried.has(selector)) el._queried.set(selector, createMockElement('div'));
      return el._queried.get(selector);
    },
    querySelectorAll() {
      return [];
    },
    showModal() {},
    close() {},
    getContext() {
      return {
        clearRect() {},
        beginPath() {},
        arc() {},
        closePath() {},
        clip() {},
        fill() {},
        drawImage() {},
        fillText() {},
        save() {},
        restore() {}
      };
    },
    toBlob(cb) {
      cb(new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' }));
    },
    toDataURL() {
      return 'data:image/png;base64,iVBORw0KGgo=';
    }
  };
  el.classList = createClassList(el);
  return el;
}

function createBaseWindowContext({ locationHref = 'https://koppalanaveen.github.io/' } = {}) {
  const elementsById = new Map();
  const createdElements = [];
  const headChildren = [];
  const windowListeners = new Map();
  const openedUrls = [];
  const objectUrls = new Map();
  let nextBlobId = 1;

  const doc = {
    head: {
      children: headChildren,
      querySelector(sel) {
        if (sel === 'link[data-dynamic-profile-preload="true"]') {
          return headChildren.find((n) => n.dataset && n.dataset.dynamicProfilePreload === 'true') || null;
        }
        return null;
      },
      querySelectorAll() {
        return [...headChildren];
      },
      append(...nodes) {
        nodes.forEach((n) => {
          n.remove = () => {
            const idx = headChildren.indexOf(n);
            if (idx >= 0) headChildren.splice(idx, 1);
          };
          headChildren.push(n);
        });
      }
    },
    body: createMockElement('body'),
    documentElement: createMockElement('html'),
    getElementById(id) {
      if (!elementsById.has(id)) {
        elementsById.set(id, createMockElement('div', id));
      }
      return elementsById.get(id);
    },
    _queried: new Map(),
    querySelector(selector) {
      if (!doc._queried.has(selector)) doc._queried.set(selector, createMockElement('div'));
      return doc._queried.get(selector);
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      const node = createMockElement(tag);
      createdElements.push(node);
      return node;
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text) };
    }
  };

  const mockURL = {
    createObjectURL(blob) {
      const id = `blob:https://koppalanaveen.github.io/${nextBlobId++}`;
      objectUrls.set(id, blob);
      return id;
    },
    revokeObjectURL(url) {
      objectUrls.delete(url);
    }
  };

  class MockURL extends URL {}
  MockURL.createObjectURL = mockURL.createObjectURL;
  MockURL.revokeObjectURL = mockURL.revokeObjectURL;

  const win = {
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    location: new URL(locationHref),
    document: doc,
    URL: MockURL,
    Blob,
    FormData,
    Headers,
    Uint8Array,
    TextDecoder,
    TextEncoder,
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    setTimeout,
    clearTimeout,
    open(url, target, rel) {
      openedUrls.push({ url, target, rel });
    },
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of windowListeners.get(event.type) || []) {
        fn(event);
      }
    },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    Node: { TEXT_NODE: 3 },
    localStorage: {
      _map: new Map(),
      getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
      setItem(k, v) { this._map.set(k, String(v)); },
      removeItem(k) { this._map.delete(k); }
    },
    sessionStorage: {
      _map: new Map(),
      getItem(k) { return this._map.has(k) ? this._map.get(k) : null; },
      setItem(k, v) { this._map.set(k, String(v)); },
      removeItem(k) { this._map.delete(k); }
    },
    console
  };

  win.window = win;
  win.globalThis = win;

  return {
    win,
    doc,
    elementsById,
    createdElements,
    headChildren,
    openedUrls,
    objectUrls,
    triggerWindowEvent: (type, data) => {
      for (const fn of windowListeners.get(type) || []) {
        fn(data);
      }
    }
  };
}

test('portfolio-store replaceAllData converts both local Blob and remote asset.url assets', async () => {
  const env = createBaseWindowContext();
  const fetchCalls = [];
  const pdfBytes = new Uint8Array(Buffer.from('%PDF-1.5\nremote-resume', 'utf8'));
  const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

  env.win.PortfolioConfig = {
    isCentralizedEnabled: () => true,
    getApiBaseUrl: () => 'https://api.example.com'
  };
  env.win.PortfolioAuthSession = {
    getAccessToken: () => 'test-access-token'
  };
  env.win.PortfolioResearch = {
    createManifest: () => ({ sectionIds: [], entryIds: [] })
  };

  env.win.fetch = async (url, options = {}) => {
    fetchCalls.push({ url, options });
    if (url === 'https://cdn.example.com/resume.pdf') {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/pdf; charset=binary' }),
        arrayBuffer: async () => pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength)
      };
    }
    if (url === 'https://api.example.com/api/admin/migrate') {
      const body = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          dryRun: body.dryRun,
          conflictStrategy: body.conflictStrategy,
          receivedAssets: body.backup.assets
        })
      };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  vm.runInNewContext(loadScript('portfolio-store.js'), env.win);

  const localBlobAsset = {
    id: 'local-jpg',
    ownerId: 'proj-1',
    name: 'thumb.jpg',
    type: 'image/jpeg',
    role: 'thumbnail',
    blob: new Blob([jpgBytes], { type: 'image/jpeg' })
  };
  const remoteUrlAsset = {
    id: 'remote-resume',
    ownerId: 'resume',
    name: 'Resume.pdf',
    role: 'resume',
    url: 'https://cdn.example.com/resume.pdf'
  };

  const report = await env.win.PortfolioStore.replaceAllData(
    [],
    [],
    [localBlobAsset, remoteUrlAsset],
    null,
    { id: 'portfolio' },
    [],
    [],
    null
  );

  assert.equal(report.conflictStrategy, 'overwrite');
  assert.equal(report.dryRun, false);
  assert.equal(report.receivedAssets.length, 2);
  assert.deepEqual(
    Buffer.from(report.receivedAssets[0].data, 'base64'),
    Buffer.from(jpgBytes)
  );
  assert.equal(report.receivedAssets[1].type, 'application/pdf');
  assert.deepEqual(
    Buffer.from(report.receivedAssets[1].data, 'base64'),
    Buffer.from(pdfBytes)
  );

  const remoteFetchCall = fetchCalls.find((c) => c.url === 'https://cdn.example.com/resume.pdf');
  assert.ok(remoteFetchCall);
  assert.equal(remoteFetchCall.options.headers, undefined);
});

test('portfolio-store replaceAllData throws explicit errors for failed remote fetch or missing binary source', async () => {
  const env = createBaseWindowContext();
  env.win.PortfolioConfig = {
    isCentralizedEnabled: () => true,
    getApiBaseUrl: () => 'https://api.example.com'
  };
  env.win.PortfolioAuthSession = { getAccessToken: () => 'token' };
  env.win.fetch = async () => ({ ok: false, status: 404 });

  vm.runInNewContext(loadScript('portfolio-store.js'), env.win);

  await assert.rejects(
    () => env.win.PortfolioStore.replaceAllData([], [], [{ id: 'bad-url', name: 'missing.png', url: 'https://cdn.example.com/missing.png' }], null, {}, [], [], null),
    /Could not fetch remote asset "missing\.png" \(404\)/
  );

  await assert.rejects(
    () => env.win.PortfolioStore.replaceAllData([], [], [{ id: 'empty-asset', name: 'orphan.png' }], null, {}, [], [], null),
    /Asset "orphan\.png" has no binary source for restore/
  );
});

test('portfolio-public refreshes favicon when remote profile photo URL changes and restores fallback when removed', async () => {
  const env = createBaseWindowContext();
  const imageLoads = [];
  const channels = new Map();

  class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.listeners = [];
      channels.set(name, this);
    }
    addEventListener(type, fn) {
      if (type === 'message') this.listeners.push(fn);
    }
    emit(data) {
      this.listeners.forEach((fn) => fn({ data }));
    }
    close() {}
  }

  class MockImage {
    set src(value) {
      this._src = value;
      imageLoads.push({ src: value, crossOrigin: this.crossOrigin });
      queueMicrotask(() => {
        if (this.onload) this.onload();
      });
    }
    get src() {
      return this._src;
    }
  }

  let currentProfileAsset = {
    id: 'profile-1',
    url: 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/p1.jpg'
  };

  env.win.BroadcastChannel = MockBroadcastChannel;
  env.win.Image = MockImage;
  env.win.PortfolioSeedProjects = [];
  env.win.PortfolioDefaultSettings = {};
  env.win.PortfolioResearch = { isResearchSection: () => false, isResearchEntry: () => false };
  env.win.PortfolioStore = {
    initialize: async () => {},
    listProjects: async () => [],
    listLearning: async () => [],
    listSections: async () => [],
    listSectionEntries: async () => [],
    getPortfolioSettings: async () => ({ id: 'portfolio' }),
    getProfilePhoto: async () => currentProfileAsset,
    getContactPhoto: async () => null,
    getResume: async () => ({ metadata: null, asset: null }),
    resolveAssetUrl: (asset) => (asset && asset.url) || '',
    revokeAssetUrl() {}
  };

  vm.runInNewContext(loadScript('portfolio-public.js'), env.win);
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(imageLoads.length, 1);
  assert.equal(imageLoads[0].crossOrigin, 'anonymous');
  assert.match(imageLoads[0].src, /p1\.jpg$/);
  const firstFaviconCount = env.headChildren.filter((el) => el.dataset.dynamicFavicon === 'true').length;
  assert.equal(firstFaviconCount, 4);

  const settingsChannel = channels.get('portfolio-settings-updates');
  assert.ok(settingsChannel);

  // Repeat same remote asset -> cache hit (no duplicate image fetch)
  settingsChannel.emit({ type: 'profile-photo-updated' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(imageLoads.length, 1);

  // Upload new remote profile photo -> cache invalidated, new image loaded
  currentProfileAsset = {
    id: 'profile-2',
    url: 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/profile-photo/p2.jpg'
  };
  settingsChannel.emit({ type: 'profile-photo-updated' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(imageLoads.length, 2);
  assert.match(imageLoads[1].src, /p2\.jpg$/);

  // Remove profile photo -> restores KN fallback without error
  currentProfileAsset = null;
  settingsChannel.emit({ type: 'profile-photo-updated' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(imageLoads.length, 2);
  assert.equal(env.headChildren.filter((el) => el.dataset.dynamicFavicon === 'true').length, 4);
});

test('public and admin Resume Download links fetch cross-origin PDF and trigger Blob download with preserved filename', async () => {
  const env = createBaseWindowContext({ locationHref: 'https://koppalanaveen.github.io/admin.html' });
  const fetchedDownloads = [];
  const remotePdfUrl = 'https://grrqkqdsrgzentgwocym.supabase.co/storage/v1/object/public/portfolio-media/resume/resume-123-Resume-Koppala-Naveen.pdf';

  env.win.PortfolioConfig = {
    isCentralizedEnabled: () => true,
    getApiBaseUrl: () => 'https://koppala-naveen-portfolio-api.onrender.com'
  };
  env.win.PortfolioAuthSession = { getAccessToken: () => 'admin-token' };
  env.win.PortfolioSeedProjects = [];
  env.win.PortfolioDefaultSettings = {};
  env.win.PortfolioResearch = { isResearchSection: () => false, isResearchEntry: () => false };

  env.win.fetch = async (url, options = {}) => {
    fetchedDownloads.push({ url, options });
    if (url === remotePdfUrl) {
      return {
        ok: true,
        status: 200,
        blob: async () => new Blob([new Uint8Array(Buffer.from('%PDF-1.5\nresume-body', 'utf8'))], { type: 'application/pdf' })
      };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  // Load real portfolio-store.js first so real bindCrossOriginDownload/downloadAssetFromUrl run
  vm.runInNewContext(loadScript('portfolio-store.js'), env.win);

  const remoteResume = {
    metadata: {
      assetId: 'resume-123',
      filename: 'Resume-Koppala Naveen.pdf',
      mimeType: 'application/pdf',
      size: 102154,
      uploadedAt: '2026-12-13T09:42:55.031Z',
      updatedAt: '2026-12-13T09:42:55.031Z'
    },
    asset: {
      id: 'resume-123',
      role: 'resume',
      name: 'Resume-Koppala Naveen.pdf',
      type: 'application/pdf',
      url: remotePdfUrl
    }
  };

  // Stub store data methods while retaining real resolveAssetUrl / bindCrossOriginDownload / downloadAssetFromUrl
  env.win.PortfolioStore = {
    ...env.win.PortfolioStore,
    initialize: async () => {},
    listProjects: async () => [],
    listLearning: async () => [],
    listSections: async () => [],
    listSectionEntries: async () => [],
    getPortfolioSettings: async () => ({ id: 'portfolio' }),
    getProfilePhoto: async () => null,
    getContactPhoto: async () => null,
    getResume: async () => remoteResume
  };

  // Run portfolio-public.js and verify public viewing + downloading
  vm.runInNewContext(loadScript('portfolio-public.js'), env.win);
  await new Promise((r) => setTimeout(r, 30));

  const publicViewLink = env.doc.getElementById('publicResumeLink');
  const publicDownloadLink = env.doc.getElementById('publicResumeDownload');
  assert.equal(publicViewLink.href, remotePdfUrl);
  assert.equal(publicDownloadLink.href, remotePdfUrl);
  assert.equal(publicDownloadLink.download, 'Resume-Koppala Naveen.pdf');

  const publicClickEvent = await publicDownloadLink.dispatchEvent({ type: 'click' });
  assert.equal(publicClickEvent.defaultPrevented, true);

  const tempAnchorsAfterPublic = env.createdElements.filter((el) => el.tagName === 'A' && el.clickedCount > 0);
  assert.equal(tempAnchorsAfterPublic.length, 1);
  assert.match(tempAnchorsAfterPublic[0].clickedSnapshots[0].href, /^blob:/);
  assert.equal(tempAnchorsAfterPublic[0].clickedSnapshots[0].download, 'Resume-Koppala Naveen.pdf');

  // Ensure fetch did NOT attach any Authorization header or credentials
  assert.equal(fetchedDownloads.length, 1);
  assert.equal(fetchedDownloads[0].options.headers, undefined);

  // Run portfolio-resume-admin.js and verify admin iframe preview + download link
  vm.runInNewContext(loadScript('portfolio-resume-admin.js'), env.win);
  await new Promise((r) => setTimeout(r, 30));

  const adminPreview = env.doc.getElementById('currentResumePreview');
  const adminDownloadLink = env.doc.getElementById('downloadCurrentResumeButton');
  assert.equal(adminPreview.src, remotePdfUrl);
  assert.equal(adminDownloadLink.href, remotePdfUrl);
  assert.equal(adminDownloadLink.download, 'Resume-Koppala Naveen.pdf');

  const adminClickEvent = await adminDownloadLink.dispatchEvent({ type: 'click' });
  assert.equal(adminClickEvent.defaultPrevented, true);
  assert.equal(fetchedDownloads.length, 2);

  const tempAnchorsAfterAdmin = env.createdElements.filter((el) => el.tagName === 'A' && el.clickedCount > 0);
  assert.equal(tempAnchorsAfterAdmin.length, 2);
  assert.match(tempAnchorsAfterAdmin[1].clickedSnapshots[0].href, /^blob:/);
  assert.equal(tempAnchorsAfterAdmin[1].clickedSnapshots[0].download, 'Resume-Koppala Naveen.pdf');

  // Same-origin blob: links must preserve native download behavior without re-fetching
  const localBlobAnchor = createMockElement('a');
  localBlobAnchor.setAttribute('href', 'blob:https://koppalanaveen.github.io/local-pdf');
  localBlobAnchor.setAttribute('download', 'local.pdf');
  env.win.PortfolioStore.bindCrossOriginDownload(localBlobAnchor);
  const localEvent = await localBlobAnchor.dispatchEvent({ type: 'click' });
  assert.equal(localEvent.defaultPrevented, false);
  assert.equal(fetchedDownloads.length, 2);
});
