(function () {
  const allowedCategories = new Set(['mobile', 'web', 'browser', 'ai', 'research']);
  const learningStatuses = new Set(['Started', 'In Progress', 'Practiced', 'Completed']);
  const projectFields = [
    'title', 'shortDescription', 'overview', 'status', 'startDate', 'completionDate'
  ];
  const detailFields = [
    'problemStatement', 'objective', 'roleContributions', 'majorFeatures', 'systemArchitecture', 'applicationWorkflow',
    'frontendImplementation', 'backendImplementation', 'databaseDesign', 'apiIntegration',
    'challengesFaced', 'solutionsImplemented', 'keyLearnings', 'futureEnhancements'
  ];
  const technologyGroups = ['languages', 'frameworks', 'libraries', 'backend', 'databases', 'tools'];
  const learningTextFields = ['concepts', 'exercises', 'problems', 'whatLearned', 'challenges'];
  const fileTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const defaultSettings = window.PortfolioDefaultSettings || {};

  const managementDialog = document.getElementById('managementDialog');
  const projectEditorDialog = document.getElementById('projectEditorDialog');
  const learningEditorDialog = document.getElementById('learningEditorDialog');
  const projectForm = document.getElementById('projectForm');
  const learningForm = document.getElementById('learningForm');
  const confirmationDialog = document.getElementById('confirmationDialog');
  const managementToast = document.getElementById('managementToast');
  let toastTimer;
  let editingProjectId = null;
  let editingLearningId = null;
  let pendingThumbnail = null;
  let pendingScreenshots = [];
  let removedAssetIds = new Set();
  let projectPreviewUrls = [];
  let photoPreviewBlob = null;
  let photoPreviewName = '';
  let contactPhotoPreviewBlob = null;
  let contactPhotoPreviewName = '';
  let contactPhotoSavedUrl = '';
  let photoViewUrl = null;
  let activeConfirmation = null;
  let currentLearningEntries = [];
  let currentProjects = [];
  let selectedProjectFilter = 'all';
  let learningDetailReturnFocus = null;

  function makeId(prefix) {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return `${prefix}-${globalThis.crypto.randomUUID()}`;
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function runSafely(operation, fallbackMessage) {
    return operation().catch((error) => {
      console.error(fallbackMessage, error);
      const activeFormError = projectEditorDialog.open
        ? document.getElementById('projectFormError')
        : learningEditorDialog.open
          ? document.getElementById('learningFormError')
          : null;
      if (activeFormError) activeFormError.textContent = error.message || fallbackMessage;
      else showToast(error.message || fallbackMessage, true);
    });
  }

  function isCentralizedMode() {
    return Boolean(window.PortfolioConfig && window.PortfolioConfig.isCentralizedEnabled());
  }

  function savedWhereLabel() {
    return isCentralizedMode() ? 'Saved to centralized portfolio.' : 'Saved in this browser.';
  }

  async function withBusyButton(button, busyLabel, operation) {
    if (!button) return operation();
    if (button.disabled) return undefined;
    const originalText = button.textContent;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    if (busyLabel) button.textContent = busyLabel;
    try {
      return await operation();
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = originalText;
    }
  }

  function showToast(message, isError) {
    managementToast.textContent = message;
    managementToast.classList.toggle('is-error', Boolean(isError));
    managementToast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => managementToast.classList.remove('is-visible'), 6000);
  }

  function requestConfirmation(title, message, confirmLabel, danger) {
    document.getElementById('confirmationTitle').textContent = title;
    document.getElementById('confirmationMessage').textContent = message;
    const accept = document.getElementById('acceptConfirmationButton');
    accept.textContent = confirmLabel || 'Confirm';
    accept.classList.toggle('button-danger', Boolean(danger));
    accept.classList.toggle('button-primary', !danger);
    confirmationDialog.showModal();
    return new Promise((resolve) => {
      activeConfirmation = resolve;
    });
  }

  function finishConfirmation(answer) {
    if (!activeConfirmation) return;
    const resolve = activeConfirmation;
    activeConfirmation = null;
    confirmationDialog.close();
    resolve(answer);
  }

  let activeBackupPreviewResolve = null;
  const backupPreviewDialog = document.getElementById('backupPreviewDialog');
  function finishBackupPreview(answer) {
    if (!activeBackupPreviewResolve) return;
    const resolve = activeBackupPreviewResolve;
    activeBackupPreviewResolve = null;
    if (backupPreviewDialog.open) backupPreviewDialog.close();
    resolve(answer);
  }

  function requestBackupPreview(payload, fileName) {
    const projectSummary = payload.projects.map((project) =>
      `- ${project.title} (${project.published ? 'published' : 'draft'}${project.id === 'threatshield' ? ', retained as draft' : ''})`);
    const learningSummary = payload.learningEntries.map((entry) =>
      `- ${entry.topic} (${entry.published ? 'published' : 'draft'})`);
    const sectionSummary = (payload.sections || []).map((section) =>
      `- ${section.title} (${section.published ? 'published' : 'draft'})`);
    const sectionNames = new Map((payload.sections || []).map((section) => [section.id, section.title]));
    const sectionEntrySummary = (payload.sectionEntries || []).map((entry) =>
      `- ${entry.title} [${sectionNames.get(entry.sectionId) || 'unknown section'}] (${entry.published ? 'published' : 'draft'})`);
    const sectionEntryCount = (payload.sectionEntries || []).length;
    const researchManifest = payload.research ||
      PortfolioResearch.createManifest(payload.sections || [], payload.sectionEntries || []);
    const researchEntryIds = new Set(researchManifest.entryIds || []);
    const researchSummary = (payload.sectionEntries || []).filter((entry) => researchEntryIds.has(entry.id))
      .map((entry) => `- ${entry.title} (${entry.published ? 'published' : 'draft'})`);
    const academicProfiles = payload.settings && Array.isArray(payload.settings.academicProfiles)
      ? payload.settings.academicProfiles
      : [];
    const assetCount = Array.isArray(payload.assets) ? payload.assets.length : 0;
    const settingsName = payload.settings && payload.settings.name ? payload.settings.name : 'not included';
    const resumeSummary = payload.resume === undefined
      ? 'Not included in this older backup; the current Resume will be preserved.'
      : payload.resume
        ? `${payload.resume.filename} (${(payload.resume.size / (1024 * 1024)).toFixed(2)} MB; uploaded ${payload.resume.uploadedAt}; updated ${payload.resume.updatedAt})`
        : 'No Resume PDF in this backup.';
    const lines = [
      `File: ${fileName}`,
      `Backup created: ${payload.exportedAt || 'unknown'}`,
      `Projects: ${payload.projects.length}`,
      ...projectSummary,
      `Learning entries: ${payload.learningEntries.length}`,
      ...learningSummary,
      `Dynamic sections: ${(payload.sections || []).length}`,
      ...sectionSummary,
      `Section content entries: ${sectionEntryCount}`,
      ...sectionEntrySummary,
      `Research papers: ${researchSummary.length}`,
      ...researchSummary,
      `Academic profiles: ${academicProfiles.length}`,
      `Resume: ${resumeSummary}`,
      `Managed files (images and PDFs): ${assetCount}`,
      `Profile settings: ${settingsName}`,
      ...(payload.version < 5
        ? ['This older backup has no versioned research manifest. Research records and academic profiles currently in this browser will be preserved if they are absent from this backup.']
        : []),
      '',
      'Restoring replaces the portfolio records included in this backup. Your local passphrase will be preserved.'
    ];
    document.getElementById('backupPreviewContents').textContent = lines.join('\n');
    backupPreviewDialog.showModal();
    return new Promise((resolve) => {
      activeBackupPreviewResolve = resolve;
    });
  }

  document.getElementById('confirmBackupRestoreButton').addEventListener('click', () => finishBackupPreview(true));
  document.getElementById('cancelBackupRestoreButton').addEventListener('click', () => finishBackupPreview(false));
  backupPreviewDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishBackupPreview(false);
  });
  backupPreviewDialog.addEventListener('click', (event) => {
    if (event.target === backupPreviewDialog) finishBackupPreview(false);
  });

  document.getElementById('cancelConfirmationButton').addEventListener('click', () => finishConfirmation(false));
  document.getElementById('acceptConfirmationButton').addEventListener('click', () => finishConfirmation(true));
  confirmationDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishConfirmation(false);
  });
  confirmationDialog.addEventListener('click', (event) => {
    if (event.target === confirmationDialog) finishConfirmation(false);
  });

  function openManagement(tabId) {
    managementDialog.showModal();
    if (tabId) activateManagementTab(tabId);
  }

  document.getElementById('openManagementButton').addEventListener('click', () => openManagement());
  document.getElementById('closeManagementButton').addEventListener('click', () => managementDialog.close());
  managementDialog.addEventListener('click', (event) => {
    if (event.target === managementDialog) managementDialog.close();
  });
  managementDialog.querySelectorAll('[data-management-tab]').forEach((tab) => {
    tab.addEventListener('click', () => activateManagementTab(tab.dataset.managementTab));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...managementDialog.querySelectorAll('[data-management-tab]')];
      const currentIndex = tabs.indexOf(tab);
      const targetIndex = event.key === 'Home' ? 0
        : event.key === 'End' ? tabs.length - 1
          : (currentIndex + (event.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length;
      tabs[targetIndex].focus();
      activateManagementTab(tabs[targetIndex].dataset.managementTab);
    });
  });

  function activateManagementTab(panelId) {
    managementDialog.querySelectorAll('[data-management-tab]').forEach((tab) => {
      const selected = tab.dataset.managementTab === panelId;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    managementDialog.querySelectorAll('.management-panel').forEach((panel) => {
      panel.hidden = panel.id !== panelId;
    });
    if (panelId === 'overviewPanel') {
      runSafely(renderAdminOverview, 'Could not load the IndexedDB overview.');
    }
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  async function renderAdminOverview() {
    const container = document.getElementById('overviewMetrics');
    const status = document.getElementById('overviewStatus');
    const centralized = isCentralizedMode();
    container.replaceChildren();
    status.textContent = centralized
      ? 'Reading centralized portfolio records and active defaults…'
      : 'Reading current IndexedDB records…';

    const [projects, learning, sections, entries, assetCount, savedSettings, resume, localSnapshot] = await Promise.all([
      PortfolioStore.listProjects(),
      PortfolioStore.listLearning(),
      PortfolioStore.listSections(),
      PortfolioStore.listSectionEntries(),
      PortfolioStore.countAssets(),
      PortfolioStore.getStoredPortfolioSettings(),
      PortfolioStore.getResume(),
      centralized && PortfolioStore.exportLocalIndexedDbSnapshot
        ? PortfolioStore.exportLocalIndexedDbSnapshot().catch(() => null)
        : Promise.resolve(null)
    ]);

    const seedProjects = Array.isArray(window.PortfolioSeedProjects) ? window.PortfolioSeedProjects : [];
    const usingDefaultProjects = centralized && projects.length === 0 && seedProjects.length > 0;
    const effectiveProjects = usingDefaultProjects ? seedProjects : projects;

    const researchManifest = PortfolioResearch.createManifest(sections, entries);
    const researchEntryIds = new Set(researchManifest.entryIds || []);
    const papers = entries.filter((entry) => researchEntryIds.has(entry.id));
    const countPublished = (records) => records.filter((record) => record.published === true).length;
    const publishedProjects = countPublished(effectiveProjects);
    const publishedLearning = countPublished(learning);
    const publishedSections = countPublished(sections);
    const publishedEntries = countPublished(entries);
    const publishedPapers = countPublished(papers);

    const hasSavedSkills = Boolean(savedSettings && Array.isArray(savedSettings.skills));
    const savedSkillGroups = hasSavedSkills ? savedSettings.skills : [];
    const defaultSkillGroups = Array.isArray(defaultSettings.skills) ? defaultSettings.skills : [];
    const countSkills = (groups) => groups.reduce((count, group) =>
      count + (Array.isArray(group.items) ? group.items.length : 0), 0);
    const savedSkillCount = countSkills(savedSkillGroups);
    const defaultSkillCount = countSkills(defaultSkillGroups);

    const hasSavedExperience = Boolean(savedSettings && Array.isArray(savedSettings.experience));
    const experienceRecords = hasSavedExperience
      ? savedSettings.experience
      : (Array.isArray(defaultSettings.experience) ? defaultSettings.experience : []);
    const hasSavedEducation = Boolean(savedSettings && Array.isArray(savedSettings.education));
    const educationRecords = hasSavedEducation
      ? savedSettings.education
      : (Array.isArray(defaultSettings.education) ? defaultSettings.education : []);

    const academicProfiles = savedSettings && Array.isArray(savedSettings.academicProfiles)
      ? savedSettings.academicProfiles
      : [];
    const extraSocialCount = savedSettings && Array.isArray(savedSettings.extraSocialLinks)
      ? savedSettings.extraSocialLinks.filter((item) => Boolean(String(typeof item === 'string' ? item : (item && item.url) || '').trim())).length
      : 0;
    const configuredSocialLinks = (savedSettings && savedSettings.socialLinks
      ? ['github', 'linkedin'].filter((key) => Boolean(String(savedSettings.socialLinks[key] || '').trim())).length
      : 0) + extraSocialCount;
    const publicContactUrl = savedSettings && savedSettings.contactDetails
      ? String(savedSettings.contactDetails.publicUrl || '').trim()
      : '';

    const resumeMetadata = resume && resume.metadata;
    const resumeAsset = resume && resume.asset;
    const resumeHasRemoteUrl = Boolean(resumeAsset && typeof resumeAsset.url === 'string' && /^https?:\/\//i.test(resumeAsset.url));
    let resumeAvailable = Boolean(
      resumeMetadata &&
      resumeAsset &&
      resumeAsset.type === 'application/pdf' &&
      (resumeHasRemoteUrl || (
        resumeAsset.blob instanceof Blob &&
        resumeAsset.blob.type === 'application/pdf' &&
        resumeAsset.blob.size === resumeMetadata.size
      ))
    );
    if (resumeAvailable && !resumeHasRemoteUrl && resumeAsset.blob instanceof Blob) {
      const header = new Uint8Array(await resumeAsset.blob.slice(0, 1024).arrayBuffer());
      let headerText = '';
      header.forEach((byte) => { headerText += String.fromCharCode(byte); });
      resumeAvailable = headerText.includes('%PDF-');
    }

    const localProjectCount = localSnapshot && Array.isArray(localSnapshot.projects) ? localSnapshot.projects.length : 0;
    const localAssetCount = localSnapshot && Array.isArray(localSnapshot.assets) ? localSnapshot.assets.length : 0;
    const localNote = (count, unit) => centralized && count > 0 ? ` · ${count} ${unit} in local IndexedDB` : '';

    const addMetric = (label, value, detail) => {
      const card = createElement('article', 'overview-metric');
      card.append(
        createElement('h4', '', label),
        createElement('strong', '', String(value)),
        createElement('p', '', detail)
      );
      container.append(card);
    };

    addMetric(
      'Projects',
      effectiveProjects.length,
      usingDefaultProjects
        ? `${publishedProjects} published · ${effectiveProjects.length - publishedProjects} draft (built-in defaults active; 0 saved in centralized DB${localNote(localProjectCount, 'project(s)')})`
        : `${publishedProjects} published · ${effectiveProjects.length - publishedProjects} unpublished (${centralized ? 'centralized DB' : 'IndexedDB'})`
    );
    addMetric('Research papers', papers.length, `${publishedPapers} published · ${papers.length - publishedPapers} drafts (${centralized ? 'centralized DB' : 'IndexedDB'})`);
    addMetric('Dynamic sections', sections.length, `${publishedSections} published · ${sections.length - publishedSections} drafts (${centralized ? 'centralized DB' : 'IndexedDB'})`);
    addMetric('Section entries', entries.length, `${publishedEntries} published · ${entries.length - publishedEntries} drafts (${centralized ? 'centralized DB' : 'IndexedDB'})`);
    addMetric('Learning entries', learning.length, `${publishedLearning} published · ${learning.length - publishedLearning} drafts (${centralized ? 'centralized DB' : 'IndexedDB'})`);
    addMetric(
      'Saved skills',
      hasSavedSkills ? savedSkillCount : defaultSkillCount,
      hasSavedSkills
        ? `${savedSkillGroups.length} saved groups in profile settings.`
        : `${defaultSkillCount} built-in default skills across ${defaultSkillGroups.length} groups active publicly (0 saved overrides).`
    );
    addMetric('Academic profiles', academicProfiles.length, 'Profile URLs saved in portfolio settings.');
    addMetric('Configured social links', configuredSocialLinks, 'GitHub and LinkedIn URLs saved in portfolio settings.');
    addMetric('Public contact URLs', publicContactUrl ? 1 : 0, 'Public contact link saved in Profile settings.');
    addMetric(
      'Experience records',
      experienceRecords.length,
      hasSavedExperience
        ? `${countPublished(experienceRecords)} published in saved settings.`
        : `${experienceRecords.length} built-in default record active publicly (0 saved overrides).`
    );
    addMetric(
      'Education records',
      educationRecords.length,
      hasSavedEducation
        ? `${countPublished(educationRecords)} published in saved settings.`
        : `${educationRecords.length} built-in default records active publicly (0 saved overrides).`
    );
    addMetric('Resume PDFs available', resumeAvailable ? 1 : 0, resumeAvailable ? 'Saved PDF asset verified.' : 'No verified Resume PDF is available.');
    addMetric(
      'Stored assets',
      assetCount,
      centralized
        ? `Images and PDFs in centralized storage${localNote(localAssetCount, 'asset(s)')}.`
        : 'Images and PDFs in the IndexedDB assets store.'
    );

    if (centralized) {
      status.textContent = localProjectCount > 0 || localAssetCount > 0
        ? `Showing centralized backend records and active built-in defaults. Unmigrated local IndexedDB data detected (${localProjectCount} project(s), ${localAssetCount} asset(s)); use Backup & Restore to migrate when ready.`
        : 'Counts reflect centralized backend records alongside active built-in portfolio defaults.';
    } else {
      status.textContent = 'Counts reflect current IndexedDB records. Static public content and built-in defaults are identified above.';
    }
  }

  function flattenTechnologies(technologies) {
    return Object.values(technologies || {}).flatMap((values) => Array.isArray(values) ? values : []);
  }

  function categoryLabel(category) {
    return {
      mobile: 'Mobile Development',
      web: 'Web Development',
      browser: 'Browser Extensions',
      ai: 'AI & Machine Learning',
      research: 'Research Projects'
    }[category] || category;
  }

  async function renderPublicProjects() {
    document.querySelectorAll('#projectsGrid .project-thumbnail').forEach((image) => {
      PortfolioStore.revokeAssetUrl(image.src);
    });
    currentProjects = (await PortfolioStore.listProjects())
      .filter((project) => project.published === true)
      .sort((left, right) => (left.displayOrder || 0) - (right.displayOrder || 0));
    const grid = document.getElementById('projectsGrid');
    const status = document.getElementById('projectsLoadStatus');
    grid.replaceChildren();
    const assetCache = new Map();

    for (const project of currentProjects) {
      const card = createElement('article', 'project-card');
      card.dataset.projectId = project.id;
      card.dataset.categories = (project.categories || []).join(' ');
      card.dataset.searchText = `${project.title} ${project.shortDescription} ${flattenTechnologies(project.technologies).join(' ')}`.toLowerCase();

      const visual = createElement('div', 'project-visual project-visual-managed');
      visual.setAttribute('aria-hidden', 'true');
      const thumbnailId = project.media && project.media.thumbnailAssetId;
      if (thumbnailId) {
        let asset = assetCache.get(thumbnailId);
        if (!asset) {
          asset = await PortfolioStore.getAsset(thumbnailId);
          assetCache.set(thumbnailId, asset || null);
        }
        const thumbUrl = PortfolioStore.resolveAssetUrl(asset);
        if (thumbUrl) {
          const image = createElement('img', 'project-thumbnail');
          image.src = thumbUrl;
          image.alt = '';
          visual.append(image);
        }
      }
      if (!visual.childElementCount) {
        visual.append(createElement('span', 'project-monogram', (project.title || 'P').trim().slice(0, 2).toUpperCase()));
      }
      visual.append(createElement('span', 'visual-label', (project.categories || []).map(categoryLabel).join(' · ') || 'PROJECT'));
      card.append(visual);

      const information = createElement('div', 'project-info');
      information.append(createElement('div', 'project-type', (project.categories || []).map(categoryLabel).join(' · ').toUpperCase()));
      information.append(createElement('h3', '', project.title));
      const description = createElement('p', '', project.shortDescription);
      description.classList.add('managed-project-description');
      information.append(description);

      const tags = createElement('div', 'project-tags');
      flattenTechnologies(project.technologies).slice(0, 8).forEach((technology) => {
        tags.append(createElement('span', '', technology));
      });
      information.append(tags);

      const footer = createElement('div', 'project-footer');
      footer.append(createElement('span', '', project.status));
      const detailsButton = createElement('button', 'detail-button', 'Show More Details');
      detailsButton.type = 'button';
      detailsButton.setAttribute('aria-label', `Show More Details for ${project.title}`);
      detailsButton.addEventListener('click', () => PortfolioUI.openProjectDetails(project.id));
      footer.append(detailsButton);
      information.append(footer);
      card.append(information);
      grid.append(card);
    }

    status.hidden = true;
    if (!currentProjects.length) {
      status.textContent = 'No projects to display.';
      status.hidden = false;
    }
    applyProjectFilter();
    PortfolioUI.setProjects(currentProjects);
  }

  function applyProjectFilter() {
    const query = selectedProjectFilter;
    document.querySelectorAll('#projectsGrid .project-card').forEach((card) => {
      const categories = card.dataset.categories.split(/\s+/);
      card.hidden = query !== 'all' && !categories.includes(query);
    });
  }

  document.querySelectorAll('.filter-button').forEach((button) => {
    button.addEventListener('click', () => {
      selectedProjectFilter = button.dataset.filter;
      document.querySelectorAll('.filter-button').forEach((filterButton) => {
        const selected = filterButton === button;
        filterButton.classList.toggle('is-active', selected);
        filterButton.setAttribute('aria-pressed', String(selected));
      });
      applyProjectFilter();
    });
  });

  window.addEventListener('portfolio:open-project', (event) => {
    runSafely(async () => {
      const project = await PortfolioStore.getProject(event.detail);
      if (!project) throw new Error('That project is not available in local portfolio data.');
      const dialog = document.getElementById('projectDialog');
      document.getElementById('dialogTitle').textContent = project.title;
      document.getElementById('dialogOverview').textContent = project.overview;
      document.getElementById('dialogStatus').textContent = project.status;
      const content = document.getElementById('projectDetailsContent');
      content.replaceChildren();
      const details = project.details || {};
      const headings = {
        problemStatement: 'Problem Statement',
        objective: 'Project Objective',
        roleContributions: 'My Role and Contributions',
        majorFeatures: 'Major Features',
        systemArchitecture: 'System Architecture',
        applicationWorkflow: 'Application Workflow',
        frontendImplementation: 'Frontend Implementation',
        backendImplementation: 'Backend Implementation',
        databaseDesign: 'Database Design',
        apiIntegration: 'API Integration',
        challengesFaced: 'Challenges Faced',
        solutionsImplemented: 'Solutions Implemented',
        keyLearnings: 'Key Learnings',
        futureEnhancements: 'Future Enhancements'
      };
      Object.entries(headings).forEach(([key, title]) => {
        const value = details[key];
        if (!value || (Array.isArray(value) && !value.length)) return;
        const section = createElement('section', 'detail-section');
        section.append(createElement('h3', '', title));
        if (Array.isArray(value)) {
          const list = document.createElement('ul');
          value.forEach((text) => list.append(createElement('li', '', text)));
          section.append(list);
        } else {
          section.append(createElement('p', '', value));
        }
        content.append(section);
      });
      const technologies = document.getElementById('dialogTechnologies');
      technologies.replaceChildren();
      Object.entries(project.technologies || {}).forEach(([category, values]) => {
        if (!Array.isArray(values) || !values.length) return;
        const item = createElement('li', '', `${categoryLabel(category)}: ${values.join(', ')}`);
        technologies.append(item);
      });
      const links = document.getElementById('dialogLinks');
      links.replaceChildren();
      const linkLabels = { github: 'GitHub Repository', demo: 'Live Demo', documentation: 'Documentation' };
      Object.entries(project.links || {}).forEach(([key, url]) => {
        if (!url) return;
        const anchor = createElement('a', 'button button-secondary', linkLabels[key] || key);
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        links.append(anchor);
      });
      links.hidden = !links.childElementCount;
      if (!dialog.open) dialog.showModal();
      document.body.classList.add('dialog-open');
    }, 'Could not open project details.');
  });

  const projectDialog = document.getElementById('projectDialog');
  projectDialog.querySelector('.dialog-close').addEventListener('click', () => projectDialog.close());
  projectDialog.addEventListener('click', (event) => {
    if (event.target === projectDialog) projectDialog.close();
  });
  projectDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    projectDialog.close();
  });
  projectDialog.addEventListener('close', () => document.body.classList.remove('dialog-open'));

  function closeDialogById(dialogId) {
    const dialog = document.getElementById(dialogId);
    if (dialog.open) dialog.close();
  }
  document.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => closeDialogById(button.dataset.closeDialog));
  });
  [projectEditorDialog, learningEditorDialog, document.getElementById('learningDetailsDialog'),
    document.getElementById('photoViewDialog')].forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      dialog.close();
    });
  });

  function splitEntries(value) {
    return value.split(/[,\n]/).map((entry) => entry.trim()).filter(Boolean);
  }

  function validateOptionalUrl(value, label) {
    if (!value) return;
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`${label} must be a valid web URL.`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
      throw new Error(`${label} must use an http or https address.`);
    }
  }

  function validateSectionTarget(value, label) {
    const supportedTargets = new Set(['#about', '#projects', '#services', '#contact']);
    if (!supportedTargets.has(value)) throw new Error(`${label} must use a supported portfolio section.`);
  }

  function appendPreview(container, sourceOrBlob, label, onRemove) {
    const wrapper = createElement('div', 'media-preview-item');
    const image = createElement('img');
    const src = sourceOrBlob instanceof Blob
      ? URL.createObjectURL(sourceOrBlob)
      : PortfolioStore.resolveAssetUrl(sourceOrBlob);
    if (!src) return;
    image.src = src;
    image.alt = label;
    if (src.startsWith('blob:')) projectPreviewUrls.push(src);
    const removeButton = createElement('button', 'media-remove-button', 'Remove');
    removeButton.type = 'button';
    removeButton.setAttribute('aria-label', `Remove ${label}`);
    removeButton.addEventListener('click', onRemove);
    wrapper.append(image, removeButton);
    container.append(wrapper);
  }

  function cleanupProjectPreviewUrls() {
    projectPreviewUrls.forEach((url) => PortfolioStore.revokeAssetUrl(url));
    projectPreviewUrls = [];
  }

  async function renderProjectMediaPreviews(project) {
    cleanupProjectPreviewUrls();
    const thumbnailContainer = document.getElementById('projectThumbnailPreview');
    const screenshotsContainer = document.getElementById('projectScreenshotsPreview');
    thumbnailContainer.replaceChildren();
    screenshotsContainer.replaceChildren();

    if (pendingThumbnail) {
      appendPreview(thumbnailContainer, pendingThumbnail.blob, 'Selected project thumbnail', () => {
        pendingThumbnail = null;
        renderProjectMediaPreviews(project);
      });
    } else if (project.media && project.media.thumbnailAssetId && !removedAssetIds.has(project.media.thumbnailAssetId)) {
      const asset = await PortfolioStore.getAsset(project.media.thumbnailAssetId);
      if (asset) appendPreview(thumbnailContainer, asset, 'Saved project thumbnail', () => {
        removedAssetIds.add(asset.id);
        renderProjectMediaPreviews(project);
      });
    }

    const retainedIds = (project.media && project.media.screenshotAssetIds || [])
      .filter((id) => !removedAssetIds.has(id));
    for (const assetId of retainedIds) {
      const asset = await PortfolioStore.getAsset(assetId);
      if (!asset) continue;
      appendPreview(screenshotsContainer, asset, asset.name || 'Saved project screenshot', () => {
        removedAssetIds.add(assetId);
        renderProjectMediaPreviews(project);
      });
    }
    pendingScreenshots.forEach((file, index) => {
      appendPreview(screenshotsContainer, file.blob, file.name, () => {
        pendingScreenshots.splice(index, 1);
        renderProjectMediaPreviews(project);
      });
    });
  }

  async function openProjectEditor(projectId) {
    cleanupProjectPreviewUrls();
    editingProjectId = projectId || null;
    pendingThumbnail = null;
    pendingScreenshots = [];
    removedAssetIds = new Set();
    projectForm.reset();
    document.getElementById('projectFormError').textContent = '';
    const project = projectId ? await PortfolioStore.getProject(projectId) : null;
    if (projectId && !project) throw new Error('The selected project could not be found.');
    document.getElementById('projectEditorTitle').textContent = project ? 'Edit Project' : 'Add New Project';

    if (project) {
      projectFields.forEach((name) => {
        projectForm.elements[name].value = project[name] || '';
      });
      [...projectForm.elements.categories.options].forEach((option) => {
        option.selected = (project.categories || []).includes(option.value);
      });
      technologyGroups.forEach((group) => {
        projectForm.elements[group].value = (project.technologies && project.technologies[group] || []).join(', ');
      });
      detailFields.forEach((name) => {
        const value = project.details && project.details[name];
        projectForm.elements[name].value = Array.isArray(value) ? value.join('\n') : value || '';
      });
      ['github', 'demo', 'documentation'].forEach((name) => {
        projectForm.elements[name].value = project.links && project.links[name] || '';
      });
      projectForm.elements.featured.checked = project.featured === true;
      projectForm.elements.published.checked = project.published === true;
      projectForm.elements.displayOrder.value = Number.isFinite(project.displayOrder) ? project.displayOrder : 0;
    } else {
      projectForm.elements.categories.options[0].selected = true;
      projectForm.elements.featured.checked = false;
      projectForm.elements.published.checked = false;
      projectForm.elements.displayOrder.value = (await PortfolioStore.listProjects()).length;
    }

    document.getElementById('projectThumbnailInput').value = '';
    document.getElementById('projectScreenshotsInput').value = '';
    await renderProjectMediaPreviews(project || { media: { screenshotAssetIds: [] } });
    projectEditorDialog.showModal();
  }

  document.getElementById('addProjectButton').addEventListener('click', () => {
    runSafely(() => openProjectEditor(null), 'Could not open the project editor.');
  });

  async function readImageFile(file) {
    if (!file) throw new Error('Choose an image file first.');
    if (!fileTypes.has(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      throw new Error('Choose a JPG, PNG, or WebP image.');
    }
    if (file.size > 12 * 1024 * 1024) throw new Error('Images must be 12 MB or smaller before resizing.');

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error('This image could not be decoded. Choose a valid JPG, PNG, or WebP file.');
    }
    const maximumDimension = 1600;
    const scale = Math.min(1, maximumDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      throw new Error('Image resizing is not supported in this browser.');
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.84));
    if (!blob) throw new Error('The selected image could not be resized.');
    return { blob, width: canvas.width, height: canvas.height, name: file.name };
  }

  document.getElementById('projectThumbnailInput').addEventListener('change', () => {
    runSafely(async () => {
      const input = document.getElementById('projectThumbnailInput');
      const file = input.files[0];
      if (!file) return;
      document.getElementById('projectFormError').textContent = '';
      if (window.PortfolioImageCropper) {
        const cropped = await window.PortfolioImageCropper.openCropper(file, {
          kicker: 'PROJECT THUMBNAIL · 16:9 DEFAULT',
          title: file.name,
          defaultAspect: '16:9'
        });
        if (!cropped) {
          input.value = '';
          return;
        }
        pendingThumbnail = cropped;
      } else {
        pendingThumbnail = await readImageFile(file);
      }
      await renderProjectMediaPreviews(editingProjectId ? await PortfolioStore.getProject(editingProjectId) : { media: { screenshotAssetIds: [] } });
    }, 'Could not preview project thumbnail.');
  });

  document.getElementById('projectScreenshotsInput').addEventListener('change', () => {
    runSafely(async () => {
      const input = document.getElementById('projectScreenshotsInput');
      const files = [...input.files];
      if (!files.length) return;
      document.getElementById('projectFormError').textContent = '';
      if (files.length + pendingScreenshots.length > 12) throw new Error('A project can have up to 12 screenshots.');
      if (window.PortfolioImageCropper) {
        let added = 0;
        for (let index = 0; index < files.length; index += 1) {
          const file = files[index];
          const cropped = await window.PortfolioImageCropper.openCropper(file, {
            kicker: files.length > 1 ? `PROJECT SCREENSHOT ${index + 1} OF ${files.length}` : 'PROJECT GALLERY · ORIGINAL DEFAULT',
            title: file.name,
            defaultAspect: 'original'
          });
          if (!cropped) {
            if (added === 0) input.value = '';
            break;
          }
          pendingScreenshots.push(cropped);
          added += 1;
        }
      } else {
        const resized = await Promise.all(files.map(readImageFile));
        pendingScreenshots.push(...resized);
      }
      await renderProjectMediaPreviews(editingProjectId ? await PortfolioStore.getProject(editingProjectId) : { media: { screenshotAssetIds: [] } });
    }, 'Could not preview project screenshots.');
  });

  function readProjectForm() {
    const formData = new FormData(projectForm);
    const categories = [...projectForm.elements.categories.selectedOptions].map((option) => option.value);
    if (!categories.length || categories.some((category) => !allowedCategories.has(category))) {
      throw new Error('Select at least one valid project category.');
    }
    const project = {
      id: editingProjectId || makeId('project'),
      title: formData.get('title').trim(),
      categories,
      shortDescription: formData.get('shortDescription').trim(),
      overview: formData.get('overview').trim(),
      status: formData.get('status').trim(),
      startDate: formData.get('startDate'),
      completionDate: formData.get('completionDate'),
      technologies: {},
      details: {},
      links: {},
      media: { thumbnailAssetId: null, screenshotAssetIds: [] },
      featured: projectForm.elements.featured.checked,
      published: projectForm.elements.published.checked,
      displayOrder: Number(formData.get('displayOrder'))
    };
    if (!Number.isInteger(project.displayOrder) || project.displayOrder < 0) {
      throw new Error('Display order must be a non-negative whole number.');
    }
    technologyGroups.forEach((group) => {
      project.technologies[group] = splitEntries(formData.get(group) || '');
    });
    detailFields.forEach((name) => {
      const value = formData.get(name).trim();
      project.details[name] = name === 'majorFeatures' ? splitEntries(value) : value;
    });
    ['github', 'demo', 'documentation'].forEach((name) => {
      project.links[name] = formData.get(name).trim();
      validateOptionalUrl(project.links[name], `${name} URL`);
    });
    return project;
  }

  projectForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runSafely(async () => {
      const errorElement = document.getElementById('projectFormError');
      errorElement.textContent = '';
      if (!projectForm.reportValidity()) return;
      const project = readProjectForm();
      const previous = editingProjectId ? await PortfolioStore.getProject(editingProjectId) : null;
      const assetsToPut = [];
      const timestamp = new Date().toISOString();
      project.createdAt = previous ? previous.createdAt : timestamp;
      project.updatedAt = timestamp;

      if (pendingThumbnail) {
        if (previous && previous.media && previous.media.thumbnailAssetId) {
          removedAssetIds.add(previous.media.thumbnailAssetId);
        }
        const id = makeId('asset');
        project.media.thumbnailAssetId = id;
        assetsToPut.push({ id, ownerId: project.id, role: 'thumbnail', name: pendingThumbnail.name, type: pendingThumbnail.blob.type, blob: pendingThumbnail.blob });
      } else if (previous && previous.media && previous.media.thumbnailAssetId && !removedAssetIds.has(previous.media.thumbnailAssetId)) {
        project.media.thumbnailAssetId = previous.media.thumbnailAssetId;
      }

      project.media.screenshotAssetIds = [];
      if (previous && previous.media && Array.isArray(previous.media.screenshotAssetIds)) {
        project.media.screenshotAssetIds.push(...previous.media.screenshotAssetIds.filter((id) => !removedAssetIds.has(id)));
      }
      pendingScreenshots.forEach((screenshot) => {
        const id = makeId('asset');
        project.media.screenshotAssetIds.push(id);
        assetsToPut.push({ id, ownerId: project.id, role: 'screenshot', name: screenshot.name, type: screenshot.blob.type, blob: screenshot.blob });
      });

      const submitBtn = projectForm.querySelector('button[type="submit"]');
      await withBusyButton(submitBtn, 'Saving…', async () => {
        await PortfolioStore.saveProject(project, assetsToPut, [...removedAssetIds]);
        await renderPublicProjects();
        await renderManagedProjects();
        cleanupProjectPreviewUrls();
        projectEditorDialog.close();
        showToast(previous ? `Project updated. ${savedWhereLabel()}` : `Project added. ${savedWhereLabel()}`, false);
      });
    }, 'Could not save project.');
  });

  projectEditorDialog.addEventListener('close', () => {
    cleanupProjectPreviewUrls();
    pendingThumbnail = null;
    pendingScreenshots = [];
    removedAssetIds = new Set();
    document.getElementById('projectThumbnailInput').value = '';
    document.getElementById('projectScreenshotsInput').value = '';
  });

  function renderManagedRecord(container, title, subtitle, actions) {
    const row = createElement('article', 'management-record');
    const copy = createElement('div', 'management-record-copy');
    copy.append(createElement('h4', '', title));
    if (subtitle) copy.append(createElement('p', '', subtitle));
    row.append(copy);
    const buttons = createElement('div', 'management-record-actions');
    actions.forEach(({ label, className, action }) => {
      const button = createElement('button', `button ${className || 'button-secondary'}`, label);
      button.type = 'button';
      button.addEventListener('click', action);
      buttons.append(button);
    });
    row.append(buttons);
    container.append(row);
  }

  async function renderManagedProjects() {
    const container = document.getElementById('managedProjects');
    container.replaceChildren();
    const projects = await PortfolioStore.listProjects();
    projects.sort((left, right) => left.title.localeCompare(right.title));
    if (!projects.length) {
      container.append(createElement('p', 'management-empty', 'No projects saved yet.'));
      return;
    }
    projects.forEach((project) => renderManagedRecord(
      container,
      project.title,
      `${project.status} · ${project.published ? 'Published' : 'Draft'} · ${project.featured ? 'Featured' : 'Not featured'} · Order ${project.displayOrder || 0} · ${(project.categories || []).map(categoryLabel).join(', ')}`,
      [
        { label: 'Edit', action: () => runSafely(() => openProjectEditor(project.id), 'Could not edit project.') },
        {
          label: project.published ? 'Unpublish' : 'Publish',
          action: () => runSafely(async () => {
            await PortfolioStore.saveProject({ ...project, published: !project.published, updatedAt: new Date().toISOString() });
            await renderPublicProjects();
            await renderManagedProjects();
            showToast(project.published ? 'Project unpublished.' : 'Project published.', false);
          }, 'Could not change project publication.')
        },
        {
          label: 'Delete',
          className: 'button-danger',
          action: () => runSafely(async () => {
            const confirmed = await requestConfirmation('Delete project?', `Delete “${project.title}” permanently from this browser’s stored data? This cannot be undone.`, 'Delete Project', true);
            if (!confirmed) return;
            await PortfolioStore.deleteProject(project.id);
            await renderPublicProjects();
            await renderManagedProjects();
            showToast('Project deleted from this browser.', false);
          }, 'Could not delete project.')
        }
      ]
    ));
  }

  function readLearningForm() {
    const values = new FormData(learningForm);
    const displayOrder = Number(values.get('displayOrder'));
    if (!Number.isInteger(displayOrder) || displayOrder < 0) {
      throw new Error('Display order must be a non-negative whole number.');
    }
    return {
      id: editingLearningId || makeId('learning'),
      topic: values.get('topic').trim(),
      category: values.get('category').trim(),
      date: values.get('date'),
      concepts: values.get('concepts').trim(),
      exercises: values.get('exercises').trim(),
      problems: values.get('problems').trim(),
      technologies: splitEntries(values.get('technologies') || ''),
      codeUrl: values.get('codeUrl').trim(),
      codeExamples: values.get('codeExamples').trim(),
      whatLearned: values.get('whatLearned').trim(),
      challenges: values.get('challenges').trim(),
      status: values.get('status'),
      displayOrder,
      published: learningForm.elements.published.checked
    };
  }

  async function openLearningEditor(entry) {
    editingLearningId = entry ? entry.id : null;
    learningForm.reset();
    document.getElementById('learningFormError').textContent = '';
    document.getElementById('learningEditorTitle').textContent = entry ? 'Edit Learning Entry' : 'Add Learning Entry';
    if (entry) {
      ['topic', 'category', 'date', 'concepts', 'exercises', 'problems', 'codeUrl', 'codeExamples', 'whatLearned', 'challenges', 'status']
        .forEach((name) => {
          learningForm.elements[name].value = entry[name] || '';
        });
      learningForm.elements.technologies.value = (entry.technologies || []).join(', ');
      learningForm.elements.displayOrder.value = Number.isFinite(entry.displayOrder) ? entry.displayOrder : 0;
      learningForm.elements.published.checked = entry.published === true;
    } else {
      learningForm.elements.displayOrder.value = currentLearningEntries.length;
      learningForm.elements.published.checked = false;
    }
    learningEditorDialog.showModal();
  }

  document.getElementById('addLearningButton').addEventListener('click', () => {
    runSafely(() => openLearningEditor(null), 'Could not open the learning editor.');
  });

  learningForm.addEventListener('submit', (event) => {
    event.preventDefault();
    runSafely(async () => {
      document.getElementById('learningFormError').textContent = '';
      if (!learningForm.reportValidity()) return;
      const entry = readLearningForm();
      if (!learningStatuses.has(entry.status)) throw new Error('Choose a valid learning status.');
      validateOptionalUrl(entry.codeUrl, 'Code / Repository URL');
      const submitBtn = learningForm.querySelector('button[type="submit"]');
      await withBusyButton(submitBtn, 'Saving…', async () => {
        await PortfolioStore.saveLearning(entry);
        await refreshLearningViews();
        learningEditorDialog.close();
        showToast(editingLearningId ? `Learning entry updated. ${savedWhereLabel()}` : `Learning entry saved. ${savedWhereLabel()}`, false);
      });
    }, 'Could not save learning entry.');
  });

  function learningSearchText(entry) {
    return [
      entry.topic, entry.category, entry.concepts, entry.exercises, entry.problems,
      entry.technologies.join(' '), entry.whatLearned, entry.challenges, entry.status
    ].join(' ').toLowerCase();
  }

  function visibleLearningEntries() {
    const search = document.getElementById('learningSearch').value.trim().toLowerCase();
    const category = document.getElementById('learningCategoryFilter').value;
    const status = document.getElementById('learningStatusFilter').value;
    const sort = document.getElementById('learningSort').value;
    return currentLearningEntries
      .filter((entry) => (!search || learningSearchText(entry).includes(search)) &&
        (!category || entry.category === category) && (!status || entry.status === status) &&
        entry.published === true)
      .sort((left, right) => {
        const order = (left.date || '').localeCompare(right.date || '');
        return sort === 'oldest' ? order : -order;
      });
  }

  function renderLearningCards() {
    const container = document.getElementById('learningEntries');
    const empty = document.getElementById('learningEmpty');
    container.replaceChildren();
    const categoryFilter = document.getElementById('learningCategoryFilter');
    const oldCategory = categoryFilter.value;
    const categories = [...new Set(currentLearningEntries.map((entry) => entry.category))].sort();
    categoryFilter.replaceChildren(new Option('All categories', ''));
    categories.forEach((category) => categoryFilter.add(new Option(category, category)));
    if (categories.includes(oldCategory)) categoryFilter.value = oldCategory;
    const entries = visibleLearningEntries();

    empty.hidden = entries.length > 0;
    empty.textContent = currentLearningEntries.length ? 'No entries match those filters.' : 'No learning entries have been added yet.';
    entries.forEach((entry) => {
      const card = createElement('article', 'learning-card');
      card.append(createElement('p', 'learning-card-date', entry.date));
      card.append(createElement('h3', '', entry.topic));
      card.append(createElement('p', 'learning-card-category', entry.category));
      const description = entry.whatLearned || entry.concepts || entry.exercises || 'Details have not been added yet.';
      card.append(createElement('p', 'learning-card-description', description));
      const tech = createElement('div', 'project-tags');
      entry.technologies.forEach((name) => tech.append(createElement('span', '', name)));
      card.append(tech);
      const footer = createElement('div', 'learning-card-footer');
      footer.append(createElement('span', `learning-status status-${entry.status.toLowerCase().replace(/\s/g, '-')}`, entry.status));
      const view = createElement('button', 'detail-button', 'View Details');
      view.type = 'button';
      view.addEventListener('click', () => openLearningDetails(entry, view));
      footer.append(view);
      card.append(footer);
      container.append(card);
    });
  }

  function renderManagedLearning() {
    const container = document.getElementById('managedLearning');
    container.replaceChildren();
    const entries = [...currentLearningEntries].sort((left, right) => (left.displayOrder || 0) - (right.displayOrder || 0));
    if (!entries.length) {
      container.append(createElement('p', 'management-empty', 'No learning entries saved yet.'));
      return;
    }
    entries.forEach((entry) => renderManagedRecord(
      container,
      entry.topic,
      `${entry.category} · ${entry.date} · ${entry.status} · ${entry.published ? 'Published' : 'Draft'} · Order ${entry.displayOrder || 0}`,
      [
        { label: 'View', action: () => openLearningDetails(entry, document.getElementById('addLearningButton')) },
        { label: 'Edit', action: () => runSafely(() => openLearningEditor(entry), 'Could not edit learning entry.') },
        {
          label: entry.published ? 'Unpublish' : 'Publish',
          action: () => runSafely(async () => {
            await PortfolioStore.saveLearning({ ...entry, published: !entry.published, updatedAt: new Date().toISOString() });
            await refreshLearningViews();
            showToast(entry.published ? 'Learning entry unpublished.' : 'Learning entry published.', false);
          }, 'Could not change learning entry publication.')
        },
        {
          label: 'Delete',
          className: 'button-danger',
          action: () => runSafely(async () => {
            const confirmed = await requestConfirmation('Delete learning entry?', `Delete “${entry.topic}” permanently from this browser’s stored data?`, 'Delete Entry', true);
            if (!confirmed) return;
            await PortfolioStore.deleteLearning(entry.id);
            await refreshLearningViews();
            showToast('Learning entry deleted from this browser.', false);
          }, 'Could not delete learning entry.')
        }
      ]
    ));
  }

  function openLearningDetails(entry, returnFocus) {
    learningDetailReturnFocus = returnFocus;
    document.getElementById('learningDetailsTitle').textContent = entry.topic;
    const body = document.getElementById('learningDetailsBody');
    body.replaceChildren();
    const fields = [
      ['Subject / Category', entry.category],
      ['Date', entry.date],
      ['Concepts Learned', entry.concepts],
      ['Practical Exercises Completed', entry.exercises],
      ['Problems Solved', entry.problems],
      ['Technologies Used', entry.technologies.join(', ')],
      ['What I Learned', entry.whatLearned],
      ['Challenges Faced', entry.challenges],
      ['Current Learning Status', entry.status]
    ];
    fields.forEach(([label, value]) => {
      if (!value) return;
      const section = createElement('section', 'detail-section');
      section.append(createElement('h3', '', label));
      section.append(createElement('p', '', value));
      body.append(section);
    });
    if (entry.codeExamples) {
      const section = createElement('section', 'detail-section');
      section.append(createElement('h3', '', 'Code Examples'));
      const pre = createElement('pre', 'learning-code');
      pre.append(createElement('code', '', entry.codeExamples));
      section.append(pre);
      body.append(section);
    }
    if (entry.codeUrl) {
      const anchor = createElement('a', 'button button-secondary', 'Open Code / Repository');
      anchor.href = entry.codeUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      body.append(anchor);
    }
    document.getElementById('learningDetailsDialog').showModal();
  }

  document.getElementById('learningDetailsDialog').addEventListener('close', () => {
    if (learningDetailReturnFocus && learningDetailReturnFocus.isConnected) learningDetailReturnFocus.focus();
  });

  async function refreshLearningViews() {
    currentLearningEntries = await PortfolioStore.listLearning();
    renderLearningCards();
    renderManagedLearning();
  }

  ['learningSearch', 'learningCategoryFilter', 'learningStatusFilter', 'learningSort'].forEach((id) => {
    document.getElementById(id).addEventListener(id === 'learningSearch' ? 'input' : 'change', renderLearningCards);
  });

  function revokeObjectUrl(url) {
    if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
  }

  function setProfilePhoto(assetOrBlob) {
    const photo = document.getElementById('profilePhoto');
    const placeholder = document.getElementById('profilePlaceholder');
    const viewButton = document.getElementById('viewProfilePhotoButton');
    revokeObjectUrl(photo.dataset.objectUrl);
    const url = assetOrBlob instanceof Blob
      ? URL.createObjectURL(assetOrBlob)
      : PortfolioStore.resolveAssetUrl(assetOrBlob);
    if (url) {
      photo.src = url;
      if (url.startsWith('blob:')) photo.dataset.objectUrl = url;
      else delete photo.dataset.objectUrl;
      photo.hidden = false;
      placeholder.hidden = true;
      viewButton.hidden = false;
      viewButton.disabled = false;
    } else {
      photo.removeAttribute('src');
      delete photo.dataset.objectUrl;
      photo.hidden = true;
      placeholder.hidden = false;
      viewButton.hidden = true;
    }
  }

  const HERO_PHOTO_DESKTOP_MIN = 100;
  const HERO_PHOTO_DESKTOP_MAX = 400;
  const HERO_PHOTO_DESKTOP_DEFAULT = Number(defaultSettings.heroPhotoSizeDesktop) || 176;
  const HERO_PHOTO_MOBILE_MIN = 80;
  const HERO_PHOTO_MOBILE_MAX = 350;
  const HERO_PHOTO_MOBILE_DEFAULT = Number(defaultSettings.heroPhotoSizeMobile) || 138;
  let heroPhotoPreviewMode = 'desktop';
  let savedHeroPhotoSizeDesktop = HERO_PHOTO_DESKTOP_DEFAULT;
  let savedHeroPhotoSizeMobile = HERO_PHOTO_MOBILE_DEFAULT;

  function clampHeroPhotoSize(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  function syncHeroPhotoSizePreview() {
    const desktopInput = document.getElementById('heroPhotoSizeDesktopInput');
    const mobileInput = document.getElementById('heroPhotoSizeMobileInput');
    const desktopOutput = document.getElementById('heroPhotoSizeDesktopValue');
    const mobileOutput = document.getElementById('heroPhotoSizeMobileValue');
    const stage = document.getElementById('heroPhotoSizeLiveStage');
    const previewLabel = document.getElementById('heroPhotoSizePreviewLabel');
    const previewImg = document.getElementById('heroPhotoSizePreviewImg');
    const previewPlaceholder = document.getElementById('heroPhotoSizePreviewPlaceholder');
    const desktopBtn = document.getElementById('heroPhotoModeDesktopBtn');
    const mobileBtn = document.getElementById('heroPhotoModeMobileBtn');
    const statusBadge = document.getElementById('heroPhotoSizeStatus');
    if (!desktopInput || !mobileInput || !stage) return;

    const desktopSize = clampHeroPhotoSize(desktopInput.value, HERO_PHOTO_DESKTOP_MIN, HERO_PHOTO_DESKTOP_MAX, HERO_PHOTO_DESKTOP_DEFAULT);
    const mobileSize = clampHeroPhotoSize(mobileInput.value, HERO_PHOTO_MOBILE_MIN, HERO_PHOTO_MOBILE_MAX, HERO_PHOTO_MOBILE_DEFAULT);

    if (desktopOutput) desktopOutput.textContent = `${desktopSize}px`;
    if (mobileOutput) mobileOutput.textContent = `${mobileSize}px`;

    const activeSize = heroPhotoPreviewMode === 'mobile' ? mobileSize : desktopSize;
    stage.dataset.previewMode = heroPhotoPreviewMode;
    stage.style.setProperty('--preview-photo-size', `${activeSize}px`);

    if (previewLabel) {
      previewLabel.textContent = heroPhotoPreviewMode === 'mobile'
        ? `Mobile: ${mobileSize}px`
        : `Desktop: ${desktopSize}px`;
    }

    if (desktopBtn) {
      const isDesktop = heroPhotoPreviewMode === 'desktop';
      desktopBtn.classList.toggle('is-active', isDesktop);
      desktopBtn.setAttribute('aria-pressed', String(isDesktop));
    }
    if (mobileBtn) {
      const isMobile = heroPhotoPreviewMode === 'mobile';
      mobileBtn.classList.toggle('is-active', isMobile);
      mobileBtn.setAttribute('aria-pressed', String(isMobile));
    }

    const mainPhoto = document.getElementById('profilePhoto');
    const hasPhoto = Boolean(mainPhoto && mainPhoto.getAttribute('src') && !mainPhoto.hidden);
    if (previewImg && previewPlaceholder) {
      if (hasPhoto) {
        if (previewImg.src !== mainPhoto.src) previewImg.src = mainPhoto.src;
        previewImg.hidden = false;
        previewPlaceholder.hidden = true;
      } else {
        previewImg.removeAttribute('src');
        previewImg.hidden = true;
        previewPlaceholder.hidden = false;
      }
    }

    if (statusBadge) {
      const isDirty = desktopSize !== savedHeroPhotoSizeDesktop || mobileSize !== savedHeroPhotoSizeMobile;
      statusBadge.classList.toggle('is-dirty', isDirty);
      statusBadge.classList.toggle('is-saved', !isDirty);
      statusBadge.textContent = isDirty
        ? `Unsaved: Desktop ${desktopSize}px · Mobile ${mobileSize}px`
        : `Saved: Desktop ${savedHeroPhotoSizeDesktop}px · Mobile ${savedHeroPhotoSizeMobile}px`;
    }
  }

  function applyHeroPhotoSizeSettings(settings) {
    const profileSettings = { ...defaultSettings, ...(settings || {}) };
    savedHeroPhotoSizeDesktop = clampHeroPhotoSize(
      profileSettings.heroPhotoSizeDesktop,
      HERO_PHOTO_DESKTOP_MIN,
      HERO_PHOTO_DESKTOP_MAX,
      HERO_PHOTO_DESKTOP_DEFAULT
    );
    savedHeroPhotoSizeMobile = clampHeroPhotoSize(
      profileSettings.heroPhotoSizeMobile,
      HERO_PHOTO_MOBILE_MIN,
      HERO_PHOTO_MOBILE_MAX,
      HERO_PHOTO_MOBILE_DEFAULT
    );
    const desktopInput = document.getElementById('heroPhotoSizeDesktopInput');
    const mobileInput = document.getElementById('heroPhotoSizeMobileInput');
    if (desktopInput) desktopInput.value = String(savedHeroPhotoSizeDesktop);
    if (mobileInput) mobileInput.value = String(savedHeroPhotoSizeMobile);
    syncHeroPhotoSizePreview();
  }

  async function renderProfilePhoto() {
    const asset = await PortfolioStore.getProfilePhoto();
    setProfilePhoto(asset || null);
    const preview = document.getElementById('managerPhotoCurrent');
    const viewButton = document.getElementById('viewSavedPhotoButton');
    const deleteButton = document.getElementById('deleteProfilePhotoButton');
    preview.replaceChildren();
    if (asset) {
      const image = createElement('img');
      image.src = document.getElementById('profilePhoto').src;
      image.alt = 'Currently saved profile photo';
      preview.append(image, createElement('span', '', asset.name || 'Saved profile photo'));
      viewButton.disabled = false;
      deleteButton.disabled = false;
    } else {
      preview.append(createElement('span', 'photo-placeholder', 'KN'), createElement('span', '', 'No profile photo saved'));
      viewButton.disabled = true;
      deleteButton.disabled = true;
    }
    syncHeroPhotoSizePreview();
  }

  const CONTACT_WIDTH_DESKTOP_MIN = 140;
  const CONTACT_WIDTH_DESKTOP_MAX = 420;
  const CONTACT_WIDTH_DESKTOP_DEFAULT = Number(defaultSettings.contactPhotoWidthDesktop) || 200;
  const CONTACT_HEIGHT_DESKTOP_MIN = 140;
  const CONTACT_HEIGHT_DESKTOP_MAX = 480;
  const CONTACT_HEIGHT_DESKTOP_DEFAULT = Number(defaultSettings.contactPhotoHeightDesktop) || 200;
  const CONTACT_WIDTH_MOBILE_MIN = 120;
  const CONTACT_WIDTH_MOBILE_MAX = 360;
  const CONTACT_WIDTH_MOBILE_DEFAULT = Number(defaultSettings.contactPhotoWidthMobile) || 168;
  const CONTACT_HEIGHT_MOBILE_MIN = 120;
  const CONTACT_HEIGHT_MOBILE_MAX = 420;
  const CONTACT_HEIGHT_MOBILE_DEFAULT = Number(defaultSettings.contactPhotoHeightMobile) || 168;
  const CONTACT_POS_MIN = 0;
  const CONTACT_POS_MAX = 100;
  const CONTACT_POS_X_DESKTOP_DEFAULT = Number.isFinite(Number(defaultSettings.contactPhotoPosXDesktop)) ? Number(defaultSettings.contactPhotoPosXDesktop) : 50;
  const CONTACT_POS_Y_DESKTOP_DEFAULT = Number.isFinite(Number(defaultSettings.contactPhotoPosYDesktop)) ? Number(defaultSettings.contactPhotoPosYDesktop) : 50;
  const CONTACT_POS_X_MOBILE_DEFAULT = Number.isFinite(Number(defaultSettings.contactPhotoPosXMobile)) ? Number(defaultSettings.contactPhotoPosXMobile) : 50;
  const CONTACT_POS_Y_MOBILE_DEFAULT = Number.isFinite(Number(defaultSettings.contactPhotoPosYMobile)) ? Number(defaultSettings.contactPhotoPosYMobile) : 50;
  const DEFAULT_CONTACT_CARD_ORDER = Array.isArray(defaultSettings.contactCardOrder) && defaultSettings.contactCardOrder.length === 4
    ? [...defaultSettings.contactCardOrder]
    : ['image', 'name', 'designation', 'social'];
  const DEFAULT_CONTACT_NAME_ALIGN = defaultSettings.contactNameAlign || 'left';
  const DEFAULT_CONTACT_DESIGNATION_ALIGN = defaultSettings.contactDesignationAlign || 'left';
  const DEFAULT_CONTACT_SOCIAL_ALIGN = defaultSettings.contactSocialAlign || 'left';
  let contactPhotoPreviewMode = 'desktop';
  let savedContactWidthDesktop = CONTACT_WIDTH_DESKTOP_DEFAULT;
  let savedContactHeightDesktop = CONTACT_HEIGHT_DESKTOP_DEFAULT;
  let savedContactWidthMobile = CONTACT_WIDTH_MOBILE_DEFAULT;
  let savedContactHeightMobile = CONTACT_HEIGHT_MOBILE_DEFAULT;
  let savedContactPosXDesktop = CONTACT_POS_X_DESKTOP_DEFAULT;
  let savedContactPosYDesktop = CONTACT_POS_Y_DESKTOP_DEFAULT;
  let savedContactPosXMobile = CONTACT_POS_X_MOBILE_DEFAULT;
  let savedContactPosYMobile = CONTACT_POS_Y_MOBILE_DEFAULT;
  let savedContactCardOrder = [...DEFAULT_CONTACT_CARD_ORDER];
  let savedContactNameAlign = DEFAULT_CONTACT_NAME_ALIGN;
  let savedContactDesignationAlign = DEFAULT_CONTACT_DESIGNATION_ALIGN;
  let savedContactSocialAlign = DEFAULT_CONTACT_SOCIAL_ALIGN;
  let draftContactCardOrder = [...DEFAULT_CONTACT_CARD_ORDER];
  let draftContactNameAlign = DEFAULT_CONTACT_NAME_ALIGN;
  let draftContactDesignationAlign = DEFAULT_CONTACT_DESIGNATION_ALIGN;
  let draftContactSocialAlign = DEFAULT_CONTACT_SOCIAL_ALIGN;

  function normalizeContactOrder(rawOrder) {
    const allowed = ['image', 'name', 'designation', 'social'];
    if (Array.isArray(rawOrder) && rawOrder.length === 4 && allowed.every((k) => rawOrder.includes(k))) {
      return [...rawOrder];
    }
    return [...DEFAULT_CONTACT_CARD_ORDER];
  }

  function normalizeContactContentAlign(value, fallback = 'left') {
    return ['left', 'center', 'right'].includes(value) ? value : fallback;
  }

  function createContactPreviewPill(platformId, labelText) {
    const pill = createElement('span', 'contact-preview-pill');
    if (platformId) pill.dataset.platform = platformId;
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('aria-hidden', 'true');
    if (platformId === 'github') {
      const path = document.createElementNS(svgNs, 'path');
      path.setAttribute('fill', 'currentColor');
      path.setAttribute('d', 'M12 2C6.475 2 2 6.475 2 12a10.01 10.01 0 0 0 6.838 9.488c.5.087.687-.213.687-.476 0-.237-.012-1.024-.012-1.862-2.513.462-3.163-.613-3.363-1.175a3.64 3.64 0 0 0-1.025-1.413c-.35-.187-.85-.65-.012-.662a2 2 0 0 1 1.537 1.025 2.137 2.137 0 0 0 2.913.825 2.16 2.16 0 0 1 .637-1.337c-2.225-.25-4.55-1.113-4.55-4.938 0-1.088.387-1.987 1.025-2.687-.1-.25-.45-1.275.1-2.65 0 0 .837-.263 2.75 1.025a9.42 9.42 0 0 1 5 0c1.912-1.3 2.75-1.025 2.75-1.025.55 1.375.2 2.4.1 2.65.637.7 1.025 1.587 1.025 2.687 0 3.838-2.338 4.688-4.563 4.938.363.312.675.912.675 1.85 0 1.337-.012 2.412-.012 2.75 0 .262.187.575.687.475A10.01 10.01 0 0 0 22 12c0-5.525-4.475-10-10-10z');
      svg.append(path);
    } else if (platformId === 'linkedin') {
      const path = document.createElementNS(svgNs, 'path');
      path.setAttribute('fill', 'currentColor');
      path.setAttribute('d', 'M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19M18.5 18.5V13.2A3.26 3.26 0 0 0 15.24 9.94C14.39 9.94 13.4 10.46 12.92 11.24V10.13H10.13V18.5H12.92V13.57C12.92 12.8 13.54 12.17 14.31 12.17A1.4 1.4 0 0 1 15.71 13.57V18.5H18.5M6.88 8.56A1.68 1.68 0 0 0 8.56 6.88C8.56 5.95 7.81 5.19 6.88 5.19A1.69 1.69 0 0 0 5.19 6.88C5.19 7.81 5.95 8.56 6.88 8.56M8.27 18.5V10.13H5.5V18.5H8.27Z');
      svg.append(path);
    } else {
      const circle = document.createElementNS(svgNs, 'circle');
      circle.setAttribute('cx', '12');
      circle.setAttribute('cy', '12');
      circle.setAttribute('r', '9');
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke', 'currentColor');
      circle.setAttribute('stroke-width', '1.8');
      svg.append(circle);
    }
    pill.append(svg, createElement('span', '', labelText));
    return pill;
  }

  function syncContactPhotoSizePreview() {
    const wDesktopInput = document.getElementById('contactPhotoWidthDesktopInput');
    const hDesktopInput = document.getElementById('contactPhotoHeightDesktopInput');
    const wMobileInput = document.getElementById('contactPhotoWidthMobileInput');
    const hMobileInput = document.getElementById('contactPhotoHeightMobileInput');
    const xDesktopInput = document.getElementById('contactPhotoPosXDesktopInput');
    const yDesktopInput = document.getElementById('contactPhotoPosYDesktopInput');
    const xMobileInput = document.getElementById('contactPhotoPosXMobileInput');
    const yMobileInput = document.getElementById('contactPhotoPosYMobileInput');
    const xDesktopNumber = document.getElementById('contactPhotoPosXDesktopNumber');
    const yDesktopNumber = document.getElementById('contactPhotoPosYDesktopNumber');
    const xMobileNumber = document.getElementById('contactPhotoPosXMobileNumber');
    const yMobileNumber = document.getElementById('contactPhotoPosYMobileNumber');
    const wDesktopOutput = document.getElementById('contactPhotoWidthDesktopValue');
    const hDesktopOutput = document.getElementById('contactPhotoHeightDesktopValue');
    const wMobileOutput = document.getElementById('contactPhotoWidthMobileValue');
    const hMobileOutput = document.getElementById('contactPhotoHeightMobileValue');
    const stage = document.getElementById('contactPhotoSizeLiveStage');
    const previewLabel = document.getElementById('contactPhotoSizePreviewLabel');
    const previewImg = document.getElementById('contactPhotoSizePreviewImg');
    const previewPlaceholder = document.getElementById('contactPhotoSizePreviewPlaceholder');
    const desktopBtn = document.getElementById('contactPhotoModeDesktopBtn');
    const mobileBtn = document.getElementById('contactPhotoModeMobileBtn');
    const statusBadge = document.getElementById('contactPhotoSizeStatus');
    const positionBadge = document.getElementById('contactPhotoPositionStatus');
    if (!wDesktopInput || !hDesktopInput || !wMobileInput || !hMobileInput || !stage) return;

    const wDesktop = clampHeroPhotoSize(wDesktopInput.value, CONTACT_WIDTH_DESKTOP_MIN, CONTACT_WIDTH_DESKTOP_MAX, CONTACT_WIDTH_DESKTOP_DEFAULT);
    const hDesktop = clampHeroPhotoSize(hDesktopInput.value, CONTACT_HEIGHT_DESKTOP_MIN, CONTACT_HEIGHT_DESKTOP_MAX, CONTACT_HEIGHT_DESKTOP_DEFAULT);
    const wMobile = clampHeroPhotoSize(wMobileInput.value, CONTACT_WIDTH_MOBILE_MIN, CONTACT_WIDTH_MOBILE_MAX, CONTACT_WIDTH_MOBILE_DEFAULT);
    const hMobile = clampHeroPhotoSize(hMobileInput.value, CONTACT_HEIGHT_MOBILE_MIN, CONTACT_HEIGHT_MOBILE_MAX, CONTACT_HEIGHT_MOBILE_DEFAULT);

    const posXDesktop = xDesktopInput
      ? clampHeroPhotoSize(xDesktopInput.value, CONTACT_POS_MIN, CONTACT_POS_MAX, CONTACT_POS_X_DESKTOP_DEFAULT)
      : savedContactPosXDesktop;
    const posYDesktop = yDesktopInput
      ? clampHeroPhotoSize(yDesktopInput.value, CONTACT_POS_MIN, CONTACT_POS_MAX, CONTACT_POS_Y_DESKTOP_DEFAULT)
      : savedContactPosYDesktop;
    const posXMobile = xMobileInput
      ? clampHeroPhotoSize(xMobileInput.value, CONTACT_POS_MIN, CONTACT_POS_MAX, CONTACT_POS_X_MOBILE_DEFAULT)
      : savedContactPosXMobile;
    const posYMobile = yMobileInput
      ? clampHeroPhotoSize(yMobileInput.value, CONTACT_POS_MIN, CONTACT_POS_MAX, CONTACT_POS_Y_MOBILE_DEFAULT)
      : savedContactPosYMobile;

    if (wDesktopOutput) wDesktopOutput.textContent = `${wDesktop}px`;
    if (hDesktopOutput) hDesktopOutput.textContent = `${hDesktop}px`;
    if (wMobileOutput) wMobileOutput.textContent = `${wMobile}px`;
    if (hMobileOutput) hMobileOutput.textContent = `${hMobile}px`;
    if (xDesktopNumber && Number(xDesktopNumber.value) !== posXDesktop) xDesktopNumber.value = String(posXDesktop);
    if (yDesktopNumber && Number(yDesktopNumber.value) !== posYDesktop) yDesktopNumber.value = String(posYDesktop);
    if (xMobileNumber && Number(xMobileNumber.value) !== posXMobile) xMobileNumber.value = String(posXMobile);
    if (yMobileNumber && Number(yMobileNumber.value) !== posYMobile) yMobileNumber.value = String(posYMobile);

    const activeValues = {
      'x-desktop': posXDesktop,
      'y-desktop': posYDesktop,
      'x-mobile': posXMobile,
      'y-mobile': posYMobile
    };
    document.querySelectorAll('.contact-pos-preset-btn').forEach((button) => {
      const target = button.dataset.posTarget;
      const presetVal = Number(button.dataset.posValue);
      button.classList.toggle('is-active', activeValues[target] === presetVal);
    });

    const isMobileMode = contactPhotoPreviewMode === 'mobile';
    const activeWidth = isMobileMode ? wMobile : wDesktop;
    const activeHeight = isMobileMode ? hMobile : hDesktop;
    const activeAvatarSize = isMobileMode
      ? clampHeroPhotoSize(Math.min(wMobile, hMobile), 100, 220, 168)
      : clampHeroPhotoSize(Math.min(wDesktop, hDesktop), 120, 260, 200);
    const activePosX = isMobileMode ? posXMobile : posXDesktop;
    const activePosY = isMobileMode ? posYMobile : posYDesktop;
    const alignToFlex = { left: 'flex-start', center: 'center', right: 'flex-end' };
    stage.dataset.previewMode = contactPhotoPreviewMode;
    stage.style.setProperty('--preview-contact-avatar-size', `${activeAvatarSize}px`);
    stage.style.setProperty('--preview-contact-width', `${activeWidth}px`);
    stage.style.setProperty('--preview-contact-height', `${activeHeight}px`);
    stage.style.setProperty('--preview-contact-pos-x', `${activePosX}%`);
    stage.style.setProperty('--preview-contact-pos-x-ratio', (activePosX / 100).toFixed(4));
    stage.style.setProperty('--preview-contact-pos-y', `${activePosY}%`);
    stage.style.setProperty('--preview-contact-image-order', String(draftContactCardOrder.indexOf('image') + 1));
    stage.style.setProperty('--preview-contact-name-order', String(draftContactCardOrder.indexOf('name') + 1));
    stage.style.setProperty('--preview-contact-designation-order', String(draftContactCardOrder.indexOf('designation') + 1));
    stage.style.setProperty('--preview-contact-social-order', String(draftContactCardOrder.indexOf('social') + 1));
    stage.style.setProperty('--preview-contact-name-align', draftContactNameAlign);
    stage.style.setProperty('--preview-contact-name-justify', alignToFlex[draftContactNameAlign]);
    stage.style.setProperty('--preview-contact-designation-align', draftContactDesignationAlign);
    stage.style.setProperty('--preview-contact-designation-justify', alignToFlex[draftContactDesignationAlign]);
    stage.style.setProperty('--preview-contact-social-justify', alignToFlex[draftContactSocialAlign]);

    const alignStateMap = {
      name: draftContactNameAlign,
      designation: draftContactDesignationAlign,
      social: draftContactSocialAlign
    };
    document.querySelectorAll('[data-contact-align-target]').forEach((button) => {
      const target = button.dataset.contactAlignTarget;
      const val = button.dataset.contactAlignValue;
      button.classList.toggle('is-active', alignStateMap[target] === val);
    });
    document.querySelectorAll('[data-contact-move-target]').forEach((button) => {
      const target = button.dataset.contactMoveTarget;
      const dir = button.dataset.contactMoveDir;
      const idx = draftContactCardOrder.indexOf(target);
      button.disabled = (dir === 'up' && idx <= 0) || (dir === 'down' && idx >= draftContactCardOrder.length - 1);
    });
    const describeSlot = (key, align) => {
      const idx = draftContactCardOrder.indexOf(key);
      const imageIdx = draftContactCardOrder.indexOf('image');
      const alignLabel = align.charAt(0).toUpperCase() + align.slice(1);
      const rel = idx < imageIdx ? 'Above image' : 'Below image';
      return `${alignLabel} · Slot #${idx + 1} (${rel})`;
    };
    const nameLayoutSummary = document.getElementById('contactNameLayoutSummary');
    const designationLayoutSummary = document.getElementById('contactDesignationLayoutSummary');
    const socialLayoutSummary = document.getElementById('contactSocialLayoutSummary');
    if (nameLayoutSummary) nameLayoutSummary.textContent = describeSlot('name', draftContactNameAlign);
    if (designationLayoutSummary) designationLayoutSummary.textContent = describeSlot('designation', draftContactDesignationAlign);
    if (socialLayoutSummary) socialLayoutSummary.textContent = describeSlot('social', draftContactSocialAlign);

    const contentLayoutBadge = document.getElementById('contactContentLayoutStatus');
    if (contentLayoutBadge) {
      const layoutDirty = draftContactNameAlign !== savedContactNameAlign
        || draftContactDesignationAlign !== savedContactDesignationAlign
        || draftContactSocialAlign !== savedContactSocialAlign
        || draftContactCardOrder.join(',') !== savedContactCardOrder.join(',');
      contentLayoutBadge.classList.toggle('is-dirty', layoutDirty);
      contentLayoutBadge.classList.toggle('is-saved', !layoutDirty);
      contentLayoutBadge.textContent = layoutDirty ? 'Unsaved layout changes' : 'Saved layout';
    }

    const settingsForm = document.getElementById('settingsForm');
    const previewCardName = document.getElementById('contactPreviewCardName');
    const previewCardCaption = document.getElementById('contactPreviewCardCaption');
    const previewCardLinks = document.getElementById('contactPreviewCardLinks');
    if (previewCardName) {
      const formName = settingsForm && settingsForm.elements.name ? settingsForm.elements.name.value.trim() : '';
      previewCardName.textContent = formName || defaultSettings.name || 'Koppala Naveen';
    }
    if (previewCardCaption) {
      const formCaption = settingsForm && settingsForm.elements.profileCaption ? settingsForm.elements.profileCaption.value.trim() : '';
      previewCardCaption.textContent = formCaption || defaultSettings.profileCaption || 'SOFTWARE · MOBILE · LEARNING';
    }
    if (previewCardLinks) {
      const pills = [];
      const gh = settingsForm && settingsForm.elements.github ? settingsForm.elements.github.value.trim() : '';
      const li = settingsForm && settingsForm.elements.linkedin ? settingsForm.elements.linkedin.value.trim() : '';
      const pubUrl = settingsForm && settingsForm.elements.publicUrl ? settingsForm.elements.publicUrl.value.trim() : '';
      const pubLabel = settingsForm && settingsForm.elements.publicContactLabel ? settingsForm.elements.publicContactLabel.value.trim() : '';
      if (gh) pills.push(createContactPreviewPill('github', 'GitHub'));
      if (li) pills.push(createContactPreviewPill('linkedin', 'LinkedIn'));
      if (pubUrl) pills.push(createContactPreviewPill('website', pubLabel || 'Public link'));
      if (!pills.length) {
        pills.push(createContactPreviewPill('github', 'GitHub'), createContactPreviewPill('linkedin', 'LinkedIn'));
      }
      previewCardLinks.replaceChildren(...pills);
    }

    if (previewLabel) {
      previewLabel.textContent = isMobileMode
        ? `Mobile: ${activeAvatarSize}px circle · Pos ${posXMobile}% ${posYMobile}%`
        : `Desktop: ${activeAvatarSize}px circle · Pos ${posXDesktop}% ${posYDesktop}%`;
    }

    if (desktopBtn) {
      desktopBtn.classList.toggle('is-active', !isMobileMode);
      desktopBtn.setAttribute('aria-pressed', String(!isMobileMode));
    }
    if (mobileBtn) {
      mobileBtn.classList.toggle('is-active', isMobileMode);
      mobileBtn.setAttribute('aria-pressed', String(isMobileMode));
    }

    const previewFrame = document.getElementById('contactPhotoSizePreviewFrame');
    if (previewImg && previewPlaceholder) {
      if (contactPhotoSavedUrl) {
        if (previewImg.src !== contactPhotoSavedUrl) previewImg.src = contactPhotoSavedUrl;
        previewImg.hidden = false;
        previewPlaceholder.hidden = true;
        if (previewFrame) previewFrame.classList.add('has-contact-image');
      } else {
        previewImg.removeAttribute('src');
        previewImg.hidden = true;
        previewPlaceholder.hidden = false;
        if (previewFrame) previewFrame.classList.remove('has-contact-image');
      }
    }

    if (statusBadge) {
      const isDirty = wDesktop !== savedContactWidthDesktop ||
        hDesktop !== savedContactHeightDesktop ||
        wMobile !== savedContactWidthMobile ||
        hMobile !== savedContactHeightMobile;
      statusBadge.classList.toggle('is-dirty', isDirty);
      statusBadge.classList.toggle('is-saved', !isDirty);
      statusBadge.textContent = isDirty
        ? `Unsaved: Desktop ${wDesktop}×${hDesktop} · Mobile ${wMobile}×${hMobile}`
        : `Saved: Desktop ${savedContactWidthDesktop}×${savedContactHeightDesktop} · Mobile ${savedContactWidthMobile}×${savedContactHeightMobile}`;
    }

    if (positionBadge) {
      const posDirty = posXDesktop !== savedContactPosXDesktop ||
        posYDesktop !== savedContactPosYDesktop ||
        posXMobile !== savedContactPosXMobile ||
        posYMobile !== savedContactPosYMobile;
      positionBadge.classList.toggle('is-dirty', posDirty);
      positionBadge.classList.toggle('is-saved', !posDirty);
      positionBadge.textContent = posDirty
        ? `Unsaved: Desktop ${posXDesktop}% ${posYDesktop}% · Mobile ${posXMobile}% ${posYMobile}%`
        : `Saved: Desktop ${savedContactPosXDesktop}% ${savedContactPosYDesktop}% · Mobile ${savedContactPosXMobile}% ${savedContactPosYMobile}%`;
    }
  }

  function applyContactPhotoSizeSettings(settings) {
    const profileSettings = { ...defaultSettings, ...(settings || {}) };
    savedContactWidthDesktop = clampHeroPhotoSize(
      profileSettings.contactPhotoWidthDesktop,
      CONTACT_WIDTH_DESKTOP_MIN,
      CONTACT_WIDTH_DESKTOP_MAX,
      CONTACT_WIDTH_DESKTOP_DEFAULT
    );
    savedContactHeightDesktop = clampHeroPhotoSize(
      profileSettings.contactPhotoHeightDesktop,
      CONTACT_HEIGHT_DESKTOP_MIN,
      CONTACT_HEIGHT_DESKTOP_MAX,
      CONTACT_HEIGHT_DESKTOP_DEFAULT
    );
    savedContactWidthMobile = clampHeroPhotoSize(
      profileSettings.contactPhotoWidthMobile,
      CONTACT_WIDTH_MOBILE_MIN,
      CONTACT_WIDTH_MOBILE_MAX,
      CONTACT_WIDTH_MOBILE_DEFAULT
    );
    savedContactHeightMobile = clampHeroPhotoSize(
      profileSettings.contactPhotoHeightMobile,
      CONTACT_HEIGHT_MOBILE_MIN,
      CONTACT_HEIGHT_MOBILE_MAX,
      CONTACT_HEIGHT_MOBILE_DEFAULT
    );
    const wDesktopInput = document.getElementById('contactPhotoWidthDesktopInput');
    const hDesktopInput = document.getElementById('contactPhotoHeightDesktopInput');
    const wMobileInput = document.getElementById('contactPhotoWidthMobileInput');
    const hMobileInput = document.getElementById('contactPhotoHeightMobileInput');
    if (wDesktopInput) wDesktopInput.value = String(savedContactWidthDesktop);
    if (hDesktopInput) hDesktopInput.value = String(savedContactHeightDesktop);
    if (wMobileInput) wMobileInput.value = String(savedContactWidthMobile);
    if (hMobileInput) hMobileInput.value = String(savedContactHeightMobile);
    syncContactPhotoSizePreview();
  }

  function applyContactPhotoPositionSettings(settings) {
    const profileSettings = { ...defaultSettings, ...(settings || {}) };
    savedContactPosXDesktop = clampHeroPhotoSize(
      profileSettings.contactPhotoPosXDesktop,
      CONTACT_POS_MIN,
      CONTACT_POS_MAX,
      CONTACT_POS_X_DESKTOP_DEFAULT
    );
    savedContactPosYDesktop = clampHeroPhotoSize(
      profileSettings.contactPhotoPosYDesktop,
      CONTACT_POS_MIN,
      CONTACT_POS_MAX,
      CONTACT_POS_Y_DESKTOP_DEFAULT
    );
    savedContactPosXMobile = clampHeroPhotoSize(
      profileSettings.contactPhotoPosXMobile,
      CONTACT_POS_MIN,
      CONTACT_POS_MAX,
      CONTACT_POS_X_MOBILE_DEFAULT
    );
    savedContactPosYMobile = clampHeroPhotoSize(
      profileSettings.contactPhotoPosYMobile,
      CONTACT_POS_MIN,
      CONTACT_POS_MAX,
      CONTACT_POS_Y_MOBILE_DEFAULT
    );
    const xDesktopInput = document.getElementById('contactPhotoPosXDesktopInput');
    const yDesktopInput = document.getElementById('contactPhotoPosYDesktopInput');
    const xMobileInput = document.getElementById('contactPhotoPosXMobileInput');
    const yMobileInput = document.getElementById('contactPhotoPosYMobileInput');
    if (xDesktopInput) xDesktopInput.value = String(savedContactPosXDesktop);
    if (yDesktopInput) yDesktopInput.value = String(savedContactPosYDesktop);
    if (xMobileInput) xMobileInput.value = String(savedContactPosXMobile);
    if (yMobileInput) yMobileInput.value = String(savedContactPosYMobile);
    syncContactPhotoSizePreview();
  }

  function applyContactContentLayoutSettings(settings) {
    const profileSettings = { ...defaultSettings, ...(settings || {}) };
    savedContactCardOrder = normalizeContactOrder(profileSettings.contactCardOrder);
    savedContactNameAlign = normalizeContactContentAlign(profileSettings.contactNameAlign, DEFAULT_CONTACT_NAME_ALIGN);
    savedContactDesignationAlign = normalizeContactContentAlign(profileSettings.contactDesignationAlign, DEFAULT_CONTACT_DESIGNATION_ALIGN);
    savedContactSocialAlign = normalizeContactContentAlign(profileSettings.contactSocialAlign, DEFAULT_CONTACT_SOCIAL_ALIGN);
    draftContactCardOrder = [...savedContactCardOrder];
    draftContactNameAlign = savedContactNameAlign;
    draftContactDesignationAlign = savedContactDesignationAlign;
    draftContactSocialAlign = savedContactSocialAlign;
    syncContactPhotoSizePreview();
  }

  async function renderContactPhoto() {
    const asset = await PortfolioStore.getContactPhoto();
    revokeObjectUrl(contactPhotoSavedUrl);
    contactPhotoSavedUrl = PortfolioStore.resolveAssetUrl(asset);
    const preview = document.getElementById('managerContactPhotoCurrent');
    const viewButton = document.getElementById('viewSavedContactPhotoButton');
    const deleteButton = document.getElementById('deleteContactPhotoButton');
    if (!preview) return;
    preview.replaceChildren();
    if (contactPhotoSavedUrl) {
      const image = createElement('img');
      image.src = contactPhotoSavedUrl;
      image.alt = 'Currently saved Contact section image';
      preview.append(image, createElement('span', '', asset.name || 'Saved Contact image'));
      if (viewButton) viewButton.disabled = false;
      if (deleteButton) deleteButton.disabled = false;
    } else {
      preview.append(
        createElement('span', 'photo-placeholder', 'KN'),
        createElement('span', '', 'No independent Contact image saved (shows placeholder on Contact card)')
      );
      if (viewButton) viewButton.disabled = true;
      if (deleteButton) deleteButton.disabled = true;
    }
    syncContactPhotoSizePreview();
  }

  function appendAdditionalSocialRow(entry) {
    const list = document.getElementById('additionalSocialLinksList');
    if (!list) return;
    const row = createElement('div', 'additional-social-row');
    const urlInput = document.createElement('input');
    urlInput.type = 'url';
    urlInput.placeholder = 'https://instagram.com/... or https://kaggle.com/...';
    urlInput.setAttribute('aria-label', 'Social profile URL');
    urlInput.value = typeof entry === 'string' ? entry : (entry && entry.url) || '';

    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.maxLength = 80;
    labelInput.placeholder = 'Optional custom label (auto-detected if blank)';
    labelInput.setAttribute('aria-label', 'Optional social profile label');
    labelInput.value = typeof entry === 'object' && entry ? (entry.label || '') : '';

    const removeBtn = createElement('button', 'button button-danger', 'Remove');
    removeBtn.type = 'button';
    removeBtn.addEventListener('click', () => {
      row.remove();
      syncContactPhotoSizePreview();
    });
    urlInput.addEventListener('input', syncContactPhotoSizePreview);
    row.append(urlInput, labelInput, removeBtn);
    list.append(row);
  }

  function renderAdditionalSocialLinks(entries) {
    const list = document.getElementById('additionalSocialLinksList');
    if (!list) return;
    list.replaceChildren();
    (Array.isArray(entries) ? entries : []).forEach((item) => appendAdditionalSocialRow(item));
  }

  const addSocialLinkBtn = document.getElementById('addAdditionalSocialLinkButton');
  if (addSocialLinkBtn) {
    addSocialLinkBtn.addEventListener('click', () => appendAdditionalSocialRow({ url: '', label: '' }));
  }

  function renderSettingsForm(settings) {
    const form = document.getElementById('settingsForm');
    const profileSettings = { ...defaultSettings, ...(settings || {}) };
    applyHeroPhotoSizeSettings(profileSettings);
    applyContactPhotoSizeSettings(profileSettings);
    applyContactPhotoPositionSettings(profileSettings);
    applyContactContentLayoutSettings(profileSettings);
    form.elements.name.value = profileSettings.name || '';
    form.elements.professionalTitle.value = profileSettings.professionalTitle || '';
    form.elements.heroKicker.value = profileSettings.heroKicker || '';
    form.elements.heroEyebrow.value = profileSettings.heroEyebrow || '';
    form.elements.heroIntroduction.value = profileSettings.heroIntroduction || '';
    form.elements.heroProjectsLabel.value = profileSettings.heroProjectsLabel || '';
    form.elements.heroProjectsHref.value = profileSettings.heroProjectsHref || '#projects';
    form.elements.heroContactLabel.value = profileSettings.heroContactLabel || '';
    form.elements.heroContactHref.value = profileSettings.heroContactHref || '#contact';
    form.elements.heroResumeLabel.value = profileSettings.heroResumeLabel || '';
    form.elements.profileCaption.value = profileSettings.profileCaption || '';
    if (form.elements.seoTitle) form.elements.seoTitle.value = profileSettings.seoTitle || '';
    form.elements.metaDescription.value = profileSettings.metaDescription || '';
    form.elements.aboutHeadingPrimary.value = profileSettings.aboutHeadingPrimary || '';
    form.elements.aboutHeadingAccent.value = profileSettings.aboutHeadingAccent || '';
    form.elements.aboutLead.value = profileSettings.aboutLead || '';
    form.elements.aboutParagraphs.value = Array.isArray(profileSettings.aboutParagraphs)
      ? profileSettings.aboutParagraphs.join('\n')
      : '';
    form.elements.aboutTags.value = Array.isArray(profileSettings.aboutTags)
      ? profileSettings.aboutTags.join(', ')
      : '';
    form.elements.contactHeading.value = profileSettings.contactHeading || '';
    form.elements.contactCopy.value = profileSettings.contactCopy || '';
    form.elements.github.value = profileSettings.socialLinks && profileSettings.socialLinks.github || '';
    form.elements.linkedin.value = profileSettings.socialLinks && profileSettings.socialLinks.linkedin || '';
    renderAdditionalSocialLinks(profileSettings.extraSocialLinks);
    form.elements.publicUrl.value = profileSettings.contactDetails && profileSettings.contactDetails.publicUrl || '';
    form.elements.publicContactLabel.value = profileSettings.publicContactLabel || '';
    syncContactPhotoSizePreview();
  }

  document.getElementById('settingsForm').addEventListener('submit', (event) => {
    event.preventDefault();
    runSafely(async () => {
      const form = event.currentTarget;
      if (!form.reportValidity()) return;
      const previous = await PortfolioStore.getPortfolioSettings();
      const values = new FormData(form);
      const github = String(values.get('github') || '').trim();
      const linkedin = String(values.get('linkedin') || '').trim();
      const publicUrl = String(values.get('publicUrl') || '').trim();
      const heroProjectsHref = String(values.get('heroProjectsHref') || '');
      const heroContactHref = String(values.get('heroContactHref') || '');
      validateOptionalUrl(github, 'GitHub URL');
      validateOptionalUrl(linkedin, 'LinkedIn URL');
      validateOptionalUrl(publicUrl, 'Public contact URL');
      validateSectionTarget(heroProjectsHref, 'Projects CTA destination');
      validateSectionTarget(heroContactHref, 'Contact CTA destination');
      const aboutParagraphs = String(values.get('aboutParagraphs') || '')
        .split(/\r?\n/)
        .map((paragraph) => paragraph.trim())
        .filter(Boolean);
      const aboutTags = splitEntries(String(values.get('aboutTags') || ''));
      const extraSocialLinks = [];
      document.querySelectorAll('#additionalSocialLinksList .additional-social-row').forEach((row, index) => {
        const inputs = row.querySelectorAll('input');
        const rawUrl = inputs[0] ? inputs[0].value.trim() : '';
        const customLabel = inputs[1] ? inputs[1].value.trim() : '';
        if (!rawUrl) return;
        validateOptionalUrl(rawUrl, `Additional social link #${index + 1}`);
        extraSocialLinks.push(customLabel ? { url: rawUrl, label: customLabel } : { url: rawUrl });
      });
      const submitBtn = form.querySelector('button[type="submit"]');
      const statusEl = document.getElementById('settingsFormStatus');
      if (statusEl) statusEl.textContent = 'Saving profile settings…';
      await withBusyButton(submitBtn, 'Saving…', async () => {
        await PortfolioStore.savePortfolioSettings({
          ...previous,
          name: String(values.get('name') || '').trim(),
          professionalTitle: String(values.get('professionalTitle') || '').trim(),
          heroKicker: String(values.get('heroKicker') || '').trim(),
          heroEyebrow: String(values.get('heroEyebrow') || '').trim(),
          heroIntroduction: String(values.get('heroIntroduction') || '').trim(),
          heroProjectsLabel: String(values.get('heroProjectsLabel') || '').trim(),
          heroProjectsHref,
          heroContactLabel: String(values.get('heroContactLabel') || '').trim(),
          heroContactHref,
          heroResumeLabel: String(values.get('heroResumeLabel') || '').trim(),
          profileCaption: String(values.get('profileCaption') || '').trim(),
          seoTitle: String(values.get('seoTitle') || '').trim(),
          metaDescription: String(values.get('metaDescription') || '').trim(),
          aboutHeadingPrimary: String(values.get('aboutHeadingPrimary') || '').trim(),
          aboutHeadingAccent: String(values.get('aboutHeadingAccent') || '').trim(),
          aboutLead: String(values.get('aboutLead') || '').trim(),
          aboutParagraphs,
          aboutTags,
          contactHeading: String(values.get('contactHeading') || '').trim(),
          contactCopy: String(values.get('contactCopy') || '').trim(),
          socialLinks: { ...(previous.socialLinks || {}), github, linkedin },
          extraSocialLinks,
          publicContactLabel: String(values.get('publicContactLabel') || '').trim(),
          contactDetails: { ...(previous.contactDetails || {}), publicUrl }
        });
        if (statusEl) statusEl.textContent = `Profile settings ${savedWhereLabel().toLowerCase()}`;
        showToast(`Profile settings ${savedWhereLabel().toLowerCase()}`, false);
      });
    }, 'Could not save profile settings.');
  });

  document.getElementById('cancelSettingsButton').addEventListener('click', () => {
    runSafely(async () => {
      renderSettingsForm(await PortfolioStore.getPortfolioSettings());
      document.getElementById('settingsFormStatus').textContent = 'Unsaved profile edits discarded.';
    }, 'Could not reload profile settings.');
  });

  const profilePhotoInput = document.getElementById('profilePhotoInput');
  document.getElementById('uploadProfilePhotoButton').addEventListener('click', () => profilePhotoInput.click());
  profilePhotoInput.addEventListener('change', () => {
    runSafely(async () => {
      const file = profilePhotoInput.files[0];
      if (!file) return;
      const result = window.PortfolioImageCropper
        ? await window.PortfolioImageCropper.openCropper(file, {
            kicker: 'PROFILE PHOTO · 1:1 SQUARE DEFAULT',
            title: file.name,
            defaultAspect: '1:1',
            maxOutputEdge: 800,
            preferWebp: true,
            quality: 0.88
          })
        : await readImageFile(file);
      if (!result) {
        profilePhotoInput.value = '';
        return;
      }
      photoPreviewBlob = result.blob;
      photoPreviewName = result.name || file.name;
      const preview = document.getElementById('profilePhotoPreview');
      revokeObjectUrl(preview.dataset.objectUrl);
      preview.src = URL.createObjectURL(photoPreviewBlob);
      preview.dataset.objectUrl = preview.src;
      document.getElementById('profilePhotoFileName').textContent = `${photoPreviewName} · cropped to ${result.width} × ${result.height}`;
      document.getElementById('profilePhotoPending').hidden = false;
    }, 'Could not prepare profile photo.');
  });

  document.getElementById('cancelProfilePhotoButton').addEventListener('click', () => {
    document.getElementById('profilePhotoPending').hidden = true;
    const preview = document.getElementById('profilePhotoPreview');
    revokeObjectUrl(preview.dataset.objectUrl);
    preview.removeAttribute('src');
    delete preview.dataset.objectUrl;
    photoPreviewBlob = null;
    photoPreviewName = '';
    profilePhotoInput.value = '';
  });

  document.getElementById('saveProfilePhotoButton').addEventListener('click', (event) => {
    const saveBtn = event.currentTarget;
    runSafely(async () => {
      if (!photoPreviewBlob) throw new Error('Choose and preview a photo before saving.');
      await withBusyButton(saveBtn, 'Uploading…', async () => {
        await PortfolioStore.saveProfilePhoto({
          id: makeId('profile-photo'),
          ownerId: 'profile',
          role: 'profile-photo',
          name: photoPreviewName || (profilePhotoInput.files[0] ? profilePhotoInput.files[0].name : 'profile.webp'),
          type: photoPreviewBlob.type,
          blob: photoPreviewBlob
        });
        await renderProfilePhoto();
        document.getElementById('cancelProfilePhotoButton').click();
        showToast(`Profile photo ${savedWhereLabel().toLowerCase()}`, false);
      });
    }, 'Could not save profile photo.');
  });

  function openProfilePhotoViewer() {
    const photo = document.getElementById('profilePhoto');
    if (!photo.src) return;
    const full = document.getElementById('fullProfilePhoto');
    full.alt = 'Saved Hero profile photo';
    full.src = photo.src;
    document.getElementById('photoViewDialog').showModal();
  }

  document.getElementById('viewProfilePhotoButton').addEventListener('click', openProfilePhotoViewer);
  document.getElementById('viewSavedPhotoButton').addEventListener('click', openProfilePhotoViewer);
  document.getElementById('photoViewDialog').addEventListener('close', () => {
    document.getElementById('fullProfilePhoto').removeAttribute('src');
  });
  document.getElementById('deleteProfilePhotoButton').addEventListener('click', () => {
    runSafely(async () => {
      const confirmed = await requestConfirmation('Delete profile photo?', 'Delete the saved profile photo from this browser and restore the KN initials placeholder?', 'Delete Photo', true);
      if (!confirmed) return;
      await PortfolioStore.deleteProfilePhoto();
      await renderProfilePhoto();
      showToast('Profile photo deleted. The KN initials placeholder is restored.', false);
    }, 'Could not delete profile photo.');
  });

  const heroDesktopInput = document.getElementById('heroPhotoSizeDesktopInput');
  const heroMobileInput = document.getElementById('heroPhotoSizeMobileInput');
  const heroDesktopModeBtn = document.getElementById('heroPhotoModeDesktopBtn');
  const heroMobileModeBtn = document.getElementById('heroPhotoModeMobileBtn');
  const saveHeroPhotoSizeBtn = document.getElementById('saveHeroPhotoSizeButton');
  const resetHeroPhotoSizeBtn = document.getElementById('resetHeroPhotoSizeButton');

  if (heroDesktopInput) {
    heroDesktopInput.addEventListener('input', () => {
      heroPhotoPreviewMode = 'desktop';
      syncHeroPhotoSizePreview();
    });
  }

  if (heroMobileInput) {
    heroMobileInput.addEventListener('input', () => {
      heroPhotoPreviewMode = 'mobile';
      syncHeroPhotoSizePreview();
    });
  }

  if (heroDesktopModeBtn) {
    heroDesktopModeBtn.addEventListener('click', () => {
      heroPhotoPreviewMode = 'desktop';
      syncHeroPhotoSizePreview();
    });
  }

  if (heroMobileModeBtn) {
    heroMobileModeBtn.addEventListener('click', () => {
      heroPhotoPreviewMode = 'mobile';
      syncHeroPhotoSizePreview();
    });
  }

  if (resetHeroPhotoSizeBtn) {
    resetHeroPhotoSizeBtn.addEventListener('click', () => {
      if (heroDesktopInput) heroDesktopInput.value = String(HERO_PHOTO_DESKTOP_DEFAULT);
      if (heroMobileInput) heroMobileInput.value = String(HERO_PHOTO_MOBILE_DEFAULT);
      syncHeroPhotoSizePreview();
      const statusBadge = document.getElementById('heroPhotoSizeStatus');
      const needsSave = savedHeroPhotoSizeDesktop !== HERO_PHOTO_DESKTOP_DEFAULT
        || savedHeroPhotoSizeMobile !== HERO_PHOTO_MOBILE_DEFAULT;
      if (statusBadge && needsSave) {
        statusBadge.textContent = `Reset preview (${HERO_PHOTO_DESKTOP_DEFAULT}px / ${HERO_PHOTO_MOBILE_DEFAULT}px) — click Save Settings to apply`;
      } else if (statusBadge) {
        statusBadge.textContent = `Default values active (${HERO_PHOTO_DESKTOP_DEFAULT}px / ${HERO_PHOTO_MOBILE_DEFAULT}px)`;
      }
      showToast('Hero photo sizes reset to defaults. Click Save Settings to persist.', false);
    });
  }

  if (saveHeroPhotoSizeBtn) {
    saveHeroPhotoSizeBtn.addEventListener('click', () => {
      runSafely(async () => {
        const heroPhotoSizeDesktop = clampHeroPhotoSize(
          heroDesktopInput ? heroDesktopInput.value : HERO_PHOTO_DESKTOP_DEFAULT,
          HERO_PHOTO_DESKTOP_MIN,
          HERO_PHOTO_DESKTOP_MAX,
          HERO_PHOTO_DESKTOP_DEFAULT
        );
        const heroPhotoSizeMobile = clampHeroPhotoSize(
          heroMobileInput ? heroMobileInput.value : HERO_PHOTO_MOBILE_DEFAULT,
          HERO_PHOTO_MOBILE_MIN,
          HERO_PHOTO_MOBILE_MAX,
          HERO_PHOTO_MOBILE_DEFAULT
        );
        await withBusyButton(saveHeroPhotoSizeBtn, 'Saving…', async () => {
          const previous = await PortfolioStore.getPortfolioSettings();
          await PortfolioStore.savePortfolioSettings({
            ...previous,
            heroPhotoSizeDesktop,
            heroPhotoSizeMobile
          });
          applyHeroPhotoSizeSettings({
            ...previous,
            heroPhotoSizeDesktop,
            heroPhotoSizeMobile
          });
          showToast(`Hero photo display sizes ${savedWhereLabel().toLowerCase()}`, false);
        });
      }, 'Could not save Hero photo display sizes.');
    });
  }

  const contactPhotoInput = document.getElementById('contactPhotoInput');
  const uploadContactPhotoButton = document.getElementById('uploadContactPhotoButton');
  const cancelContactPhotoButton = document.getElementById('cancelContactPhotoButton');
  const saveContactPhotoButton = document.getElementById('saveContactPhotoButton');
  const viewSavedContactPhotoButton = document.getElementById('viewSavedContactPhotoButton');
  const deleteContactPhotoButton = document.getElementById('deleteContactPhotoButton');

  if (uploadContactPhotoButton && contactPhotoInput) {
    uploadContactPhotoButton.addEventListener('click', () => contactPhotoInput.click());
  }

  if (contactPhotoInput) {
    contactPhotoInput.addEventListener('change', () => {
      runSafely(async () => {
        const file = contactPhotoInput.files[0];
        if (!file) return;
        const result = window.PortfolioImageCropper
          ? await window.PortfolioImageCropper.openCropper(file, {
              kicker: 'CONTACT SECTION IMAGE',
              title: file.name,
              defaultAspect: 'original',
              maxOutputEdge: 960,
              preferWebp: true,
              quality: 0.88
            })
          : await readImageFile(file);
        if (!result) {
          contactPhotoInput.value = '';
          return;
        }
        contactPhotoPreviewBlob = result.blob;
        contactPhotoPreviewName = result.name || file.name;
        const preview = document.getElementById('contactPhotoPreview');
        revokeObjectUrl(preview.dataset.objectUrl);
        preview.src = URL.createObjectURL(contactPhotoPreviewBlob);
        preview.dataset.objectUrl = preview.src;
        document.getElementById('contactPhotoFileName').textContent = `${contactPhotoPreviewName} · cropped to ${result.width} × ${result.height}`;
        document.getElementById('contactPhotoPending').hidden = false;
      }, 'Could not prepare Contact section image.');
    });
  }

  if (cancelContactPhotoButton) {
    cancelContactPhotoButton.addEventListener('click', () => {
      document.getElementById('contactPhotoPending').hidden = true;
      const preview = document.getElementById('contactPhotoPreview');
      revokeObjectUrl(preview.dataset.objectUrl);
      preview.removeAttribute('src');
      delete preview.dataset.objectUrl;
      contactPhotoPreviewBlob = null;
      contactPhotoPreviewName = '';
      if (contactPhotoInput) contactPhotoInput.value = '';
    });
  }

  if (saveContactPhotoButton) {
    saveContactPhotoButton.addEventListener('click', () => {
      runSafely(async () => {
        if (!contactPhotoPreviewBlob) throw new Error('Choose and crop a Contact image before saving.');
        await withBusyButton(saveContactPhotoButton, 'Uploading…', async () => {
          await PortfolioStore.saveContactPhoto({
            id: makeId('contact-photo'),
            ownerId: 'contact',
            role: 'contact-photo',
            name: contactPhotoPreviewName || (contactPhotoInput && contactPhotoInput.files[0] ? contactPhotoInput.files[0].name : 'contact.webp'),
            type: contactPhotoPreviewBlob.type,
            blob: contactPhotoPreviewBlob
          });
          await renderContactPhoto();
          if (cancelContactPhotoButton) cancelContactPhotoButton.click();
          showToast(`Contact section image ${savedWhereLabel().toLowerCase()}`, false);
        });
      }, 'Could not save Contact section image.');
    });
  }

  if (viewSavedContactPhotoButton) {
    viewSavedContactPhotoButton.addEventListener('click', () => {
      if (!contactPhotoSavedUrl) return;
      const full = document.getElementById('fullProfilePhoto');
      full.alt = 'Saved Contact section image';
      full.src = contactPhotoSavedUrl;
      document.getElementById('photoViewDialog').showModal();
    });
  }

  if (deleteContactPhotoButton) {
    deleteContactPhotoButton.addEventListener('click', () => {
      runSafely(async () => {
        const confirmed = await requestConfirmation(
          'Delete Contact image?',
          'Delete the saved Contact section image from this browser and restore the Contact card placeholder? Your Hero profile photo will not be changed.',
          'Delete Contact Image',
          true
        );
        if (!confirmed) return;
        await PortfolioStore.deleteContactPhoto();
        await renderContactPhoto();
        showToast('Contact section image deleted. The placeholder is restored without affecting the Hero photo.', false);
      }, 'Could not delete Contact section image.');
    });
  }

  const contactWidthDesktopInput = document.getElementById('contactPhotoWidthDesktopInput');
  const contactHeightDesktopInput = document.getElementById('contactPhotoHeightDesktopInput');
  const contactWidthMobileInput = document.getElementById('contactPhotoWidthMobileInput');
  const contactHeightMobileInput = document.getElementById('contactPhotoHeightMobileInput');
  const contactDesktopModeBtn = document.getElementById('contactPhotoModeDesktopBtn');
  const contactMobileModeBtn = document.getElementById('contactPhotoModeMobileBtn');
  const saveContactPhotoSizeBtn = document.getElementById('saveContactPhotoSizeButton');
  const resetContactPhotoSizeBtn = document.getElementById('resetContactPhotoSizeButton');

  [contactWidthDesktopInput, contactHeightDesktopInput].forEach((input) => {
    if (!input) return;
    input.addEventListener('input', () => {
      contactPhotoPreviewMode = 'desktop';
      syncContactPhotoSizePreview();
    });
  });

  [contactWidthMobileInput, contactHeightMobileInput].forEach((input) => {
    if (!input) return;
    input.addEventListener('input', () => {
      contactPhotoPreviewMode = 'mobile';
      syncContactPhotoSizePreview();
    });
  });

  if (contactDesktopModeBtn) {
    contactDesktopModeBtn.addEventListener('click', () => {
      contactPhotoPreviewMode = 'desktop';
      syncContactPhotoSizePreview();
    });
  }

  if (contactMobileModeBtn) {
    contactMobileModeBtn.addEventListener('click', () => {
      contactPhotoPreviewMode = 'mobile';
      syncContactPhotoSizePreview();
    });
  }

  if (resetContactPhotoSizeBtn) {
    resetContactPhotoSizeBtn.addEventListener('click', () => {
      if (contactWidthDesktopInput) contactWidthDesktopInput.value = String(CONTACT_WIDTH_DESKTOP_DEFAULT);
      if (contactHeightDesktopInput) contactHeightDesktopInput.value = String(CONTACT_HEIGHT_DESKTOP_DEFAULT);
      if (contactWidthMobileInput) contactWidthMobileInput.value = String(CONTACT_WIDTH_MOBILE_DEFAULT);
      if (contactHeightMobileInput) contactHeightMobileInput.value = String(CONTACT_HEIGHT_MOBILE_DEFAULT);
      syncContactPhotoSizePreview();
      const statusBadge = document.getElementById('contactPhotoSizeStatus');
      const needsSave = savedContactWidthDesktop !== CONTACT_WIDTH_DESKTOP_DEFAULT ||
        savedContactHeightDesktop !== CONTACT_HEIGHT_DESKTOP_DEFAULT ||
        savedContactWidthMobile !== CONTACT_WIDTH_MOBILE_DEFAULT ||
        savedContactHeightMobile !== CONTACT_HEIGHT_MOBILE_DEFAULT;
      if (statusBadge && needsSave) {
        statusBadge.textContent = `Reset preview (${CONTACT_WIDTH_DESKTOP_DEFAULT}×${CONTACT_HEIGHT_DESKTOP_DEFAULT} / ${CONTACT_WIDTH_MOBILE_DEFAULT}×${CONTACT_HEIGHT_MOBILE_DEFAULT}) — click Save Settings to apply`;
      } else if (statusBadge) {
        statusBadge.textContent = `Default values active (${CONTACT_WIDTH_DESKTOP_DEFAULT}×${CONTACT_HEIGHT_DESKTOP_DEFAULT} / ${CONTACT_WIDTH_MOBILE_DEFAULT}×${CONTACT_HEIGHT_MOBILE_DEFAULT})`;
      }
      showToast('Contact image sizes reset to defaults. Click Save Settings to persist.', false);
    });
  }

  if (saveContactPhotoSizeBtn) {
    saveContactPhotoSizeBtn.addEventListener('click', () => {
      runSafely(async () => {
        const contactPhotoWidthDesktop = clampHeroPhotoSize(
          contactWidthDesktopInput ? contactWidthDesktopInput.value : CONTACT_WIDTH_DESKTOP_DEFAULT,
          CONTACT_WIDTH_DESKTOP_MIN,
          CONTACT_WIDTH_DESKTOP_MAX,
          CONTACT_WIDTH_DESKTOP_DEFAULT
        );
        const contactPhotoHeightDesktop = clampHeroPhotoSize(
          contactHeightDesktopInput ? contactHeightDesktopInput.value : CONTACT_HEIGHT_DESKTOP_DEFAULT,
          CONTACT_HEIGHT_DESKTOP_MIN,
          CONTACT_HEIGHT_DESKTOP_MAX,
          CONTACT_HEIGHT_DESKTOP_DEFAULT
        );
        const contactPhotoWidthMobile = clampHeroPhotoSize(
          contactWidthMobileInput ? contactWidthMobileInput.value : CONTACT_WIDTH_MOBILE_DEFAULT,
          CONTACT_WIDTH_MOBILE_MIN,
          CONTACT_WIDTH_MOBILE_MAX,
          CONTACT_WIDTH_MOBILE_DEFAULT
        );
        const contactPhotoHeightMobile = clampHeroPhotoSize(
          contactHeightMobileInput ? contactHeightMobileInput.value : CONTACT_HEIGHT_MOBILE_DEFAULT,
          CONTACT_HEIGHT_MOBILE_MIN,
          CONTACT_HEIGHT_MOBILE_MAX,
          CONTACT_HEIGHT_MOBILE_DEFAULT
        );
        await withBusyButton(saveContactPhotoSizeBtn, 'Saving…', async () => {
          const previous = await PortfolioStore.getPortfolioSettings();
          await PortfolioStore.savePortfolioSettings({
            ...previous,
            contactPhotoWidthDesktop,
            contactPhotoHeightDesktop,
            contactPhotoWidthMobile,
            contactPhotoHeightMobile
          });
          applyContactPhotoSizeSettings({
            ...previous,
            contactPhotoWidthDesktop,
            contactPhotoHeightDesktop,
            contactPhotoWidthMobile,
            contactPhotoHeightMobile
          });
          showToast(`Contact image display sizes ${savedWhereLabel().toLowerCase()}`, false);
        });
      }, 'Could not save Contact image display sizes.');
    });
  }

  const posXDesktopInput = document.getElementById('contactPhotoPosXDesktopInput');
  const posYDesktopInput = document.getElementById('contactPhotoPosYDesktopInput');
  const posXMobileInput = document.getElementById('contactPhotoPosXMobileInput');
  const posYMobileInput = document.getElementById('contactPhotoPosYMobileInput');
  const posXDesktopNumber = document.getElementById('contactPhotoPosXDesktopNumber');
  const posYDesktopNumber = document.getElementById('contactPhotoPosYDesktopNumber');
  const posXMobileNumber = document.getElementById('contactPhotoPosXMobileNumber');
  const posYMobileNumber = document.getElementById('contactPhotoPosYMobileNumber');
  const centerContactPosBtn = document.getElementById('centerContactPhotoPositionButton');
  const resetContactPosBtn = document.getElementById('resetContactPhotoPositionButton');
  const cancelContactPosBtn = document.getElementById('cancelContactPhotoPositionButton');
  const saveContactPosBtn = document.getElementById('saveContactPhotoPositionButton');

  function bindContactPosPair(rangeEl, numberEl, mode, fallback) {
    if (rangeEl) {
      rangeEl.addEventListener('input', () => {
        contactPhotoPreviewMode = mode;
        const val = clampHeroPhotoSize(rangeEl.value, CONTACT_POS_MIN, CONTACT_POS_MAX, fallback);
        if (numberEl) numberEl.value = String(val);
        syncContactPhotoSizePreview();
      });
    }
    if (numberEl) {
      const handleNumber = () => {
        contactPhotoPreviewMode = mode;
        const val = clampHeroPhotoSize(numberEl.value, CONTACT_POS_MIN, CONTACT_POS_MAX, fallback);
        if (rangeEl) rangeEl.value = String(val);
        if (numberEl.value !== '' && document.activeElement !== numberEl) numberEl.value = String(val);
        syncContactPhotoSizePreview();
      };
      numberEl.addEventListener('input', handleNumber);
      numberEl.addEventListener('change', () => {
        const val = clampHeroPhotoSize(numberEl.value, CONTACT_POS_MIN, CONTACT_POS_MAX, fallback);
        numberEl.value = String(val);
        if (rangeEl) rangeEl.value = String(val);
        contactPhotoPreviewMode = mode;
        syncContactPhotoSizePreview();
      });
    }
  }

  bindContactPosPair(posXDesktopInput, posXDesktopNumber, 'desktop', CONTACT_POS_X_DESKTOP_DEFAULT);
  bindContactPosPair(posYDesktopInput, posYDesktopNumber, 'desktop', CONTACT_POS_Y_DESKTOP_DEFAULT);
  bindContactPosPair(posXMobileInput, posXMobileNumber, 'mobile', CONTACT_POS_X_MOBILE_DEFAULT);
  bindContactPosPair(posYMobileInput, posYMobileNumber, 'mobile', CONTACT_POS_Y_MOBILE_DEFAULT);

  document.querySelectorAll('.contact-pos-preset-btn').forEach((button) => {
    button.addEventListener('click', () => {
      const target = button.dataset.posTarget;
      const val = clampHeroPhotoSize(button.dataset.posValue, CONTACT_POS_MIN, CONTACT_POS_MAX, 50);
      if (target === 'x-desktop') {
        if (posXDesktopInput) posXDesktopInput.value = String(val);
        if (posXDesktopNumber) posXDesktopNumber.value = String(val);
        contactPhotoPreviewMode = 'desktop';
      } else if (target === 'y-desktop') {
        if (posYDesktopInput) posYDesktopInput.value = String(val);
        if (posYDesktopNumber) posYDesktopNumber.value = String(val);
        contactPhotoPreviewMode = 'desktop';
      } else if (target === 'x-mobile') {
        if (posXMobileInput) posXMobileInput.value = String(val);
        if (posXMobileNumber) posXMobileNumber.value = String(val);
        contactPhotoPreviewMode = 'mobile';
      } else if (target === 'y-mobile') {
        if (posYMobileInput) posYMobileInput.value = String(val);
        if (posYMobileNumber) posYMobileNumber.value = String(val);
        contactPhotoPreviewMode = 'mobile';
      }
      syncContactPhotoSizePreview();
    });
  });

  if (centerContactPosBtn) {
    centerContactPosBtn.addEventListener('click', () => {
      if (contactPhotoPreviewMode === 'mobile') {
        if (posXMobileInput) posXMobileInput.value = '50';
        if (posYMobileInput) posYMobileInput.value = '50';
        if (posXMobileNumber) posXMobileNumber.value = '50';
        if (posYMobileNumber) posYMobileNumber.value = '50';
        showToast('Mobile Contact image position centered (50% 50%). Click Save Position to persist.', false);
      } else {
        if (posXDesktopInput) posXDesktopInput.value = '50';
        if (posYDesktopInput) posYDesktopInput.value = '50';
        if (posXDesktopNumber) posXDesktopNumber.value = '50';
        if (posYDesktopNumber) posYDesktopNumber.value = '50';
        showToast('Desktop Contact image position centered (50% 50%). Click Save Position to persist.', false);
      }
      syncContactPhotoSizePreview();
    });
  }

  if (resetContactPosBtn) {
    resetContactPosBtn.addEventListener('click', () => {
      if (posXDesktopInput) posXDesktopInput.value = String(CONTACT_POS_X_DESKTOP_DEFAULT);
      if (posYDesktopInput) posYDesktopInput.value = String(CONTACT_POS_Y_DESKTOP_DEFAULT);
      if (posXDesktopNumber) posXDesktopNumber.value = String(CONTACT_POS_X_DESKTOP_DEFAULT);
      if (posYDesktopNumber) posYDesktopNumber.value = String(CONTACT_POS_Y_DESKTOP_DEFAULT);
      if (posXMobileInput) posXMobileInput.value = String(CONTACT_POS_X_MOBILE_DEFAULT);
      if (posYMobileInput) posYMobileInput.value = String(CONTACT_POS_Y_MOBILE_DEFAULT);
      if (posXMobileNumber) posXMobileNumber.value = String(CONTACT_POS_X_MOBILE_DEFAULT);
      if (posYMobileNumber) posYMobileNumber.value = String(CONTACT_POS_Y_MOBILE_DEFAULT);
      syncContactPhotoSizePreview();
      const positionBadge = document.getElementById('contactPhotoPositionStatus');
      const needsSave = savedContactPosXDesktop !== CONTACT_POS_X_DESKTOP_DEFAULT ||
        savedContactPosYDesktop !== CONTACT_POS_Y_DESKTOP_DEFAULT ||
        savedContactPosXMobile !== CONTACT_POS_X_MOBILE_DEFAULT ||
        savedContactPosYMobile !== CONTACT_POS_Y_MOBILE_DEFAULT;
      if (positionBadge && needsSave) {
        positionBadge.textContent = `Reset preview (Desktop ${CONTACT_POS_X_DESKTOP_DEFAULT}% ${CONTACT_POS_Y_DESKTOP_DEFAULT}% · Mobile ${CONTACT_POS_X_MOBILE_DEFAULT}% ${CONTACT_POS_Y_MOBILE_DEFAULT}%) — click Save Position to apply`;
      }
      showToast('Contact image positions reset to default center (50% 50%). Click Save Position to persist.', false);
    });
  }

  if (cancelContactPosBtn) {
    cancelContactPosBtn.addEventListener('click', () => {
      if (posXDesktopInput) posXDesktopInput.value = String(savedContactPosXDesktop);
      if (posYDesktopInput) posYDesktopInput.value = String(savedContactPosYDesktop);
      if (posXDesktopNumber) posXDesktopNumber.value = String(savedContactPosXDesktop);
      if (posYDesktopNumber) posYDesktopNumber.value = String(savedContactPosYDesktop);
      if (posXMobileInput) posXMobileInput.value = String(savedContactPosXMobile);
      if (posYMobileInput) posYMobileInput.value = String(savedContactPosYMobile);
      if (posXMobileNumber) posXMobileNumber.value = String(savedContactPosXMobile);
      if (posYMobileNumber) posYMobileNumber.value = String(savedContactPosYMobile);
      syncContactPhotoSizePreview();
      showToast('Unsaved Contact image position changes discarded.', false);
    });
  }

  ['name', 'profileCaption', 'github', 'linkedin', 'publicUrl', 'publicContactLabel'].forEach((fieldName) => {
    const form = document.getElementById('settingsForm');
    if (form && form.elements[fieldName]) {
      form.elements[fieldName].addEventListener('input', syncContactPhotoSizePreview);
    }
  });

  if (saveContactPosBtn) {
    saveContactPosBtn.addEventListener('click', () => {
      runSafely(async () => {
        const contactPhotoPosXDesktop = clampHeroPhotoSize(
          posXDesktopInput ? posXDesktopInput.value : CONTACT_POS_X_DESKTOP_DEFAULT,
          CONTACT_POS_MIN,
          CONTACT_POS_MAX,
          CONTACT_POS_X_DESKTOP_DEFAULT
        );
        const contactPhotoPosYDesktop = clampHeroPhotoSize(
          posYDesktopInput ? posYDesktopInput.value : CONTACT_POS_Y_DESKTOP_DEFAULT,
          CONTACT_POS_MIN,
          CONTACT_POS_MAX,
          CONTACT_POS_Y_DESKTOP_DEFAULT
        );
        const contactPhotoPosXMobile = clampHeroPhotoSize(
          posXMobileInput ? posXMobileInput.value : CONTACT_POS_X_MOBILE_DEFAULT,
          CONTACT_POS_MIN,
          CONTACT_POS_MAX,
          CONTACT_POS_X_MOBILE_DEFAULT
        );
        const contactPhotoPosYMobile = clampHeroPhotoSize(
          posYMobileInput ? posYMobileInput.value : CONTACT_POS_Y_MOBILE_DEFAULT,
          CONTACT_POS_MIN,
          CONTACT_POS_MAX,
          CONTACT_POS_Y_MOBILE_DEFAULT
        );
        const previous = await PortfolioStore.getPortfolioSettings();
        await PortfolioStore.savePortfolioSettings({
          ...previous,
          contactPhotoPosXDesktop,
          contactPhotoPosYDesktop,
          contactPhotoPosXMobile,
          contactPhotoPosYMobile
        });
        applyContactPhotoPositionSettings({
          ...previous,
          contactPhotoPosXDesktop,
          contactPhotoPosYDesktop,
          contactPhotoPosXMobile,
          contactPhotoPosYMobile
        });
        showToast('Contact image positions saved in this browser.', false);
      }, 'Could not save Contact image positions.');
    });
  }

  document.querySelectorAll('[data-contact-align-target]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = button.dataset.contactAlignTarget;
      const align = normalizeContactContentAlign(button.dataset.contactAlignValue, 'left');
      if (target === 'name') draftContactNameAlign = align;
      else if (target === 'designation') draftContactDesignationAlign = align;
      else if (target === 'social') draftContactSocialAlign = align;
      syncContactPhotoSizePreview();
    });
  });

  document.querySelectorAll('[data-contact-move-target]').forEach((button) => {
    button.addEventListener('click', () => {
      const target = button.dataset.contactMoveTarget;
      const dir = button.dataset.contactMoveDir;
      const idx = draftContactCardOrder.indexOf(target);
      if (idx === -1) return;
      const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= draftContactCardOrder.length) return;
      const next = [...draftContactCardOrder];
      [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
      draftContactCardOrder = next;
      syncContactPhotoSizePreview();
    });
  });

  const resetContactContentLayoutBtn = document.getElementById('resetContactContentLayoutButton');
  if (resetContactContentLayoutBtn) {
    resetContactContentLayoutBtn.addEventListener('click', () => {
      draftContactCardOrder = [...DEFAULT_CONTACT_CARD_ORDER];
      draftContactNameAlign = DEFAULT_CONTACT_NAME_ALIGN;
      draftContactDesignationAlign = DEFAULT_CONTACT_DESIGNATION_ALIGN;
      draftContactSocialAlign = DEFAULT_CONTACT_SOCIAL_ALIGN;
      syncContactPhotoSizePreview();
      showToast('Contact card layout reset to default preview. Click Save Content Position to persist.', false);
    });
  }

  const saveContactContentLayoutBtn = document.getElementById('saveContactContentLayoutButton');
  if (saveContactContentLayoutBtn) {
    saveContactContentLayoutBtn.addEventListener('click', () => {
      runSafely(async () => {
        await withBusyButton(saveContactContentLayoutBtn, 'Saving…', async () => {
          const previous = await PortfolioStore.getPortfolioSettings();
          const updated = {
            ...previous,
            contactCardOrder: [...draftContactCardOrder],
            contactNameAlign: draftContactNameAlign,
            contactDesignationAlign: draftContactDesignationAlign,
            contactSocialAlign: draftContactSocialAlign
          };
          await PortfolioStore.savePortfolioSettings(updated);
          applyContactContentLayoutSettings(updated);
          showToast(`Contact card content position ${savedWhereLabel().toLowerCase()}`, false);
        });
      }, 'Could not save Contact card content position.');
    });
  }

  async function loadManagement() {
    const [projects, learning] = await Promise.all([
      PortfolioStore.listProjects(),
      PortfolioStore.listLearning()
    ]);
    currentProjects = projects;
    currentLearningEntries = learning;
    const settings = await PortfolioStore.getPortfolioSettings();
    renderSettingsForm(settings);
    await Promise.all([renderPublicProjects(), renderManagedProjects(), refreshLearningViews(), renderProfilePhoto(), renderContactPhoto()]);
    await renderAdminOverview();
  }

  document.getElementById('exportPortfolioButton').addEventListener('click', () => {
    runSafely(async () => {
      const backup = await PortfolioBackup.createBackupBlob();
      PortfolioBackup.downloadBlob(backup, 'koppala-portfolio-backup.json');
      showToast('Complete JSON backup exported with records, settings, images, and PDFs.', false);
    }, 'Could not export portfolio data.');
  });

  document.getElementById('backupPortfolioButton').addEventListener('click', () => {
    runSafely(async () => {
      const backup = await PortfolioBackup.createBackupBlob();
      PortfolioBackup.downloadBlob(backup, 'koppala-portfolio-backup.json');
      showToast('Complete JSON backup created with records, settings, images, and PDFs.', false);
    }, 'Could not create ZIP backup.');
  });

  document.getElementById('importPortfolioButton').addEventListener('click', () => {
    document.getElementById('importPortfolioFile').click();
  });
  document.getElementById('importPortfolioFile').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    runSafely(async () => {
      const payload = await PortfolioBackup.parseJsonFile(file);
      const confirmed = await requestConfirmation('Import portfolio data?', `Merge ${payload.projects.length} project(s) and ${payload.learningEntries.length} learning entry/entries? Existing records with matching IDs will not be overwritten.`, 'Import Data', false);
      if (!confirmed) return;
      const result = await PortfolioStore.mergeData(payload.projects, payload.learningEntries);
      await loadManagement();
      showToast(`Import complete: ${result.addedProjects} project(s) and ${result.addedLearning} learning entry/entries added. Matching IDs were preserved.`, false);
    }, 'Could not import portfolio data.');
  });

  document.getElementById('restorePortfolioButton').addEventListener('click', () => {
    document.getElementById('restorePortfolioFile').click();
  });
  document.getElementById('restorePortfolioFile').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    runSafely(async () => {
      const payload = await PortfolioBackup.parseBackup(file);
      const confirmed = await requestBackupPreview(payload, file.name);
      if (!confirmed) return;
      const safetyBackup = await PortfolioBackup.createBackupBlob();
      PortfolioBackup.downloadBlob(safetyBackup, 'koppala-portfolio-safety-backup.json');
      let restoreAssets = payload.assets || [];
      let restoreResume = payload.resume;
      let restoreSections = payload.sections || [];
      let restoreEntries = payload.sectionEntries || [];
      let restoreSettings = payload.settings || {};
      let currentSettings = null;
      if (payload.version < 5) {
        const [currentSections, currentEntries, currentAssets, savedSettings] = await Promise.all([
          PortfolioStore.listSections(),
          PortfolioStore.listSectionEntries(),
          PortfolioStore.listAssets(),
          PortfolioStore.getPortfolioSettings()
        ]);
        currentSettings = savedSettings;
        const currentResearch = PortfolioResearch.createManifest(currentSections, currentEntries);
        const incomingSectionIds = new Set(restoreSections.map((section) => section.id));
        const incomingEntryIds = new Set(restoreEntries.map((entry) => entry.id));
        const preservedSections = currentSections.filter((section) =>
          currentResearch.sectionIds.includes(section.id) && !incomingSectionIds.has(section.id));
        restoreSections = [...restoreSections, ...preservedSections];
        const preservedSectionIds = new Set(
          PortfolioResearch.createManifest(restoreSections, []).sectionIds
        );
        const preservedEntries = currentEntries.filter((entry) =>
          currentResearch.entryIds.includes(entry.id) &&
          !incomingEntryIds.has(entry.id) &&
          preservedSectionIds.has(entry.sectionId));
        restoreEntries = [...restoreEntries, ...preservedEntries];

        if (!Object.prototype.hasOwnProperty.call(restoreSettings, 'academicProfiles') &&
            Array.isArray(currentSettings.academicProfiles)) {
          restoreSettings = { ...restoreSettings, academicProfiles: currentSettings.academicProfiles };
        }

        const incomingAssetIds = new Set(restoreAssets.map((asset) => asset.id));
        const retainedOwnerIds = new Set([
          ...preservedSections.map((section) => section.id),
          ...preservedEntries.map((entry) => entry.id)
        ]);
        const retainedAssetIds = new Set();
        preservedSections.forEach((section) => {
          if (section.coverAssetId) retainedAssetIds.add(section.coverAssetId);
        });
        preservedEntries.forEach((entry) => {
          [entry.coverAssetId, entry.imageAssetId, entry.thumbnailAssetId, entry.pdfAssetId,
            ...(entry.supplementaryAssetIds || [])].filter(Boolean).forEach((id) => retainedAssetIds.add(id));
        });
        const retainedAssets = currentAssets.filter((asset) =>
          retainedOwnerIds.has(asset.ownerId) &&
          retainedAssetIds.has(asset.id) &&
          !incomingAssetIds.has(asset.id));
        restoreAssets = [...restoreAssets, ...retainedAssets];
      }
      if (!Object.prototype.hasOwnProperty.call(restoreSettings, 'hiddenPortfolioSections')) {
        currentSettings = currentSettings || await PortfolioStore.getPortfolioSettings();
        if (Array.isArray(currentSettings.hiddenPortfolioSections)) {
          restoreSettings = {
            ...restoreSettings,
            hiddenPortfolioSections: currentSettings.hiddenPortfolioSections
          };
        }
      }
      if (!Object.prototype.hasOwnProperty.call(restoreSettings, 'archivedPortfolioSections')) {
        currentSettings = currentSettings || await PortfolioStore.getPortfolioSettings();
        if (Array.isArray(currentSettings.archivedPortfolioSections)) {
          restoreSettings = {
            ...restoreSettings,
            archivedPortfolioSections: currentSettings.archivedPortfolioSections
          };
        }
      }
      if (restoreResume === undefined) {
        const currentResume = await PortfolioStore.getResume();
        restoreResume = currentResume.metadata;
        if (currentResume.asset && !restoreAssets.some((asset) => asset.id === currentResume.asset.id)) {
          restoreAssets = [...restoreAssets, currentResume.asset];
        }
      }
      await PortfolioStore.replaceAllData(
        payload.projects,
        payload.learningEntries,
        restoreAssets,
        payload.profilePhotoId,
        restoreSettings,
        restoreSections,
        restoreEntries,
        restoreResume
      );
      await loadManagement();
      showToast('Portfolio data restored. A safety backup was downloaded before replacement.', false);
    }, 'Could not restore portfolio backup.');
  });

  const cloudMigrationCard = document.getElementById('cloudMigrationCard');
  const cloudMigrateFile = document.getElementById('cloudMigrateBackupFile');
  const cloudMigrationReport = document.getElementById('cloudMigrationReport');
  let pendingCloudMigrateDryRun = true;

  if (cloudMigrationCard && window.PortfolioConfig && window.PortfolioConfig.isCentralizedEnabled()) {
    cloudMigrationCard.hidden = false;

    document.getElementById('dryRunCloudMigrateButton')?.addEventListener('click', () => {
      pendingCloudMigrateDryRun = true;
      cloudMigrateFile?.click();
    });

    document.getElementById('executeCloudMigrateButton')?.addEventListener('click', () => {
      pendingCloudMigrateDryRun = false;
      cloudMigrateFile?.click();
    });

    cloudMigrateFile?.addEventListener('change', (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      runSafely(async () => {
        const parsed = JSON.parse(await file.text());
        PortfolioBackup.validatePayload(parsed);
        if (!pendingCloudMigrateDryRun) {
          const confirmed = await requestConfirmation(
            'Migrate Version-5 backup to centralized backend?',
            `Upload ${parsed.assets.length} asset(s) and import ${parsed.projects.length} project(s), ${parsed.learningEntries.length} learning entry/entries, and ${parsed.sections.length} section(s) into centralized storage? Existing IDs are skipped safely.`,
            'Run Migration',
            false
          );
          if (!confirmed) return;
        }
        const report = await PortfolioStore.migrateBackupToBackend(parsed, {
          dryRun: pendingCloudMigrateDryRun,
          conflictStrategy: 'skip'
        });
        if (cloudMigrationReport) {
          cloudMigrationReport.hidden = false;
          cloudMigrationReport.textContent = JSON.stringify(report, null, 2);
        }
        if (!pendingCloudMigrateDryRun) {
          PortfolioStore.invalidateRemoteCache();
          await loadManagement();
          showToast(`Migration completed. ${report.verifiedAssetsCount}/${report.uploadedAssetsCount} uploaded assets verified.`, false);
        } else {
          showToast('Dry-run analysis completed. Review the migration report below.', false);
        }
      }, 'Could not run backup migration.');
    });
  }

  runSafely(async () => {
    await PortfolioStore.initialize(PortfolioSeedProjects);
    await loadManagement();
  }, 'Portfolio data could not be loaded. Use a current browser with IndexedDB enabled.');
})();
