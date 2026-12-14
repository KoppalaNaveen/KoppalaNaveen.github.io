(function () {
  const MAX_PDF_BYTES = 25 * 1024 * 1024;
  const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
  const PDF_TYPE = 'application/pdf';
  const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const profileProviders = ['Google Scholar', 'Scopus Author', 'ORCID', 'ResearchGate', 'Other'];
  const researchForm = document.getElementById('researchPaperForm');
  const researchDialog = document.getElementById('researchEditorDialog');
  const profileForm = document.getElementById('academicProfileForm');
  const profileDialog = document.getElementById('academicProfileEditorDialog');
  const previewDialog = document.getElementById('researchPreviewDialog');
  const sectionSelect = document.getElementById('researchSectionSelect');
  const searchInput = document.getElementById('researchSearch');
  const statusFilter = document.getElementById('researchStatusFilter');
  const toast = document.getElementById('managementToast');
  let sections = [];
  let entries = [];
  let settings = {};
  let activeSectionId = 'all';
  let editingPaperId = null;
  let editingProfileId = null;
  let selectedResearchCoverFile = null;
  let removedSupplementaryIds = new Set();
  let previewUrls = [];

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

  function notify(message, isError) {
    toast.textContent = message;
    toast.classList.toggle('is-error', Boolean(isError));
    toast.classList.add('is-visible');
    clearTimeout(notify.timer);
    notify.timer = setTimeout(() => toast.classList.remove('is-visible'), 6000);
  }

  function validUrl(value, label) {
    if (!value) return '';
    const url = window.PortfolioResearch.safeWebUrl(value);
    if (!url) throw new Error(`${label} must be a valid http or https URL.`);
    return url;
  }

  function parsePairs(value, label) {
    return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const divider = line.indexOf('|');
      if (divider < 1 || divider === line.length - 1) {
        throw new Error(`${label} must use one "Label | URL" entry per line.`);
      }
      const name = line.slice(0, divider).trim();
      const url = validUrl(line.slice(divider + 1).trim(), `Link "${name}"`);
      return { label: name, url };
    });
  }

  function normalizeDoi(value) {
    let doi = value.trim().replace(/^doi:\s*/i, '');
    if (!doi) return '';
    if (/^https?:\/\//i.test(doi)) {
      const url = window.PortfolioResearch.safeWebUrl(doi);
      if (!url) throw new Error('DOI must be a valid DOI identifier or DOI URL.');
      const parsed = new URL(url);
      if (!['doi.org', 'www.doi.org'].includes(parsed.hostname.toLowerCase())) return url;
      doi = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    }
    if (!/^10\.\d{4,9}\/\S+$/i.test(doi)) {
      throw new Error('Enter a DOI such as 10.1234/example, or leave this field empty.');
    }
    return doi;
  }

  function validatePdf(file, label) {
    if (!file) return;
    if (file.type !== PDF_TYPE || !/\.pdf$/i.test(file.name)) {
      throw new Error(`${label} must be a PDF with a .pdf extension.`);
    }
    if (file.size < 1 || file.size > MAX_PDF_BYTES) {
      throw new Error(`${label} must be no larger than 25 MB.`);
    }
  }

  async function verifyPdf(file, label) {
    validatePdf(file, label);
    if (!file) return;
    const header = await file.slice(0, 1024).text();
    if (!header.includes('%PDF-')) throw new Error(`${label} does not contain a valid PDF header.`);
  }

  function validateImage(file) {
    if (!file) return;
    if (!imageTypes.has(file.type)) throw new Error('Cover image must be JPG, PNG, or WebP.');
    if (file.size < 1 || file.size > MAX_IMAGE_BYTES) throw new Error('Cover image must be no larger than 12 MB.');
  }

  function clearPreviewUrls() {
    previewUrls.forEach((url) => URL.revokeObjectURL(url));
    previewUrls = [];
  }

  function formatPaperSummary(entry) {
    const details = entry.details || {};
    const authors = details.authors ? ` · ${details.authors}` : '';
    const venue = details.conferenceJournal || details.publicationName || '';
    const year = details.publicationYear || '';
    const publication = [venue, year].filter(Boolean).join(' · ');
    return `${entry.published ? 'Published' : 'Draft'}${publication ? ` · ${publication}` : ''}${authors}`;
  }

  function researchSections() {
    return sections.filter((section) => window.PortfolioResearch.isResearchSection(section))
      .sort((left, right) => left.displayOrder - right.displayOrder || left.title.localeCompare(right.title));
  }

  function refreshSectionSelector(preferredSectionId) {
    const candidates = researchSections();
    const previousSelection = preferredSectionId || activeSectionId;
    sectionSelect.replaceChildren();
    sectionSelect.append(new Option('All research sections', 'all'));
    candidates.forEach((section) => sectionSelect.append(new Option(
      `${section.title} (${section.published ? 'Published' : 'Draft'})`,
      section.id
    )));
    if (!candidates.length) {
      activeSectionId = '';
      sectionSelect.value = '';
      sectionSelect.disabled = true;
    } else {
      sectionSelect.disabled = false;
      activeSectionId = candidates.some((section) => section.id === previousSelection)
        ? previousSelection
        : candidates[0].id;
      sectionSelect.value = activeSectionId;
    }
    document.getElementById('createResearchSectionButton').hidden = candidates.length > 0;
    document.getElementById('addResearchPaperButton').disabled = !activeSectionId || activeSectionId === 'all';
    const section = candidates.find((candidate) => candidate.id === activeSectionId);
    const toggle = document.getElementById('toggleResearchSectionButton');
    if (!candidates.length) {
      toggle.hidden = true;
      document.getElementById('researchSectionStatus').textContent =
        'No Research or Publication section exists yet. Create one to begin.';
    } else if (activeSectionId === 'all') {
      toggle.hidden = true;
      document.getElementById('researchSectionStatus').textContent =
        'Showing papers from all research sections. Select one section to add a paper or change its publication status.';
    } else if (section) {
      toggle.hidden = false;
      toggle.textContent = section.published ? 'Unpublish section' : 'Publish section';
      document.getElementById('researchSectionStatus').textContent = section.published
        ? 'This section is public; only published papers within it are visible.'
        : 'This section is a draft. Publish the section and individual papers to show them publicly.';
    }
    const paperSectionSelect = researchForm.elements.sectionId;
    paperSectionSelect.replaceChildren();
    candidates.forEach((candidate) => {
      paperSectionSelect.append(new Option(candidate.title, candidate.id));
    });
    renderPapers();
  }

  async function refreshData(preferredSectionId) {
    [sections, entries, settings] = await Promise.all([
      PortfolioStore.listSections(),
      PortfolioStore.listSectionEntries(),
      PortfolioStore.getPortfolioSettings()
    ]);
    refreshSectionSelector(preferredSectionId);
    renderAcademicProfiles();
  }

  function paperMatches(entry, query) {
    if (!query) return true;
    const details = entry.details || {};
    return [
      entry.title,
      entry.shortDescription,
      entry.fullDescription,
      details.authors,
      details.publicationName,
      details.conferenceJournal,
      details.researchDomain,
      ...(Array.isArray(entry.tags) ? entry.tags : [])
    ].filter(Boolean).join(' ').toLowerCase().includes(query);
  }

  function makeAction(label, action, danger) {
    const button = element('button', `button ${danger ? 'button-danger' : 'button-secondary'}`, label);
    button.type = 'button';
    button.addEventListener('click', () => {
      Promise.resolve(action()).catch((error) => {
        console.error(`Research action "${label}" failed.`, error);
        notify(error.message || `Could not ${label.toLowerCase()} research content.`, true);
      });
    });
    return button;
  }

  function renderPapers() {
    const list = document.getElementById('researchPapers');
    const empty = document.getElementById('researchEmptyState');
    list.replaceChildren();
    const sectionIds = new Set(researchSections().map((section) => section.id));
    const query = searchInput.value.trim().toLowerCase();
    const desiredStatus = statusFilter.value;
    const matchedEntries = entries.filter((entry) => {
      if (!sectionIds.has(entry.sectionId)) return false;
      if (activeSectionId && activeSectionId !== 'all' && entry.sectionId !== activeSectionId) return false;
      if (desiredStatus === 'published' && entry.published !== true) return false;
      if (desiredStatus === 'draft' && entry.published === true) return false;
      return paperMatches(entry, query);
    }).sort((left, right) =>
      left.displayOrder - right.displayOrder || left.title.localeCompare(right.title));

    matchedEntries.forEach((entry) => {
      const row = element('article', 'management-record research-paper-record');
      const copy = element('div', 'management-record-copy');
      copy.append(element('h4', '', entry.title));
      copy.append(element('p', '', formatPaperSummary(entry)));
      row.append(copy);
      const actions = element('div', 'management-record-actions');
      actions.append(
        makeAction('Preview', () => showPaperPreview(entry)),
        makeAction('Edit', () => openPaperEditor(entry)),
        makeAction(entry.published ? 'Unpublish' : 'Publish', async () => {
          await PortfolioStore.saveSectionEntry({
            ...entry,
            published: !entry.published,
            updatedAt: new Date().toISOString()
          });
          await refreshData(entry.sectionId);
          notify(entry.published ? 'Research paper unpublished.' : 'Research paper published.', false);
        }),
        makeAction('Delete', async () => {
          if (!window.confirm(`Delete "${entry.title}" and its paper files? This cannot be undone.`)) return;
          await PortfolioStore.deleteSectionEntry(entry.id);
          await refreshData(entry.sectionId);
          notify('Research paper and its uploaded files deleted.', false);
        }, true)
      );
      row.append(actions);
      list.append(row);
    });
    empty.hidden = matchedEntries.length > 0;
  }

  async function createResearchSection() {
    if (researchSections().length) {
      notify('A Research or Publication section already exists. Select it instead of creating a duplicate.', true);
      return;
    }
    const now = new Date().toISOString();
    const section = {
      id: makeId('section'),
      sectionKind: 'builtin',
      title: 'Research & Publications',
      description: '',
      type: 'Research',
      icon: '',
      displayOrder: sections.length,
      published: false,
      coverAssetId: null,
      createdAt: now,
      updatedAt: now
    };
    await PortfolioStore.saveSection(section, [], []);
    await refreshData(section.id);
    notify('Research section created as a draft. Publish it when you are ready.', false);
  }

  document.getElementById('createResearchSectionButton').addEventListener('click', () => {
    createResearchSection().catch((error) => notify(error.message || 'Could not create Research section.', true));
  });
  sectionSelect.addEventListener('change', () => {
    activeSectionId = sectionSelect.value;
    refreshSectionSelector(activeSectionId);
  });
  document.getElementById('toggleResearchSectionButton').addEventListener('click', async () => {
    const section = researchSections().find((item) => item.id === activeSectionId);
    if (!section) return;
    try {
      await PortfolioStore.saveSection({
        ...section,
        sectionKind: 'builtin',
        published: !section.published,
        updatedAt: new Date().toISOString()
      });
      await refreshData(section.id);
      notify(section.published ? 'Research section unpublished.' : 'Research section published.', false);
    } catch (error) {
      notify(error.message || 'Could not update Research section status.', true);
    }
  });
  document.getElementById('addResearchPaperButton').addEventListener('click', () => {
    if (activeSectionId && activeSectionId !== 'all') openPaperEditor(null);
  });
  searchInput.addEventListener('input', renderPapers);
  statusFilter.addEventListener('change', renderPapers);

  function appendOptionalText(parent, label, value, className) {
    if (!value || !String(value).trim()) return;
    const item = element('p', className || 'research-preview-meta');
    const strong = element('strong', '', `${label}: `);
    item.append(strong, document.createTextNode(String(value)));
    parent.append(item);
  }

  function appendExternalLink(parent, label, value) {
    const safeUrl = window.PortfolioResearch.safeWebUrl(value);
    if (!safeUrl) return;
    const anchor = element('a', 'button button-secondary', label);
    anchor.href = safeUrl;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    parent.append(anchor);
  }

  async function showPaperPreview(entry) {
    clearPreviewUrls();
    const details = entry.details || {};
    const content = document.getElementById('researchPreviewContents');
    content.replaceChildren();
    const section = sections.find((item) => item.id === entry.sectionId);
    const author = details.authors ? ` · ${details.authors}` : '';
    document.getElementById('researchPreviewTitle').textContent = entry.title;
    const heading = element('div', 'research-preview-heading');
    heading.append(
      element('p', 'eyebrow', `${section ? section.title : 'RESEARCH'} · ${entry.published ? 'PUBLISHED' : 'DRAFT'}`),
      element('h2', '', entry.title)
    );
    content.append(heading);
    appendOptionalText(content, 'Authors', details.authors);
    appendOptionalText(content, 'Publication', details.publicationName);
    appendOptionalText(content, 'Conference / Journal', details.conferenceJournal);
    appendOptionalText(content, 'Year', details.publicationYear);
    appendOptionalText(content, 'Publication date', details.publicationDate);
    appendOptionalText(content, 'Research domain', details.researchDomain);
    appendOptionalText(content, 'Paper type', details.paperType);
    appendOptionalText(content, 'DOI', details.doi);
    if (entry.shortDescription) {
      content.append(element('h3', 'research-preview-subheading', 'Abstract'));
      content.append(element('p', 'research-preview-body', entry.shortDescription));
    }
    if (entry.fullDescription) {
      content.append(element('h3', 'research-preview-subheading', 'Full description'));
      content.append(element('p', 'research-preview-body', entry.fullDescription));
    }
    if (entry.tags && entry.tags.length) {
      const tags = element('div', 'project-tags research-preview-tags');
      entry.tags.forEach((tag) => tags.append(element('span', '', tag)));
      content.append(tags);
    }
    const imageAssetId = entry.coverAssetId || entry.imageAssetId || entry.thumbnailAssetId;
    if (imageAssetId) {
      const imageAsset = await PortfolioStore.getAsset(imageAssetId);
      const imageUrl = PortfolioStore.resolveAssetUrl(imageAsset);
      if (imageAsset && imageUrl && imageTypes.has(imageAsset.type)) {
        const image = element('img', 'research-preview-image');
        image.alt = `Cover for ${entry.title}`;
        image.src = imageUrl;
        if (imageUrl.startsWith('blob:')) previewUrls.push(imageUrl);
        content.append(image);
      }
    }
    const links = element('div', 'dynamic-entry-links');
    [
      ['Google Scholar paper', details.googleScholarPaperUrl],
      ['Scopus document', details.scopusDocumentUrl],
      ['ORCID author profile', details.orcidProfileUrl],
      ['DOI URL', details.doiUrl || (details.doi
        ? (/^https?:\/\//i.test(details.doi) ? details.doi : `https://doi.org/${encodeURI(details.doi)}`)
        : '')],
      ['Publisher publication', details.publisherUrl],
      ['ResearchGate paper', details.researchGateUrl]
    ].forEach(([label, url]) => appendExternalLink(links, label, url));
    (Array.isArray(entry.externalLinks) ? entry.externalLinks : [])
      .forEach((item) => appendExternalLink(links, item.label, item.url));
    if (entry.pdfAssetId) {
      const pdf = await PortfolioStore.getAsset(entry.pdfAssetId);
      const pdfUrl = PortfolioStore.resolveAssetUrl(pdf);
      if (pdf && pdfUrl && pdf.type === PDF_TYPE) {
        const link = element('a', 'button button-secondary', 'Download paper PDF');
        link.href = pdfUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        if (pdfUrl.startsWith('blob:')) previewUrls.push(pdfUrl);
        links.append(link);
        const frame = element('iframe', 'research-preview-pdf');
        frame.title = `PDF preview for ${entry.title}`;
        frame.src = link.href;
        content.append(frame);
      }
    }
    for (const assetId of entry.supplementaryAssetIds || []) {
      const asset = await PortfolioStore.getAsset(assetId);
      const suppUrl = PortfolioStore.resolveAssetUrl(asset);
      if (!asset || !suppUrl || asset.type !== PDF_TYPE) continue;
      const link = element('a', 'button button-secondary', `Supplementary: ${asset.name || 'PDF file'}`);
      link.href = suppUrl;
      link.download = asset.name || 'supplementary.pdf';
      if (suppUrl.startsWith('blob:')) previewUrls.push(suppUrl);
      links.append(link);
    }
    if (links.childElementCount) content.append(links);
    previewDialog.showModal();
  }

  document.getElementById('closeResearchPreviewButton').addEventListener('click', () => previewDialog.close());
  previewDialog.addEventListener('close', clearPreviewUrls);

  function setFilePreview(file, type, parent) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    previewUrls.push(url);
    if (type === 'image') {
      const image = element('img', 'research-preview-image');
      image.alt = `Selected cover image: ${file.name}`;
      image.src = url;
      parent.append(image);
    } else {
      parent.append(element('p', 'research-file-name', `${file.name} (${(file.size / 1024).toFixed(1)} KB)`));
      const frame = element('iframe', 'research-preview-pdf');
      frame.title = `Selected PDF preview: ${file.name}`;
      frame.src = url;
      parent.append(frame);
    }
  }

  function renderSelectedFilePreviews() {
    clearPreviewUrls();
    const parent = document.getElementById('researchFilePreviews');
    parent.replaceChildren();
    setFilePreview(researchForm.elements.paperPdf.files[0], 'pdf', parent);
    setFilePreview(selectedResearchCoverFile, 'image', parent);
    [...researchForm.elements.supplementaryFiles.files]
      .forEach((file) => parent.append(element('p', 'research-file-name', `Supplementary: ${file.name}`)));
  }

  function renderExistingSupplementary(entry) {
    const container = document.getElementById('researchCurrentSupplementary');
    container.replaceChildren();
    removedSupplementaryIds = new Set();
    if (!entry || !Array.isArray(entry.supplementaryAssetIds)) return;
    const targetEntryId = entry.id;
    entry.supplementaryAssetIds.forEach((assetId) => {
      PortfolioStore.getAsset(assetId).then((asset) => {
        if (!asset || editingPaperId !== targetEntryId) return;
        const row = element('div', 'research-supplementary-row');
        row.append(element('span', '', asset.name || 'Supplementary PDF'));
        const remove = element('button', 'button button-secondary', 'Remove');
        remove.type = 'button';
        remove.addEventListener('click', () => {
          removedSupplementaryIds.add(assetId);
          row.remove();
        });
        row.append(remove);
        container.append(row);
      }).catch((error) => {
        console.error('A supplementary PDF could not be loaded in the editor.', error);
      });
    });
  }

  function populatePaperSectionOptions(sectionId) {
    const select = researchForm.elements.sectionId;
    select.replaceChildren();
    researchSections().forEach((section) => select.append(new Option(section.title, section.id)));
    select.value = sectionId || activeSectionId;
  }

  async function openPaperEditor(entry) {
    editingPaperId = entry ? entry.id : null;
    selectedResearchCoverFile = null;
    removedSupplementaryIds = new Set();
    researchForm.reset();
    document.getElementById('researchEditorError').textContent = '';
    document.getElementById('researchEditorStatus').textContent = '';
    document.getElementById('researchFilePreviews').replaceChildren();
    document.getElementById('researchCurrentSupplementary').replaceChildren();
    document.getElementById('researchEditorTitle').textContent = entry ? 'Edit research paper' : 'Add research paper';
    populatePaperSectionOptions(entry ? entry.sectionId : activeSectionId);
    if (entry) {
      const details = entry.details || {};
      researchForm.elements.title.value = entry.title || '';
      researchForm.elements.abstract.value = entry.shortDescription || '';
      researchForm.elements.fullDescription.value = entry.fullDescription || '';
      researchForm.elements.authors.value = details.authors || '';
      researchForm.elements.publicationName.value = details.publicationName || details.publisher || '';
      researchForm.elements.conferenceJournal.value = details.conferenceJournal || '';
      researchForm.elements.publicationYear.value = details.publicationYear || '';
      researchForm.elements.publicationDate.value = details.publicationDate || '';
      researchForm.elements.researchDomain.value = details.researchDomain || '';
      researchForm.elements.paperType.value = details.paperType || '';
      researchForm.elements.keywords.value = (entry.tags || []).join(', ');
      researchForm.elements.doi.value = details.doi || '';
      researchForm.elements.googleScholarPaperUrl.value = details.googleScholarPaperUrl || '';
      researchForm.elements.scopusDocumentUrl.value = details.scopusDocumentUrl || '';
      researchForm.elements.orcidProfileUrl.value = details.orcidProfileUrl || '';
      researchForm.elements.doiUrl.value = details.doiUrl || '';
      researchForm.elements.publisherUrl.value = details.publisherUrl || '';
      researchForm.elements.researchGateUrl.value = details.researchGateUrl || '';
      researchForm.elements.otherAcademicLinks.value = (entry.externalLinks || [])
        .map((item) => `${item.label} | ${item.url}`).join('\n');
      researchForm.elements.displayOrder.value = entry.displayOrder;
      researchForm.elements.published.checked = entry.published === true;
      renderExistingSupplementary(entry);
      for (const [assetId, fieldId, label] of [
        [entry.pdfAssetId, 'researchPaperPdfInput', 'Current paper PDF'],
        [entry.coverAssetId || entry.imageAssetId, 'researchCoverInput', 'Current cover image']
      ]) {
        if (!assetId) continue;
        const asset = await PortfolioStore.getAsset(assetId);
        if (asset) {
          const parent = document.getElementById('researchFilePreviews');
          parent.append(element('p', 'research-file-name', `${label}: ${asset.name || 'saved file'} (choose a file to replace)`));
        }
      }
    } else {
      researchForm.elements.displayOrder.value = entries.filter((item) => item.sectionId === activeSectionId).length;
      researchForm.elements.published.checked = false;
    }
    researchDialog.showModal();
  }

  [
    'researchPaperPdfInput',
    'researchSupplementaryInput'
  ].forEach((id) => document.getElementById(id).addEventListener('change', renderSelectedFilePreviews));
  document.getElementById('researchCoverInput').addEventListener('change', async (event) => {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) return;
    document.getElementById('researchEditorError').textContent = '';
    try {
      if (window.PortfolioImageCropper) {
        const cropped = await window.PortfolioImageCropper.openCropper(file, {
          kicker: 'RESEARCH COVER IMAGE · ORIGINAL DEFAULT',
          title: file.name,
          defaultAspect: 'original'
        });
        if (!cropped) {
          input.value = '';
          return;
        }
        selectedResearchCoverFile = cropped.file;
      } else {
        selectedResearchCoverFile = file;
      }
      renderSelectedFilePreviews();
    } catch (error) {
      input.value = '';
      document.getElementById('researchEditorError').textContent = error.message || 'Could not process cover image.';
    }
  });
  researchDialog.addEventListener('close', () => {
    selectedResearchCoverFile = null;
    clearPreviewUrls();
  });

  function duplicatePaper(title, sectionId, publicationYear, doi, existingId) {
    const normalizedTitle = title.toLocaleLowerCase();
    const normalizedDoi = doi.toLocaleLowerCase();
    return entries.some((entry) => {
      if (entry.id === existingId) return false;
      const details = entry.details || {};
      const sameDoi = normalizedDoi && String(details.doi || '').toLocaleLowerCase() === normalizedDoi;
      const samePaper = entry.sectionId === sectionId &&
        entry.title.trim().toLocaleLowerCase() === normalizedTitle &&
        String(details.publicationYear || '') === publicationYear;
      return sameDoi || samePaper;
    });
  }

  function assetFor(file, ownerId, role) {
    return {
      id: makeId('asset'),
      ownerId,
      role,
      name: file.name,
      type: file.type,
      blob: file
    };
  }

  researchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    (async () => {
      document.getElementById('researchEditorError').textContent = '';
      document.getElementById('researchEditorStatus').textContent = '';
      if (!researchForm.reportValidity()) return;
      const values = new FormData(researchForm);
      const title = String(values.get('title') || '').trim();
      const sectionId = String(values.get('sectionId') || '');
      const publicationYear = String(values.get('publicationYear') || '').trim();
      if (!researchSections().some((section) => section.id === sectionId)) {
        throw new Error('Select an existing Research or Publication section.');
      }
      const displayOrder = Number(values.get('displayOrder'));
      if (!Number.isInteger(displayOrder) || displayOrder < 0) {
        throw new Error('Display order must be a non-negative whole number.');
      }
      if (publicationYear && !/^\d{4}$/.test(publicationYear)) {
        throw new Error('Publication year must use four digits.');
      }
      const doi = normalizeDoi(String(values.get('doi') || ''));
      if (duplicatePaper(title, sectionId, publicationYear, doi, editingPaperId)) {
        throw new Error('A paper with the same title and year or DOI already exists in this research data.');
      }
      const current = entries.find((item) => item.id === editingPaperId);
      const id = editingPaperId || makeId('research-paper');
      const pdfFile = researchForm.elements.paperPdf.files[0] || null;
      const coverFile = selectedResearchCoverFile;
      const supplementaryFiles = [...researchForm.elements.supplementaryFiles.files];
      await verifyPdf(pdfFile, 'Research paper PDF');
      supplementaryFiles.forEach((file) => validatePdf(file, 'Supplementary files'));
      for (const file of supplementaryFiles) await verifyPdf(file, 'Supplementary file');
      validateImage(coverFile);
      const details = {
        ...(current && current.details || {}),
        authors: String(values.get('authors') || '').trim(),
        publicationName: String(values.get('publicationName') || '').trim(),
        conferenceJournal: String(values.get('conferenceJournal') || '').trim(),
        publicationYear,
        publicationDate: String(values.get('publicationDate') || ''),
        researchDomain: String(values.get('researchDomain') || '').trim(),
        paperType: String(values.get('paperType') || ''),
        doi,
        googleScholarPaperUrl: validUrl(String(values.get('googleScholarPaperUrl') || '').trim(), 'Google Scholar paper URL'),
        scopusDocumentUrl: validUrl(String(values.get('scopusDocumentUrl') || '').trim(), 'Scopus document URL'),
        orcidProfileUrl: validUrl(String(values.get('orcidProfileUrl') || '').trim(), 'ORCID researcher profile URL'),
        doiUrl: validUrl(String(values.get('doiUrl') || '').trim(), 'DOI URL'),
        publisherUrl: validUrl(String(values.get('publisherUrl') || '').trim(), 'Publisher publication URL'),
        researchGateUrl: validUrl(String(values.get('researchGateUrl') || '').trim(), 'ResearchGate paper URL')
      };
      const externalLinks = parsePairs(String(values.get('otherAcademicLinks') || ''), 'Other academic links');
      const assetsToPut = [];
      const assetIdsToDelete = [];
      let pdfAssetId = current && current.pdfAssetId || null;
      let imageAssetId = current && (current.imageAssetId || current.coverAssetId) || null;
      if (pdfFile) {
        const asset = assetFor(pdfFile, id, 'research-paper-pdf');
        assetsToPut.push(asset);
        if (pdfAssetId) assetIdsToDelete.push(pdfAssetId);
        pdfAssetId = asset.id;
      }
      if (coverFile) {
        const asset = assetFor(coverFile, id, 'research-cover-image');
        assetsToPut.push(asset);
        if (imageAssetId) assetIdsToDelete.push(imageAssetId);
        imageAssetId = asset.id;
      }
      const supplementaryAssetIds = (current && current.supplementaryAssetIds || [])
        .filter((assetId) => !removedSupplementaryIds.has(assetId));
      removedSupplementaryIds.forEach((assetId) => assetIdsToDelete.push(assetId));
      supplementaryFiles.forEach((file) => {
        const asset = assetFor(file, id, 'research-supplement-pdf');
        assetsToPut.push(asset);
        supplementaryAssetIds.push(asset.id);
      });
      const now = new Date().toISOString();
      const record = {
        ...(current || {}),
        id,
        sectionId,
        title,
        shortDescription: String(values.get('abstract') || '').trim(),
        fullDescription: String(values.get('fullDescription') || '').trim(),
        tags: String(values.get('keywords') || '').split(',').map((item) => item.trim()).filter(Boolean),
        externalLinks,
        details,
        pdfAssetId,
        coverAssetId: null,
        imageAssetId,
        supplementaryAssetIds,
        displayOrder,
        published: researchForm.elements.published.checked,
        createdAt: current && current.createdAt || now,
        updatedAt: now
      };
      const submit = document.getElementById('saveResearchPaperButton');
      submit.disabled = true;
      document.getElementById('researchEditorStatus').textContent = 'Saving paper and uploaded files…';
      try {
        await PortfolioStore.saveSectionEntry(record, assetsToPut, assetIdsToDelete);
        researchDialog.close();
        await refreshData(sectionId);
        notify(current ? 'Research paper updated.' : 'Research paper added.', false);
      } finally {
        submit.disabled = false;
        document.getElementById('researchEditorStatus').textContent = '';
      }
    })().catch((error) => {
      document.getElementById('researchEditorError').textContent = error.message || 'The paper could not be saved.';
    });
  });

  function renderAcademicProfiles() {
    const list = document.getElementById('academicProfilesList');
    list.replaceChildren();
    const profiles = Array.isArray(settings.academicProfiles) ? [...settings.academicProfiles] : [];
    profiles.sort((left, right) => left.displayOrder - right.displayOrder || left.label.localeCompare(right.label));
    if (!profiles.length) {
      list.append(element('p', 'management-empty', 'No academic profile links have been added.'));
      return;
    }
    profiles.forEach((profile) => {
      const row = element('article', 'management-record academic-profile-record');
      const copy = element('div', 'management-record-copy');
      copy.append(element('h4', '', profile.label || profile.provider || 'Academic profile'));
      copy.append(element('p', '', `${profile.enabled ? 'Public' : 'Hidden'} · ${profile.url}`));
      row.append(copy);
      const actions = element('div', 'management-record-actions');
      actions.append(
        makeAction('Edit', () => openProfileEditor(profile)),
        makeAction(profile.enabled ? 'Disable' : 'Enable', async () => {
          await saveAcademicProfiles(profiles.map((item) => item.id === profile.id
            ? { ...item, enabled: !item.enabled }
            : item));
          notify(profile.enabled ? 'Academic profile hidden from the public page.' : 'Academic profile enabled publicly.', false);
        }),
        makeAction('Remove', async () => {
          if (!window.confirm(`Remove the ${profile.label || profile.provider} profile link?`)) return;
          await saveAcademicProfiles(profiles.filter((item) => item.id !== profile.id));
          notify('Academic profile link removed.', false);
        }, true)
      );
      row.append(actions);
      list.append(row);
    });
  }

  async function saveAcademicProfiles(profiles) {
    settings = { ...settings, academicProfiles: profiles };
    await PortfolioStore.savePortfolioSettings(settings);
    settings = await PortfolioStore.getPortfolioSettings();
    renderAcademicProfiles();
  }

  function openProfileEditor(profile) {
    editingProfileId = profile ? profile.id : null;
    profileForm.reset();
    document.getElementById('academicProfileEditorError').textContent = '';
    document.getElementById('academicProfileEditorTitle').textContent =
      profile ? 'Edit academic profile' : 'Add academic profile';
    if (profile) {
      profileForm.elements.provider.value = profile.provider || 'Other';
      profileForm.elements.label.value = profile.label || '';
      profileForm.elements.url.value = profile.url || '';
      profileForm.elements.displayOrder.value = profile.displayOrder;
      profileForm.elements.enabled.checked = profile.enabled === true;
    } else {
      profileForm.elements.provider.value = 'Google Scholar';
      profileForm.elements.displayOrder.value =
        (Array.isArray(settings.academicProfiles) ? settings.academicProfiles.length : 0);
      profileForm.elements.enabled.checked = true;
    }
    profileDialog.showModal();
  }

  document.getElementById('addAcademicProfileButton').addEventListener('click', () => openProfileEditor(null));
  profileForm.addEventListener('submit', (event) => {
    event.preventDefault();
    (async () => {
      document.getElementById('academicProfileEditorError').textContent = '';
      if (!profileForm.reportValidity()) return;
      const values = new FormData(profileForm);
      const provider = String(values.get('provider') || '');
      if (!profileProviders.includes(provider)) throw new Error('Select a supported academic profile provider.');
      const url = validUrl(String(values.get('url') || '').trim(), 'Researcher profile URL');
      if (!url) throw new Error('Enter a researcher profile URL.');
      const displayOrder = Number(values.get('displayOrder'));
      if (!Number.isInteger(displayOrder) || displayOrder < 0) {
        throw new Error('Display order must be a non-negative whole number.');
      }
      const labelInput = String(values.get('label') || '').trim();
      const label = provider === 'Other' ? labelInput : (labelInput || provider);
      if (!label) throw new Error('Enter a label for this academic profile.');
      const profiles = Array.isArray(settings.academicProfiles) ? [...settings.academicProfiles] : [];
      if (profiles.some((profile) => profile.id !== editingProfileId && profile.url === url)) {
        throw new Error('That academic profile URL is already saved.');
      }
      const current = profiles.find((profile) => profile.id === editingProfileId);
      const profile = {
        ...(current || {}),
        id: editingProfileId || makeId('academic-profile'),
        provider,
        label,
        url,
        enabled: profileForm.elements.enabled.checked,
        displayOrder
      };
      profiles.splice(current ? profiles.indexOf(current) : profiles.length, current ? 1 : 0, profile);
      await saveAcademicProfiles(profiles);
      profileDialog.close();
      notify(current ? 'Academic profile updated.' : 'Academic profile added.', false);
    })().catch((error) => {
      document.getElementById('academicProfileEditorError').textContent =
        error.message || 'The academic profile could not be saved.';
    });
  });

  document.getElementById('tab-research').addEventListener('click', () => {
    refreshData().catch((error) => {
      console.error('Research data could not be loaded.', error);
      notify(error.message || 'Research data could not be loaded.', true);
    });
  });

  refreshData().catch((error) => {
    console.error('Research management could not be initialized.', error);
    notify(error.message || 'Research management could not be initialized.', true);
  });
})();
