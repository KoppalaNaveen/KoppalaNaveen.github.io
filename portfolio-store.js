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

  async function saveSectionOrder(orderPayload) {
    const sectionOrder = Array.isArray(orderPayload && orderPayload.sectionOrder)
      ? orderPayload.sectionOrder
      : [];
    const builtInOrder = Array.isArray(orderPayload && orderPayload.builtInSectionOrder)
      ? orderPayload.builtInSectionOrder
      : sectionOrder.filter((k) => typeof k === 'string' && k.startsWith('builtin:')).map((k) => k.slice('builtin:'.length));
    const customOrder = Array.isArray(orderPayload && orderPayload.customSectionOrder)
      ? orderPayload.customSectionOrder
      : sectionOrder.filter((k) => typeof k === 'string' && k.startsWith('custom:')).map((k) => k.slice('custom:'.length));
    const database = await openDatabase();
    const transaction = database.transaction([SETTINGS_STORE, SECTIONS_STORE], 'readwrite');
    const settingsStore = transaction.objectStore(SETTINGS_STORE);
    const sectionsStore = transaction.objectStore(SECTIONS_STORE);
    const now = new Date().toISOString();

    const settingsReq = settingsStore.get('portfolio');
    settingsReq.onsuccess = () => {
      const previous = settingsReq.result || { id: 'portfolio', ...(global.PortfolioDefaultSettings || {}) };
      settingsStore.put({
        ...previous,
        id: 'portfolio',
        sectionOrder: sectionOrder.length ? sectionOrder : previous.sectionOrder,
        builtInSectionOrder: builtInOrder,
        createdAt: previous.createdAt || now,
        updatedAt: now
      });
    };
    settingsReq.onerror = () => transaction.abort();

    if (customOrder.length) {
      const sectionsReq = sectionsStore.getAll();
      sectionsReq.onsuccess = () => {
        const all = sectionsReq.result || [];
        const rankMap = new Map(customOrder.map((id, idx) => [id, idx]));
        all.forEach((sec) => {
          if (rankMap.has(sec.id)) {
            sectionsStore.put({
              ...sec,
              displayOrder: rankMap.get(sec.id),
              updatedAt: now
            });
          }
        });
      };
      sectionsReq.onerror = () => transaction.abort();
    }

    await transactionDone(transaction);
    announceSettingsUpdated();
    return { sectionOrder, builtInSectionOrder: builtInOrder, customSectionOrder: customOrder };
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

  function isCentralizedMode() {
    return Boolean(global.PortfolioConfig && global.PortfolioConfig.isCentralizedEnabled());
  }

  const DEFAULT_BUILTIN_SECTION_ORDER = Object.freeze([
    'hero',
    'about',
    'skills',
    'services',
    'projects',
    'research',
    'learning',
    'experience',
    'education',
    'resume',
    'contact',
    'footer'
  ]);

  function formatSectionSerial(activeIndex) {
    if (!Number.isInteger(activeIndex) || activeIndex < 0) return '';
    return String(activeIndex + 1).padStart(2, '0');
  }

  function normalizeBuiltInSectionOrder(rawOrder, archivedKeys) {
    const allowed = new Set(DEFAULT_BUILTIN_SECTION_ORDER);
    const archivedSet = new Set(
      Array.isArray(archivedKeys)
        ? archivedKeys
            .filter((k) => typeof k === 'string' && k.startsWith('builtin:'))
            .map((k) => k.slice('builtin:'.length))
        : []
    );
    const seen = new Set();
    const valid = [];
    if (Array.isArray(rawOrder)) {
      rawOrder.forEach((id) => {
        if (typeof id === 'string' && allowed.has(id) && !seen.has(id)) {
          seen.add(id);
          valid.push(id);
        }
      });
    }
    DEFAULT_BUILTIN_SECTION_ORDER.forEach((id) => {
      if (!seen.has(id)) {
        seen.add(id);
        valid.push(id);
      }
    });
    const active = valid.filter((id) => !archivedSet.has(id));
    const archived = valid.filter((id) => archivedSet.has(id));
    return { active, archived, all: [...active, ...archived] };
  }

  function partitionCustomSections(sections, archivedKeys) {
    const archivedSet = new Set(
      Array.isArray(archivedKeys)
        ? archivedKeys
            .filter((k) => typeof k === 'string' && k.startsWith('custom:'))
            .map((k) => k.slice('custom:'.length))
        : []
    );
    const byOrder = (a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) ||
      String(a.title || '').localeCompare(String(b.title || ''));
    const list = Array.isArray(sections) ? sections : [];
    const active = list.filter((s) => !archivedSet.has(s.id)).sort(byOrder);
    const archived = list.filter((s) => archivedSet.has(s.id)).sort(byOrder);
    return { active, archived, all: [...active, ...archived] };
  }

  function computeMovedOrder(activeIds, targetId, direction) {
    const list = Array.isArray(activeIds) ? [...activeIds] : [];
    const index = list.indexOf(targetId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return null;
    [list[index], list[target]] = [list[target], list[index]];
    return list;
  }

  function isCustomSectionRecord(section) {
    if (!section) return false;
    if (global.PortfolioResearch && global.PortfolioResearch.isResearchSection && global.PortfolioResearch.isResearchSection(section)) {
      return false;
    }
    if (section.sectionKind === 'custom') return true;
    if (section.sectionKind) return false;
    return true;
  }

  /** Computes one canonical global ordering across built-in and custom sections. */
  function normalizeGlobalSectionOrder(rawSectionOrder, rawBuiltInOrder, sectionsList, archivedKeys) {
    const archivedSet = new Set(Array.isArray(archivedKeys) ? archivedKeys.filter((k) => typeof k === 'string') : []);
    const allowedBuiltInKeys = new Set(DEFAULT_BUILTIN_SECTION_ORDER.map((id) => `builtin:${id}`));
    const customSorted = [...(Array.isArray(sectionsList) ? sectionsList : [])]
      .filter(isCustomSectionRecord)
      .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) ||
        String(a.title || '').localeCompare(String(b.title || '')));
    const customIds = customSorted.map((s) => s.id);
    const allowedCustomKeys = new Set(customIds.map((id) => `custom:${id}`));
    const allowedKeys = new Set([...allowedBuiltInKeys, ...allowedCustomKeys]);
    const builtInSeq = normalizeBuiltInSectionOrder(rawBuiltInOrder, archivedKeys).all;

    const orderedValid = [];
    const seen = new Set();
    if (Array.isArray(rawSectionOrder)) {
      rawSectionOrder.forEach((key) => {
        if (typeof key === 'string' && allowedKeys.has(key) && !seen.has(key)) {
          seen.add(key);
          orderedValid.push(key);
        }
      });
    }

    if (!orderedValid.length) {
      builtInSeq.forEach((bid) => {
        const bkey = `builtin:${bid}`;
        if (!seen.has(bkey)) {
          seen.add(bkey);
          orderedValid.push(bkey);
        }
        if (bid === 'research') {
          customIds.forEach((cid) => {
            const ckey = `custom:${cid}`;
            if (!seen.has(ckey)) {
              seen.add(ckey);
              orderedValid.push(ckey);
            }
          });
        }
      });
    } else {
      builtInSeq.forEach((bid) => {
        const bkey = `builtin:${bid}`;
        if (!seen.has(bkey)) {
          seen.add(bkey);
          orderedValid.push(bkey);
        }
      });
    }

    const missingCustom = customIds.map((cid) => `custom:${cid}`).filter((ckey) => !seen.has(ckey));
    if (missingCustom.length) {
      let insertIdx = orderedValid.length;
      let lastCustomIdx = -1;
      let researchIdx = -1;
      orderedValid.forEach((key, idx) => {
        if (allowedCustomKeys.has(key) && !archivedSet.has(key)) lastCustomIdx = idx;
        else if (key === 'builtin:research') researchIdx = idx;
      });
      if (lastCustomIdx >= 0) insertIdx = lastCustomIdx + 1;
      else if (researchIdx >= 0) insertIdx = researchIdx + 1;
      orderedValid.splice(insertIdx, 0, ...missingCustom);
    }

    const active = orderedValid.filter((key) => !archivedSet.has(key));
    const archived = orderedValid.filter((key) => archivedSet.has(key));
    const all = [...active, ...archived];
    const activeIndexMap = new Map(active.map((key, idx) => [key, idx]));
    return {
      active,
      archived,
      all,
      activeIndexMap,
      builtIn: all.filter((k) => k.startsWith('builtin:')).map((k) => k.slice('builtin:'.length)),
      custom: all.filter((k) => k.startsWith('custom:')).map((k) => k.slice('custom:'.length))
    };
  }

  function computeMovedGlobalOrder(rawSectionOrder, rawBuiltInOrder, sectionsList, archivedKeys, targetKey, direction) {
    const normalized = normalizeGlobalSectionOrder(rawSectionOrder, rawBuiltInOrder, sectionsList, archivedKeys);
    const nextActive = computeMovedOrder(normalized.active, targetKey, direction);
    if (!nextActive) return null;
    const allKeys = [...nextActive, ...normalized.archived];
    return {
      sectionOrder: allKeys,
      builtInSectionOrder: allKeys.filter((k) => k.startsWith('builtin:')).map((k) => k.slice('builtin:'.length)),
      customSectionOrder: nextActive.filter((k) => k.startsWith('custom:')).map((k) => k.slice('custom:'.length)),
      nextIndex: nextActive.indexOf(targetKey),
      activeCount: nextActive.length
    };
  }

  function resolveAssetUrl(asset, { preferOptimized = false } = {}) {
    if (!asset) return '';
    if (preferOptimized && typeof asset.optimizedUrl === 'string' && asset.optimizedUrl.trim()) {
      return asset.optimizedUrl.trim();
    }
    if (typeof asset.url === 'string' && asset.url.trim()) return asset.url.trim();
    if (asset.blob instanceof Blob) return URL.createObjectURL(asset.blob);
    return '';
  }

  function resolveAssetVariants(asset) {
    const preferredUrl = resolveAssetUrl(asset, { preferOptimized: true });
    const originalUrl = resolveAssetUrl(asset, { preferOptimized: false });
    return {
      preferredUrl,
      originalUrl,
      fallbackUrl: originalUrl && originalUrl !== preferredUrl ? originalUrl : ''
    };
  }

  function revokeAssetUrl(url) {
    if (typeof url === 'string' && url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
  }

  /** Reads binary bytes and MIME type from either a local Blob or a remote HTTPS asset URL. */
  async function readAssetBinary(asset) {
    if (!asset) {
      throw new Error('Asset record is missing binary data for restore.');
    }
    if (asset.blob instanceof Blob) {
      const bytes = new Uint8Array(await asset.blob.arrayBuffer());
      return {
        bytes,
        type: asset.type || asset.blob.type || 'application/octet-stream'
      };
    }
    const remoteUrl = typeof asset.url === 'string' ? asset.url.trim() : '';
    if (/^https?:\/\//i.test(remoteUrl)) {
      const response = await fetch(remoteUrl);
      if (!response.ok) {
        throw new Error(`Could not fetch remote asset "${asset.name || asset.id}" (${response.status}).`);
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      const headerType = (response.headers && response.headers.get && response.headers.get('content-type')) || '';
      const resolvedType = asset.type || headerType.split(';')[0].trim() || 'application/octet-stream';
      return { bytes, type: resolvedType };
    }
    throw new Error(`Asset "${asset.name || asset.id || 'unknown'}" has no binary source for restore.`);
  }

  /** Triggers a browser file save for a remote HTTPS asset URL via a same-origin Blob URL. */
  async function downloadAssetFromUrl(url, filename) {
    const cleanUrl = typeof url === 'string' ? url.trim() : '';
    if (!/^(https?:|blob:)/i.test(cleanUrl)) return;
    const targetName = (typeof filename === 'string' && filename.trim()) || 'download';

    const triggerBlobOrUrl = (href) => {
      const tempLink = document.createElement('a');
      tempLink.href = href;
      tempLink.download = targetName;
      tempLink.hidden = true;
      document.body.append(tempLink);
      tempLink.click();
      tempLink.remove();
    };

    if (cleanUrl.startsWith('blob:')) {
      triggerBlobOrUrl(cleanUrl);
      return;
    }

    try {
      const response = await fetch(cleanUrl);
      if (!response.ok) throw new Error(`Download failed (${response.status}).`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      try {
        triggerBlobOrUrl(objectUrl);
      } finally {
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      }
    } catch {
      if (global.open) {
        global.open(cleanUrl, '_blank', 'noopener,noreferrer');
      }
    }
  }

  /** Attaches a cross-origin download handler once to an anchor element preserving native href/download attributes. */
  function bindCrossOriginDownload(anchor) {
    if (!anchor || (anchor.dataset && anchor.dataset.crossOriginDownloadBound === 'true')) return;
    if (anchor.dataset) anchor.dataset.crossOriginDownloadBound = 'true';
    anchor.addEventListener('click', async (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const href = anchor.getAttribute('href') || '';
      if (!/^https?:\/\//i.test(href)) return;
      try {
        const parsed = new URL(href, global.location ? global.location.href : undefined);
        if (global.location && parsed.origin === global.location.origin) return;
      } catch {
        return;
      }
      event.preventDefault();
      if (anchor.dataset && anchor.dataset.downloading === 'true') return;
      if (anchor.dataset) anchor.dataset.downloading = 'true';
      anchor.setAttribute('aria-busy', 'true');
      try {
        await downloadAssetFromUrl(href, anchor.getAttribute('download') || 'resume.pdf');
      } finally {
        if (anchor.dataset) delete anchor.dataset.downloading;
        anchor.removeAttribute('aria-busy');
      }
    });
  }

  let remoteBundleCache = null;
  let remoteBundleMode = null; // 'public' | 'admin'
  let remoteBundlePromise = null;

  function invalidateRemoteCache() {
    remoteBundleCache = null;
    remoteBundleMode = null;
    remoteBundlePromise = null;
  }

  async function apiFetch(path, options = {}, { requireAuth = false } = {}) {
    const baseUrl = global.PortfolioConfig.getApiBaseUrl();
    if (!baseUrl) throw new Error('Backend API_BASE_URL is not configured.');

    const buildHeaders = (token) => {
      const headers = new Headers(options.headers || {});
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return headers;
    };

    const currentToken = global.PortfolioAuthSession ? global.PortfolioAuthSession.getAccessToken() : '';
    let response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: buildHeaders(currentToken)
    });

    if (response.status === 401 && requireAuth && global.PortfolioAuthSession) {
      const refreshed = await global.PortfolioAuthSession.refresh();
      if (refreshed && refreshed.accessToken) {
        response = await fetch(`${baseUrl}${path}`, {
          ...options,
          headers: buildHeaders(refreshed.accessToken)
        });
      }
    }

    if (!response.ok) {
      let detail = `Request failed (${response.status}).`;
      try {
        const errBody = await response.json();
        if (errBody && typeof errBody.detail === 'string') detail = errBody.detail;
      } catch {
        // Keep status message
      }
      const err = new Error(detail);
      err.status = response.status;
      throw err;
    }

    if (response.status === 204) return null;
    return response.json();
  }

  const PUBLIC_BUNDLE_CACHE_STORAGE_KEY = 'portfolio-public-bundle-cache-v1';

  function readCachedPublicBundle() {
    try {
      if (!global.localStorage || !global.PortfolioConfig || !global.PortfolioConfig.isCentralizedEnabled()) {
        return null;
      }
      if (global.PortfolioAuthSession && global.PortfolioAuthSession.getAccessToken()) {
        return null;
      }
      const raw = global.localStorage.getItem(PUBLIC_BUNDLE_CACHE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.bundle || typeof parsed.bundle !== 'object') {
        return null;
      }
      if (parsed.apiBaseUrl !== global.PortfolioConfig.getApiBaseUrl()) {
        return null;
      }
      return parsed.bundle;
    } catch {
      return null;
    }
  }

  function writeCachedPublicBundle(bundle) {
    try {
      if (!global.localStorage || !global.PortfolioConfig || !global.PortfolioConfig.isCentralizedEnabled()) {
        return;
      }
      if (!bundle || typeof bundle !== 'object') return;
      if (global.PortfolioAuthSession && global.PortfolioAuthSession.getAccessToken()) {
        return;
      }
      global.localStorage.setItem(PUBLIC_BUNDLE_CACHE_STORAGE_KEY, JSON.stringify({
        apiBaseUrl: global.PortfolioConfig.getApiBaseUrl(),
        savedAt: new Date().toISOString(),
        bundle
      }));
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }

  function isRetryablePublicBundleError(error) {
    if (!error) return false;
    if (typeof error.status === 'number') {
      return error.status === 502 || error.status === 503 || error.status === 504;
    }
    return error.name === 'TypeError' || /network|fetch|timed?\s*out/i.test(String(error.message || ''));
  }

  async function fetchPublicBundleWithEarlyPreloadAndRetry() {
    const baseUrl = global.PortfolioConfig.getApiBaseUrl();
    const targetUrl = `${baseUrl}/api/portfolio`;
    const maxTotalAttempts = 3;
    const retryDelays = [900, 2000];
    let attemptsMade = 0;

    if (global.__portfolioEarlyBundleFetch && global.__portfolioEarlyBundleFetch.mode === 'public') {
      const early = global.__portfolioEarlyBundleFetch;
      global.__portfolioEarlyBundleFetch = null;
      if (early && early.url === targetUrl && early.promise) {
        attemptsMade = 1;
        try {
          const earlyRes = await early.promise;
          if (earlyRes && earlyRes.ok) {
            return earlyRes.json();
          }
          const statusErr = new Error(`Request failed (${earlyRes ? earlyRes.status : 'unknown'}).`);
          statusErr.status = earlyRes ? earlyRes.status : 0;
          if (!isRetryablePublicBundleError(statusErr)) {
            throw statusErr;
          }
        } catch (err) {
          if (!isRetryablePublicBundleError(err)) {
            throw err;
          }
        }
      }
    }

    while (attemptsMade < maxTotalAttempts) {
      if (attemptsMade > 0) {
        const delayMs = retryDelays[attemptsMade - 1] || 2000;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      attemptsMade += 1;
      try {
        return await apiFetch('/api/portfolio', { method: 'GET', cache: 'no-cache' }, { requireAuth: false });
      } catch (err) {
        if (attemptsMade >= maxTotalAttempts || !isRetryablePublicBundleError(err)) {
          throw err;
        }
      }
    }
    throw new Error('Could not load portfolio data.');
  }

  async function fetchRemoteBundle(force = false) {
    const hasToken = Boolean(global.PortfolioAuthSession && global.PortfolioAuthSession.getAccessToken());
    const desiredMode = hasToken ? 'admin' : 'public';
    if (!force && remoteBundleCache && remoteBundleMode === desiredMode) {
      return remoteBundleCache;
    }
    if (remoteBundlePromise && remoteBundleMode === desiredMode) {
      return remoteBundlePromise;
    }
    remoteBundleMode = desiredMode;
    const loader = desiredMode === 'admin'
      ? () => apiFetch('/api/admin/portfolio', { method: 'GET', cache: 'no-cache' }, { requireAuth: true })
      : () => fetchPublicBundleWithEarlyPreloadAndRetry();
    remoteBundlePromise = loader().then((bundle) => {
      remoteBundleCache = bundle;
      if (desiredMode === 'public') writeCachedPublicBundle(bundle);
      return bundle;
    }).finally(() => {
      remoteBundlePromise = null;
    });
    return remoteBundlePromise;
  }

  async function uploadRemoteAsset(asset, activateSetting) {
    if (!asset || !(asset.blob instanceof Blob)) {
      throw new Error('Asset binary data is required for upload.');
    }
    const form = new FormData();
    form.append('file', asset.blob, asset.name || 'asset');
    form.append('role', asset.role || 'project-image');
    if (asset.id) form.append('asset_id', asset.id);
    if (asset.ownerId) form.append('owner_id', asset.ownerId);
    if (activateSetting) form.append('activate_setting', activateSetting);

    const uploaded = await apiFetch('/api/admin/assets', { method: 'POST', body: form }, { requireAuth: true });
    if (remoteBundleCache) {
      remoteBundleCache.assets = remoteBundleCache.assets || {};
      remoteBundleCache.assets[uploaded.id] = uploaded;
    }
    return uploaded;
  }

  async function deleteRemoteAsset(assetId) {
    if (!assetId) return;
    await apiFetch(`/api/admin/assets/${encodeURIComponent(assetId)}`, { method: 'DELETE' }, { requireAuth: true });
    if (remoteBundleCache && remoteBundleCache.assets) {
      delete remoteBundleCache.assets[assetId];
    }
  }

  function upsertCacheList(list, item) {
    const arr = Array.isArray(list) ? [...list] : [];
    const index = arr.findIndex((existing) => existing.id === item.id);
    if (index >= 0) arr[index] = item;
    else arr.push(item);
    return arr;
  }

  async function exportLocalIndexedDbSnapshot() {
    if (global.indexedDB && typeof global.indexedDB.databases === 'function') {
      try {
        const dbs = await global.indexedDB.databases();
        if (!dbs.some((entry) => entry && entry.name === DATABASE_NAME)) {
          return null;
        }
      } catch {
        // Fall through to read
      }
    }
    const [projects, learningEntries, assets, settings, sections, sectionEntries, profilePhoto, contactPhoto, resume] =
      await Promise.all([
        readAll(PROJECTS_STORE),
        readAll(LEARNING_STORE),
        readAll(ASSETS_STORE),
        readOne(SETTINGS_STORE, 'portfolio'),
        readAll(SECTIONS_STORE),
        readAll(SECTION_ENTRIES_STORE),
        getProfilePhoto(),
        getContactPhoto(),
        getResumeMetadata()
      ]);
    return {
      projects,
      learningEntries,
      assets,
      settings,
      sections,
      sectionEntries,
      profilePhotoId: profilePhoto ? profilePhoto.id : null,
      contactPhotoId: contactPhoto ? contactPhoto.id : null,
      resume
    };
  }

  const localStore = {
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
    saveSectionOrder,
    getAdminCredential,
    saveAdminCredential,
    mergeData,
    replaceAllData
  };

  const remoteStore = {
    async initialize() {
      await fetchRemoteBundle(true);
    },
    async listProjects() {
      const bundle = await fetchRemoteBundle();
      return bundle.projects || [];
    },
    async getProject(id) {
      const projects = await remoteStore.listProjects();
      return projects.find((item) => item.id === id) || null;
    },
    async saveProject(project, assetsToPut, assetIdsToDelete) {
      await Promise.all((assetsToPut || []).map((asset) => uploadRemoteAsset(asset)));
      const saved = await apiFetch(`/api/admin/projects/${encodeURIComponent(project.id)}`, {
        method: 'PUT',
        body: JSON.stringify(project)
      }, { requireAuth: true });
      await Promise.all((assetIdsToDelete || []).map((id) => deleteRemoteAsset(id).catch(() => null)));
      if (remoteBundleCache) {
        remoteBundleCache.projects = upsertCacheList(remoteBundleCache.projects, saved);
      }
      return saved;
    },
    async deleteProject(projectId) {
      await apiFetch(`/api/admin/projects/${encodeURIComponent(projectId)}`, {
        method: 'DELETE'
      }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.projects = (remoteBundleCache.projects || []).filter((p) => p.id !== projectId);
        if (remoteBundleCache.assets) {
          Object.keys(remoteBundleCache.assets).forEach((aid) => {
            if (remoteBundleCache.assets[aid] && remoteBundleCache.assets[aid].ownerId === projectId) {
              delete remoteBundleCache.assets[aid];
            }
          });
        }
      }
    },
    async listLearning() {
      const bundle = await fetchRemoteBundle();
      return bundle.learningEntries || [];
    },
    async saveLearning(entry) {
      const saved = await apiFetch(`/api/admin/learning/${encodeURIComponent(entry.id)}`, {
        method: 'PUT',
        body: JSON.stringify(entry)
      }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.learningEntries = upsertCacheList(remoteBundleCache.learningEntries, saved);
      }
      return saved;
    },
    async deleteLearning(entryId) {
      await apiFetch(`/api/admin/learning/${encodeURIComponent(entryId)}`, {
        method: 'DELETE'
      }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.learningEntries = (remoteBundleCache.learningEntries || []).filter((e) => e.id !== entryId);
      }
    },
    async getAsset(id) {
      if (!id) return null;
      const bundle = await fetchRemoteBundle();
      if (bundle.assets && bundle.assets[id]) return bundle.assets[id];
      try {
        return await apiFetch(`/api/assets/${encodeURIComponent(id)}`, { method: 'GET' });
      } catch {
        return null;
      }
    },
    async saveProjectAsset(asset) {
      return uploadRemoteAsset(asset);
    },
    async listSections() {
      const bundle = await fetchRemoteBundle();
      return bundle.sections || [];
    },
    async saveSection(section, assetsToPut, assetIdsToDelete) {
      await Promise.all((assetsToPut || []).map((asset) => uploadRemoteAsset(asset)));
      const saved = await apiFetch(`/api/admin/sections/${encodeURIComponent(section.id)}`, {
        method: 'PUT',
        body: JSON.stringify(section)
      }, { requireAuth: true });
      await Promise.all((assetIdsToDelete || []).map((id) => deleteRemoteAsset(id).catch(() => null)));
      if (remoteBundleCache) {
        remoteBundleCache.sections = upsertCacheList(remoteBundleCache.sections, saved);
      }
      return saved;
    },
    async deleteSection(sectionId) {
      await apiFetch(`/api/admin/sections/${encodeURIComponent(sectionId)}`, {
        method: 'DELETE'
      }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.sections = (remoteBundleCache.sections || []).filter((s) => s.id !== sectionId);
        remoteBundleCache.sectionEntries = (remoteBundleCache.sectionEntries || []).filter((e) => e.sectionId !== sectionId);
      }
    },
    async listSectionEntries() {
      const bundle = await fetchRemoteBundle();
      return bundle.sectionEntries || [];
    },
    async saveSectionEntry(entry, assetsToPut, assetIdsToDelete) {
      await Promise.all((assetsToPut || []).map((asset) => uploadRemoteAsset(asset)));
      const saved = await apiFetch(`/api/admin/section-entries/${encodeURIComponent(entry.id)}`, {
        method: 'PUT',
        body: JSON.stringify(entry)
      }, { requireAuth: true });
      await Promise.all((assetIdsToDelete || []).map((id) => deleteRemoteAsset(id).catch(() => null)));
      if (remoteBundleCache) {
        remoteBundleCache.sectionEntries = upsertCacheList(remoteBundleCache.sectionEntries, saved);
      }
      return saved;
    },
    async deleteSectionEntry(entryId) {
      await apiFetch(`/api/admin/section-entries/${encodeURIComponent(entryId)}`, {
        method: 'DELETE'
      }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.sectionEntries = (remoteBundleCache.sectionEntries || []).filter((e) => e.id !== entryId);
      }
    },
    async listAssets() {
      const bundle = await fetchRemoteBundle();
      return Object.values(bundle.assets || {});
    },
    async countAssets() {
      const bundle = await fetchRemoteBundle();
      return Object.keys(bundle.assets || {}).length;
    },
    async getResumeMetadata() {
      const bundle = await fetchRemoteBundle();
      return bundle.resume || null;
    },
    async getResume() {
      const bundle = await fetchRemoteBundle();
      const metadata = bundle.resume || null;
      const asset = metadata && metadata.assetId && bundle.assets ? bundle.assets[metadata.assetId] || null : null;
      return { metadata, asset };
    },
    async saveResumeAsset(asset) {
      if (!asset || asset.ownerId !== 'resume' || asset.role !== 'resume' ||
          asset.type !== 'application/pdf' || !(asset.blob instanceof Blob)) {
        throw new Error('The Resume asset is invalid.');
      }
      return uploadRemoteAsset(asset);
    },
    async activateResume(metadata) {
      const previous = await remoteStore.getResumeMetadata();
      const saved = await apiFetch('/api/admin/resume', {
        method: 'PUT',
        body: JSON.stringify(metadata)
      }, { requireAuth: true });
      if (previous && previous.assetId && previous.assetId !== metadata.assetId) {
        await deleteRemoteAsset(previous.assetId).catch(() => null);
      }
      if (remoteBundleCache) {
        remoteBundleCache.resume = saved;
      }
      return previous;
    },
    async deleteResumeAsset(assetId) {
      await deleteRemoteAsset(assetId);
    },
    async deleteResume() {
      const previous = await remoteStore.getResumeMetadata();
      await apiFetch('/api/admin/resume', { method: 'DELETE' }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.resume = null;
        if (previous && previous.assetId && remoteBundleCache.assets) {
          delete remoteBundleCache.assets[previous.assetId];
        }
      }
    },
    async getProfilePhoto() {
      const bundle = await fetchRemoteBundle();
      const id = bundle.profilePhotoId || (bundle.settings && bundle.settings.profilePhotoAssetId);
      return id && bundle.assets ? bundle.assets[id] || null : null;
    },
    async saveProfilePhoto(asset) {
      const previous = await remoteStore.getProfilePhoto();
      const uploaded = await uploadRemoteAsset(asset, 'profilePhotoAssetId');
      if (remoteBundleCache) {
        remoteBundleCache.profilePhotoId = uploaded.id;
        remoteBundleCache.settings = {
          ...(remoteBundleCache.settings || { id: 'portfolio', ...(global.PortfolioDefaultSettings || {}) }),
          profilePhotoAssetId: uploaded.id,
          ...(uploaded.optimizedUrl
            ? { profilePhotoOptimizedUrl: uploaded.optimizedUrl, profilePhotoOptimizedAssetId: uploaded.id }
            : {})
        };
        if (previous && previous.id && previous.id !== uploaded.id && remoteBundleCache.assets) {
          delete remoteBundleCache.assets[previous.id];
        }
      }
      announceProfilePhotoUpdated();
      announceSettingsUpdated();
      return uploaded;
    },
    async deleteProfilePhoto() {
      const previous = await remoteStore.getProfilePhoto();
      if (previous && previous.id) {
        await deleteRemoteAsset(previous.id);
      }
      if (remoteBundleCache) {
        remoteBundleCache.profilePhotoId = null;
        if (remoteBundleCache.settings) {
          delete remoteBundleCache.settings.profilePhotoAssetId;
          delete remoteBundleCache.settings.profilePhotoOptimizedUrl;
          delete remoteBundleCache.settings.profilePhotoOptimizedAssetId;
          delete remoteBundleCache.settings.profilePhotoOptimizedKey;
        }
      }
      announceProfilePhotoUpdated();
      announceSettingsUpdated();
    },
    async getContactPhoto() {
      const bundle = await fetchRemoteBundle();
      const id = bundle.contactPhotoId || (bundle.settings && bundle.settings.contactPhotoAssetId);
      return id && bundle.assets ? bundle.assets[id] || null : null;
    },
    async saveContactPhoto(asset) {
      const previous = await remoteStore.getContactPhoto();
      const uploaded = await uploadRemoteAsset(asset, 'contactPhotoAssetId');
      if (remoteBundleCache) {
        remoteBundleCache.contactPhotoId = uploaded.id;
        remoteBundleCache.settings = {
          ...(remoteBundleCache.settings || { id: 'portfolio', ...(global.PortfolioDefaultSettings || {}) }),
          contactPhotoAssetId: uploaded.id
        };
        if (previous && previous.id && previous.id !== uploaded.id && remoteBundleCache.assets) {
          delete remoteBundleCache.assets[previous.id];
        }
      }
      announceContactPhotoUpdated();
      announceSettingsUpdated();
      return uploaded;
    },
    async deleteContactPhoto() {
      const previous = await remoteStore.getContactPhoto();
      if (previous && previous.id) {
        await deleteRemoteAsset(previous.id);
      }
      if (remoteBundleCache) {
        remoteBundleCache.contactPhotoId = null;
        if (remoteBundleCache.settings) {
          delete remoteBundleCache.settings.contactPhotoAssetId;
        }
      }
      announceContactPhotoUpdated();
      announceSettingsUpdated();
    },
    async getStoredPortfolioSettings() {
      const bundle = await fetchRemoteBundle();
      return bundle.settings || null;
    },
    async getPortfolioSettings() {
      const bundle = await fetchRemoteBundle();
      return bundle.settings || {
        id: 'portfolio',
        ...(global.PortfolioDefaultSettings || {})
      };
    },
    async saveSectionOrder(orderPayload) {
      const result = await apiFetch('/api/admin/sections/order', {
        method: 'PUT',
        body: JSON.stringify(orderPayload || {})
      }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.settings = {
          ...(remoteBundleCache.settings || { id: 'portfolio', ...(global.PortfolioDefaultSettings || {}) }),
          sectionOrder: result.sectionOrder || (orderPayload && orderPayload.sectionOrder) || [],
          builtInSectionOrder: result.builtInSectionOrder || []
        };
        const rankMap = new Map((result.customSectionOrder || []).map((id, idx) => [id, idx]));
        remoteBundleCache.sections = (remoteBundleCache.sections || []).map((sec) => (
          rankMap.has(sec.id) ? { ...sec, displayOrder: rankMap.get(sec.id) } : sec
        )).sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
      }
      announceSettingsUpdated();
      return result;
    },
    async savePortfolioSettings(settings) {
      const saved = await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings)
      }, { requireAuth: true });
      if (remoteBundleCache) {
        remoteBundleCache.settings = saved;
        if (saved.profilePhotoAssetId) remoteBundleCache.profilePhotoId = saved.profilePhotoAssetId;
        if (saved.contactPhotoAssetId) remoteBundleCache.contactPhotoId = saved.contactPhotoAssetId;
      }
      announceSettingsUpdated();
      return saved;
    },
    async getAdminCredential() {
      return null;
    },
    async saveAdminCredential() {
      throw new Error('Local passphrases are disabled in centralized backend mode.');
    },
    async mergeData(projects, learningEntries) {
      let addedProjects = 0;
      let addedLearning = 0;
      const existingProjects = new Set((await remoteStore.listProjects()).map((p) => p.id));
      const existingLearning = new Set((await remoteStore.listLearning()).map((l) => l.id));
      for (const proj of projects || []) {
        if (existingProjects.has(proj.id)) continue;
        await apiFetch(`/api/admin/projects/${encodeURIComponent(proj.id)}`, {
          method: 'PUT',
          body: JSON.stringify(proj)
        }, { requireAuth: true });
        addedProjects += 1;
      }
      for (const entry of learningEntries || []) {
        if (existingLearning.has(entry.id)) continue;
        await apiFetch(`/api/admin/learning/${encodeURIComponent(entry.id)}`, {
          method: 'PUT',
          body: JSON.stringify(entry)
        }, { requireAuth: true });
        addedLearning += 1;
      }
      invalidateRemoteCache();
      return { addedProjects, addedLearning };
    },
    async replaceAllData(projects, learningEntries, assets, profilePhotoId, settings, sections, sectionEntries, resume) {
      // Uses safe centralized migration endpoint with overwrite when restoring a complete backup.
      const backupPayload = {
        format: 'koppala-portfolio',
        version: 5,
        exportedAt: new Date().toISOString(),
        profilePhotoId: profilePhotoId || null,
        projects: projects || [],
        learningEntries: learningEntries || [],
        sections: sections || [],
        sectionEntries: sectionEntries || [],
        resume: resume || null,
        research: global.PortfolioResearch ? global.PortfolioResearch.createManifest(sections || [], sectionEntries || []) : { sectionIds: [], entryIds: [] },
        settings: settings || {},
        assets: await Promise.all((assets || []).map(async (asset) => {
          const { bytes, type } = await readAssetBinary(asset);
          let binary = '';
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
          }
          return {
            id: asset.id,
            ownerId: asset.ownerId || null,
            name: asset.name || 'asset',
            type,
            role: asset.role || 'project-image',
            data: btoa(binary)
          };
        }))
      };
      const report = await apiFetch('/api/admin/migrate', {
        method: 'POST',
        body: JSON.stringify({ backup: backupPayload, dryRun: false, conflictStrategy: 'overwrite' })
      }, { requireAuth: true });
      invalidateRemoteCache();
      return report;
    }
  };

  function delegate(methodName) {
    return (...args) => {
      const target = isCentralizedMode() ? remoteStore : localStore;
      return target[methodName](...args);
    };
  }

  async function migrateBackupToBackend(backup, { dryRun = true, conflictStrategy = 'skip' } = {}) {
    return apiFetch('/api/admin/migrate', {
      method: 'POST',
      body: JSON.stringify({ backup, dryRun, conflictStrategy })
    }, { requireAuth: true });
  }

  function buildAnalyticsQuery(params = {}) {
    const query = new URLSearchParams();
    if (params.days !== undefined && params.days !== null) {
      query.set('days', String(params.days));
    }
    if (params.startDate) query.set('start_date', String(params.startDate));
    if (params.endDate) query.set('end_date', String(params.endDate));
    const qs = query.toString();
    return qs ? `?${qs}` : '';
  }

  async function getAnalyticsOverview(params = {}) {
    return apiFetch(`/api/admin/analytics/overview${buildAnalyticsQuery(params)}`, {
      method: 'GET',
      cache: 'no-store'
    }, { requireAuth: true });
  }

  async function getDailyAnalytics(params = {}) {
    return apiFetch(`/api/admin/analytics/daily${buildAnalyticsQuery(params)}`, {
      method: 'GET',
      cache: 'no-store'
    }, { requireAuth: true });
  }

  global.PortfolioStore = Object.freeze({
    initialize: delegate('initialize'),
    listProjects: delegate('listProjects'),
    getProject: delegate('getProject'),
    saveProject: delegate('saveProject'),
    deleteProject: delegate('deleteProject'),
    listLearning: delegate('listLearning'),
    saveLearning: delegate('saveLearning'),
    deleteLearning: delegate('deleteLearning'),
    getAsset: delegate('getAsset'),
    saveProjectAsset: delegate('saveProjectAsset'),
    listSections: delegate('listSections'),
    saveSection: delegate('saveSection'),
    deleteSection: delegate('deleteSection'),
    listSectionEntries: delegate('listSectionEntries'),
    saveSectionEntry: delegate('saveSectionEntry'),
    deleteSectionEntry: delegate('deleteSectionEntry'),
    listAssets: delegate('listAssets'),
    countAssets: delegate('countAssets'),
    getResumeMetadata: delegate('getResumeMetadata'),
    getResume: delegate('getResume'),
    saveResumeAsset: delegate('saveResumeAsset'),
    activateResume: delegate('activateResume'),
    deleteResumeAsset: delegate('deleteResumeAsset'),
    deleteResume: delegate('deleteResume'),
    getProfilePhoto: delegate('getProfilePhoto'),
    saveProfilePhoto: delegate('saveProfilePhoto'),
    deleteProfilePhoto: delegate('deleteProfilePhoto'),
    getContactPhoto: delegate('getContactPhoto'),
    saveContactPhoto: delegate('saveContactPhoto'),
    deleteContactPhoto: delegate('deleteContactPhoto'),
    getStoredPortfolioSettings: delegate('getStoredPortfolioSettings'),
    getPortfolioSettings: delegate('getPortfolioSettings'),
    savePortfolioSettings: delegate('savePortfolioSettings'),
    saveSectionOrder: delegate('saveSectionOrder'),
    getAdminCredential: delegate('getAdminCredential'),
    saveAdminCredential: delegate('saveAdminCredential'),
    mergeData: delegate('mergeData'),
    replaceAllData: delegate('replaceAllData'),
    resolveAssetUrl,
    resolveAssetVariants,
    revokeAssetUrl,
    downloadAssetFromUrl,
    bindCrossOriginDownload,
    DEFAULT_BUILTIN_SECTION_ORDER,
    formatSectionSerial,
    normalizeBuiltInSectionOrder,
    normalizeGlobalSectionOrder,
    computeMovedGlobalOrder,
    partitionCustomSections,
    computeMovedOrder,
    invalidateRemoteCache,
    readCachedPublicBundle,
    isRetryablePublicBundleError,
    exportLocalIndexedDbSnapshot,
    migrateBackupToBackend,
    getAnalyticsOverview,
    getDailyAnalytics
  });
})(window);
