(function () {
  const sectionTypes = ['Custom', 'Research', 'Publication', 'Certification', 'Achievement', 'Article', 'Experience', 'Other'];
  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const sectionForm = document.getElementById('sectionForm');
  const entryForm = document.getElementById('sectionEntryForm');
  const sectionDialog = document.getElementById('sectionEditorDialog');
  const entryDialog = document.getElementById('sectionEntryEditorDialog');
  const previewDialog = document.getElementById('sectionPreviewDialog');
  const toast = document.getElementById('managementToast');
  const archiveSectionDialog = document.getElementById('archiveSectionDialog');
  const deleteSectionDialog = document.getElementById('deleteSectionDialog');
  const sectionPublicationDialog = document.getElementById('sectionPublicationDialog');
  let sections = [];
  let entries = [];
  let assets = [];
  let settings = {};
  let activeSectionFilter = 'all';
  let activeSectionId = null;
  let editingSectionId = null;
  let editingEntryId = null;
  let selectedSectionCover = null;
  let sectionCoverPreviewUrl = '';
  let selectedEntryFiles = {};
  let toastTimer;
  let previewUrls = [];
  let pendingArchiveAction = null;
  let pendingPublicationAction = null;
  let reorderingCustomSections = false;
  const builtInSections = [
    { id: 'hero', title: 'Hero / Profile' },
    { id: 'about', title: 'About' },
    { id: 'skills', title: 'Toolkit / Skills' },
    { id: 'services', title: 'How I Can Help / Freelancing Services' },
    { id: 'projects', title: 'Selected Work / Projects' },
    { id: 'research', title: 'Research & Publications' },
    { id: 'learning', title: 'Learning Through Practice' },
    { id: 'experience', title: 'Experience' },
    { id: 'education', title: 'Education' },
    { id: 'resume', title: 'Resume' },
    { id: 'contact', title: 'Contact' },
    { id: 'footer', title: 'Footer' }
  ];
  const builtInSectionTitles = new Set([
    'hero / profile', 'about', 'toolkit / skills', 'how i can help / freelancing services',
    'selected work / projects', 'research & publications', 'learning through practice',
    'experience', 'education', 'resume', 'contact', 'footer',
    'hero', 'profile', 'skills', 'toolkit', 'services', 'projects', 'research',
    'publications', 'learning', 'learning through practice'
  ]);
  function isCustomSection(section) {
    if (!section) return false;
    if (window.PortfolioResearch && window.PortfolioResearch.isResearchSection && window.PortfolioResearch.isResearchSection(section)) {
      return false;
    }
    if (section.sectionKind === 'custom') return true;
    if (section.sectionKind) return false;
    return true;
  }

  function isBuiltInSectionHidden(sectionId, source = settings) {
    return Array.isArray(source.hiddenPortfolioSections) &&
      source.hiddenPortfolioSections.includes(sectionId);
  }

  function getArchivedSectionKeys(source = settings) {
    return new Set(Array.isArray(source.archivedPortfolioSections)
      ? source.archivedPortfolioSections.filter((key) => typeof key === 'string')
      : []);
  }

  function sectionArchiveKey(kind, id) {
    return `${kind}:${id}`;
  }

  function isSectionArchived(kind, id, source = settings) {
    return getArchivedSectionKeys(source).has(sectionArchiveKey(kind, id));
  }

  function makeId(prefix) {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return `${prefix}-${globalThis.crypto.randomUUID()}`;
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function notify(message, error) {
    toast.textContent = message;
    toast.classList.toggle('is-error', Boolean(error));
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 6000);
  }

  async function safely(operation, fallback) {
    try {
      await operation();
    } catch (error) {
      console.error(fallback, error);
      const activeError = entryDialog.open
        ? document.getElementById('sectionEntryFormError')
        : sectionDialog.open
          ? document.getElementById('sectionFormError')
          : null;
      if (activeError) activeError.textContent = error.message || fallback;
      else notify(error.message || fallback, true);
    }
  }

  function parseList(value) {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }

  function parsePairs(value, label) {
    return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const divider = line.indexOf('|');
      if (divider < 1 || divider === line.length - 1) {
        throw new Error(`${label} must use one "Label | value" entry per line.`);
      }
      return [line.slice(0, divider).trim(), line.slice(divider + 1).trim()];
    });
  }

  function safeWebUrl(value, label) {
    if (!value) return '';
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`${label} must be a valid http or https URL.`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
      throw new Error(`${label} must use http or https.`);
    }
    return parsed.href;
  }

  function makeAsset(file, ownerId, role) {
    if (!file) return null;
    const isImage = imageTypes.has(file.type);
    const isPdf = file.type === 'application/pdf' && /\.pdf$/i.test(file.name);
    if (role === 'section-entry-pdf' ? !isPdf : !isImage) {
      throw new Error(role === 'section-entry-pdf'
        ? 'Unsupported PDF file. Choose a valid PDF document.'
        : 'Unsupported image type. Choose a JPG, PNG, or WebP image.');
    }
    if (isImage && file.size > 12 * 1024 * 1024) throw new Error('Images must be 12 MB or smaller.');
    if (isPdf && file.size > 25 * 1024 * 1024) throw new Error('PDF files must be 25 MB or smaller.');
    return {
      id: makeId('asset'),
      ownerId,
      name: file.name,
      type: file.type,
      role,
      blob: file
    };
  }

  function clearPreviewUrls() {
    previewUrls.forEach((url) => URL.revokeObjectURL(url));
    previewUrls = [];
  }

  async function refreshData() {
    [sections, entries, settings] = await Promise.all([
      PortfolioStore.listSections(),
      PortfolioStore.listSectionEntries(),
      PortfolioStore.getPortfolioSettings()
    ]);
    const sectionIds = new Set(sections.map((section) => section.id));
    const referencedAssetIds = new Set();
    sections.forEach((section) => {
      if (section.coverAssetId) referencedAssetIds.add(section.coverAssetId);
    });
    entries.filter((entry) => sectionIds.has(entry.sectionId)).forEach((entry) => {
      [
        entry.coverAssetId,
        entry.imageAssetId,
        entry.thumbnailAssetId,
        entry.pdfAssetId,
        ...(Array.isArray(entry.supplementaryAssetIds) ? entry.supplementaryAssetIds : [])
      ].forEach((assetId) => {
        if (assetId) referencedAssetIds.add(assetId);
      });
    });
    assets = (await Promise.all([...referencedAssetIds].map((assetId) => PortfolioStore.getAsset(assetId))))
      .filter(Boolean);
    sections.sort((left, right) => left.displayOrder - right.displayOrder || left.title.localeCompare(right.title));
    renderSections();
    renderEntries();
    renderDeleteSectionOptions();
    updateSectionFilterCounts();
    applySectionFilter();
  }

  function getSectionState(kind, id, section) {
    const archived = isSectionArchived(kind, id);
    const published = kind === 'builtin'
      ? !isBuiltInSectionHidden(id)
      : section.published === true;
    return {
      archived,
      published,
      visible: !archived && published,
      invisible: !archived && !published,
      status: archived
        ? 'Archived'
        : published ? 'Published / Visible' : 'Unpublished / Invisible'
    };
  }

  function updateSectionFilterCounts() {
    const customSections = sections.filter(isCustomSection);
    const catalog = [
      ...builtInSections.map((section) => ({ kind: 'builtin', id: section.id })),
      ...customSections.map((section) => ({ kind: 'custom', id: section.id, section }))
    ];
    const states = catalog.map((item) => getSectionState(item.kind, item.id, item.section));
    document.getElementById('allSectionsCount').textContent = String(catalog.length);
    document.getElementById('visibleSectionsCount').textContent =
      String(states.filter((state) => state.visible).length);
    document.getElementById('invisibleSectionsCount').textContent =
      String(states.filter((state) => state.invisible).length);
    document.getElementById('archivedSectionsCount').textContent =
      String(states.filter((state) => state.archived).length);
  }

  function getSectionCatalog() {
    return [
      ...builtInSections.map((section) => ({ ...section, kind: 'builtin' })),
      ...sections.filter(isCustomSection).map((section) => ({
        ...section,
        kind: 'custom'
      }))
    ];
  }

  function renderDeleteSectionOptions() {
    const select = document.getElementById('deleteSectionSelect');
    const selectedValue = select.value;
    select.replaceChildren(new Option('Select a section', ''));
    getSectionCatalog().forEach((section) => {
      const state = getSectionState(section.kind, section.id, section);
      const option = new Option(
        `${section.title} (${section.kind === 'builtin' ? 'Built-in' : 'Custom'} · ${state.status})`,
        sectionArchiveKey(section.kind, section.id)
      );
      select.append(option);
    });
    select.value = [...select.options].some((option) => option.value === selectedValue)
      ? selectedValue
      : '';
    updateDeleteSectionSelection();
  }

  function updateDeleteSectionSelection() {
    const selectedKey = document.getElementById('deleteSectionSelect').value;
    const selectedSection = getSectionCatalog().find((section) =>
      sectionArchiveKey(section.kind, section.id) === selectedKey);
    const status = document.getElementById('deleteSectionStatus');
    const action = document.getElementById('deleteSectionAction');
    const button = document.getElementById('reviewDeleteSectionButton');
    if (!selectedSection) {
      status.textContent = 'No section selected.';
      action.textContent = 'The selected section will be archived, not permanently erased.';
      button.disabled = true;
      return;
    }
    const state = getSectionState(selectedSection.kind, selectedSection.id, selectedSection);
    status.textContent =
      `${selectedSection.title} · ${selectedSection.kind === 'builtin' ? 'Built-in' : 'Custom'} · ${state.status}`;
    action.textContent = state.archived
      ? 'This section is already archived. Use Restore Section from its card or editor.'
      : `Action: Archive “${selectedSection.title}”. Its publication state, content, entries, and assets will be preserved.`;
    button.disabled = state.archived;
  }

  function applySectionFilter() {
    const filter = activeSectionFilter;
    document.querySelectorAll('#portfolioSectionCards .portfolio-section-card, #managedSections [data-section-id]')
      .forEach((section) => {
        const matches = filter === 'all' ||
          (filter === 'visible' && section.dataset.sectionVisible === 'true') ||
          (filter === 'invisible' && section.dataset.sectionInvisible === 'true') ||
          (filter === 'archived' && section.dataset.sectionArchived === 'true');
        section.hidden = !matches;
      });
    document.querySelectorAll('[data-section-filter]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.sectionFilter === filter));
    });
    const customPanel = document.querySelector('.portfolio-custom-sections');
    if (customPanel && filter !== 'all') {
      customPanel.hidden = ![...document.querySelectorAll('#managedSections [data-section-id]')]
        .some((section) => !section.hidden);
    } else if (customPanel) {
      customPanel.hidden = false;
    }
  }

  function updateArchiveEditorControls(sectionId, title, requestedKind) {
    const builtin = requestedKind === 'custom' ? null : builtInSections.find((section) => section.id === sectionId);
    const custom = requestedKind === 'builtin' ? null : sections.find((section) => section.id === sectionId && isCustomSection(section));
    const kind = builtin ? 'builtin' : custom ? 'custom' : null;
    const sectionTitle = title || builtin && builtin.title || custom && custom.title;
    const button = document.getElementById('archivePortfolioSectionButton');
    const status = document.getElementById('portfolioSectionArchiveStatus');
    if (!kind || !sectionTitle) {
      button.hidden = true;
      status.textContent = '';
      return;
    }
    const state = getSectionState(kind, sectionId, custom);
    button.hidden = false;
    button.textContent = state.archived ? 'Restore Section' : 'Archive Section';
    button.dataset.sectionId = sectionId;
    button.dataset.sectionKind = kind;
    status.textContent = state.status;
  }

  function requestSectionArchive(sectionId, requestedKind) {
    const builtin = requestedKind === 'custom' ? null : builtInSections.find((section) => section.id === sectionId);
    const custom = requestedKind === 'builtin' ? null : sections.find((section) => section.id === sectionId && isCustomSection(section));
    const kind = builtin ? 'builtin' : custom ? 'custom' : null;
    const sectionTitle = builtin && builtin.title || custom && custom.title;
    if (!kind || !sectionTitle) throw new Error('The selected portfolio section is unavailable.');
    const state = getSectionState(kind, sectionId, custom);
    pendingArchiveAction = {
      key: sectionArchiveKey(kind, sectionId),
      id: sectionId,
      kind,
      title: sectionTitle,
      archived: state.archived
    };
    const restoring = state.archived;
    document.getElementById('archiveSectionDialogTitle').textContent =
      `${restoring ? 'Restore' : 'Archive'} “${sectionTitle}”?`;
    document.getElementById('archiveSectionDialogDescription').textContent = restoring
      ? 'This removes the section from the archive and restores it according to its saved publication and visibility state. Its content, records, IDs, display order, and assets remain unchanged.'
      : 'This removes the section from the public portfolio but preserves its content, records, IDs, display order, images, PDFs, assets, and publication settings. You can restore it later.';
    const confirmButton = document.getElementById('confirmArchiveSectionButton');
    confirmButton.textContent = restoring ? 'Restore Section' : 'Archive Section';
    archiveSectionDialog.showModal();
  }

  function requestSectionPublication(kind, sectionId, published) {
    const builtin = kind === 'builtin'
      ? builtInSections.find((section) => section.id === sectionId)
      : null;
    const custom = kind === 'custom'
      ? sections.find((section) => section.id === sectionId && isCustomSection(section))
      : null;
    const section = builtin || custom;
    if (!section) throw new Error('The selected portfolio section is unavailable.');
    const previousPublished = kind === 'builtin'
      ? !isBuiltInSectionHidden(sectionId)
      : custom.published === true;
    if (isSectionArchived(kind, sectionId)) {
      throw new Error('Restore the archived section before changing its publication state.');
    }
    if (previousPublished === published) return;

    pendingPublicationAction = {
      kind,
      id: sectionId,
      title: section.title,
      previousPublished,
      published
    };
    document.getElementById('sectionPublicationDialogTitle').textContent =
      published ? `Publish “${section.title}”?` : `Make “${section.title}” invisible?`;
    document.getElementById('sectionPublicationDialogDescription').textContent = published
      ? 'This will make the selected section visible on the public portfolio. Its content, entries, assets, and ordering will remain unchanged.'
      : 'This will hide the selected section from the public portfolio without archiving it. Its content, entries, assets, and ordering will remain unchanged.';
    document.getElementById('confirmSectionPublicationButton').textContent =
      published ? 'Publish / Make Visible' : 'Make Invisible';
    sectionPublicationDialog.showModal();
  }

  function makeRecord(container, title, summary, actions, details, { serialLabel = '', isArchived = false } = {}) {
    const row = element('article', 'management-record');
    const copy = element('div', 'management-record-copy');
    const heading = element('h4', 'section-record-heading');
    if (serialLabel) {
      const serialBadge = element('span', 'section-serial-badge', serialLabel);
      serialBadge.setAttribute('aria-label', `Display order ${serialLabel}`);
      heading.append(serialBadge);
    } else if (isArchived) {
      const archivedSerial = element('span', 'section-serial-badge is-archived', '—');
      archivedSerial.setAttribute('aria-hidden', 'true');
      heading.append(archivedSerial);
    }
    heading.append(element('span', '', title));
    copy.append(heading);
    if (summary) copy.append(element('p', '', summary));
    (details || []).forEach((detail) => {
      if (detail) copy.append(element('p', 'section-record-description', detail));
    });
    row.append(copy);
    const buttons = element('div', 'management-record-actions');
    actions.forEach(({ label, action, danger, disabled, className, ariaLabel }) => {
      const button = element('button', `button ${danger ? 'button-danger' : 'button-secondary'}${className ? ` ${className}` : ''}`, label);
      button.type = 'button';
      if (disabled) button.disabled = true;
      if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
      button.addEventListener('click', () => safely(action, `Could not ${label.toLowerCase()} section content.`));
      buttons.append(button);
    });
    row.append(buttons);
    container.append(row);
    return row;
  }

  async function reorderCustomSection(sectionId, sectionTitle, direction) {
    if (reorderingCustomSections || window.__portfolioSectionReorderInFlight) return;
    reorderingCustomSections = true;
    window.__portfolioSectionReorderInFlight = true;
    document.querySelectorAll('#sectionsPanel .section-move-btn').forEach((btn) => {
      btn.disabled = true;
    });
    try {
      const latestSettings = (await PortfolioStore.getPortfolioSettings()) || settings;
      const latestSections = await PortfolioStore.listSections();
      const archivedKeys = latestSettings.archivedPortfolioSections || [];
      const moved = PortfolioStore.computeMovedGlobalOrder(
        latestSettings.sectionOrder,
        latestSettings.builtInSectionOrder,
        latestSections,
        archivedKeys,
        `custom:${sectionId}`,
        direction
      );
      if (!moved) return;

      await PortfolioStore.saveSectionOrder({
        sectionOrder: moved.sectionOrder,
        builtInSectionOrder: moved.builtInSectionOrder,
        customSectionOrder: moved.customSectionOrder
      });
      await refreshData();
      if (window.PortfolioContentAdmin) await window.PortfolioContentAdmin.refreshSections();
      const serialText = PortfolioStore.formatSectionSerial(moved.nextIndex);
      notify(`“${sectionTitle}” moved to global position ${serialText}.`, false);
    } finally {
      reorderingCustomSections = false;
      window.__portfolioSectionReorderInFlight = false;
      document.querySelectorAll('#sectionsPanel .section-move-btn').forEach((btn) => {
        btn.disabled = false;
      });
    }
  }

  function renderSections() {
    const container = document.getElementById('managedSections');
    container.replaceChildren();
    const customSections = sections.filter(isCustomSection);
    const summary = document.getElementById('customSectionsSummary');
    if (summary) {
      summary.textContent = `${customSections.length} custom section${customSections.length === 1 ? '' : 's'} · Numbered by global live portfolio position.`;
    }
    if (!customSections.length) {
      container.append(element('p', 'management-empty', 'No custom sections have been created yet. Use “+ Add New Section” to create one.'));
      return;
    }
    const globalOrder = PortfolioStore.normalizeGlobalSectionOrder(
      settings.sectionOrder,
      settings.builtInSectionOrder,
      sections,
      settings.archivedPortfolioSections || []
    );
    const byId = new Map(customSections.map((sec) => [sec.id, sec]));
    const orderedCustom = globalOrder.all
      .filter((key) => key.startsWith('custom:'))
      .map((key) => byId.get(key.slice('custom:'.length)))
      .filter(Boolean);
    const totalGlobalActive = globalOrder.active.length;

    orderedCustom.forEach((section) => {
      const sectionEntries = entries.filter((entry) => entry.sectionId === section.id);
      const referencedAssetIds = new Set();
      if (section.coverAssetId) referencedAssetIds.add(section.coverAssetId);
      sectionEntries.forEach((entry) => {
        [
          entry.coverAssetId,
          entry.imageAssetId,
          entry.thumbnailAssetId,
          entry.pdfAssetId,
          ...(Array.isArray(entry.supplementaryAssetIds) ? entry.supplementaryAssetIds : [])
        ].forEach((assetId) => {
          if (assetId) referencedAssetIds.add(assetId);
        });
      });
      const availableAssets = assets.filter((asset) => referencedAssetIds.has(asset.id));
      const availableAssetIds = new Set(availableAssets.map((asset) => asset.id));
      const missingAssets = referencedAssetIds.size - availableAssetIds.size;
      const assetNames = availableAssets.map((asset) => asset.name || asset.id);
      const details = [];
      if (section.description) details.push(section.description);
      if (section.introduction) details.push(section.introduction);
      if (section.heading) details.push(`Public heading: ${section.heading}`);
      if (assetNames.length) details.push(`Available assets: ${assetNames.join(', ')}`);
      if (missingAssets) details.push(`${missingAssets} referenced asset${missingAssets === 1 ? '' : 's'} unavailable.`);
      const state = getSectionState('custom', section.id, section);
      const globalActiveIndex = globalOrder.activeIndexMap.get(`custom:${section.id}`);
      const serialLabel = !state.archived && globalActiveIndex !== undefined
        ? PortfolioStore.formatSectionSerial(globalActiveIndex)
        : '';
      const row = makeRecord(container, section.title,
        `${section.type} · ${state.status} · ${sectionEntries.length} entr${sectionEntries.length === 1 ? 'y' : 'ies'} (${sectionEntries.filter((entry) => entry.published === true).length} published) · Global Order ${serialLabel || 'Archived'} · ${availableAssets.length} asset${availableAssets.length === 1 ? '' : 's'} available`,
        [
          ...(!state.archived
            ? [
                {
                  label: '↑ Move Up',
                  className: 'section-move-btn',
                  disabled: reorderingCustomSections || Boolean(window.__portfolioSectionReorderInFlight) || globalActiveIndex === 0,
                  ariaLabel: `Move ${section.title} up`,
                  action: async () => reorderCustomSection(section.id, section.title, -1)
                },
                {
                  label: '↓ Move Down',
                  className: 'section-move-btn',
                  disabled: reorderingCustomSections || Boolean(window.__portfolioSectionReorderInFlight) || globalActiveIndex === totalGlobalActive - 1,
                  ariaLabel: `Move ${section.title} down`,
                  action: async () => reorderCustomSection(section.id, section.title, 1)
                }
              ]
            : []),
          { label: 'Open section', action: async () => openSection(section.id) },
          ...(state.archived
            ? [{
                label: 'Restore Section',
                action: async () => {
                  await refreshData();
                  requestSectionArchive(section.id, 'custom');
                }
              }]
            : []),
          ...(!state.archived && state.invisible
            ? [{
                label: 'Archive Section',
                action: async () => window.PortfolioSectionsAdmin.openArchiveConfirmation(section.id, 'custom')
              }]
            : []),
          { label: 'Preview', action: async () => showPreview(section, sectionEntries) },
          { label: 'Edit', action: async () => openSectionEditor(section) },
          ...(!state.archived
            ? [{
                label: section.published === true ? 'Unpublish' : 'Publish / Make Visible',
                action: async () => requestSectionPublication('custom', section.id, section.published !== true)
              }]
            : [])
        ],
        details,
        { serialLabel, isArchived: state.archived });
      if (serialLabel) row.dataset.sectionSerial = serialLabel;
      row.dataset.sectionId = section.id;
      row.dataset.sectionKind = 'custom';
      row.dataset.sectionArchiveKey = sectionArchiveKey('custom', section.id);
      row.dataset.sectionArchived = String(state.archived);
      row.dataset.sectionVisible = String(state.visible);
      row.dataset.sectionInvisible = String(state.invisible);
    });
  }

  function renderEntries() {
    const container = document.getElementById('managedSectionEntries');
    container.replaceChildren();
    if (!activeSectionId) return;
    const currentEntries = entries.filter((entry) => entry.sectionId === activeSectionId)
      .sort((left, right) => left.displayOrder - right.displayOrder || left.title.localeCompare(right.title));
    if (!currentEntries.length) {
      container.append(element('p', 'management-empty', 'No content entries in this section yet.'));
      return;
    }
    currentEntries.forEach((entry, index) => {
      makeRecord(container, entry.title,
        `${entry.published ? 'Published' : 'Draft'} · Order ${entry.displayOrder}`,
        [
          { label: 'Edit', action: async () => openEntryEditor(entry) },
          { label: 'Preview', action: async () => showPreview(sections.find((section) => section.id === activeSectionId), currentEntries) },
          ...(index ? [{ label: 'Move up', action: async () => moveEntry(index, -1) }] : []),
          ...(index < currentEntries.length - 1 ? [{ label: 'Move down', action: async () => moveEntry(index, 1) }] : []),
          {
            label: entry.published ? 'Unpublish' : 'Publish',
            action: async () => {
              await PortfolioStore.saveSectionEntry({ ...entry, published: !entry.published, updatedAt: new Date().toISOString() });
              await refreshData();
              notify(entry.published ? 'Content entry unpublished.' : 'Content entry published.', false);
            }
          },
          {
            label: 'Delete',
            danger: true,
            action: async () => {
              if (!window.confirm(`Delete "${entry.title}" and its uploaded files?`)) return;
              await PortfolioStore.deleteSectionEntry(entry.id);
              await refreshData();
              notify('Content entry and associated files deleted.', false);
            }
          }
        ]);
    });
  }

  async function persistOrder(records, saveRecord) {
    await Promise.all(records.map((record, displayOrder) => saveRecord({
      ...record,
      displayOrder,
      updatedAt: new Date().toISOString()
    })));
    await refreshData();
  }

  async function moveEntry(index, offset) {
    const ordered = entries.filter((entry) => entry.sectionId === activeSectionId)
      .sort((left, right) => left.displayOrder - right.displayOrder || left.title.localeCompare(right.title));
    const [item] = ordered.splice(index, 1);
    ordered.splice(index + offset, 0, item);
    await persistOrder(ordered, (record) => PortfolioStore.saveSectionEntry(record));
    notify('Content order updated.', false);
  }

  function openSection(id) {
    const section = sections.find((item) => item.id === id);
    if (!section || !isCustomSection(section)) return;
    activeSectionId = id;
    document.getElementById('selectedSectionTitle').textContent = section.title;
    document.getElementById('sectionContentsPanel').hidden = false;
    const detail = document.getElementById('portfolioSectionDetail');
    detail.hidden = false;
    detail.dataset.sectionId = id;
    detail.dataset.sectionKind = 'custom';
    document.getElementById('portfolioSectionsIndex').hidden = true;
    document.getElementById('portfolioSectionDetailTitle').textContent = section.title;
    const state = getSectionState('custom', id, section);
    document.getElementById('portfolioSectionDetailSummary').textContent =
      `${section.type} · ${state.status} · ${entries.filter((entry) => entry.sectionId === id).length} entries`;
    updateArchiveEditorControls(id, section.title, 'custom');
    document.getElementById('portfolioSectionEditorMount').append(document.getElementById('sectionContentsPanel'));
    renderEntries();
    document.getElementById('sectionContentsPanel').scrollIntoView({ block: 'nearest' });
  }

  function openSectionEditor(section) {
    editingSectionId = section ? section.id : null;
    selectedSectionCover = null;
    if (sectionCoverPreviewUrl) URL.revokeObjectURL(sectionCoverPreviewUrl);
    sectionCoverPreviewUrl = '';
    sectionForm.reset();
    document.getElementById('sectionFormError').textContent = '';
    document.getElementById('sectionCoverPreview').replaceChildren();
    document.getElementById('sectionEditorTitle').textContent = section ? 'Edit portfolio section' : 'Add portfolio section';
    if (section) {
      ['title', 'description', 'type', 'icon'].forEach((name) => {
        sectionForm.elements[name].value = section[name] || '';
      });
      sectionForm.elements.heading.value = section.heading || '';
      sectionForm.elements.introduction.value = section.introduction || '';
      sectionForm.elements.displayOrder.value = section.displayOrder;
      sectionForm.elements.published.checked = section.published === true;
    } else {
      sectionForm.elements.type.value = 'Custom';
      sectionForm.elements.displayOrder.value = sections.length
        ? Math.max(...sections.map((item) => Number.isInteger(item.displayOrder) ? item.displayOrder : 0)) + 1
        : 0;
      sectionForm.elements.published.checked = false;
    }
    sectionDialog.showModal();
  }

  document.getElementById('addSectionButton').addEventListener('click', () => openSectionEditor(null));
  document.getElementById('deleteSectionButton').addEventListener('click', () => {
    renderDeleteSectionOptions();
    document.getElementById('deleteSectionSelect').value = '';
    updateDeleteSectionSelection();
    deleteSectionDialog.showModal();
  });
  document.getElementById('deleteSectionSelect').addEventListener('change', updateDeleteSectionSelection);
  document.getElementById('cancelDeleteSectionButton').addEventListener('click', () => {
    deleteSectionDialog.close();
  });
  deleteSectionDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    deleteSectionDialog.close();
  });
  document.getElementById('reviewDeleteSectionButton').addEventListener('click', () => {
    const selectedKey = document.getElementById('deleteSectionSelect').value;
    const selected = getSectionCatalog().find((section) =>
      sectionArchiveKey(section.kind, section.id) === selectedKey);
    if (!selected || isSectionArchived(selected.kind, selected.id)) return;
    deleteSectionDialog.close();
    window.PortfolioSectionsAdmin.openArchiveConfirmation(selected.id, selected.kind, 'archive');
  });
  document.querySelectorAll('[data-section-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      activeSectionFilter = button.dataset.sectionFilter;
      applySectionFilter();
    });
  });
  window.addEventListener('portfolio:section-catalog-rendered', applySectionFilter);
  document.getElementById('archivePortfolioSectionButton').addEventListener('click', () => {
    const detail = document.getElementById('portfolioSectionDetail');
    window.PortfolioSectionsAdmin.openArchiveConfirmation(
      detail.dataset.sectionId,
      detail.dataset.sectionKind
    );
  });
  document.getElementById('cancelArchiveSectionButton').addEventListener('click', () => {
    pendingArchiveAction = null;
    archiveSectionDialog.close();
  });
  archiveSectionDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    pendingArchiveAction = null;
    archiveSectionDialog.close();
  });
  document.getElementById('confirmArchiveSectionButton').addEventListener('click', () => {
    safely(async () => {
      const pending = pendingArchiveAction;
      if (!pending) throw new Error('Select a section before confirming this change.');
      const latestSettings = await PortfolioStore.getPortfolioSettings();
      const archiveKeys = getArchivedSectionKeys(latestSettings);
      if (archiveKeys.has(pending.key) !== pending.archived) {
        await refreshData();
        throw new Error('This section state changed before confirmation. Review the current status and try again.');
      }
      if (pending.archived) archiveKeys.delete(pending.key);
      else archiveKeys.add(pending.key);
      await PortfolioStore.savePortfolioSettings({
        ...latestSettings,
        archivedPortfolioSections: [...archiveKeys]
      });
      pendingArchiveAction = null;
      archiveSectionDialog.close();
      await refreshData();
      if (window.PortfolioContentAdmin) await window.PortfolioContentAdmin.refreshSections();
      updateArchiveEditorControls(pending.id, pending.title, pending.kind);
      notify(pending.archived
        ? `“${pending.title}” was restored with its saved publication state.`
        : `“${pending.title}” was archived. Its content and assets remain saved.`, false);
    }, 'Could not archive or restore the selected section.');
  });
  document.getElementById('cancelSectionPublicationButton').addEventListener('click', () => {
    pendingPublicationAction = null;
    sectionPublicationDialog.close();
  });
  sectionPublicationDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    pendingPublicationAction = null;
    sectionPublicationDialog.close();
  });
  document.getElementById('confirmSectionPublicationButton').addEventListener('click', () => {
    safely(async () => {
      const pending = pendingPublicationAction;
      if (!pending) throw new Error('Select a section before changing its publication state.');
      if (pending.kind === 'builtin') {
        const latestSettings = await PortfolioStore.getPortfolioSettings();
        const hiddenIds = new Set(Array.isArray(latestSettings.hiddenPortfolioSections)
          ? latestSettings.hiddenPortfolioSections
          : []);
        const archiveKeys = getArchivedSectionKeys(latestSettings);
        const currentPublished = !hiddenIds.has(pending.id);
        if (archiveKeys.has(sectionArchiveKey('builtin', pending.id)) ||
            currentPublished !== pending.previousPublished) {
          await refreshData();
          throw new Error('This section state changed before confirmation. Review the current status and try again.');
        }
        if (pending.published) hiddenIds.delete(pending.id);
        else hiddenIds.add(pending.id);
        await PortfolioStore.savePortfolioSettings({
          ...latestSettings,
          hiddenPortfolioSections: [...hiddenIds]
        });
      } else {
        const latestSections = await PortfolioStore.listSections();
        const current = latestSections.find((section) =>
          section.id === pending.id && isCustomSection(section));
        const latestSettings = await PortfolioStore.getPortfolioSettings();
        if (!current || isSectionArchived('custom', pending.id, latestSettings) ||
            (current.published === true) !== pending.previousPublished) {
          await refreshData();
          throw new Error('This section state changed before confirmation. Review the current status and try again.');
        }
        await PortfolioStore.saveSection({
          ...current,
          published: pending.published,
          updatedAt: new Date().toISOString()
        });
      }
      pendingPublicationAction = null;
      sectionPublicationDialog.close();
      await refreshData();
      if (window.PortfolioContentAdmin) await window.PortfolioContentAdmin.refreshSections();
      notify(pending.published
        ? `“${pending.title}” is visible on the public portfolio.`
        : `“${pending.title}” is now invisible on the public portfolio.`, false);
    }, 'Could not change the selected section visibility.');
  });
  document.getElementById('backToSectionsButton').addEventListener('click', () => {
    activeSectionId = null;
    document.getElementById('sectionContentsPanel').hidden = true;
    document.getElementById('dynamicCustomEditor').hidden = true;
    document.getElementById('portfolioSectionEditorMount').replaceChildren();
    document.getElementById('portfolioSectionsIndex').hidden = false;
    document.getElementById('portfolioSectionDetail').hidden = true;
    document.getElementById('portfolioSectionDetail').dataset.sectionId = '';
    document.getElementById('portfolioSectionDetail').dataset.sectionKind = '';
    document.getElementById('portfolioSectionArchiveStatus').textContent = '';
  });
  document.getElementById('backToPortfolioSectionsButton').addEventListener('click', () => {
    if (activeSectionId) document.getElementById('backToSectionsButton').click();
  });
  document.getElementById('sectionCoverInput').addEventListener('change', (event) => {
    safely(async () => {
      const input = event.target;
      const file = input.files && input.files[0];
      if (!file) return;
      document.getElementById('sectionFormError').textContent = '';
      let nextCover = file;
      if (window.PortfolioImageCropper) {
        const cropped = await window.PortfolioImageCropper.openCropper(file, {
          kicker: 'SECTION COVER IMAGE · ORIGINAL DEFAULT',
          title: file.name,
          defaultAspect: 'original'
        });
        if (!cropped) {
          input.value = '';
          return;
        }
        nextCover = cropped.file;
      }
      selectedSectionCover = nextCover;
      const preview = document.getElementById('sectionCoverPreview');
      preview.replaceChildren();
      if (sectionCoverPreviewUrl) URL.revokeObjectURL(sectionCoverPreviewUrl);
      sectionCoverPreviewUrl = '';
      if (selectedSectionCover) {
        const image = element('img', 'section-admin-thumbnail');
        image.alt = 'Selected section cover preview';
        sectionCoverPreviewUrl = URL.createObjectURL(selectedSectionCover);
        image.src = sectionCoverPreviewUrl;
        preview.append(image);
      }
    }, 'Could not process section cover image.');
  });

  sectionForm.addEventListener('submit', (event) => {
    event.preventDefault();
    safely(async () => {
      document.getElementById('sectionFormError').textContent = '';
      if (!sectionForm.reportValidity()) return;
      const values = new FormData(sectionForm);
      const displayOrder = Number(values.get('displayOrder'));
      if (!Number.isInteger(displayOrder) || displayOrder < 0) throw new Error('Display order must be a non-negative whole number.');
      const current = sections.find((section) => section.id === editingSectionId);
      if (editingSectionId && !current) throw new Error('This custom section no longer exists. Reload the section list before editing.');
      const title = String(values.get('title') || '').trim().replace(/\s+/g, ' ');
      if (!title) throw new Error('Section title is required.');
      const normalizedTitle = title.toLocaleLowerCase();
      if (builtInSectionTitles.has(normalizedTitle)) {
        throw new Error('This title is reserved for a built-in portfolio section.');
      }
      const chosenType = sectionTypes.includes(String(values.get('type'))) ? String(values.get('type')) : 'Custom';
      if (!editingSectionId && window.PortfolioResearch &&
          window.PortfolioResearch.isResearchSection({ title, type: chosenType })) {
        throw new Error('Research & Publications is a built-in portfolio section. Manage research papers in Research & Publications.');
      }
      const latestSections = await PortfolioStore.listSections();
      const duplicateTitle = latestSections.find((section) =>
        section.id !== editingSectionId && String(section.title || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase() === normalizedTitle);
      if (duplicateTitle) throw new Error(`A section titled “${duplicateTitle.title}” already exists.`);
      let id = editingSectionId;
      if (!id) {
        do {
          id = makeId('section');
        } while (latestSections.some((section) => section.id === id));
      }
      const cover = makeAsset(selectedSectionCover, id, 'section-cover');
      const now = new Date().toISOString();
      const section = {
        ...(current || {}),
        id,
        sectionKind: 'custom',
        title,
        description: String(values.get('description') || '').trim(),
        heading: String(values.get('heading') || '').trim(),
        introduction: String(values.get('introduction') || '').trim(),
        type: sectionTypes.includes(String(values.get('type'))) ? String(values.get('type')) : 'Custom',
        icon: String(values.get('icon') || '').trim(),
        displayOrder,
        published: sectionForm.elements.published.checked,
        coverAssetId: cover ? cover.id : current && current.coverAssetId || null,
        createdAt: current && current.createdAt || now,
        updatedAt: now
      };
      await PortfolioStore.saveSection(section, cover ? [cover] : [], cover && current && current.coverAssetId ? [current.coverAssetId] : []);
      sectionDialog.close();
      await refreshData();
      if (window.PortfolioContentAdmin) await window.PortfolioContentAdmin.refreshSections();
      notify(current ? 'Section updated.' : 'Section created.', false);
    }, 'Could not save section.');
  });

  function applyTypeFields() {
    const section = sections.find((item) => item.id === activeSectionId);
    const selectedType = section && section.type || 'Custom';
    document.querySelectorAll('#sectionEntryForm [data-entry-types]').forEach((field) => {
      const types = field.dataset.entryTypes.split(',');
      field.hidden = !['Custom', 'Other'].includes(selectedType) && !types.includes(selectedType);
    });
  }

  function openEntryEditor(entry) {
    editingEntryId = entry ? entry.id : null;
    selectedEntryFiles = {};
    entryForm.reset();
    document.getElementById('sectionEntryFormError').textContent = '';
    document.getElementById('sectionEntryAssetsPreview').replaceChildren();
    document.getElementById('sectionEntryEditorTitle').textContent = entry ? 'Edit content entry' : 'Add content entry';
    applyTypeFields();
    if (entry) {
      entryForm.elements.title.value = entry.title || '';
      entryForm.elements.shortDescription.value = entry.shortDescription || '';
      entryForm.elements.fullDescription.value = entry.fullDescription || '';
      entryForm.elements.tags.value = (entry.tags || []).join(', ');
      entryForm.elements.displayOrder.value = entry.displayOrder;
      entryForm.elements.published.checked = entry.published === true;
      const details = entry.details || {};
      ['authors', 'publicationDate', 'publisher', 'doi', 'issuer', 'date', 'credentialUrl', 'articleUrl']
        .forEach((key) => { entryForm.elements[key].value = details[key] || ''; });
      entryForm.elements.externalLinks.value = (entry.externalLinks || [])
        .map((link) => `${link.label} | ${link.url}`).join('\n');
      entryForm.elements.customFields.value = Object.entries(details.customFields || {})
        .map(([key, value]) => `${key} | ${value}`).join('\n');
    } else {
      const count = entries.filter((item) => item.sectionId === activeSectionId).length;
      entryForm.elements.displayOrder.value = count;
      entryForm.elements.published.checked = false;
    }
    entryDialog.showModal();
  }

  document.getElementById('addSectionEntryButton').addEventListener('click', () => {
    if (activeSectionId) openEntryEditor(null);
  });
  function renderSectionEntryImagePreviews() {
    const preview = document.getElementById('sectionEntryAssetsPreview');
    if (!preview) return;
    clearPreviewUrls();
    preview.replaceChildren();
    [
      ['imageAsset', 'Supporting image'],
      ['coverAsset', 'Cover image']
    ].forEach(([key, label]) => {
      const file = selectedEntryFiles[key];
      if (!file) return;
      const item = element('div', 'media-preview-item');
      const img = element('img', '');
      img.alt = `${label}: ${file.name}`;
      const url = URL.createObjectURL(file);
      previewUrls.push(url);
      img.src = url;
      item.append(img);
      preview.append(item);
    });
  }

  entryForm.addEventListener('change', (event) => {
    const inputRoles = {
      sectionEntryImageInput: 'imageAsset',
      sectionEntryCoverInput: 'coverAsset',
      sectionEntryPdfInput: 'pdfAsset'
    };
    const input = event.target;
    const roleKey = inputRoles[input.id];
    if (!roleKey) return;
    if (roleKey === 'pdfAsset') {
      selectedEntryFiles[roleKey] = input.files[0] || null;
      return;
    }
    safely(async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      document.getElementById('sectionEntryFormError').textContent = '';
      let nextImage = file;
      if (window.PortfolioImageCropper) {
        const cropped = await window.PortfolioImageCropper.openCropper(file, {
          kicker: roleKey === 'imageAsset' ? 'SECTION ENTRY IMAGE · ORIGINAL DEFAULT' : 'SECTION ENTRY COVER · ORIGINAL DEFAULT',
          title: file.name,
          defaultAspect: 'original'
        });
        if (!cropped) {
          input.value = '';
          return;
        }
        nextImage = cropped.file;
      }
      selectedEntryFiles[roleKey] = nextImage;
      renderSectionEntryImagePreviews();
    }, 'Could not process selected section entry image.');
  });

  entryForm.addEventListener('submit', (event) => {
    event.preventDefault();
    safely(async () => {
      document.getElementById('sectionEntryFormError').textContent = '';
      if (!entryForm.reportValidity()) return;
      const values = new FormData(entryForm);
      const displayOrder = Number(values.get('displayOrder'));
      if (!Number.isInteger(displayOrder) || displayOrder < 0) throw new Error('Display order must be a non-negative whole number.');
      const current = entries.find((item) => item.id === editingEntryId);
      const id = editingEntryId || makeId('section-entry');
      const previousDetails = current && current.details || {};
      const details = {
        authors: String(values.get('authors') || '').trim(),
        publicationDate: String(values.get('publicationDate') || ''),
        publisher: String(values.get('publisher') || '').trim(),
        doi: String(values.get('doi') || '').trim(),
        issuer: String(values.get('issuer') || '').trim(),
        date: String(values.get('date') || ''),
        credentialUrl: safeWebUrl(String(values.get('credentialUrl') || '').trim(), 'Credential URL'),
        articleUrl: safeWebUrl(String(values.get('articleUrl') || '').trim(), 'Article URL'),
        customFields: Object.fromEntries(parsePairs(String(values.get('customFields') || ''), 'Custom fields'))
      };
      if (details.doi && !/^https?:\/\//i.test(details.doi)) {
        details.doi = `https://doi.org/${details.doi.replace(/^doi:\s*/i, '').replace(/^https?:\/\/doi\.org\//i, '')}`;
      } else if (details.doi) {
        details.doi = safeWebUrl(details.doi, 'DOI / paper URL');
      }
      const externalLinks = parsePairs(String(values.get('externalLinks') || ''), 'Additional links')
        .map(([label, url]) => ({ label, url: safeWebUrl(url, `Link "${label}"`) }));
      const assetsToPut = [];
      const assetIdsToDelete = [];
      const assetReferences = {
        coverAssetId: ['coverAsset', 'section-entry-cover'],
        imageAssetId: ['imageAsset', 'section-entry-image'],
        pdfAssetId: ['pdfAsset', 'section-entry-pdf']
      };
      const nextAssetIds = {};
      Object.entries(assetReferences).forEach(([field, [fileKey, role]]) => {
        const file = selectedEntryFiles[fileKey];
        const priorId = current && current[field];
        if (file) {
          const asset = makeAsset(file, id, role);
          assetsToPut.push(asset);
          if (priorId) assetIdsToDelete.push(priorId);
          nextAssetIds[field] = asset.id;
        } else {
          nextAssetIds[field] = priorId || null;
        }
      });
      const now = new Date().toISOString();
      const record = {
        ...(current || {}),
        id,
        sectionId: activeSectionId,
        title: String(values.get('title')).trim(),
        shortDescription: String(values.get('shortDescription') || '').trim(),
        fullDescription: String(values.get('fullDescription') || '').trim(),
        tags: parseList(String(values.get('tags') || '')),
        externalLinks,
        details: { ...previousDetails, ...details },
        ...nextAssetIds,
        displayOrder,
        published: entryForm.elements.published.checked,
        createdAt: current && current.createdAt || now,
        updatedAt: now
      };
      await PortfolioStore.saveSectionEntry(record, assetsToPut, assetIdsToDelete);
      entryDialog.close();
      await refreshData();
      notify(current ? 'Content entry updated.' : 'Content entry saved.', false);
    }, 'Could not save section content.');
  });

  async function appendAssetImage(parent, assetId, alt, className) {
    if (!assetId) return;
    const asset = await PortfolioStore.getAsset(assetId);
    const imageUrl = PortfolioStore.resolveAssetUrl(asset);
    if (!imageUrl || !imageTypes.has(asset.type)) return;
    const image = element('img', className || 'dynamic-entry-image');
    image.alt = alt;
    image.src = imageUrl;
    if (imageUrl.startsWith('blob:')) previewUrls.push(imageUrl);
    parent.append(image);
  }

  function validLink(label, url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    const anchor = element('a', 'button button-secondary', label);
    anchor.href = parsed.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }

  async function showPreview(section, sectionEntries) {
    if (!section) return;
    clearPreviewUrls();
    const title = document.getElementById('sectionPreviewTitle');
    const content = document.getElementById('sectionPreviewContents');
    title.textContent = section.title;
    content.replaceChildren();
    const heading = element('div', 'section-heading');
    const eyebrow = element('p', 'eyebrow', `${String(section.type || 'Custom').toUpperCase()} · PREVIEW`);
    const headingTitle = element('h2', '', section.heading || section.title);
    const description = section.description ? element('p', 'section-subtitle', section.description) : null;
    heading.append(eyebrow);
    if (section.icon) heading.append(element('span', 'dynamic-section-icon', section.icon));
    heading.append(headingTitle);
    if (description) heading.append(description);
    if (section.introduction) heading.append(element('p', 'section-subtitle', section.introduction));
    content.append(heading);
    await appendAssetImage(content, section.coverAssetId, '', 'dynamic-section-cover');
    const grid = element('div', 'dynamic-section-grid');
    for (const entry of [...sectionEntries].sort((a, b) => a.displayOrder - b.displayOrder)) {
      const card = element('article', `dynamic-entry-card dynamic-entry-${String(section.type).toLowerCase()}`);
      await appendAssetImage(card, entry.coverAssetId || entry.imageAssetId, entry.title);
      card.append(element('h3', '', entry.title));
      if (entry.shortDescription) card.append(element('p', 'dynamic-entry-summary', entry.shortDescription));
      if (entry.fullDescription) card.append(element('p', 'dynamic-entry-description', entry.fullDescription));
      const details = entry.details || {};
      [
        ['Authors', details.authors],
        ['Publisher', details.publisher || details.issuer],
        ['Date', details.publicationDate || details.date]
      ].forEach(([label, value]) => {
        if (value) card.append(element('p', 'dynamic-entry-meta', `${label}: ${value}`));
      });
      Object.entries(details.customFields || {}).forEach(([label, value]) => {
        if (typeof value === 'string' && value.trim()) {
          card.append(element('p', 'dynamic-entry-meta', `${label}: ${value}`));
        }
      });
      const links = element('div', 'dynamic-entry-links');
      if (details.doi) {
        const link = validLink('DOI / Paper', details.doi);
        if (link) links.append(link);
      }
      if (details.credentialUrl) {
        const link = validLink('Credential', details.credentialUrl);
        if (link) links.append(link);
      }
      if (details.articleUrl) {
        const link = validLink('Read article', details.articleUrl);
        if (link) links.append(link);
      }
      (entry.externalLinks || []).forEach((item) => {
        const link = validLink(item.label, item.url);
        if (link) links.append(link);
      });
      if (entry.pdfAssetId) {
        const asset = await PortfolioStore.getAsset(entry.pdfAssetId);
        const pdfUrl = PortfolioStore.resolveAssetUrl(asset);
        if (asset && pdfUrl && asset.type === 'application/pdf') {
          const link = element('a', 'button button-secondary', 'View PDF');
          link.href = pdfUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          if (pdfUrl.startsWith('blob:')) previewUrls.push(link.href);
          links.append(link);
        }
      }
      if (Array.isArray(entry.tags) && entry.tags.length) {
        const tags = element('div', 'project-tags');
        entry.tags.forEach((tag) => tags.append(element('span', '', tag)));
        card.append(tags);
      }
      if (links.childElementCount) card.append(links);
      grid.append(card);
    }
    if (!grid.childElementCount) grid.append(element('p', 'management-empty', 'No content entries are available to preview.'));
    content.append(grid);
    previewDialog.showModal();
  }

  document.getElementById('closeSectionPreviewButton').addEventListener('click', () => previewDialog.close());
  previewDialog.addEventListener('close', clearPreviewUrls);
  document.getElementById('tab-sections').addEventListener('click', () => {
    safely(refreshData, 'Could not load sections.');
  });
  document.getElementById('sectionContentsPanel').addEventListener('click', (event) => {
    if (event.target.closest('#addSectionEntryButton')) return;
  });

  window.PortfolioSectionsAdmin = Object.freeze({
    refreshSections: refreshData,
    refreshFilters: () => {
      updateSectionFilterCounts();
      applySectionFilter();
    },
    openArchiveConfirmation: (sectionId, kind, operation = 'toggle') => safely(async () => {
      await refreshData();
      if (operation === 'archive' && isSectionArchived(kind, sectionId)) {
        throw new Error('This section is already archived.');
      }
      requestSectionArchive(sectionId, kind);
    }, 'Could not load the selected section for archiving.'),
    updateArchiveEditorControls,
    requestSectionPublication: (kind, sectionId, published) => safely(async () => {
      requestSectionPublication(kind, sectionId, published);
    }, 'Could not change the selected section visibility.')
  });

  safely(refreshData, 'Could not load dynamic sections.');
})();
