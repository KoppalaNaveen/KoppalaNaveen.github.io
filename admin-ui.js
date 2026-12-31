(function () {
  const managementDialog = document.getElementById('managementDialog');
  const managementShell = document.getElementById('managementShell');
  const sidebarToggle = document.getElementById('adminSidebarToggle');
  const mobileMenuToggle = document.getElementById('adminMobileMenuToggle');
  const sidebarBackdrop = document.getElementById('adminSidebarBackdrop');
  const breadcrumbTitle = document.getElementById('adminCurrentSectionTitle');
  const headerPageTitle = document.getElementById('managementTitle');
  const headerPageSubtitle = document.getElementById('adminHeaderPageSubtitle');
  const themeToggle = document.getElementById('adminThemeToggle');
  const headerUserPill = document.getElementById('adminHeaderUserPill');
  const timerPill = document.getElementById('adminSessionTimerPill');
  const readinessList = document.getElementById('studioReadinessList');
  const overviewMetrics = document.getElementById('overviewMetrics');
  const THEME_KEY = 'portfolio-admin-theme';

  const tabMeta = new Map([
    ['overviewPanel', { title: 'Overview', subtitle: 'Snapshot of your live portfolio and workspace.' }],
    ['profilePanel', { title: 'Profile & Settings', subtitle: 'Update hero identity, social links, photos, and SEO metadata.' }],
    ['analyticsPanel', { title: 'Visitor Analytics', subtitle: 'Privacy-first traffic insights from your live portfolio.' }],
    ['projectsPanel', { title: 'Projects', subtitle: 'Add, edit, feature, and publish portfolio builds.' }],
    ['learningPanel', { title: 'Learning', subtitle: 'Track concepts, practice logs, and technical growth.' }],
    ['sectionsPanel', { title: 'Sections', subtitle: 'Reorder, edit, hide, or archive built-in and custom sections.' }],
    ['researchPanel', { title: 'Research & Publications', subtitle: 'Manage papers, academic links, and researcher profiles.' }],
    ['resumePanel', { title: 'Resume Management', subtitle: 'Upload and preview your downloadable Resume PDF.' }],
    ['backupPanel', { title: 'Backup & Restore', subtitle: 'Export portable JSON/ZIP backups or restore data safely.' }],
    ['securityPanel', { title: 'Account & Security', subtitle: 'Manage admin session timeout and update your password.' }]
  ]);

  const tabLabels = new Map([...tabMeta.entries()].map(([id, meta]) => [id, meta.title]));

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.body.dataset.adminTheme = isDark ? 'dark' : 'light';
    if (themeToggle) {
      themeToggle.setAttribute('aria-pressed', String(isDark));
      themeToggle.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    }
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }

  try {
    applyTheme(localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light');
  } catch {
    applyTheme('light');
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      applyTheme(document.body.dataset.adminTheme === 'dark' ? 'light' : 'dark');
    });
  }

  if (headerUserPill) {
    headerUserPill.addEventListener('click', () => {
      document.getElementById('tab-security')?.click();
    });
  }
  if (timerPill) {
    timerPill.addEventListener('click', () => {
      document.getElementById('tab-security')?.click();
    });
  }

  const metricConfig = {
    'Projects': { tone: 'blue', tab: 'tab-projects', icon: 'folder' },
    'Research papers': { tone: 'indigo', tab: 'tab-research', icon: 'file' },
    'Dynamic sections': { tone: 'blue', tab: 'tab-sections', icon: 'layout' },
    'Section entries': { tone: 'slate', tab: 'tab-sections', icon: 'layers' },
    'Learning entries': { tone: 'teal', tab: 'tab-learning', icon: 'book' },
    'Saved skills': { tone: 'blue', tab: 'tab-sections', icon: 'cpu' },
    'Academic profiles': { tone: 'indigo', tab: 'tab-research', icon: 'link' },
    'Configured social links': { tone: 'teal', tab: 'tab-profile', icon: 'globe' },
    'Public contact URLs': { tone: 'slate', tab: 'tab-profile', icon: 'mail' },
    'Experience records': { tone: 'muted', tab: 'tab-sections', icon: 'briefcase' },
    'Education records': { tone: 'muted', tab: 'tab-sections', icon: 'award' },
    'Experience records in IndexedDB': { tone: 'muted', tab: 'tab-sections', icon: 'briefcase' },
    'Education records in IndexedDB': { tone: 'muted', tab: 'tab-sections', icon: 'award' },
    'Resume PDFs available': { tone: 'emerald', tab: 'tab-resume', icon: 'doc' },
    'Stored assets': { tone: 'slate', tab: 'tab-backup', icon: 'database' }
  };

  const iconsSvg = {
    folder: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    file: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    layout: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>',
    layers: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
    book: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
    cpu: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/></svg>',
    link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    globe: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/></svg>',
    mail: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
    briefcase: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
    award: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>',
    doc: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/></svg>',
    database: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>'
  };

  function closeMobileDrawer() {
    if (!managementShell) return;
    managementShell.classList.remove('is-mobile-nav-open');
    if (mobileMenuToggle) mobileMenuToggle.setAttribute('aria-expanded', 'false');
    if (sidebarBackdrop) sidebarBackdrop.hidden = true;
  }

  function openMobileDrawer() {
    if (!managementShell) return;
    managementShell.classList.add('is-mobile-nav-open');
    if (mobileMenuToggle) mobileMenuToggle.setAttribute('aria-expanded', 'true');
    if (sidebarBackdrop) sidebarBackdrop.hidden = false;
  }

  if (sidebarToggle && managementShell) {
    sidebarToggle.addEventListener('click', () => {
      const collapsed = managementShell.classList.toggle('is-sidebar-collapsed');
      sidebarToggle.setAttribute('aria-pressed', String(collapsed));
    });
  }

  if (mobileMenuToggle) {
    mobileMenuToggle.addEventListener('click', () => {
      if (managementShell && managementShell.classList.contains('is-mobile-nav-open')) {
        closeMobileDrawer();
      } else {
        openMobileDrawer();
      }
    });
  }

  if (sidebarBackdrop) {
    sidebarBackdrop.addEventListener('click', closeMobileDrawer);
  }

  window.addEventListener('resize', () => {
    if (window.innerWidth > 900) closeMobileDrawer();
  });

  function syncBreadcrumb() {
    if (!managementDialog) return;
    const activeTab = managementDialog.querySelector('[data-management-tab][aria-selected="true"]');
    const panelId = activeTab ? activeTab.dataset.managementTab : 'overviewPanel';
    const meta = tabMeta.get(panelId) || { title: 'Overview', subtitle: 'Snapshot of your live portfolio and workspace.' };
    if (breadcrumbTitle) breadcrumbTitle.textContent = meta.title;
    if (headerPageTitle) headerPageTitle.textContent = meta.title;
    if (headerPageSubtitle) headerPageSubtitle.textContent = meta.subtitle;
    if (panelId === 'overviewPanel') {
      refreshPortfolioReadiness();
    }
  }

  async function refreshPortfolioReadiness() {
    if (!readinessList || !window.PortfolioStore) return;
    try {
      const [projects, settings, profilePhoto, resume] = await Promise.all([
        window.PortfolioStore.listProjects().catch(() => []),
        window.PortfolioStore.getPortfolioSettings().catch(() => ({})),
        window.PortfolioStore.getProfilePhoto().catch(() => null),
        window.PortfolioStore.getResume().catch(() => ({ metadata: null, asset: null }))
      ]);
      const publishedProjects = Array.isArray(projects)
        ? projects.filter((p) => p && p.published === true).length
        : 0;
      const social = (settings && settings.socialLinks) || {};
      const extraSocial = Array.isArray(settings && settings.extraSocialLinks) ? settings.extraSocialLinks : [];
      const hasSocial = Boolean(
        String(social.github || '').trim() ||
        String(social.linkedin || '').trim() ||
        extraSocial.some((item) => Boolean(String(typeof item === 'string' ? item : (item && item.url) || '').trim()))
      );
      const hasResume = Boolean(resume && resume.metadata && resume.asset);
      const hasPhoto = Boolean(profilePhoto && (profilePhoto.url || profilePhoto.optimizedUrl || profilePhoto.blob));
      const isCentral = Boolean(window.PortfolioConfig && window.PortfolioConfig.isCentralizedEnabled());

      const items = [
        { label: isCentral ? 'Site published live' : 'Local workspace active', ready: true, badge: isCentral ? 'Ready' : 'Local' },
        { label: 'Profile photo uploaded', ready: hasPhoto, badge: hasPhoto ? 'Ready' : 'Missing' },
        { label: 'Resume / CV uploaded', ready: hasResume, badge: hasResume ? 'Ready' : 'Pending' },
        { label: 'Social links configured', ready: hasSocial, badge: hasSocial ? 'Ready' : 'Pending' },
        { label: 'Projects added', ready: publishedProjects > 0, badge: publishedProjects > 0 ? 'Ready' : 'Pending' }
      ];

      readinessList.replaceChildren();
      items.forEach((item) => {
        const li = document.createElement('li');
        li.className = `studio-readiness-item ${item.ready ? 'is-ready' : 'is-pending'}`;
        const icon = document.createElement('span');
        icon.className = 'studio-readiness-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = item.ready
          ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
          : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
        const label = document.createElement('span');
        label.className = 'studio-readiness-label';
        label.textContent = item.label;
        const status = document.createElement('span');
        status.className = 'studio-readiness-status';
        status.textContent = item.badge;
        li.append(icon, label, status);
        readinessList.append(li);
      });
    } catch {
      // Keep quiet on readiness check failure
    }
  }

  if (managementDialog) {
    managementDialog.querySelectorAll('[data-management-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        syncBreadcrumb();
        closeMobileDrawer();
      });
    });

    const sidebarEl = document.getElementById('managementSidebar');
    if (sidebarEl && 'MutationObserver' in window) {
      const tabObserver = new MutationObserver(() => syncBreadcrumb());
      tabObserver.observe(sidebarEl, {
        attributes: true,
        subtree: true,
        attributeFilter: ['aria-selected']
      });
    }

    managementDialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && managementShell && managementShell.classList.contains('is-mobile-nav-open')) {
        event.stopPropagation();
        event.preventDefault();
        closeMobileDrawer();
        mobileMenuToggle?.focus();
      }
    });
  }

  document.querySelectorAll('[data-quick-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      const targetTab = document.getElementById(button.dataset.quickTab);
      if (targetTab) targetTab.click();
    });
  });

  function enhanceOverviewMetrics() {
    if (!overviewMetrics) return;
    const cards = [...overviewMetrics.querySelectorAll('.overview-metric')];
    cards.forEach((card) => {
      if (card.dataset.enhanced === 'true') return;
      const heading = card.querySelector('h4');
      const strong = card.querySelector('strong');
      if (!heading || !strong) return;
      const title = heading.textContent.trim();
      const cfg = metricConfig[title] || { tone: 'slate', tab: null, icon: 'layers' };
      const numericValue = Number(strong.textContent.trim());

      card.dataset.enhanced = 'true';
      card.dataset.metricTone = cfg.tone;
      if (Number.isFinite(numericValue) && numericValue === 0) {
        card.classList.add('is-zero');
      }

      const topRow = document.createElement('div');
      topRow.className = 'metric-card-top';
      const iconBox = document.createElement('span');
      iconBox.className = 'metric-icon';
      iconBox.setAttribute('aria-hidden', 'true');
      iconBox.innerHTML = iconsSvg[cfg.icon] || iconsSvg.layers;
      topRow.append(iconBox, heading);

      if (Number.isFinite(numericValue) && numericValue === 0) {
        const emptyTag = document.createElement('span');
        emptyTag.className = 'metric-zero-badge';
        emptyTag.textContent = '0';
        topRow.append(emptyTag);
      }

      card.prepend(topRow);

      if (cfg.tab) {
        const jump = document.createElement('button');
        jump.type = 'button';
        jump.className = 'metric-jump-link';
        jump.textContent = 'Open →';
        jump.setAttribute('aria-label', `Go to ${title}`);
        jump.addEventListener('click', () => {
          document.getElementById(cfg.tab)?.click();
        });
        card.append(jump);
      }
    });
  }

  if (overviewMetrics && 'MutationObserver' in window) {
    const observer = new MutationObserver(() => {
      enhanceOverviewMetrics();
      refreshPortfolioReadiness();
    });
    observer.observe(overviewMetrics, { childList: true });
    enhanceOverviewMetrics();
  }

  syncBreadcrumb();
})();
