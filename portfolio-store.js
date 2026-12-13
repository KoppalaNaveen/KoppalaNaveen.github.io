(function (global) {
  const DATABASE_NAME = 'koppala-naveen-portfolio';
  const DATABASE_VERSION = 4;
  const PROJECTS_STORE = 'projects';
  const LEARNING_STORE = 'learning';
  const ASSETS_STORE = 'assets';
  const META_STORE = 'meta';
  const SETTINGS_STORE = 'settings';
  const SECTIONS_STORE = 'sections';
  const SECTION_ENTRIES_STORE = 'sectionEntries';
  const RESUME_META_KEY = 'resume-pdf';
  const CONTACT_PHOTO_META_KEY = 'contact-photo';
  let databasePromise;
  let settingsBroadcastChannel;

  function openDatabase() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) {
        reject(new Error('IndexedDB is unavailable in this browser.'));
        return;
      }

      const request = global.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = (event) => {
        const database = request.result;
        const transaction = request.transaction;
        if (!database.objectStoreNames.contains(PROJECTS_STORE)) {
          const projects = database.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
          projects.createIndex('published', 'published', { unique: false });
          projects.createIndex('displayOrder', 'displayOrder', { unique: false });
        }
        if (!database.objectStoreNames.contains(LEARNING_STORE)) {
          const learning = database.createObjectStore(LEARNING_STORE, { keyPath: 'id' });
          learning.createIndex('published', 'published', { unique: false });
          learning.createIndex('displayOrder', 'displayOrder', { unique: false });
        }
        if (!database.objectStoreNames.contains(ASSETS_STORE)) {
          const assets = database.createObjectStore(ASSETS_STORE, { keyPath: 'id' });
          assets.createIndex('ownerId', 'ownerId', { unique: false });
        }
        if (!database.objectStoreNames.contains(META_STORE)) {
          database.createObjectStore(META_STORE, { keyPath: 'key' });
        }
        if (!database.objectStoreNames.contains(SETTINGS_STORE)) {
          database.createObjectStore(SETTINGS_STORE, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains(SECTIONS_STORE)) {
          const sections = database.createObjectStore(SECTIONS_STORE, { keyPath: 'id' });
          sections.createIndex('displayOrder', 'displayOrder', { unique: false });
          sections.createIndex('published', 'published', { unique: false });
        }
        if (!database.objectStoreNames.contains(SECTION_ENTRIES_STORE)) {
          const entries = database.createObjectStore(SECTION_ENTRIES_STORE, { keyPath: 'id' });
          entries.createIndex('sectionId', 'sectionId', { unique: false });
          entries.createIndex('displayOrder', 'displayOrder', { unique: false });
          entries.createIndex('published', 'published', { unique: false });
        }

        const projectsStore = transaction.objectStore(PROJECTS_STORE);
        const learningStore = transaction.objectStore(LEARNING_STORE);
        const assetsStore = transaction.objectStore(ASSETS_STORE);
        if (!projectsStore.indexNames.contains('published')) {
          projectsStore.createIndex('published', 'published', { unique: false });
        }
        if (!projectsStore.indexNames.contains('displayOrder')) {
          projectsStore.createIndex('displayOrder', 'displayOrder', { unique: false });
        }
        if (!learningStore.indexNames.contains('published')) {
          learningStore.createIndex('published', 'published', { unique: false });
        }
        if (!learningStore.indexNames.contains('displayOrder')) {
          learningStore.createIndex('displayOrder', 'displayOrder', { unique: false });
        }
        if (!assetsStore.indexNames.contains('ownerId')) {
          assetsStore.createIndex('ownerId', 'ownerId', { unique: false });
        }
        const sectionsStore = transaction.objectStore(SECTIONS_STORE);
        const sectionEntriesStore = transaction.objectStore(SECTION_ENTRIES_STORE);
        if (!sectionsStore.indexNames.contains('displayOrder')) {
          sectionsStore.createIndex('displayOrder', 'displayOrder', { unique: false });
        }
        if (!sectionsStore.indexNames.contains('published')) {
          sectionsStore.createIndex('published', 'published', { unique: false });
        }
        if (!sectionEntriesStore.indexNames.contains('sectionId')) {
          sectionEntriesStore.createIndex('sectionId', 'sectionId', { unique: false });
        }
        if (!sectionEntriesStore.indexNames.contains('displayOrder')) {
          sectionEntriesStore.createIndex('displayOrder', 'displayOrder', { unique: false });
        }
        if (!sectionEntriesStore.indexNames.contains('published')) {
          sectionEntriesStore.createIndex('published', 'published', { unique: false });
        }

        if (event.oldVersion < 3) {
          const seedOrder = new Map((global.PortfolioSeedProjects || [])
            .map((project, index) => [project.id, index]));
          const projectCursor = projectsStore.openCursor();
          let projectOrder = 0;
          projectCursor.onsuccess = () => {
            const cursor = projectCursor.result;
            if (!cursor) return;
            const project = cursor.value;
            const knownOrder = seedOrder.get(project.id);
            if (typeof project.published !== 'boolean') project.published = project.id !== 'threatshield';
            if (typeof project.featured !== 'boolean') project.featured = false;
            if (!Number.isFinite(project.displayOrder)) {
              project.displayOrder = knownOrder === undefined ? projectOrder : knownOrder;
            }
            if (!project.media) project.media = { thumbnailAssetId: null, screenshotAssetIds: [] };
            if (!Object.prototype.hasOwnProperty.call(project.media, 'thumbnailAssetId')) project.media.thumbnailAssetId = null;
            if (!Array.isArray(project.media.screenshotAssetIds)) project.media.screenshotAssetIds = [];
            if (!Array.isArray(project.categories)) project.categories = [];
            if (!project.technologies || typeof project.technologies !== 'object') project.technologies = {};
            if (!project.details || typeof project.details !== 'object') project.details = {};
            if (!project.links) project.links = { github: '', demo: '', documentation: '' };
            if (!project.createdAt) project.createdAt = '';
            if (!project.updatedAt) project.updatedAt = '';
            cursor.update(project);
            projectOrder += 1;
            cursor.continue();
          };

          const learningCursor = learningStore.openCursor();
          let learningOrder = 0;
          learningCursor.onsuccess = () => {
            const cursor = learningCursor.result;
            if (!cursor) return;
            const entry = cursor.value;
            if (typeof entry.published !== 'boolean') entry.published = true;
            if (!Number.isFinite(entry.displayOrder)) entry.displayOrder = learningOrder;
            if (typeof entry.codeExamples !== 'string') entry.codeExamples = '';
            if (!Array.isArray(entry.technologies)) entry.technologies = [];
            if (typeof entry.topic !== 'string' || !entry.topic.trim()) entry.topic = entry.title || 'Learning entry';
            if (typeof entry.category !== 'string' || !entry.category.trim()) entry.category = 'Uncategorized';
            if (typeof entry.date !== 'string') entry.date = '';
            if (!['Started', 'In Progress', 'Practiced', 'Completed'].includes(entry.status)) entry.status = 'Started';
            if (!entry.createdAt) entry.createdAt = '';
            if (!entry.updatedAt) entry.updatedAt = '';
            cursor.update(entry);
            learningOrder += 1;
            cursor.continue();
          };
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = null;
        };
        resolve(database);
      };
      request.onerror = () => {
        databasePromise = null;
        reject(request.error || new Error('Could not open portfolio storage.'));
      };
      request.onblocked = () => {
        databasePromise = null;
        reject(new Error('Portfolio storage is blocked by another open tab. Close other portfolio tabs and try again.'));
      };
    });
    return databasePromise;
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Portfolio storage request failed.'));
    });
  }

  function transactionDone(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error('Portfolio storage transaction failed.'));
      transaction.onabort = () => reject(transaction.error || new Error('Portfolio storage transaction was aborted.'));
    });
  }

  function announceSettingsUpdated() {
    global.dispatchEvent(new global.CustomEvent('portfolio:settings-updated'));
    if (typeof global.BroadcastChannel !== 'function') return;
    if (!settingsBroadcastChannel) settingsBroadcastChannel = new global.BroadcastChannel('portfolio-settings-updates');
    settingsBroadcastChannel.postMessage({ type: 'settings-updated' });
  }

  function announceContactPhotoUpdated() {
    global.dispatchEvent(new global.CustomEvent('portfolio:contact-photo-updated'));
    if (typeof global.BroadcastChannel !== 'function') return;
    if (!settingsBroadcastChannel) settingsBroadcastChannel = new global.BroadcastChannel('portfolio-settings-updates');
    settingsBroadcastChannel.postMessage({ type: 'contact-photo-updated' });
  }

  function announceProfilePhotoUpdated() {
    global.dispatchEvent(new global.CustomEvent('portfolio:profile-photo-updated'));
    if (typeof global.BroadcastChannel !== 'function') return;
    if (!settingsBroadcastChannel) settingsBroadcastChannel = new global.BroadcastChannel('portfolio-settings-updates');
    settingsBroadcastChannel.postMessage({ type: 'profile-photo-updated' });
  }

  global.addEventListener('pagehide', () => {
    if (!settingsBroadcastChannel) return;
    settingsBroadcastChannel.close();
    settingsBroadcastChannel = null;
  });

  async function readAll(storeName) {
    const database = await openDatabase();
    const transaction = database.transaction(storeName, 'readonly');
    const done = transactionDone(transaction);
    const records = await requestResult(transaction.objectStore(storeName).getAll());
    await done;
    return records;
  }

  async function countRecords(storeName) {
    const database = await openDatabase();
    const transaction = database.transaction(storeName, 'readonly');
    const done = transactionDone(transaction);
    const count = await requestResult(transaction.objectStore(storeName).count());
    await done;
    return count;
  }

  async function readOne(storeName, id) {
    const database = await openDatabase();
    const transaction = database.transaction(storeName, 'readonly');
    const done = transactionDone(transaction);
    const record = await requestResult(transaction.objectStore(storeName).get(id));
    await done;
    return record;
  }

  async function initialize(seedProjects) {
    const database = await openDatabase();
    const transaction = database.transaction([PROJECTS_STORE, META_STORE], 'readwrite');
    const projects = transaction.objectStore(PROJECTS_STORE);
    const meta = transaction.objectStore(META_STORE);
    const seedRequest = meta.get('default-projects-v1');

    seedRequest.onsuccess = () => {
      if (seedRequest.result) return;
      const countRequest = projects.count();
      countRequest.onsuccess = () => {
        if (countRequest.result === 0) {
          seedProjects.forEach((project, index) => projects.put({
            ...project,
            published: typeof project.published === 'boolean' ? project.published : project.id !== 'threatshield',
            featured: typeof project.featured === 'boolean' ? project.featured : false,
            displayOrder: Number.isFinite(project.displayOrder) ? project.displayOrder : index,
            createdAt: project.createdAt || '',
            updatedAt: project.updatedAt || ''
          }));
        }
        meta.put({ key: 'default-projects-v1', value: true });
      };
      countRequest.onerror = () => transaction.abort();
    };
    seedRequest.onerror = () => transaction.abort();
    await transactionDone(transaction);
  }

  async function saveProject(project, assetsToPut, assetIdsToDelete) {
    const database = await openDatabase();
    const transaction = database.transaction([PROJECTS_STORE, ASSETS_STORE], 'readwrite');
    transaction.objectStore(PROJECTS_STORE).put(project);
    const assets = transaction.objectStore(ASSETS_STORE);
    (assetIdsToDelete || []).forEach((id) => assets.delete(id));
    (assetsToPut || []).forEach((asset) => assets.put(asset));
    await transactionDone(transaction);
  }

  async function deleteProject(projectId) {
    const database = await openDatabase();
    const transaction = database.transaction([PROJECTS_STORE, ASSETS_STORE], 'readwrite');
    const projects = transaction.objectStore(PROJECTS_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    const request = assets.index('ownerId').openCursor(projectId);
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    projects.delete(projectId);
    await transactionDone(transaction);
  }

  async function saveLearning(entry) {
    const database = await openDatabase();
    const transaction = database.transaction(LEARNING_STORE, 'readwrite');
    const store = transaction.objectStore(LEARNING_STORE);
    const currentRequest = store.get(entry.id);
    currentRequest.onsuccess = () => {
      const current = currentRequest.result;
      const timestamp = new Date().toISOString();
      store.put({
        ...entry,
        createdAt: entry.createdAt || current && current.createdAt || timestamp,
        updatedAt: timestamp
      });
    };
    currentRequest.onerror = () => transaction.abort();
    await transactionDone(transaction);
  }

  async function deleteLearning(entryId) {
    const database = await openDatabase();
    const transaction = database.transaction(LEARNING_STORE, 'readwrite');
    transaction.objectStore(LEARNING_STORE).delete(entryId);
    await transactionDone(transaction);
  }

  async function saveProjectAsset(asset) {
    const database = await openDatabase();
    const transaction = database.transaction(ASSETS_STORE, 'readwrite');
    transaction.objectStore(ASSETS_STORE).put(asset);
    await transactionDone(transaction);
  }

  async function getResumeMetadata() {
    const record = await readOne(META_STORE, RESUME_META_KEY);
    return record && record.value ? record.value : null;
  }

  async function getResume() {
    const metadata = await getResumeMetadata();
    return {
      metadata,
      asset: metadata && typeof metadata.assetId === 'string'
        ? await readOne(ASSETS_STORE, metadata.assetId)
        : null
    };
  }

  async function saveResumeAsset(asset) {
    if (!asset || asset.ownerId !== 'resume' || asset.role !== 'resume' ||
        asset.type !== 'application/pdf' || !(asset.blob instanceof Blob)) {
      throw new Error('The Resume asset is invalid.');
    }
    await saveProjectAsset(asset);
  }

  async function activateResume(metadata) {
    if (!metadata || typeof metadata.assetId !== 'string' ||
        typeof metadata.filename !== 'string' || metadata.mimeType !== 'application/pdf' ||
        !Number.isInteger(metadata.size) || metadata.size < 1) {
      throw new Error('The Resume metadata is invalid.');
    }
    const database = await openDatabase();
    const transaction = database.transaction([META_STORE, ASSETS_STORE], 'readwrite');
    const meta = transaction.objectStore(META_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    let previous = null;
    let validationError = null;
    const currentRequest = meta.get(RESUME_META_KEY);
    currentRequest.onsuccess = () => {
      previous = currentRequest.result && currentRequest.result.value || null;
      const assetRequest = assets.get(metadata.assetId);
      assetRequest.onsuccess = () => {
        const asset = assetRequest.result;
        if (!asset || asset.ownerId !== 'resume' || asset.role !== 'resume' ||
            asset.type !== 'application/pdf' || !asset.blob ||
            asset.blob.size !== metadata.size) {
          validationError = new Error('The saved Resume could not be verified in IndexedDB.');
          transaction.abort();
          return;
        }
        meta.put({ key: RESUME_META_KEY, value: metadata });
        if (previous && typeof previous.assetId === 'string' && previous.assetId !== metadata.assetId) {
          const previousAssetRequest = assets.get(previous.assetId);
          previousAssetRequest.onsuccess = () => {
            const previousAsset = previousAssetRequest.result;
            if (previousAsset && previousAsset.ownerId === 'resume' && previousAsset.role === 'resume') {
              assets.delete(previous.assetId);
            }
          };
          previousAssetRequest.onerror = () => transaction.abort();
        }
      };
      assetRequest.onerror = () => transaction.abort();
    };
    currentRequest.onerror = () => transaction.abort();
    try {
      await transactionDone(transaction);
    } catch (error) {
      if (validationError) throw validationError;
      throw error;
    }
    return previous;
  }

  async function deleteResumeAsset(assetId) {
    const database = await openDatabase();
    const transaction = database.transaction(ASSETS_STORE, 'readwrite');
    const assets = transaction.objectStore(ASSETS_STORE);
    const request = assets.get(assetId);
    request.onsuccess = () => {
      const asset = request.result;
      if (asset && asset.ownerId === 'resume' && asset.role === 'resume') assets.delete(assetId);
    };
    request.onerror = () => transaction.abort();
    await transactionDone(transaction);
  }

  async function deleteResume() {
    const database = await openDatabase();
    const transaction = database.transaction([META_STORE, ASSETS_STORE], 'readwrite');
    const meta = transaction.objectStore(META_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    const request = meta.get(RESUME_META_KEY);
    request.onsuccess = () => {
      const metadata = request.result && request.result.value;
      if (metadata && typeof metadata.assetId === 'string') {
        const assetRequest = assets.get(metadata.assetId);
        assetRequest.onsuccess = () => {
          const asset = assetRequest.result;
          if (asset && asset.ownerId === 'resume' && asset.role === 'resume') assets.delete(metadata.assetId);
          meta.delete(RESUME_META_KEY);
        };
        assetRequest.onerror = () => transaction.abort();
      } else {
        meta.delete(RESUME_META_KEY);
      }
    };
    request.onerror = () => transaction.abort();
    await transactionDone(transaction);
  }

  async function saveSection(section, assetsToPut, assetIdsToDelete) {
    const database = await openDatabase();
    const transaction = database.transaction([SECTIONS_STORE, ASSETS_STORE], 'readwrite');
    transaction.objectStore(SECTIONS_STORE).put(section);
    const assets = transaction.objectStore(ASSETS_STORE);
    (assetIdsToDelete || []).forEach((id) => assets.delete(id));
    (assetsToPut || []).forEach((asset) => assets.put(asset));
    await transactionDone(transaction);
  }

  async function saveSectionEntry(entry, assetsToPut, assetIdsToDelete) {
    const database = await openDatabase();
    const transaction = database.transaction([SECTION_ENTRIES_STORE, ASSETS_STORE], 'readwrite');
    transaction.objectStore(SECTION_ENTRIES_STORE).put(entry);
    const assets = transaction.objectStore(ASSETS_STORE);
    (assetIdsToDelete || []).forEach((id) => assets.delete(id));
    (assetsToPut || []).forEach((asset) => assets.put(asset));
    await transactionDone(transaction);
  }

  async function deleteSectionEntry(entryId) {
    const database = await openDatabase();
    const transaction = database.transaction([SECTION_ENTRIES_STORE, ASSETS_STORE], 'readwrite');
    transaction.objectStore(SECTION_ENTRIES_STORE).delete(entryId);
    const request = transaction.objectStore(ASSETS_STORE).index('ownerId').openCursor(entryId);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      cursor.delete();
      cursor.continue();
    };
    await transactionDone(transaction);
  }

  async function deleteSection(sectionId) {
    const database = await openDatabase();
    const transaction = database.transaction([
      PROJECTS_STORE, LEARNING_STORE, SECTIONS_STORE, SECTION_ENTRIES_STORE,
      SETTINGS_STORE, META_STORE, ASSETS_STORE
    ], 'readwrite');
    const projects = transaction.objectStore(PROJECTS_STORE);
    const learning = transaction.objectStore(LEARNING_STORE);
    const sections = transaction.objectStore(SECTIONS_STORE);
    const entries = transaction.objectStore(SECTION_ENTRIES_STORE);
    const settings = transaction.objectStore(SETTINGS_STORE);
    const meta = transaction.objectStore(META_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    const sectionRequest = sections.get(sectionId);
    const allSectionsRequest = sections.getAll();
    const allEntriesRequest = entries.getAll();
    const allProjectsRequest = projects.getAll();
    const allLearningRequest = learning.getAll();
    const allSettingsRequest = settings.getAll();
    const allMetaRequest = meta.getAll();
    const requests = [
      sectionRequest, allSectionsRequest, allEntriesRequest, allProjectsRequest,
      allLearningRequest, allSettingsRequest, allMetaRequest
    ];
    let completed = 0;
    let deleted = false;
    const onReadComplete = () => {
      completed += 1;
      if (completed !== requests.length) return;
      if (!sectionRequest.result) return;
      const sectionToRemove = sectionRequest.result;
      if ((sectionToRemove.sectionKind && sectionToRemove.sectionKind !== 'custom') ||
        (!sectionToRemove.sectionKind &&
          global.PortfolioResearch &&
          global.PortfolioResearch.isResearchSection(sectionToRemove))) {
        return;
      }

      const ownedEntries = allEntriesRequest.result.filter((entry) => entry.sectionId === sectionId);
      const ownedEntryIds = ownedEntries.map((entry) => entry.id);
      const removedOwnerIds = new Set([sectionId, ...ownedEntryIds]);
      const referencesOutsideSection = new Set();
      const visitedRecords = new WeakSet();
      const collectAssetReferences = (record) => {
        if (!record || typeof record !== 'object') return;
        if (visitedRecords.has(record)) return;
        visitedRecords.add(record);
        if (Array.isArray(record)) {
          record.forEach(collectAssetReferences);
          return;
        }
        Object.entries(record).forEach(([key, value]) => {
          if (/assetid$/i.test(key) && typeof value === 'string') referencesOutsideSection.add(value);
          if (/assetids$/i.test(key) && Array.isArray(value)) {
            value.filter((assetId) => typeof assetId === 'string')
              .forEach((assetId) => referencesOutsideSection.add(assetId));
          }
          if (value && typeof value === 'object') collectAssetReferences(value);
        });
      };

      allSectionsRequest.result.filter((section) => section.id !== sectionId).forEach(collectAssetReferences);
      allEntriesRequest.result.filter((entry) => entry.sectionId !== sectionId).forEach(collectAssetReferences);
      allProjectsRequest.result.forEach(collectAssetReferences);
      allLearningRequest.result.forEach(collectAssetReferences);
      allSettingsRequest.result.forEach(collectAssetReferences);
      allMetaRequest.result.forEach(collectAssetReferences);

      ownedEntryIds.forEach((entryId) => entries.delete(entryId));
      removedOwnerIds.forEach((ownerId) => {
        const request = assets.index('ownerId').openCursor(ownerId);
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          if (!referencesOutsideSection.has(cursor.value.id)) cursor.delete();
          cursor.continue();
        };
        request.onerror = () => transaction.abort();
      });
      sections.delete(sectionId);
      deleted = true;
    };
    requests.forEach((request) => {
      request.onsuccess = onReadComplete;
      request.onerror = () => transaction.abort();
    });
    await transactionDone(transaction);
    return deleted;
  }

  async function getProfilePhoto() {
    const profile = await readOne(META_STORE, 'profile-photo');
    return profile && profile.value ? readOne(ASSETS_STORE, profile.value) : null;
  }

  async function saveProfilePhoto(asset) {
    const database = await openDatabase();
    const transaction = database.transaction([META_STORE, ASSETS_STORE, SETTINGS_STORE], 'readwrite');
    const meta = transaction.objectStore(META_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    const settings = transaction.objectStore(SETTINGS_STORE);
    const currentRequest = meta.get('profile-photo');
    currentRequest.onsuccess = () => {
      if (currentRequest.result && currentRequest.result.value) {
        assets.delete(currentRequest.result.value);
      }
      assets.put(asset);
      meta.put({ key: 'profile-photo', value: asset.id });
      const settingsRequest = settings.get('portfolio');
      settingsRequest.onsuccess = () => {
        const record = settingsRequest.result || {
          id: 'portfolio',
          createdAt: new Date().toISOString()
        };
        record.profilePhotoAssetId = asset.id;
        record.updatedAt = new Date().toISOString();
        settings.put(record);
      };
      settingsRequest.onerror = () => transaction.abort();
    };
    currentRequest.onerror = () => transaction.abort();
    await transactionDone(transaction);
    announceProfilePhotoUpdated();
    announceSettingsUpdated();
  }

  async function deleteProfilePhoto() {
    const database = await openDatabase();
    const transaction = database.transaction([META_STORE, ASSETS_STORE, SETTINGS_STORE], 'readwrite');
    const meta = transaction.objectStore(META_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    const settings = transaction.objectStore(SETTINGS_STORE);
    const currentRequest = meta.get('profile-photo');
    currentRequest.onsuccess = () => {
      if (currentRequest.result && currentRequest.result.value) {
        assets.delete(currentRequest.result.value);
      }
      meta.delete('profile-photo');
      const settingsRequest = settings.get('portfolio');
      settingsRequest.onsuccess = () => {
        if (!settingsRequest.result) return;
        const record = settingsRequest.result;
        delete record.profilePhotoAssetId;
        record.updatedAt = new Date().toISOString();
        settings.put(record);
      };
      settingsRequest.onerror = () => transaction.abort();
    };
    currentRequest.onerror = () => transaction.abort();
    await transactionDone(transaction);
    announceProfilePhotoUpdated();
    announceSettingsUpdated();
  }

  async function getContactPhoto() {
    const contact = await readOne(META_STORE, CONTACT_PHOTO_META_KEY);
    return contact && contact.value ? readOne(ASSETS_STORE, contact.value) : null;
  }

  async function saveContactPhoto(asset) {
    const database = await openDatabase();
    const transaction = database.transaction([META_STORE, ASSETS_STORE, SETTINGS_STORE], 'readwrite');
    const meta = transaction.objectStore(META_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    const settings = transaction.objectStore(SETTINGS_STORE);
    const currentRequest = meta.get(CONTACT_PHOTO_META_KEY);
    currentRequest.onsuccess = () => {
      if (currentRequest.result && currentRequest.result.value && currentRequest.result.value !== asset.id) {
        assets.delete(currentRequest.result.value);
      }
      assets.put(asset);
      meta.put({ key: CONTACT_PHOTO_META_KEY, value: asset.id });
      const settingsRequest = settings.get('portfolio');
      settingsRequest.onsuccess = () => {
        const record = settingsRequest.result || {
          id: 'portfolio',
          createdAt: new Date().toISOString()
        };
        record.contactPhotoAssetId = asset.id;
        record.updatedAt = new Date().toISOString();
        settings.put(record);
      };
      settingsRequest.onerror = () => transaction.abort();
    };
    currentRequest.onerror = () => transaction.abort();
    await transactionDone(transaction);
    announceContactPhotoUpdated();
    announceSettingsUpdated();
  }

  async function deleteContactPhoto() {
    const database = await openDatabase();
    const transaction = database.transaction([META_STORE, ASSETS_STORE, SETTINGS_STORE], 'readwrite');
    const meta = transaction.objectStore(META_STORE);
    const assets = transaction.objectStore(ASSETS_STORE);
    const settings = transaction.objectStore(SETTINGS_STORE);
    const currentRequest = meta.get(CONTACT_PHOTO_META_KEY);
    currentRequest.onsuccess = () => {
      if (currentRequest.result && currentRequest.result.value) {
        assets.delete(currentRequest.result.value);
      }
      meta.delete(CONTACT_PHOTO_META_KEY);
      const settingsRequest = settings.get('portfolio');
      settingsRequest.onsuccess = () => {
        if (!settingsRequest.result) return;
        const record = settingsRequest.result;
        delete record.contactPhotoAssetId;
        record.updatedAt = new Date().toISOString();
        settings.put(record);
      };
      settingsRequest.onerror = () => transaction.abort();
    };
    currentRequest.onerror = () => transaction.abort();
    await transactionDone(transaction);
    announceContactPhotoUpdated();
    announceSettingsUpdated();
  }

  async function listAssets() {
    return readAll(ASSETS_STORE);
  }

  async function getStoredPortfolioSettings() {
    return (await readOne(SETTINGS_STORE, 'portfolio')) || null;
  }

  async function getPortfolioSettings() {
    const record = await readOne(SETTINGS_STORE, 'portfolio');
    return record || {
      id: 'portfolio',
      ...(global.PortfolioDefaultSettings || {})
    };
  }

  async function savePortfolioSettings(settings) {
    const database = await openDatabase();
    const transaction = database.transaction(SETTINGS_STORE, 'readwrite');
    const store = transaction.objectStore(SETTINGS_STORE);
    const request = store.get('portfolio');
    request.onsuccess = () => {
      const previous = request.result;
      store.put({
        ...settings,
        id: 'portfolio',
        createdAt: previous && previous.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    };
    request.onerror = () => transaction.abort();
    await transactionDone(transaction);
    announceSettingsUpdated();
  }

  async function getAdminCredential() {
    const record = await readOne(META_STORE, 'admin-credential');
    return record ? record.value : null;
  }

  async function saveAdminCredential(credential) {
    const database = await openDatabase();
    const transaction = database.transaction(META_STORE, 'readwrite');
    transaction.objectStore(META_STORE).put({ key: 'admin-credential', value: credential });
    await transactionDone(transaction);
  }

  async function mergeData(projects, learningEntries) {
    const database = await openDatabase();
    const transaction = database.transaction([PROJECTS_STORE, LEARNING_STORE], 'readwrite');
    const projectStore = transaction.objectStore(PROJECTS_STORE);
    const learningStore = transaction.objectStore(LEARNING_STORE);
    const done = transactionDone(transaction);
    const projectRequest = projectStore.getAll();
    const learningRequest = learningStore.getAll();
    let remaining = 2;
    let addedProjects = 0;
    let addedLearning = 0;
    const mergeWhenReady = () => {
      remaining -= 1;
      if (remaining !== 0) return;
      const projectIds = new Set(projectRequest.result.map((record) => record.id));
      const learningIds = new Set(learningRequest.result.map((record) => record.id));
      projects.forEach((project) => {
        if (projectIds.has(project.id)) return;
        projectStore.add(project);
        projectIds.add(project.id);
        addedProjects += 1;
      });
      learningEntries.forEach((entry) => {
        if (learningIds.has(entry.id)) return;
        learningStore.add(entry);
        learningIds.add(entry.id);
        addedLearning += 1;
      });
    };
    projectRequest.onsuccess = mergeWhenReady;
    learningRequest.onsuccess = mergeWhenReady;
    projectRequest.onerror = () => transaction.abort();
    learningRequest.onerror = () => transaction.abort();
    await done;
    return { addedProjects, addedLearning };
  }

  async function replaceAllData(projects, learningEntries, assets, profilePhotoId, settings, sections, sectionEntries, resume) {
    const database = await openDatabase();
    const transaction = database.transaction([
      PROJECTS_STORE, LEARNING_STORE, ASSETS_STORE, META_STORE, SETTINGS_STORE,
      SECTIONS_STORE, SECTION_ENTRIES_STORE
    ], 'readwrite');
    const projectStore = transaction.objectStore(PROJECTS_STORE);
    const learningStore = transaction.objectStore(LEARNING_STORE);
    const assetStore = transaction.objectStore(ASSETS_STORE);
    const metaStore = transaction.objectStore(META_STORE);
    const settingsStore = transaction.objectStore(SETTINGS_STORE);
    const sectionsStore = transaction.objectStore(SECTIONS_STORE);
    const sectionEntriesStore = transaction.objectStore(SECTION_ENTRIES_STORE);

    projectStore.clear();
    learningStore.clear();
    assetStore.clear();
    settingsStore.clear();
    sectionsStore.clear();
    sectionEntriesStore.clear();
    projects.forEach((project) => projectStore.put(project));
    learningEntries.forEach((entry) => learningStore.put(entry));
    assets.forEach((asset) => assetStore.put(asset));
    (sections || []).forEach((section) => sectionsStore.put(section));
    (sectionEntries || []).forEach((entry) => sectionEntriesStore.put(entry));
    if (settings) settingsStore.put({ ...settings, id: 'portfolio' });
    metaStore.put({ key: 'default-projects-v1', value: true });
    metaStore.delete('profile-photo');
    metaStore.delete(CONTACT_PHOTO_META_KEY);
    metaStore.delete(RESUME_META_KEY);
    if (profilePhotoId) metaStore.put({ key: 'profile-photo', value: profilePhotoId });
    if (settings && settings.contactPhotoAssetId) {
      metaStore.put({ key: CONTACT_PHOTO_META_KEY, value: settings.contactPhotoAssetId });
    }
    if (resume) metaStore.put({ key: RESUME_META_KEY, value: resume });
    await transactionDone(transaction);
  }

  global.PortfolioStore = Object.freeze({
    initialize,
    listProjects: () => readAll(PROJECTS_STORE),
    getProject: (id) => readOne(PROJECTS_STORE, id),
    saveProject,
    deleteProject,
    listLearning: () => readAll(LEARNING_STORE),
    saveLearning,
    deleteLearning,
    getAsset: (id) => readOne(ASSETS_STORE, id),
    saveProjectAsset,
    listSections: () => readAll(SECTIONS_STORE),
    saveSection,
    deleteSection,
    listSectionEntries: () => readAll(SECTION_ENTRIES_STORE),
    saveSectionEntry,
    deleteSectionEntry,
    listAssets,
    countAssets: () => countRecords(ASSETS_STORE),
    getResumeMetadata,
    getResume,
    saveResumeAsset,
    activateResume,
    deleteResumeAsset,
    deleteResume,
    getProfilePhoto,
    saveProfilePhoto,
    deleteProfilePhoto,
    getContactPhoto,
    saveContactPhoto,
    deleteContactPhoto,
    getStoredPortfolioSettings,
    getPortfolioSettings,
    savePortfolioSettings,
    getAdminCredential,
    saveAdminCredential,
    mergeData,
    replaceAllData
  });
})(window);
