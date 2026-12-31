(function () {
  const projectGrid = document.getElementById('projectsGrid');
  const projectStatus = document.getElementById('projectsLoadStatus');
  const projectFilterStatus = document.getElementById('projectFilterStatus');
  const projectsSectionCount = document.getElementById('projectsSectionCount');
  const learningGrid = document.getElementById('learningEntries');
  const learningEmpty = document.getElementById('learningEmpty');
  const profilePlaceholder = document.getElementById('profilePlaceholder');
  const profilePhoto = document.getElementById('profilePhoto');
  const footerProfilePhoto = document.getElementById('footerProfilePhoto');
  const footerBrandFallback = document.getElementById('footerBrandFallback');
  const contactProfilePlaceholder = document.getElementById('contactProfilePlaceholder');
  const contactProfilePhoto = document.getElementById('contactProfilePhoto');
  const heroResumeLink = document.getElementById('heroResumeLink');
  let activeProjects = PortfolioSeedProjects.filter((project) => project.published === true);
  let publicImageUrls = [];
  let dynamicAssetUrls = [];
  let currentDynamicSections = [];
  let profileImageUrl = '';
  let profileFallbackUrl = '';
  let profileTriedWithoutCors = false;
  let profileCurrentUsesCors = false;
  let footerTriedWithoutCors = false;
  let contactImageUrl = '';
  let contactFallbackUrl = '';
  let publicRecoveryTimer = null;
  let publicRecoveryAttempt = 0;
  let renderedFromCachedBundle = false;
  const PUBLIC_RECOVERY_DELAYS_MS = [5000, 10000, 15000, 20000];
  let publicResumeUrl = '';
  let lastFaviconCacheKey = '';
  let faviconRenderToken = 0;
  let selectedCategory = 'all';
  let projectDialogReturnFocus = null;
  let projectDialogCloseTimer = null;
  let caseStudyRevealObserver = null;
  let hiddenBuiltInSections = new Set();
  let archivedPortfolioSections = new Set();
  let deferSectionReflow = false;
  const builtInSectionElementIds = {
    hero: 'home',
    about: 'about',
    skills: 'skills',
    services: 'services',
    projects: 'projects',
    learning: 'learning',
    experience: 'experience',
    education: 'education',
    resume: 'resume',
    contact: 'contact'
  };
  const builtInSectionKeysByHref = {
    '#home': 'hero',
    '#about': 'about',
    '#skills': 'skills',
    '#services': 'services',
    '#projects': 'projects',
    '#learning': 'learning',
    '#experience': 'experience',
    '#education': 'education',
    '#resume': 'resume',
    '#contact': 'contact'
  };
  const resumeNavigationLinks = [...document.querySelectorAll('.nav-links a[href="#resume"], #heroResumeLink')];

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function isCorsCacheShareableUrl(url) {
    return typeof url === 'string' && /\.supabase\.co\//i.test(url);
  }

  function resolveAssetUrls(asset) {
    if (!asset || !window.PortfolioStore) {
      return { preferredUrl: '', originalUrl: '', fallbackUrl: '' };
    }
    if (typeof window.PortfolioStore.resolveAssetVariants === 'function') {
      return window.PortfolioStore.resolveAssetVariants(asset);
    }
    const preferredUrl = window.PortfolioStore.resolveAssetUrl(asset, { preferOptimized: true });
    const originalUrl = window.PortfolioStore.resolveAssetUrl(asset, { preferOptimized: false });
    return {
      preferredUrl,
      originalUrl,
      fallbackUrl: originalUrl && originalUrl !== preferredUrl ? originalUrl : ''
    };
  }

  function bindImageWithFallback(image, asset, { onLoad, onError, blobRegistry } = {}) {
    const { preferredUrl, fallbackUrl } = resolveAssetUrls(asset);
    if (!preferredUrl || !image) return '';
    let activeUrl = preferredUrl;
    let triedFallback = false;

    const handleLoad = () => {
      if (typeof onLoad === 'function') onLoad(activeUrl, image);
    };
    const handleError = () => {
      if (!triedFallback && fallbackUrl && fallbackUrl !== activeUrl) {
        triedFallback = true;
        activeUrl = fallbackUrl;
        if (Array.isArray(blobRegistry) && activeUrl.startsWith('blob:')) blobRegistry.push(activeUrl);
        image.src = activeUrl;
        return;
      }
      if (typeof onError === 'function') onError(activeUrl, image);
    };
    image.addEventListener('load', handleLoad);
    image.addEventListener('error', handleError);
    if (Array.isArray(blobRegistry) && activeUrl.startsWith('blob:')) blobRegistry.push(activeUrl);
    image.src = activeUrl;
    return activeUrl;
  }

  function extractExperienceSummary(rawText, maxChars = 260) {
    const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    if (!normalized) return '';
    const cleanedLines = normalized
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^[-*•]\s+/, '')
        .replace(/^\d+[.)]\s+/, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/_([^_]+)_/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\\([*_`\\])/g, '$1')
        .trim())
      .filter(Boolean);
    const joined = cleanedLines.join(' ').replace(/\s+/g, ' ').trim();
    if (joined.length <= maxChars) return joined;
    const clipped = joined.slice(0, maxChars).replace(/\s+\S*$/, '').trim();
    return `${clipped || joined.slice(0, maxChars).trim()}…`;
  }

  let detailsModalElements = null;
  let detailsModalSession = 0;
  let detailsModalBlobUrls = [];
  let detailsModalReturnFocus = null;
  let previousDocOverflow = '';
  let previousBodyOverflow = '';

  function clearDetailsModalBlobUrls() {
    detailsModalBlobUrls.forEach((url) => URL.revokeObjectURL(url));
    detailsModalBlobUrls = [];
  }

  function closeDetailsModal() {
    if (!detailsModalElements || detailsModalElements.overlay.hidden) return;
    detailsModalSession += 1;
    clearDetailsModalBlobUrls();
    detailsModalElements.overlay.hidden = true;
    detailsModalElements.overlay.setAttribute('aria-hidden', 'true');
    detailsModalElements.body.replaceChildren();
    document.documentElement.style.overflow = previousDocOverflow;
    document.body.style.overflow = previousBodyOverflow;
    const focusTarget = detailsModalReturnFocus;
    detailsModalReturnFocus = null;
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    }
  }

  function ensureDetailsModal() {
    if (detailsModalElements) return detailsModalElements;

    const existing = document.getElementById('portfolioDetailsModal');
    if (existing) existing.remove();

    const overlay = createElement('div', 'details-modal-overlay');
    overlay.id = 'portfolioDetailsModal';
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');

    const backdrop = createElement('div', 'details-modal-backdrop');
    backdrop.setAttribute('aria-hidden', 'true');

    const dialog = createElement('div', 'details-modal');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'portfolioDetailsModalTitle');
    dialog.setAttribute('aria-describedby', 'portfolioDetailsModalBody');
    dialog.tabIndex = -1;

    const header = createElement('header', 'details-modal-header');
    const headerMain = createElement('div', 'details-modal-header-main');
    const eyebrow = createElement('p', 'eyebrow details-modal-eyebrow');
    eyebrow.id = 'portfolioDetailsModalEyebrow';
    const badges = createElement('div', 'details-modal-badges');
    badges.id = 'portfolioDetailsModalBadges';
    badges.hidden = true;
    const title = createElement('h2', 'details-modal-title');
    title.id = 'portfolioDetailsModalTitle';
    const subtitle = createElement('p', 'details-modal-subtitle');
    subtitle.id = 'portfolioDetailsModalSubtitle';
    subtitle.hidden = true;
    headerMain.append(eyebrow, badges, title, subtitle);

    const closeBtn = createElement('button', 'details-modal-close', '×');
    closeBtn.id = 'portfolioDetailsModalClose';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close details dialog');
    header.append(headerMain, closeBtn);

    const body = createElement('div', 'details-modal-body');
    body.id = 'portfolioDetailsModalBody';

    const footer = createElement('footer', 'details-modal-footer');
    const doneBtn = createElement('button', 'button button-secondary details-modal-done', 'Close');
    doneBtn.id = 'portfolioDetailsModalDone';
    doneBtn.type = 'button';
    footer.append(doneBtn);

    dialog.append(header, body, footer);
    overlay.append(backdrop, dialog);
    document.body.append(overlay);

    closeBtn.addEventListener('click', closeDetailsModal);
    doneBtn.addEventListener('click', closeDetailsModal);
    backdrop.addEventListener('click', closeDetailsModal);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) closeDetailsModal();
    });

    document.addEventListener('keydown', (event) => {
      if (!detailsModalElements || detailsModalElements.overlay.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDetailsModal();
        return;
      }
      if (event.key === 'Tab') {
        const focusable = [
          ...dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
        ].filter((el) => !el.hidden);
        if (!focusable.length) {
          event.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    detailsModalElements = {
      overlay,
      backdrop,
      dialog,
      eyebrow,
      badges,
      title,
      subtitle,
      body,
      closeBtn,
      doneBtn
    };
    return detailsModalElements;
  }

  function openDetailsModal({
    eyebrow = '',
    title = '',
    subtitle = '',
    badges = [],
    renderBody,
    triggerElement = null
  }) {
    const modal = ensureDetailsModal();
    const wasHidden = modal.overlay.hidden;
    detailsModalSession += 1;
    const sessionId = detailsModalSession;
    clearDetailsModalBlobUrls();

    if (wasHidden) {
      detailsModalReturnFocus = triggerElement || document.activeElement || null;
      previousDocOverflow = document.documentElement.style.overflow || '';
      previousBodyOverflow = document.body.style.overflow || '';
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    }

    modal.eyebrow.textContent = eyebrow;
    modal.title.textContent = title;
    modal.subtitle.textContent = subtitle || '';
    modal.subtitle.hidden = !subtitle;
    modal.badges.replaceChildren();
    badges.filter(Boolean).forEach(({ label, className = 'details-modal-badge' }) => {
      modal.badges.append(createElement('span', className, label));
    });
    modal.badges.hidden = !modal.badges.childElementCount;

    modal.body.replaceChildren();
    if (typeof renderBody === 'function') {
      renderBody(modal.body, sessionId);
    }

    modal.overlay.hidden = false;
    modal.overlay.setAttribute('aria-hidden', 'false');
    modal.body.scrollTop = 0;
    if (typeof modal.closeBtn.focus === 'function') {
      modal.closeBtn.focus();
    }
  }

  function bindModalCardTrigger(card, triggerButton, onOpen) {
    if (!card || !triggerButton || typeof onOpen !== 'function') return;
    triggerButton.type = 'button';
    triggerButton.setAttribute('aria-haspopup', 'dialog');

    triggerButton.addEventListener('click', (event) => {
      event.stopPropagation();
      onOpen(triggerButton);
    });

    card.classList.add('is-expandable-card');
    card.addEventListener('click', (event) => {
      if (event.target && typeof event.target.closest === 'function') {
        if (event.target.closest('a, button, input, select, textarea')) return;
      }
      if (window.getSelection) {
        const selected = String(window.getSelection() || '').trim();
        if (selected) return;
      }
      onOpen(triggerButton);
    });
  }

  function appendInlineMarkdown(parent, text) {
    const source = String(text || '');
    let index = 0;

    const findClosing = (marker, startFrom) => {
      let pos = startFrom;
      while (pos < source.length) {
        let hit = source.indexOf(marker, pos);
        if (hit === -1) return -1;
        while (marker === '**' && source[hit + 2] === '*') {
          hit += 1;
        }
        if (source[hit - 1] === '\\') {
          pos = hit + marker.length;
          continue;
        }
        if ((marker === '*' || marker === '_') && /\s/.test(source[hit - 1] || '')) {
          pos = hit + marker.length;
          continue;
        }
        return hit;
      }
      return -1;
    };

    const appendText = (chunk) => {
      if (chunk) parent.append(document.createTextNode(chunk));
    };

    while (index < source.length) {
      if (source[index] === '\\' && index + 1 < source.length && /[*_`\\]/.test(source[index + 1])) {
        appendText(source[index + 1]);
        index += 2;
        continue;
      }

      if (source[index] === '`') {
        const closeIdx = source.indexOf('`', index + 1);
        if (closeIdx > index + 1) {
          const codeEl = document.createElement('code');
          codeEl.textContent = source.slice(index + 1, closeIdx);
          parent.append(codeEl);
          index = closeIdx + 1;
          continue;
        }
      }

      if (
        (source.startsWith('**', index) || source.startsWith('__', index)) &&
        !/\s/.test(source[index + 2] || '')
      ) {
        const marker = source.slice(index, index + 2);
        const closeIdx = findClosing(marker, index + 2);
        if (closeIdx > index + 2 && !/\s/.test(source[closeIdx - 1] || '')) {
          const strongEl = document.createElement('strong');
          appendInlineMarkdown(strongEl, source.slice(index + 2, closeIdx));
          parent.append(strongEl);
          index = closeIdx + 2;
          continue;
        }
      }

      if (
        (source[index] === '*' || source[index] === '_') &&
        source[index + 1] !== source[index] &&
        !/\s/.test(source[index + 1] || '') &&
        !(source[index] === '_' && /[a-z0-9]/i.test(source[index - 1] || ''))
      ) {
        const marker = source[index];
        const closeIdx = findClosing(marker, index + 1);
        if (
          closeIdx > index + 1 &&
          !(marker === '_' && /[a-z0-9]/i.test(source[closeIdx + 1] || ''))
        ) {
          const emEl = document.createElement('em');
          appendInlineMarkdown(emEl, source.slice(index + 1, closeIdx));
          parent.append(emEl);
          index = closeIdx + 1;
          continue;
        }
      }

      let next = index + 1;
      while (next < source.length && !/[*_`\\]/.test(source[next])) {
        next += 1;
      }
      appendText(source.slice(index, next));
      index = next;
    }
  }

  function appendInlineLines(parent, lines) {
    lines.forEach((line, idx) => {
      if (idx > 0) parent.append(document.createElement('br'));
      appendInlineMarkdown(parent, line.replace(/\s{2,}$/, ''));
    });
  }

  function renderSafeMarkdown(container, rawText) {
    if (!container) return;
    container.replaceChildren();
    const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    if (!normalized) return;

    const lines = normalized.split('\n');
    const ulPattern = /^\s*[-*•]\s+(.+)$/;
    const olPattern = /^\s*\d+[.)]\s+(.+)$/;
    const headingPattern = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
    let index = 0;

    const consumeList = (tagName, pattern) => {
      const list = document.createElement(tagName);
      while (index < lines.length) {
        const match = lines[index].match(pattern);
        if (!match) break;
        const item = document.createElement('li');
        const itemLines = [match[1]];
        index += 1;
        while (
          index < lines.length &&
          lines[index].trim() &&
          !ulPattern.test(lines[index]) &&
          !olPattern.test(lines[index]) &&
          !headingPattern.test(lines[index].trim()) &&
          /^\s{2,}/.test(lines[index])
        ) {
          itemLines.push(lines[index].trim());
          index += 1;
        }
        appendInlineLines(item, itemLines);
        list.append(item);
      }
      container.append(list);
    };

    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        index += 1;
        continue;
      }
      const headingMatch = line.trim().match(headingPattern);
      if (headingMatch) {
        const headingEl = document.createElement('h4');
        headingEl.className = 'experience-md-heading';
        appendInlineMarkdown(headingEl, headingMatch[2]);
        container.append(headingEl);
        index += 1;
        continue;
      }
      if (ulPattern.test(line)) {
        consumeList('ul', ulPattern);
        continue;
      }
      if (olPattern.test(line)) {
        consumeList('ol', olPattern);
        continue;
      }
      const paragraphLines = [];
      while (
        index < lines.length &&
        lines[index].trim() &&
        !ulPattern.test(lines[index]) &&
        !olPattern.test(lines[index]) &&
        !headingPattern.test(lines[index].trim())
      ) {
        paragraphLines.push(lines[index]);
        index += 1;
      }
      if (paragraphLines.length) {
        const p = document.createElement('p');
        appendInlineLines(p, paragraphLines);
        container.append(p);
      }
    }
  }

  function safeLink(label, url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) return null;
    const anchor = createElement('a', 'button button-secondary', label);
    anchor.href = parsed.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }

  function safeGitHubLink(url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    if (!/(^|\.)github\.com$/i.test(parsed.hostname)) return null;
    const anchor = createElement('a', 'button button-primary', 'GitHub');
    anchor.href = parsed.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.setAttribute('aria-label', 'Open project GitHub repository');
    return anchor;
  }

  const resumeChannel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('portfolio-resume-updates')
    : null;
  const settingsChannel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('portfolio-settings-updates')
    : null;

  if (settingsChannel) {
    settingsChannel.addEventListener('message', (event) => {
      if (!event.data) return;
      if (window.PortfolioStore && window.PortfolioStore.invalidateRemoteCache) {
        window.PortfolioStore.invalidateRemoteCache();
      }
      if (event.data.type === 'settings-updated') {
        Promise.all([
          window.PortfolioStore.listSections(),
          window.PortfolioStore.listSectionEntries(),
          window.PortfolioStore.getPortfolioSettings()
        ])
          .then(async ([sections, sectionEntries, savedSettings]) => {
            await renderDynamicSections(sections, sectionEntries);
            applySettings(savedSettings);
          })
          .catch((error) => console.error('Updated portfolio settings could not be loaded.', error));
      } else if (event.data.type === 'contact-photo-updated') {
        window.PortfolioStore.getContactPhoto()
          .then((contactAsset) => {
            applyContactPhotoAsset(contactAsset);
          })
          .catch((error) => console.error('Updated Contact image could not be loaded.', error));
      } else if (event.data.type === 'profile-photo-updated') {
        window.PortfolioStore.getProfilePhoto()
          .then((profileAsset) => {
            applyProfilePhotoAsset(profileAsset);
          })
          .catch((error) => console.error('Updated profile image could not be loaded.', error));
      }
    });
  }

  window.addEventListener('portfolio:settings-updated', () => {
    window.PortfolioStore.getPortfolioSettings()
      .then(applySettings)
      .catch((error) => console.error('Updated portfolio settings could not be loaded.', error));
  });

  async function renderResume(resume) {
    if (publicResumeUrl) URL.revokeObjectURL(publicResumeUrl);
    publicResumeUrl = '';
    const unavailable = document.querySelector('.resume-unavailable');
    const fallbackMessage = document.getElementById('resumeStatusCopy') ||
      document.querySelector('.resume-panel > div > p:not(.eyebrow)');
    const publicLink = document.getElementById('publicResumeLink');
    const downloadLink = document.getElementById('publicResumeDownload');
    const metadata = resume && resume.metadata;
    const asset = resume && resume.asset;
    const hasRemoteUrl = Boolean(asset && typeof asset.url === 'string' && /^https?:\/\//i.test(asset.url));
    let usable = Boolean(
      metadata &&
      asset &&
      asset.type === 'application/pdf' &&
      (hasRemoteUrl || (asset.blob instanceof Blob && asset.blob.type === 'application/pdf' && asset.blob.size === metadata.size))
    );
    if (usable && !hasRemoteUrl && asset.blob instanceof Blob) {
      try {
        usable = (await asset.blob.slice(0, 1024).text()).includes('%PDF-');
      } catch {
        usable = false;
      }
    }
    if (!usable) {
      if (heroResumeLink) heroResumeLink.hidden = true;
      resumeNavigationLinks.forEach((link) => {
        link.href = '#resume';
        link.removeAttribute('target');
        link.removeAttribute('rel');
        link.removeAttribute('aria-label');
      });
      if (publicLink) publicLink.hidden = true;
      if (downloadLink) {
        downloadLink.hidden = true;
        downloadLink.href = '#resume';
      }
      if (unavailable) unavailable.hidden = false;
      if (fallbackMessage) {
        fallbackMessage.textContent = metadata
          ? 'The saved Resume PDF is unavailable. Please contact the portfolio administrator.'
          : 'A downloadable resume is not available yet. Please check back soon or get in touch.';
      }
      if (metadata) console.error('The saved Resume PDF is missing or could not be verified.');
      applyBuiltInSectionVisibility(hiddenBuiltInSections);
      return;
    }

    publicResumeUrl = window.PortfolioStore
      ? window.PortfolioStore.resolveAssetUrl(asset)
      : URL.createObjectURL(asset.blob);
    if (heroResumeLink) heroResumeLink.hidden = false;
    resumeNavigationLinks.forEach((link) => {
      link.href = publicResumeUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', 'Open the latest Resume PDF in a new tab');
    });
    if (publicLink) {
      publicLink.href = publicResumeUrl;
      publicLink.hidden = false;
    }
    if (downloadLink) {
      downloadLink.href = publicResumeUrl;
      downloadLink.download = metadata.filename || 'resume.pdf';
      downloadLink.hidden = false;
      if (window.PortfolioStore && window.PortfolioStore.bindCrossOriginDownload) {
        window.PortfolioStore.bindCrossOriginDownload(downloadLink);
      }
    }
    if (unavailable) unavailable.hidden = true;
    if (fallbackMessage) {
      fallbackMessage.textContent = metadata.filename
        ? `View or download ${metadata.filename}.`
        : 'Open or download the latest Resume PDF.';
    }
    applyBuiltInSectionVisibility(hiddenBuiltInSections);
  }

  if (resumeChannel) {
    resumeChannel.addEventListener('message', () => {
      window.PortfolioStore.getResume()
        .then(renderResume)
        .catch((error) => console.error('The updated Resume PDF could not be loaded.', error));
    });
  }

  async function addManagedImage(parent, assetId, alt, className) {
    if (!assetId || !window.PortfolioStore) return;
    try {
      const asset = await window.PortfolioStore.getAsset(assetId);
      const { preferredUrl } = resolveAssetUrls(asset);
      if (!preferredUrl) return;
      const image = createElement('img', className || 'dynamic-entry-image');
      image.alt = alt || '';
      image.loading = 'lazy';
      image.decoding = 'async';
      bindImageWithFallback(image, asset, {
        blobRegistry: dynamicAssetUrls,
        onError: (failedUrl) => {
          image.remove();
          window.PortfolioStore.revokeAssetUrl(failedUrl);
        }
      });
      parent.append(image);
    } catch (error) {
      console.error('A dynamic section image could not be loaded.', error);
    }
  }

  function renumberSections() {
    if (deferSectionReflow) return;
    const numberedSections = [...document.querySelectorAll('main section.section')];
    let number = 0;
    numberedSections.forEach((section) => {
      if (section.hidden || section.closest('[hidden]')) return;
      const eyebrow = section.querySelector('.section-heading .eyebrow') ||
        section.querySelector('.resume-panel .eyebrow') ||
        section.querySelector('.contact-heading .eyebrow') ||
        section.querySelector('.contact-panel .eyebrow');
      if (!eyebrow) return;
      if (!eyebrow.dataset.sectionLabel) {
        eyebrow.dataset.sectionLabel = eyebrow.textContent.replace(/^\d+\s*\/\s*/, '').trim();
      }
      if (!/^\d+\s*\//.test(eyebrow.textContent) && !section.classList.contains('dynamic-section')) return;
      number += 1;
      eyebrow.textContent = `${String(number).padStart(2, '0')} / ${eyebrow.dataset.sectionLabel}`;
    });
  }

  async function renderDynamicSections(sections, entries) {
    if (!Array.isArray(sections) || !Array.isArray(entries)) {
      throw new Error('Published section data must be lists.');
    }
    currentDynamicSections = sections;
    dynamicAssetUrls.forEach((url) => URL.revokeObjectURL(url));
    dynamicAssetUrls = [];
    const main = document.getElementById('mainContent');
    if (main) {
      main.querySelectorAll('[data-dynamic-custom-section="true"]').forEach((node) => node.remove());
    }
    const mount = document.getElementById('dynamicSectionsMount');
    if (!mount) return;
    mount.replaceChildren();
    const publishedSections = sections.filter((section) => section.published === true)
      .sort((left, right) => left.displayOrder - right.displayOrder || left.title.localeCompare(right.title));
    for (const section of publishedSections) {
      const isResearchSection = window.PortfolioResearch &&
        window.PortfolioResearch.isResearchSection(section);
      const sectionTypeClass = String(section.type || 'custom').toLowerCase();
      const sectionElement = createElement(
        'section',
        `section dynamic-section dynamic-section-${sectionTypeClass}${isResearchSection ? ' is-research-section' : ''}`
      );
      sectionElement.id = `portfolio-section-${section.id}`;
      sectionElement.dataset.sectionId = section.id;
      if (isResearchSection) {
        sectionElement.dataset.builtinSection = 'research';
      } else {
        sectionElement.dataset.dynamicCustomSection = 'true';
      }
      const container = createElement('div', 'container');
      const heading = createElement('div', 'section-heading split-heading');
      const headingMain = createElement('div', '');
      const typeLabel = section.type && !['Custom', 'Other'].includes(section.type)
        ? section.type.toUpperCase()
        : (section.title || 'CUSTOM SECTION').toUpperCase();
      const eyebrow = createElement('p', 'eyebrow', typeLabel);
      const title = createElement('h2', '', section.heading || section.title);
      headingMain.append(eyebrow);
      if (section.icon) headingMain.append(createElement('span', 'dynamic-section-icon', section.icon));
      headingMain.append(title);
      heading.append(headingMain);
      const headingAside = createElement('div', 'dynamic-heading-aside');
      if (section.description) headingAside.append(createElement('p', 'section-subtitle', section.description));
      if (section.introduction) headingAside.append(createElement('p', 'section-subtitle', section.introduction));
      if (headingAside.childElementCount) heading.append(headingAside);
      container.append(heading);
      if (section.coverAssetId) await addManagedImage(container, section.coverAssetId, '', 'dynamic-section-cover');

      const grid = createElement('div', isResearchSection ? 'research-publication-list' : 'dynamic-section-grid');
      const publicEntries = entries.filter((entry) => entry.sectionId === section.id && entry.published === true)
        .sort((left, right) => left.displayOrder - right.displayOrder || left.title.localeCompare(right.title));
      for (const [entryIndex, entry] of publicEntries.entries()) {
        const card = createElement(
          'article',
          `dynamic-entry-card dynamic-entry-${sectionTypeClass}${isResearchSection ? ' research-paper-card' : ''}`
        );
        const details = entry.details || {};
        const imageAssetId = entry.coverAssetId || entry.imageAssetId || entry.thumbnailAssetId;

        if (isResearchSection) {
          const headerBand = createElement('div', 'research-card-header');
          headerBand.append(createElement('span', 'research-index', String(entryIndex + 1).padStart(2, '0')));
          card.append(headerBand);
          card.append(createElement('h3', '', entry.title));

          const compactParts = [
            details.publicationYear || details.publicationDate || details.date,
            details.paperType
          ].filter((part) => typeof part === 'string' ? part.trim() : Boolean(part));
          if (compactParts.length) {
            card.append(createElement('p', 'research-compact-meta', compactParts.join(' · ')));
          }

          const toggleRow = createElement('div', 'research-toggle-row');
          const toggleButton = createElement('button', 'card-expand-toggle', 'View Details');
          toggleRow.append(toggleButton);
          card.append(toggleRow);

          const openResearchModal = (triggerEl) => {
            const modalBadges = [
              details.publicationYear && { label: String(details.publicationYear), className: 'details-modal-badge' },
              details.paperType && { label: String(details.paperType), className: 'details-modal-badge' },
              details.researchDomain && { label: String(details.researchDomain), className: 'details-modal-badge' }
            ].filter(Boolean);

            openDetailsModal({
              eyebrow: section.title || 'RESEARCH & PUBLICATIONS',
              title: entry.title,
              subtitle: details.conferenceJournal || details.publicationName || '',
              badges: modalBadges,
              triggerElement: triggerEl,
              renderBody: (modalBody, sessionId) => {
                const bodyFragment = createElement('div', 'research-modal-content');
                const asyncMediaSlot = createElement('div', 'research-modal-media');
                bodyFragment.append(asyncMediaSlot);

                if (entry.shortDescription) {
                  const abstractWrap = createElement('div', 'research-abstract-block');
                  abstractWrap.append(createElement('p', 'research-abstract-label', 'Abstract'));
                  abstractWrap.append(createElement('p', 'dynamic-entry-summary', entry.shortDescription));
                  bodyFragment.append(abstractWrap);
                }
                if (entry.fullDescription) {
                  bodyFragment.append(createElement('p', 'dynamic-entry-description', entry.fullDescription));
                }

                const metaItems = [
                  ['Authors', details.authors],
                  ['Publisher', details.publisher || details.issuer],
                  ['Publication date', details.publicationDate || details.date],
                  ['Year', details.publicationYear],
                  ['Research domain', details.researchDomain],
                  ['Paper type', details.paperType],
                  ['Publication', details.publicationName],
                  ['Conference / Journal', details.conferenceJournal],
                  ['DOI', details.doi]
                ];
                const populatedMeta = metaItems.filter(([, value]) => Boolean(value));
                Object.entries(details.customFields || {}).forEach(([label, value]) => {
                  if (typeof value === 'string' && value.trim()) populatedMeta.push([label, value]);
                });

                if (populatedMeta.length) {
                  const metaList = createElement('dl', 'dynamic-meta-list');
                  populatedMeta.forEach(([label, value]) => {
                    const row = createElement('div', 'dynamic-meta-row');
                    row.append(createElement('dt', '', label));
                    row.append(createElement('dd', '', value));
                    metaList.append(row);
                  });
                  bodyFragment.append(metaList);
                }

                if (Array.isArray(entry.tags) && entry.tags.length) {
                  const tags = createElement('div', 'project-tags');
                  entry.tags.filter((tag) => typeof tag === 'string' && tag.trim()).forEach((tag) => {
                    tags.append(createElement('span', '', tag));
                  });
                  if (tags.childElementCount) bodyFragment.append(tags);
                }

                const links = createElement('div', 'dynamic-entry-links');
                const linkedUrls = new Set();
                const addPaperLink = (label, url) => {
                  const link = safeLink(label, url);
                  if (!link || linkedUrls.has(link.href)) return;
                  linkedUrls.add(link.href);
                  links.append(link);
                };
                const doiUrl = details.doiUrl || (details.doi
                  ? (/^https?:\/\//i.test(details.doi) ? details.doi : `https://doi.org/${encodeURI(details.doi)}`)
                  : '');
                const firstOtherLink = Array.isArray(entry.externalLinks)
                  ? entry.externalLinks.find((item) => item && window.PortfolioResearch.safeWebUrl(item.url))
                  : null;
                const primaryPaperUrl = details.publisherUrl || doiUrl ||
                  details.googleScholarPaperUrl || details.scopusDocumentUrl ||
                  details.researchGateUrl || (firstOtherLink && firstOtherLink.url);
                if (primaryPaperUrl) addPaperLink('View publication', primaryPaperUrl);
                [
                  ['Google Scholar paper', details.googleScholarPaperUrl],
                  ['Scopus document', details.scopusDocumentUrl],
                  ['ORCID author profile', details.orcidProfileUrl],
                  ['DOI', doiUrl],
                  ['Publisher publication', details.publisherUrl],
                  ['ResearchGate paper', details.researchGateUrl]
                ].forEach(([label, url]) => {
                  if (url) addPaperLink(label, url);
                });
                if (details.credentialUrl) addPaperLink('View credential', details.credentialUrl);
                if (details.articleUrl) addPaperLink('Read article', details.articleUrl);
                (Array.isArray(entry.externalLinks) ? entry.externalLinks : []).forEach((item) => {
                  if (!item || typeof item.label !== 'string' || typeof item.url !== 'string') return;
                  addPaperLink(item.label, item.url);
                });

                bodyFragment.append(links);
                modalBody.append(bodyFragment);

                if (window.PortfolioStore) {
                  (async () => {
                    if (imageAssetId) {
                      try {
                        const imgAsset = await window.PortfolioStore.getAsset(imageAssetId);
                        const { preferredUrl } = resolveAssetUrls(imgAsset);
                        if (sessionId === detailsModalSession && imgAsset && preferredUrl && imgAsset.type !== 'application/pdf') {
                          const img = createElement('img', 'dynamic-entry-image');
                          img.alt = entry.title || '';
                          img.decoding = 'async';
                          bindImageWithFallback(img, imgAsset, {
                            blobRegistry: detailsModalBlobUrls,
                            onError: (failedUrl) => {
                              img.remove();
                              window.PortfolioStore.revokeAssetUrl(failedUrl);
                            }
                          });
                          asyncMediaSlot.append(img);
                        }
                      } catch {
                        // Ignore optional image error inside modal
                      }
                    }
                    if (entry.pdfAssetId) {
                      try {
                        const pdfAsset = await window.PortfolioStore.getAsset(entry.pdfAssetId);
                        const pdfUrl = window.PortfolioStore.resolveAssetUrl(pdfAsset);
                        if (sessionId === detailsModalSession && pdfAsset && pdfUrl && pdfAsset.type === 'application/pdf') {
                          const link = createElement('a', 'button button-secondary', 'Download paper PDF');
                          link.href = pdfUrl;
                          link.target = '_blank';
                          link.rel = 'noopener noreferrer';
                          if (pdfUrl.startsWith('blob:')) detailsModalBlobUrls.push(pdfUrl);
                          links.append(link);
                        }
                      } catch {
                        // Ignore optional PDF error
                      }
                    }
                    if (Array.isArray(entry.supplementaryAssetIds)) {
                      for (const suppId of entry.supplementaryAssetIds) {
                        try {
                          const suppAsset = await window.PortfolioStore.getAsset(suppId);
                          const suppUrl = window.PortfolioStore.resolveAssetUrl(suppAsset);
                          if (sessionId !== detailsModalSession || !suppAsset || !suppUrl || suppAsset.type !== 'application/pdf') continue;
                          const link = createElement('a', 'button button-secondary', `Supplementary: ${suppAsset.name || 'PDF file'}`);
                          link.href = suppUrl;
                          link.download = suppAsset.name || 'supplementary.pdf';
                          link.rel = 'noopener noreferrer';
                          if (suppUrl.startsWith('blob:')) detailsModalBlobUrls.push(suppUrl);
                          links.append(link);
                        } catch {
                          // Ignore optional supplementary PDF error
                        }
                      }
                    }
                  })();
                }
              }
            });
          };

          bindModalCardTrigger(card, toggleButton, openResearchModal);
          grid.append(card);
          continue;
        }

        if (imageAssetId) await addManagedImage(card, imageAssetId, entry.title, 'dynamic-entry-image');
        card.append(createElement('h3', '', entry.title));

        if (entry.shortDescription) {
          card.append(createElement('p', 'dynamic-entry-summary', entry.shortDescription));
        }
        if (entry.fullDescription) {
          card.append(createElement('p', 'dynamic-entry-description', entry.fullDescription));
        }

        const metaItems = [
          ['Authors', details.authors],
          ['Publisher', details.publisher || details.issuer],
          ['Date', details.publicationDate || details.date]
        ];
        const populatedMeta = metaItems.filter(([, value]) => Boolean(value));
        Object.entries(details.customFields || {}).forEach(([label, value]) => {
          if (typeof value === 'string' && value.trim()) populatedMeta.push([label, value]);
        });

        if (populatedMeta.length) {
          const metaList = createElement('dl', 'dynamic-meta-list');
          populatedMeta.forEach(([label, value]) => {
            const row = createElement('div', 'dynamic-meta-row');
            row.append(createElement('dt', '', label));
            row.append(createElement('dd', '', value));
            metaList.append(row);
          });
          card.append(metaList);
        }

        const links = createElement('div', 'dynamic-entry-links');
        const linkedUrls = new Set();
        const addPaperLink = (label, url) => {
          const link = safeLink(label, url);
          if (!link || linkedUrls.has(link.href)) return;
          linkedUrls.add(link.href);
          links.append(link);
        };
        if (details.doi) {
          const doiUrl = /^https?:\/\//i.test(details.doi)
            ? details.doi
            : `https://doi.org/${details.doi.replace(/^doi:\s*/i, '')}`;
          addPaperLink('DOI / Paper', doiUrl);
        }
        if (details.credentialUrl) {
          addPaperLink('View credential', details.credentialUrl);
        }
        if (details.articleUrl) {
          addPaperLink('Read article', details.articleUrl);
        }
        (Array.isArray(entry.externalLinks) ? entry.externalLinks : []).forEach((item) => {
          if (!item || typeof item.label !== 'string' || typeof item.url !== 'string') return;
          addPaperLink(item.label, item.url);
        });
        if (entry.pdfAssetId && window.PortfolioStore) {
          try {
            const asset = await window.PortfolioStore.getAsset(entry.pdfAssetId);
            const pdfUrl = window.PortfolioStore.resolveAssetUrl(asset);
            if (asset && pdfUrl && asset.type === 'application/pdf') {
              const link = createElement('a', 'button button-secondary', 'View PDF');
              link.href = pdfUrl;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              if (pdfUrl.startsWith('blob:')) dynamicAssetUrls.push(link.href);
              links.append(link);
            }
          } catch (error) {
            console.error('A dynamic section PDF could not be loaded.', error);
          }
        }
        if (Array.isArray(entry.tags) && entry.tags.length) {
          const tags = createElement('div', 'project-tags');
          entry.tags.filter((tag) => typeof tag === 'string' && tag.trim()).forEach((tag) => {
            tags.append(createElement('span', '', tag));
          });
          if (tags.childElementCount) card.append(tags);
        }
        if (links.childElementCount) card.append(links);
        grid.append(card);
      }
      if (publicEntries.length) container.append(grid);
      else if (isResearchSection) {
        container.append(createElement('p', 'research-empty-state', 'No research or publication records have been published in this section yet.'));
      }
      sectionElement.append(container);
      mount.append(sectionElement);
    }
    const hasPublishedResearchSection = publishedSections.some((section) =>
      window.PortfolioResearch && window.PortfolioResearch.isResearchSection(section));
    if (!hasPublishedResearchSection) {
      const emptySection = createElement('section', 'section dynamic-section dynamic-section-research research-empty-section');
      emptySection.id = 'research-publications';
      emptySection.dataset.builtinSection = 'research';
      emptySection.setAttribute('aria-labelledby', 'researchEmptyTitle');
      const container = createElement('div', 'container');
      const heading = createElement('div', 'section-heading split-heading');
      const headingMain = createElement('div', '');
      headingMain.append(
        createElement('p', 'eyebrow', 'RESEARCH & PUBLICATIONS'),
        createElement('h2', '', 'Research & publications.')
      );
      headingMain.querySelector('h2').id = 'researchEmptyTitle';
      heading.append(headingMain);
      container.append(heading);
      const emptyBox = createElement('div', 'research-empty-state');
      emptyBox.append(createElement('span', 'research-empty-badge', 'ARCHIVE'));
      emptyBox.append(createElement('p', '', 'No research or publications have been published yet.'));
      container.append(emptyBox);
      emptySection.append(container);
      mount.append(emptySection);
    }
    renumberSections();
    if (window.PortfolioAnimations) window.PortfolioAnimations.initialize(mount);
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

  function flattenTechnologies(technologies) {
    return Object.values(technologies || {}).flatMap((values) => Array.isArray(values) ? values : []);
  }

  function updateProjectFilterStatus() {
    const cards = [...projectGrid.querySelectorAll('.project-card')];
    const visibleCount = cards.filter((card) => !card.hidden).length;
    if (projectsSectionCount) {
      const totalCount = cards.length;
      projectsSectionCount.textContent = `${String(totalCount).padStart(2, '0')} published ${totalCount === 1 ? 'project' : 'projects'}`;
    }
    projectFilterStatus.textContent = selectedCategory === 'all'
      ? `Showing ${visibleCount} ${visibleCount === 1 ? 'project' : 'projects'}`
      : `${visibleCount} ${visibleCount === 1 ? 'project' : 'projects'} in ${categoryLabel(selectedCategory)}`;
  }

  function applyProjectFilter() {
    const visibleCards = [];
    projectGrid.querySelectorAll('.project-card').forEach((card) => {
      const categories = card.dataset.categories.split(/\s+/);
      const visible = selectedCategory === 'all' || categories.includes(selectedCategory);
      card.hidden = !visible;
      card.classList.remove('is-lead-spread', 'is-filter-enter');
      if (visible) {
        visibleCards.push(card);
      }
    });
    const hasFeaturedVisible = visibleCards.some((card) => card.classList.contains('is-featured'));
    if (!hasFeaturedVisible && visibleCards.length >= 3 && visibleCards.length % 2 === 1) {
      visibleCards[0].classList.add('is-lead-spread');
    }
    if (window.PortfolioAnimations && typeof window.PortfolioAnimations.refreshProjects === 'function') {
      window.PortfolioAnimations.refreshProjects(projectGrid);
    }
    updateProjectFilterStatus();
  }

  function resolveVisualVariant(project) {
    const id = String(project.id || '').toLowerCase();
    const cats = project.categories || [];
    if (id.includes('fincell') || cats.includes('mobile')) return 'mobile';
    if (id.includes('reward') || (cats.includes('web') && cats.includes('browser'))) return 'ledger';
    if (id.includes('slot') || cats.includes('browser')) return 'scheduler';
    if (id.includes('market')) return 'analytics';
    if (id.includes('codemind') || cats.includes('ai')) return 'neural';
    if (cats.includes('research')) return 'research';
    return 'web';
  }

  function buildPlaceholderSchematic(project, isDialog) {
    const variant = resolveVisualVariant(project);
    const schematic = createElement('div', `visual-schematic schematic-${variant}${isDialog ? ' is-dialog-schematic' : ''}`);
    schematic.setAttribute('aria-hidden', 'true');

    const watermark = createElement('span', 'schematic-watermark', (project.categories || ['PROJECT']).map(categoryLabel).slice(0, 1)[0].toUpperCase());
    schematic.append(watermark);

    if (variant === 'mobile') {
      const frame = createElement('div', 'schematic-device');
      const bar = createElement('div', 'schematic-device-bar');
      const mapGrid = createElement('div', 'schematic-device-map');
      const pin = createElement('span', 'schematic-pin');
      const card = createElement('div', 'schematic-device-card');
      card.append(createElement('span', 'line-short'), createElement('span', 'line-wide'));
      mapGrid.append(pin);
      frame.append(bar, mapGrid, card);
      schematic.append(frame);
    } else if (variant === 'ledger') {
      const panel = createElement('div', 'schematic-browser-frame');
      const topbar = createElement('div', 'schematic-browser-dots');
      topbar.append(createElement('i'), createElement('i'), createElement('i'));
      const split = createElement('div', 'schematic-ledger-nodes');
      split.append(
        createElement('span', 'schematic-node-pill', 'EXT'),
        createElement('span', 'schematic-node-arrow', '→'),
        createElement('span', 'schematic-node-pill', 'API'),
        createElement('span', 'schematic-node-arrow', '→'),
        createElement('span', 'schematic-node-pill', 'DB')
      );
      panel.append(topbar, split);
      schematic.append(panel);
    } else if (variant === 'scheduler') {
      const panel = createElement('div', 'schematic-schedule-card');
      const row1 = createElement('div', 'schematic-schedule-row is-active');
      const row2 = createElement('div', 'schematic-schedule-row');
      const row3 = createElement('div', 'schematic-schedule-row');
      panel.append(row1, row2, row3);
      schematic.append(panel);
    } else if (variant === 'analytics') {
      const chart = createElement('div', 'schematic-chart');
      [30, 48, 42, 65, 58, 78, 92].forEach((height, idx) => {
        const bar = createElement('span', `schematic-bar${idx === 6 ? ' is-peak' : ''}`);
        bar.style.height = `${height}%`;
        chart.append(bar);
      });
      schematic.append(chart);
    } else if (variant === 'neural') {
      const mesh = createElement('div', 'schematic-neural');
      mesh.append(
        createElement('span', 'neural-ring neural-ring-1'),
        createElement('span', 'neural-ring neural-ring-2'),
        createElement('span', 'neural-core', 'LLM'),
        createElement('span', 'neural-sat sat-1'),
        createElement('span', 'neural-sat sat-2'),
        createElement('span', 'neural-sat sat-3')
      );
      schematic.append(mesh);
    } else {
      const wireframe = createElement('div', 'schematic-wireframe');
      wireframe.append(
        createElement('span', 'wire-header'),
        createElement('span', 'wire-col-a'),
        createElement('span', 'wire-col-b')
      );
      schematic.append(wireframe);
    }

    const badge = createElement('span', 'placeholder-badge', 'CONCEPT PLACEHOLDER');
    schematic.append(badge);
    return schematic;
  }

  const architectureDiagrams = {
    fincell: {
      source: 'Flutter communicates with native Android functionality through a MethodChannel. Kotlin LocationForegroundService handles background tracking, while Android BootReceiver supports service restart handling. Firebase maintains device-specific tracking information.',
      flows: [
        ['Flutter app', '↔', 'Android MethodChannel', '↔', 'Kotlin LocationForegroundService'],
        ['Android BootReceiver', '→', 'Kotlin LocationForegroundService'],
        ['Flutter app', '↔', 'Firebase Authentication · Firebase Storage · Cloud Firestore']
      ]
    },
    rewards: {
      source: 'The Chrome extension adds a floating trigger and modal to the portal interface. It communicates with a FastAPI backend, which uses PostgreSQL and an independent demonstration ledger.',
      flows: [
        ['Chrome extension · portal interface', '→', 'FastAPI backend'],
        ['FastAPI backend', '→', 'PostgreSQL · independent demonstration ledger']
      ]
    }
  };

  function appendArchitectureDiagram(parent, project) {
    const architecture = project.details && architectureDiagrams[project.id];
    const figure = createElement('figure', 'architecture-diagram');
    figure.setAttribute('aria-label', `Architecture flow for ${project.title}`);

    if (architecture && project.details.systemArchitecture === architecture.source) {
      figure.append(createElement('figcaption', 'architecture-caption', 'Component interaction flow'));
      architecture.flows.forEach((flow) => {
        const row = createElement('div', 'architecture-flow');
        row.setAttribute('aria-label', flow.filter((_, index) => index % 2 === 0).join(' to '));
        flow.forEach((part, index) => {
          row.append(createElement('span', index % 2 === 0 ? 'architecture-node' : 'architecture-connector', part));
        });
        figure.append(row);
      });
      parent.append(figure);
      return;
    }

    const tech = project.technologies || {};
    const clientLayer = [...(tech.frameworks || []), ...(tech.languages || [])].slice(0, 3);
    const serviceLayer = [...(tech.backend || []), ...(tech.libraries || [])].slice(0, 3);
    const dataLayer = [...(tech.databases || []), ...(tech.tools || [])].slice(0, 3);
    const layers = [
      ['Interface / Core', clientLayer],
      ['Logic / Processing', serviceLayer],
      ['Storage / Tooling', dataLayer]
    ].filter(([, items]) => items.length > 0);
    if (layers.length < 2) return;

    figure.append(createElement('figcaption', 'architecture-caption', 'Technical stack layers'));
    const row = createElement('div', 'architecture-flow');
    layers.forEach(([label, items], index) => {
      const node = createElement('div', 'architecture-node architecture-layer-node');
      node.append(createElement('small', 'architecture-layer-label', label));
      node.append(createElement('span', '', items.join(' · ')));
      row.append(node);
      if (index < layers.length - 1) {
        row.append(createElement('span', 'architecture-connector', '→'));
      }
    });
    figure.append(row);
    parent.append(figure);
  }

  function renderProject(project, index) {
    const categories = project.categories || [];
    const card = createElement('article', `project-card${project.featured ? ' is-featured' : ''}`);
    card.dataset.projectId = project.id;
    card.dataset.categories = categories.join(' ');

    const visual = createElement('div', 'project-visual project-visual-managed');
    visual.setAttribute('aria-label', `${project.title} project preview`);

    const schematic = buildPlaceholderSchematic(project, false);
    const placeholderTitle = createElement('span', 'project-placeholder-title', project.title);
    visual.append(schematic);
    visual.append(placeholderTitle);
    visual.append(createElement('span', 'visual-label', categories.map(categoryLabel).join(' · ') || 'PROJECT'));
    if (project.featured) {
      visual.append(createElement('span', 'project-featured-badge', 'FEATURED'));
    }
    card.append(visual);

    const thumbnailId = project.media && project.media.thumbnailAssetId;
    if (thumbnailId && window.PortfolioStore) {
      window.PortfolioStore.getAsset(thumbnailId).then((asset) => {
        const { preferredUrl } = resolveAssetUrls(asset);
        if (!preferredUrl || !card.isConnected) return;
        const image = createElement('img', 'project-thumbnail');
        image.alt = `${project.title} preview`;
        image.width = 640;
        image.height = 360;
        image.loading = 'lazy';
        image.decoding = 'async';
        bindImageWithFallback(image, asset, {
          blobRegistry: publicImageUrls,
          onLoad: () => {
            placeholderTitle.hidden = true;
            schematic.hidden = true;
            visual.classList.add('has-real-image');
          },
          onError: (failedUrl) => {
            image.remove();
            window.PortfolioStore.revokeAssetUrl(failedUrl);
            publicImageUrls = publicImageUrls.filter((url) => url !== failedUrl);
            placeholderTitle.hidden = false;
            schematic.hidden = false;
            visual.classList.remove('has-real-image');
            projectStatus.textContent = `The saved image for ${project.title} could not be displayed; showing its placeholder instead.`;
            projectStatus.hidden = false;
            console.error('A saved project thumbnail could not be displayed.', project.id);
          }
        });
        visual.prepend(image);
      }).catch((error) => {
        console.error('A local project thumbnail could not be loaded.', error);
        projectStatus.textContent = 'Some saved project images could not be loaded.';
        projectStatus.hidden = false;
      });
    }

    const information = createElement('div', 'project-info');
    const infoHeader = createElement('div', 'project-info-header');
    infoHeader.append(createElement('span', 'project-index-num', String(index + 1).padStart(2, '0')));
    infoHeader.append(createElement('div', 'project-type', categories.map(categoryLabel).join(' · ').toUpperCase()));
    information.append(infoHeader);
    information.append(createElement('h3', '', project.title));
    information.append(createElement('p', 'managed-project-description', project.shortDescription));

    const tags = createElement('div', 'project-tags');
    const technologies = flattenTechnologies(project.technologies);
    technologies.slice(0, 5).forEach((technology) => {
      tags.append(createElement('span', '', technology));
    });
    if (technologies.length > 5) {
      tags.append(createElement('span', 'project-tags-more', `+${technologies.length - 5}`));
    }
    information.append(tags);

    const projectLinks = createElement('div', 'project-card-links');
    [
      ['github', 'Repository'],
      ['demo', 'Live demo']
    ].forEach(([key, label]) => {
      const link = safeLink(label, project.links && project.links[key]);
      if (link) {
        link.classList.add('project-card-link');
        projectLinks.append(link);
      }
    });
    if (projectLinks.childElementCount) information.append(projectLinks);

    const footer = createElement('div', 'project-footer');
    const statusChip = createElement('span', 'project-status-pill', project.status);
    footer.append(statusChip);
    const detailsButton = createElement('button', 'detail-button', 'View Case Study →');
    detailsButton.type = 'button';
    detailsButton.setAttribute('aria-label', `View project details for ${project.title}`);
    detailsButton.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('portfolio:open-project', { detail: project.id }));
    });
    footer.append(detailsButton);
    information.append(footer);
    card.append(information);
    projectGrid.append(card);
  }

  document.querySelectorAll('.filter-button').forEach((button) => {
    button.addEventListener('click', () => {
      selectedCategory = button.dataset.filter;
      document.querySelectorAll('.filter-button').forEach((filterButton) => {
        const selected = filterButton === button;
        filterButton.classList.toggle('is-active', selected);
        filterButton.setAttribute('aria-pressed', String(selected));
      });
      applyProjectFilter();
    });
  });

  function initializeCaseStudyReveal(content) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        !('IntersectionObserver' in window)) return;
    if (caseStudyRevealObserver) caseStudyRevealObserver.disconnect();
    const dialog = document.getElementById('projectDialog');
    const targets = [...content.querySelectorAll('.case-study-block, .detail-section')];
    targets.forEach((target) => {
      target.classList.add('case-study-reveal');
      target.classList.remove('is-revealed', 'is-visible');
    });
    caseStudyRevealObserver = new IntersectionObserver((observations) => {
      observations.forEach((observation) => {
        const target = observation.target;
        if (!observation.isIntersecting || observation.intersectionRatio === 0) {
          target.classList.remove('is-revealed', 'is-visible');
          return;
        }
        const tallBlock = observation.boundingClientRect.height > (dialog ? dialog.clientHeight : window.innerHeight) * 0.7;
        if (observation.intersectionRatio >= 0.05 || tallBlock) {
          target.classList.add('is-revealed', 'is-visible');
        }
      });
    }, { threshold: [0, 0.06], root: dialog });
    targets.forEach((target) => caseStudyRevealObserver.observe(target));
  }

  const projectDialogElement = document.getElementById('projectDialog');
  const caseStudyProgressBar = document.getElementById('caseStudyProgressBar');
  if (projectDialogElement && caseStudyProgressBar) {
    projectDialogElement.addEventListener('scroll', () => {
      const maxScroll = projectDialogElement.scrollHeight - projectDialogElement.clientHeight;
      const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, projectDialogElement.scrollTop / maxScroll)) : 0;
      caseStudyProgressBar.style.transform = `scaleX(${ratio})`;
    }, { passive: true });
  }

  window.addEventListener('portfolio:open-project', (event) => {
    const project = activeProjects.find((item) => item.id === event.detail);
    if (!project) return;

    const toolbarTitle = document.getElementById('dialogToolbarTitle');
    if (toolbarTitle) toolbarTitle.textContent = project.title;
    if (caseStudyProgressBar) caseStudyProgressBar.style.transform = 'scaleX(0)';

    document.getElementById('dialogTitle').textContent = project.title;
    document.getElementById('dialogOverview').textContent = project.overview;
    document.getElementById('dialogStatus').textContent = project.status;
    document.getElementById('dialogFooterStatus').textContent = project.status;
    document.getElementById('dialogCategory').textContent =
      (project.categories || []).map(categoryLabel).join(' · ').toUpperCase() || 'PROJECT CASE STUDY';

    const allTechnologyNames = flattenTechnologies(project.technologies);
    const technologySummary = allTechnologyNames.slice(0, 6).join(' · ');
    document.getElementById('dialogTechnologySummary').textContent =
      technologySummary ? `${technologySummary}${allTechnologyNames.length > 6 ? ` +${allTechnologyNames.length - 6}` : ''}` : '';

    const previewBox = document.getElementById('dialogPreview');
    const previewImage = document.getElementById('dialogPreviewImage');
    const previewPlaceholder = document.getElementById('dialogPreviewPlaceholder');
    previewBox.querySelectorAll('.visual-schematic').forEach((node) => node.remove());
    const dialogSchematic = buildPlaceholderSchematic(project, true);
    previewBox.prepend(dialogSchematic);
    previewPlaceholder.textContent = project.title;
    previewPlaceholder.hidden = false;
    previewImage.hidden = true;
    previewImage.removeAttribute('src');
    previewBox.classList.remove('has-real-image');

    const previewAssetIds = [
      project.media && project.media.thumbnailAssetId,
      ...(project.media && Array.isArray(project.media.screenshotAssetIds)
        ? project.media.screenshotAssetIds
        : [])
    ].filter((assetId, index, ids) => typeof assetId === 'string' && ids.indexOf(assetId) === index);
    const loadPreview = async () => {
      for (const assetId of previewAssetIds) {
        const asset = await window.PortfolioStore.getAsset(assetId).catch(() => null);
        const { preferredUrl, fallbackUrl } = resolveAssetUrls(asset);
        if (!preferredUrl) continue;
        let currentUrl = preferredUrl;
        let triedFallback = false;
        previewImage.alt = `${project.title} project preview`;
        previewImage.decoding = 'async';
        previewImage.onload = () => {
          previewPlaceholder.hidden = true;
          dialogSchematic.hidden = true;
          previewImage.hidden = false;
          previewBox.classList.add('has-real-image');
        };
        previewImage.onerror = () => {
          window.PortfolioStore.revokeAssetUrl(currentUrl);
          if (!triedFallback && fallbackUrl && fallbackUrl !== currentUrl) {
            triedFallback = true;
            currentUrl = fallbackUrl;
            if (currentUrl.startsWith('blob:')) publicImageUrls.push(currentUrl);
            previewImage.src = currentUrl;
            return;
          }
          previewImage.hidden = true;
          previewPlaceholder.hidden = false;
          dialogSchematic.hidden = false;
          previewBox.classList.remove('has-real-image');
        };
        if (currentUrl.startsWith('blob:')) publicImageUrls.push(currentUrl);
        previewImage.src = currentUrl;
        break;
      }
    };
    loadPreview();

    const screenshotGallery = document.getElementById('dialogScreenshots');
    const screenshotHeading = document.getElementById('dialogScreenshotsHeading');
    screenshotGallery.replaceChildren();
    const screenshots = project.media && Array.isArray(project.media.screenshotAssetIds)
      ? project.media.screenshotAssetIds.filter((assetId) => typeof assetId === 'string')
      : [];
    screenshotGallery.hidden = true;
    screenshotHeading.hidden = true;
    screenshots.forEach((assetId, index) => {
      window.PortfolioStore.getAsset(assetId).then((asset) => {
        const { preferredUrl } = resolveAssetUrls(asset);
        if (!preferredUrl || !screenshotGallery.isConnected) return;
        const image = createElement('img', 'project-screenshot');
        image.alt = asset.name || `${project.title} screenshot ${index + 1}`;
        image.loading = 'lazy';
        image.decoding = 'async';
        bindImageWithFallback(image, asset, {
          blobRegistry: publicImageUrls,
          onLoad: () => {
            screenshotHeading.hidden = false;
            screenshotGallery.hidden = false;
          },
          onError: (failedUrl) => {
            image.remove();
            window.PortfolioStore.revokeAssetUrl(failedUrl);
            publicImageUrls = publicImageUrls.filter((url) => url !== failedUrl);
            console.error('A saved project screenshot could not be displayed.', project.id, assetId);
          }
        });
        screenshotGallery.append(image);
      }).catch((error) => {
        console.error('A local project screenshot could not be loaded.', error);
      });
    });

    const content = document.getElementById('projectDetailsContent');
    content.replaceChildren();

    const details = project.details || {};
    const overviewKeys = [
      ['problemStatement', 'Problem Statement'],
      ['objective', 'Project Objective'],
      ['roleContributions', 'My Role & Contributions']
    ];
    const overviewSections = overviewKeys
      .map(([key, title], idx) => {
        const value = details[key];
        if (!value) return null;
        const section = createElement('section', 'detail-section case-study-overview-item');
        section.dataset.detailKey = key;
        section.append(createElement('p', 'detail-index', `0${idx + 1}`));
        section.append(createElement('h3', '', title));
        section.append(createElement('p', '', value));
        return section;
      })
      .filter(Boolean);
    if (overviewSections.length) {
      const overview = createElement('section', 'case-study-block case-study-overview');
      overview.append(createElement('p', 'case-study-kicker', '01 / PROJECT OVERVIEW'));
      const grid = createElement('div', 'case-study-overview-grid');
      overviewSections.forEach((section) => grid.append(section));
      overview.append(grid);
      content.append(overview);
    }

    if (Array.isArray(details.majorFeatures) && details.majorFeatures.length) {
      const features = createElement('section', 'case-study-block case-study-features-block');
      features.dataset.detailKey = 'majorFeatures';
      features.append(createElement('p', 'case-study-kicker', '02 / CORE CAPABILITIES'));
      features.append(createElement('h3', 'case-study-block-title', 'Key Features'));
      const grid = createElement('div', 'case-study-feature-grid');
      details.majorFeatures.forEach((feature, index) => {
        const item = createElement('article', 'case-study-feature');
        item.append(createElement('span', 'case-study-feature-index', String(index + 1).padStart(2, '0')));
        item.append(createElement('p', '', feature));
        grid.append(item);
      });
      features.append(grid);
      content.append(features);
    }

    if (details.systemArchitecture || details.applicationWorkflow) {
      const system = createElement('section', 'case-study-block case-study-system-block');
      system.append(createElement('p', 'case-study-kicker', '03 / SYSTEM STORY'));
      if (details.systemArchitecture) {
        const architecture = createElement('section', 'detail-section case-study-architecture');
        architecture.dataset.detailKey = 'systemArchitecture';
        architecture.append(createElement('h3', '', 'System Architecture'));
        architecture.append(createElement('p', '', details.systemArchitecture));
        appendArchitectureDiagram(architecture, project);
        system.append(architecture);
      }
      if (details.applicationWorkflow) {
        const workflow = createElement('section', 'detail-section case-study-workflow');
        workflow.dataset.detailKey = 'applicationWorkflow';
        workflow.append(createElement('h3', '', 'Application Workflow'));
        if (Array.isArray(details.applicationWorkflow)) {
          const steps = createElement('ol', 'case-study-workflow-list');
          details.applicationWorkflow.forEach((step) => {
            const item = createElement('li', 'case-study-workflow-step');
            item.append(createElement('span', '', String(steps.childElementCount + 1).padStart(2, '0')));
            item.append(createElement('p', '', step));
            steps.append(item);
          });
          workflow.append(steps);
        } else {
          workflow.append(createElement('p', '', details.applicationWorkflow));
        }
        system.append(workflow);
      }
      content.append(system);
    }

    const implementationKeys = [
      ['frontendImplementation', 'Frontend Implementation', 'CLIENT / UI'],
      ['backendImplementation', 'Backend Implementation', 'SERVER / LOGIC'],
      ['databaseDesign', 'Database Design', 'DATA / STORAGE'],
      ['apiIntegration', 'API Integration', 'BRIDGE / API']
    ];
    const implementationSections = implementationKeys
      .map(([key, title, layerTag]) => {
        const value = details[key];
        if (!value) return null;
        const section = createElement('section', 'detail-section case-study-implementation-item');
        section.dataset.detailKey = key;
        section.append(createElement('span', 'case-study-layer-tag', layerTag));
        section.append(createElement('h3', '', title));
        section.append(createElement('p', '', value));
        return section;
      })
      .filter(Boolean);
    if (implementationSections.length) {
      const implementation = createElement('section', 'case-study-block case-study-implementation-block');
      implementation.append(createElement('p', 'case-study-kicker', '04 / TECHNICAL IMPLEMENTATION'));
      implementation.append(createElement('h3', 'case-study-block-title', 'How the project is built'));
      const grid = createElement('div', 'case-study-implementation-grid');
      implementationSections.forEach((section) => grid.append(section));
      implementation.append(grid);
      content.append(implementation);
    }

    if (details.challengesFaced || details.solutionsImplemented) {
      const challenges = createElement('section', 'case-study-block case-study-challenges-block');
      challenges.append(createElement('p', 'case-study-kicker', '05 / CHALLENGES & SOLUTIONS'));
      challenges.append(createElement('h3', 'case-study-block-title', 'From constraint to implementation'));
      const grid = createElement('div', 'case-study-challenge-grid');
      if (details.challengesFaced) {
        const challenge = createElement('article', 'case-study-challenge');
        challenge.append(createElement('p', 'case-study-challenge-label', 'Constraint / Challenge'));
        challenge.append(createElement('p', '', details.challengesFaced));
        grid.append(challenge);
      }
      if (details.solutionsImplemented) {
        const solution = createElement('article', 'case-study-challenge is-solution');
        solution.append(createElement('p', 'case-study-challenge-label', 'Implemented Solution'));
        solution.append(createElement('p', '', details.solutionsImplemented));
        grid.append(solution);
      }
      challenges.append(grid);
      content.append(challenges);
    }

    if (details.keyLearnings || details.futureEnhancements) {
      const closing = createElement('section', 'case-study-block case-study-closing');
      closing.append(createElement('p', 'case-study-kicker', '06 / REFLECTION'));
      const grid = createElement('div', 'case-study-closing-grid');
      if (details.keyLearnings) {
        const learning = createElement('article', 'case-study-closing-item');
        learning.append(createElement('h3', '', 'Key Learnings'));
        learning.append(createElement('p', '', details.keyLearnings));
        grid.append(learning);
      }
      if (details.futureEnhancements) {
        const future = createElement('article', 'case-study-closing-item');
        future.append(createElement('h3', '', 'Future Enhancements'));
        future.append(createElement('p', '', details.futureEnhancements));
        grid.append(future);
      }
      closing.append(grid);
      content.append(closing);
    }

    const technologies = document.getElementById('dialogTechnologies');
    technologies.replaceChildren();
    Object.entries(project.technologies || {}).forEach(([category, values]) => {
      if (!Array.isArray(values) || !values.length) return;
      technologies.append(createElement('li', '', `${categoryLabel(category)}: ${values.join(', ')}`));
    });

    const links = document.getElementById('dialogLinks');
    const footerLinks = document.getElementById('dialogFooterLinks');
    links.replaceChildren();
    footerLinks.replaceChildren();
    const github = safeGitHubLink(project.links && project.links.github);
    const demo = safeLink('Live Demo', project.links && project.links.demo);
    const documentation = safeLink('Documentation', project.links && project.links.documentation);
    if (github) links.append(github);
    if (demo) {
      demo.classList.add('button', 'button-secondary');
      links.append(demo);
    }
    if (documentation) {
      documentation.classList.add('button', 'button-secondary');
      links.append(documentation);
    }
    [github, demo, documentation].filter(Boolean).forEach((link) => {
      footerLinks.append(link.cloneNode(true));
    });
    links.hidden = !links.childElementCount;
    footerLinks.hidden = !footerLinks.childElementCount;

    initializeCaseStudyReveal(content);

    const dialog = document.getElementById('projectDialog');
    if (projectDialogCloseTimer) window.clearTimeout(projectDialogCloseTimer);
    projectDialogCloseTimer = null;
    dialog.classList.remove('is-closing');
    if (!dialog.open) {
      projectDialogReturnFocus = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      dialog.showModal();
      dialog.scrollTop = 0;
      dialog.querySelector('.dialog-close').focus();
    } else {
      dialog.scrollTop = 0;
    }
    window.requestAnimationFrame(() => {
      const dialogRect = dialog.getBoundingClientRect();
      content.querySelectorAll('.case-study-reveal').forEach((block) => {
        const blockRect = block.getBoundingClientRect();
        if (blockRect.top < dialogRect.bottom - 12 && blockRect.bottom > dialogRect.top) {
          block.classList.add('is-revealed', 'is-visible');
        }
      });
    });
    document.body.classList.add('dialog-open');
  });

  const projectDialog = document.getElementById('projectDialog');
  function closeProjectDialog() {
    if (!projectDialog.open || projectDialog.classList.contains('is-closing')) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      projectDialog.close();
      return;
    }
    projectDialog.classList.add('is-closing');
    projectDialogCloseTimer = window.setTimeout(() => {
      projectDialog.close();
      projectDialog.classList.remove('is-closing');
      projectDialogCloseTimer = null;
    }, 180);
  }

  projectDialog.querySelector('.dialog-close').addEventListener('click', closeProjectDialog);
  document.getElementById('dialogBackToProjects').addEventListener('click', closeProjectDialog);
  projectDialog.addEventListener('click', (event) => {
    if (event.target === projectDialog) closeProjectDialog();
  });
  projectDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeProjectDialog();
  });
  projectDialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    closeProjectDialog();
  });
  projectDialog.addEventListener('close', () => {
    if (projectDialogCloseTimer) window.clearTimeout(projectDialogCloseTimer);
    projectDialogCloseTimer = null;
    projectDialog.classList.remove('is-closing');
    document.body.classList.remove('dialog-open');
    if (projectDialogReturnFocus && projectDialogReturnFocus.isConnected) projectDialogReturnFocus.focus();
    projectDialogReturnFocus = null;
  });

  function setProjects(projects) {
    if (!Array.isArray(projects)) throw new Error('Published project data must be a list.');
    publicImageUrls.forEach((url) => URL.revokeObjectURL(url));
    publicImageUrls = [];
    activeProjects = projects.filter((project) => project.published === true)
      .sort((left, right) => {
        if (Boolean(right.featured) !== Boolean(left.featured)) return right.featured ? 1 : -1;
        return (left.displayOrder || 0) - (right.displayOrder || 0);
      });
    projectGrid.replaceChildren();
    activeProjects.forEach((project, index) => renderProject(project, index));
    projectStatus.textContent = activeProjects.length ? '' : 'No published projects are available yet.';
    projectStatus.hidden = activeProjects.length > 0;
    applyProjectFilter();
    if (window.PortfolioAnimations) window.PortfolioAnimations.initialize(projectGrid);
  }

  function setLearningEntries(entries) {
    if (!Array.isArray(entries)) throw new Error('Published learning data must be a list.');
    learningGrid.replaceChildren();
    const publishedEntries = entries.filter((entry) => entry.published === true)
      .sort((left, right) => (left.displayOrder || 0) - (right.displayOrder || 0));
    learningEmpty.hidden = publishedEntries.length > 0;
    learningEmpty.textContent = 'No learning entries have been published yet.';
    publishedEntries.forEach((entry) => {
      const card = createElement('article', 'learning-card');

      const rail = createElement('div', 'learning-timeline-rail');
      rail.append(createElement('span', 'learning-timeline-dot'));
      if (entry.date) rail.append(createElement('p', 'learning-card-date', entry.date));
      if (entry.category) rail.append(createElement('p', 'learning-card-category', entry.category));
      card.append(rail);

      const body = createElement('div', 'learning-timeline-body');
      const header = createElement('div', 'learning-body-header');
      header.append(createElement('h3', '', entry.topic || entry.title || 'Learning entry'));
      if (entry.status) {
        const statusSlug = String(entry.status).toLowerCase().replace(/\s+/g, '-');
        header.append(createElement('span', `learning-status status-${statusSlug}`, entry.status));
      }
      body.append(header);

      const description = entry.whatLearned || entry.concepts || entry.exercises || entry.description || '';
      if (description) body.append(createElement('p', 'learning-card-description', description));
      if (Array.isArray(entry.technologies) && entry.technologies.length) {
        const technologies = createElement('div', 'project-tags');
        entry.technologies.forEach((name) => technologies.append(createElement('span', '', name)));
        body.append(technologies);
      }
      if (entry.codeExamples) {
        const code = createElement('pre', 'learning-code');
        code.append(createElement('code', '', entry.codeExamples));
        body.append(code);
      }
      card.append(body);
      learningGrid.append(card);
    });
    if (window.PortfolioAnimations) window.PortfolioAnimations.initialize(learningGrid);
  }

  const SOCIAL_ICON_SHAPES = {
    github: [
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M12 2C6.475 2 2 6.475 2 12a10.01 10.01 0 0 0 6.838 9.488c.5.087.687-.213.687-.476 0-.237-.012-1.024-.012-1.862-2.513.462-3.163-.613-3.363-1.175a3.64 3.64 0 0 0-1.025-1.413c-.35-.187-.85-.65-.012-.662a2 2 0 0 1 1.537 1.025 2.137 2.137 0 0 0 2.913.825 2.16 2.16 0 0 1 .637-1.337c-2.225-.25-4.55-1.113-4.55-4.938 0-1.088.387-1.987 1.025-2.687-.1-.25-.45-1.275.1-2.65 0 0 .837-.263 2.75 1.025a9.42 9.42 0 0 1 5 0c1.912-1.3 2.75-1.025 2.75-1.025.55 1.375.2 2.4.1 2.65.637.7 1.025 1.587 1.025 2.687 0 3.838-2.338 4.688-4.563 4.938.363.312.675.912.675 1.85 0 1.337-.012 2.412-.012 2.75 0 .262.187.575.687.475A10.01 10.01 0 0 0 22 12c0-5.525-4.475-10-10-10z' } }
    ],
    linkedin: [
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19M18.5 18.5V13.2A3.26 3.26 0 0 0 15.24 9.94C14.39 9.94 13.4 10.46 12.92 11.24V10.13H10.13V18.5H12.92V13.57C12.92 12.8 13.54 12.17 14.31 12.17A1.4 1.4 0 0 1 15.71 13.57V18.5H18.5M6.88 8.56A1.68 1.68 0 0 0 8.56 6.88C8.56 5.95 7.81 5.19 6.88 5.19A1.69 1.69 0 0 0 5.19 6.88C5.19 7.81 5.95 8.56 6.88 8.56M8.27 18.5V10.13H5.5V18.5H8.27Z' } }
    ],
    'google-scholar': [
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M12 3 1.5 9l10.5 6 8.5-4.86V17H22V9L12 3zm-6.5 9.1V16c0 1.66 2.91 3 6.5 3s6.5-1.34 6.5-3v-3.9L12 15.8 5.5 12.1z' } }
    ],
    scopus: [
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9.25', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8' } },
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M14.7 9.4c0-.9-.9-1.5-2.2-1.5-1.2 0-2.1.55-2.1 1.35 0 .68.5 1.05 1.65 1.3l1.3.28c1.75.38 2.65 1.15 2.65 2.52 0 1.58-1.38 2.65-3.45 2.65-1.95 0-3.32-.9-3.45-2.35h1.68c.12.7.82 1.1 1.78 1.1 1.1 0 1.78-.45 1.78-1.18 0-.62-.42-.98-1.5-1.22l-1.35-.3c-1.68-.38-2.58-1.16-2.58-2.48 0-1.58 1.38-2.62 3.35-2.62 1.88 0 3.18.88 3.28 2.35H14.7z' } }
    ],
    orcid: [
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9.25', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8' } },
      { tag: 'circle', attrs: { cx: '8.3', cy: '8.3', r: '1.05', fill: 'currentColor' } },
      { tag: 'rect', attrs: { x: '7.55', y: '10.3', width: '1.5', height: '6.2', rx: '0.5', fill: 'currentColor' } },
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M11 10.3h2.45c2.1 0 3.35 1.25 3.35 3.1s-1.25 3.1-3.35 3.1H11v-6.2zm1.5 1.35v3.5h.9c1.18 0 1.85-.68 1.85-1.75s-.67-1.75-1.85-1.75h-.9z' } }
    ],
    instagram: [
      { tag: 'rect', attrs: { x: '3', y: '3', width: '18', height: '18', rx: '5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9' } },
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '4', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9' } },
      { tag: 'circle', attrs: { cx: '17.3', cy: '6.7', r: '1.15', fill: 'currentColor' } }
    ],
    facebook: [
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z' } }
    ],
    x: [
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z' } }
    ],
    youtube: [
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M21.58 7.19a2.75 2.75 0 0 0-1.94-1.94C17.93 4.8 12 4.8 12 4.8s-5.93 0-7.64.45a2.75 2.75 0 0 0-1.94 1.94A28.6 28.6 0 0 0 2 12a28.6 28.6 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.94 1.94c1.71.45 7.64.45 7.64.45s5.93 0 7.64-.45a2.75 2.75 0 0 0 1.94-1.94A28.6 28.6 0 0 0 22 12a28.6 28.6 0 0 0-.42-4.81zM10 15.2V8.8l5.5 3.2-5.5 3.2z' } }
    ],
    medium: [
      { tag: 'circle', attrs: { cx: '7.1', cy: '12', r: '4.1', fill: 'currentColor' } },
      { tag: 'ellipse', attrs: { cx: '15.2', cy: '12', rx: '2.2', ry: '3.8', fill: 'currentColor' } },
      { tag: 'ellipse', attrs: { cx: '19.9', cy: '12', rx: '1.05', ry: '3.2', fill: 'currentColor' } }
    ],
    devto: [
      { tag: 'rect', attrs: { x: '2.5', y: '5', width: '19', height: '14', rx: '3.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8' } },
      { tag: 'path', attrs: { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: 'M6 9.3v5.4h1.35a2.1 2.1 0 0 0 0-5.4H6zm5.5 0v5.4m0-5.4h2.1m-2.1 2.7h1.7m-1.7 2.7h2.1m2.4-5.4 1.35 5.4L18.7 9.3' } }
    ],
    kaggle: [
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M7.5 3.5v17h2.35v-5.15l2.05-1.95 4.1 7.1h2.85l-5.25-8.8 4.85-4.7h-2.95l-5.65 5.65V3.5H7.5z' } }
    ],
    leetcode: [
      { tag: 'path', attrs: { fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: 'm14.8 4.2-6.9 6.9a2.8 2.8 0 0 0 0 3.96l4.15 4.14a2.8 2.8 0 0 0 3.96 0l1.55-1.55M10.4 12.1h7.6M13.6 7.4l2.9-2.9' } }
    ],
    hackerrank: [
      { tag: 'path', attrs: { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linejoin': 'round', d: 'M12 2.8 19.8 7.3v9.4L12 21.2 4.2 16.7V7.3L12 2.8z' } },
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M9 8h1.8v3.1h2.4V8H15v8h-1.8v-3.2h-2.4V16H9V8z' } }
    ],
    stackoverflow: [
      { tag: 'path', attrs: { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: 'M5.5 14.5V19h13v-4.5' } },
      { tag: 'path', attrs: { fill: 'currentColor', d: 'M8.2 16.5h7.6v-1.7H8.2v1.7zm.2-3.1 7.4 1.5.34-1.66-7.4-1.5-.34 1.66zm1-3.4 6.8 3.15.72-1.54-6.8-3.15-.72 1.54zm2.1-3.15 5.8 4.82 1.08-1.3-5.8-4.82-1.08 1.3zm3.4-2.55 3.9 6.3 1.44-.88-3.9-6.3-1.44.88z' } }
    ],
    website: [
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '9.2', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8' } },
      { tag: 'ellipse', attrs: { cx: '12', cy: '12', rx: '4.1', ry: '9.2', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7' } },
      { tag: 'path', attrs: { fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', d: 'M3.2 12h17.6' } }
    ]
  };

  function createPlatformIconElement(platformId) {
    const svgNs = 'http://www.w3.org/2000/svg';
    const wrap = createElement('span', 'social-link-icon');
    wrap.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('focusable', 'false');
    const shapes = SOCIAL_ICON_SHAPES[platformId] || SOCIAL_ICON_SHAPES.website;
    shapes.forEach((shape) => {
      const node = document.createElementNS(svgNs, shape.tag);
      Object.entries(shape.attrs).forEach(([key, val]) => node.setAttribute(key, val));
      svg.append(node);
    });
    wrap.append(svg);
    return wrap;
  }

  function detectSocialPlatform(parsedUrl, hintKeyOrLabel) {
    const host = (parsedUrl && parsedUrl.hostname ? parsedUrl.hostname : '').toLowerCase().replace(/^www\./, '');
    const path = (parsedUrl && parsedUrl.pathname ? parsedUrl.pathname : '').toLowerCase();
    const hint = String(hintKeyOrLabel || '').toLowerCase();

    if (host === 'github.com' || host.endsWith('.github.com') || host.endsWith('.github.io')) {
      return { id: 'github', name: 'GitHub' };
    }
    if (host === 'linkedin.com' || host.endsWith('.linkedin.com') || host === 'lnkd.in') {
      return { id: 'linkedin', name: 'LinkedIn' };
    }
    if (/^scholar\.google\.[a-z.]+$/.test(host) || (host.includes('google.') && path.includes('/scholar'))) {
      return { id: 'google-scholar', name: 'Google Scholar' };
    }
    if (host === 'scopus.com' || host.endsWith('.scopus.com')) {
      return { id: 'scopus', name: 'Scopus' };
    }
    if (host === 'orcid.org' || host.endsWith('.orcid.org')) {
      return { id: 'orcid', name: 'ORCID' };
    }
    if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
      return { id: 'instagram', name: 'Instagram' };
    }
    if (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.com' || host === 'fb.me') {
      return { id: 'facebook', name: 'Facebook' };
    }
    if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com') || host === 't.co') {
      return { id: 'x', name: 'X / Twitter' };
    }
    if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
      return { id: 'youtube', name: 'YouTube' };
    }
    if (host === 'medium.com' || host.endsWith('.medium.com')) {
      return { id: 'medium', name: 'Medium' };
    }
    if (host === 'dev.to') {
      return { id: 'devto', name: 'Dev.to' };
    }
    if (host === 'kaggle.com' || host.endsWith('.kaggle.com')) {
      return { id: 'kaggle', name: 'Kaggle' };
    }
    if (host === 'leetcode.com' || host.endsWith('.leetcode.com')) {
      return { id: 'leetcode', name: 'LeetCode' };
    }
    if (host === 'hackerrank.com' || host.endsWith('.hackerrank.com')) {
      return { id: 'hackerrank', name: 'HackerRank' };
    }
    if (host === 'stackoverflow.com' || host.endsWith('.stackoverflow.com') || host.endsWith('.stackexchange.com')) {
      return { id: 'stackoverflow', name: 'Stack Overflow' };
    }
    if (hint.includes('scholar')) return { id: 'google-scholar', name: 'Google Scholar' };
    if (hint.includes('scopus')) return { id: 'scopus', name: 'Scopus' };
    if (hint.includes('orcid')) return { id: 'orcid', name: 'ORCID' };
    return { id: 'website', name: 'Website' };
  }

  function createSocialAnchor(rawUrl, customLabel, hintKey) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl.trim());
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) return null;
    const platform = detectSocialPlatform(parsed, hintKey || customLabel);
    const labelText = typeof customLabel === 'string' && customLabel.trim()
      ? customLabel.trim()
      : platform.name;
    const anchor = createElement('a', 'button button-secondary social-profile-link');
    anchor.href = parsed.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.dataset.platform = platform.id;
    anchor.title = labelText === platform.name ? platform.name : `${labelText} (${platform.name})`;
    anchor.setAttribute('aria-label', `${labelText} (${platform.name}) — opens in new tab`);
    anchor.append(createPlatformIconElement(platform.id), createElement('span', '', labelText));
    return { anchor, normalizedUrl: parsed.href.replace(/\/+$/, '').toLowerCase() };
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
    }
    return btoa(binary);
  }

  function buildIcoDataUrlFromPngBytes(pngBytes, size) {
    const headerSize = 22;
    const icoBuffer = new ArrayBuffer(headerSize + pngBytes.byteLength);
    const view = new DataView(icoBuffer);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, 1, true);
    view.setUint8(6, size >= 256 ? 0 : size);
    view.setUint8(7, size >= 256 ? 0 : size);
    view.setUint8(8, 0);
    view.setUint8(9, 0);
    view.setUint16(10, 1, true);
    view.setUint16(12, 32, true);
    view.setUint32(14, pngBytes.byteLength, true);
    view.setUint32(18, headerSize, true);
    new Uint8Array(icoBuffer, headerSize).set(pngBytes);
    return `data:image/x-icon;base64,${arrayBufferToBase64(icoBuffer)}`;
  }

  function drawCircularFaviconCanvas(source, size, initials) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, size, size);
    if (source) {
      const srcW = source.naturalWidth || source.width || size;
      const srcH = source.naturalHeight || source.height || size;
      const scale = Math.max(size / srcW, size / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const drawX = (size - drawW) / 2;
      const drawY = (size - drawH) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(source, drawX, drawY, drawW, drawH);
      ctx.restore();
    } else {
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(size * 0.42)}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials || 'KN', size / 2, size * 0.54);
    }
    return canvas;
  }

  function canvasToPngBytes(canvas) {
    return new Promise((resolve, reject) => {
      if (!canvas) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Could not encode favicon PNG.'));
          return;
        }
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      }, 'image/png');
    });
  }

  function applyFaviconLinksToHead(pngDataUrl, icoDataUrl, appleDataUrl) {
    const head = document.head;
    if (!head) return;
    head.querySelectorAll('link[data-dynamic-favicon="true"], #portfolioFaviconSvg').forEach((node) => node.remove());

    const specs = [
      { rel: 'icon', type: 'image/png', sizes: '64x64', href: pngDataUrl },
      { rel: 'shortcut icon', type: 'image/x-icon', sizes: '32x32', href: icoDataUrl },
      { rel: 'icon', type: 'image/x-icon', sizes: '32x32', href: icoDataUrl },
      { rel: 'apple-touch-icon', sizes: '180x180', href: appleDataUrl }
    ];
    specs.forEach((spec) => {
      if (!spec.href) return;
      const link = document.createElement('link');
      link.rel = spec.rel;
      if (spec.type) link.type = spec.type;
      if (spec.sizes) link.sizes = spec.sizes;
      link.href = spec.href;
      link.dataset.dynamicFavicon = 'true';
      head.append(link);
    });
  }

  async function updateFaviconFromAsset(asset) {
    const { preferredUrl: remoteUrl } = resolveAssetUrls(asset);
    const cacheKey = asset && asset.blob instanceof Blob
      ? `asset:${asset.id}:${asset.blob.size}`
      : (/^https?:\/\//i.test(remoteUrl)
        ? `asset:${asset.id || ''}:${remoteUrl}`
        : 'fallback:KN');
    if (cacheKey === lastFaviconCacheKey) return;
    const token = ++faviconRenderToken;
    let source = null;
    let reusableHeroSource = false;
    let objectUrl = '';
    try {
      if (asset && asset.blob instanceof Blob) {
        if (typeof window.createImageBitmap === 'function') {
          try {
            source = await window.createImageBitmap(asset.blob, { imageOrientation: 'from-image' });
          } catch {
            source = await window.createImageBitmap(asset.blob);
          }
        } else {
          objectUrl = URL.createObjectURL(asset.blob);
          source = await new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = objectUrl;
          });
        }
      } else if (/^https?:\/\//i.test(remoteUrl)) {
        const heroCurrentSrc = profilePhoto.currentSrc || profilePhoto.src || '';
        if (
          heroCurrentSrc === remoteUrl &&
          profilePhoto.complete &&
          profilePhoto.naturalWidth > 0 &&
          profilePhoto.crossOrigin === 'anonymous'
        ) {
          source = profilePhoto;
          reusableHeroSource = true;
        } else {
          source = await new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = remoteUrl;
          });
        }
      }
      if (token !== faviconRenderToken) return;
      const c32 = drawCircularFaviconCanvas(source, 32, 'KN');
      const c64 = drawCircularFaviconCanvas(source, 64, 'KN');
      const c180 = drawCircularFaviconCanvas(source, 180, 'KN');
      if (!c32 || !c64 || !c180) return;
      const pngBytes32 = await canvasToPngBytes(c32);
      if (token !== faviconRenderToken) return;
      const icoDataUrl = buildIcoDataUrlFromPngBytes(pngBytes32, 32);
      const pngDataUrl = c64.toDataURL('image/png');
      const appleDataUrl = c180.toDataURL('image/png');
      applyFaviconLinksToHead(pngDataUrl, icoDataUrl, appleDataUrl);
      lastFaviconCacheKey = cacheKey;
    } catch {
      // Preserve fallback favicon if canvas decoding fails
    } finally {
      if (!reusableHeroSource && source && typeof source.close === 'function') {
        try { source.close(); } catch {}
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }

  function syncProfilePreloadHint(url, { disableCors = false } = {}) {
    const head = document.head;
    if (!head) return;
    const existing = head.querySelector('link[data-dynamic-profile-preload="true"]');
    if (!url || !/^https?:\/\//i.test(url)) {
      if (existing) existing.remove();
      return;
    }
    const wantsCors = !disableCors && isCorsCacheShareableUrl(url);
    if (existing && existing.getAttribute('href') === url) {
      if (wantsCors) existing.crossOrigin = 'anonymous';
      else existing.removeAttribute('crossorigin');
      return;
    }
    if (existing) existing.remove();
    const preload = document.createElement('link');
    preload.rel = 'preload';
    preload.as = 'image';
    preload.href = url;
    if (wantsCors) preload.crossOrigin = 'anonymous';
    preload.setAttribute('fetchpriority', 'high');
    preload.dataset.dynamicProfilePreload = 'true';
    head.append(preload);
  }

  function finishHeroProfileReveal() {
    if (!profilePhoto) return;
    if (profilePhoto.classList) profilePhoto.classList.remove('is-image-loading');
    profilePhoto.hidden = false;
    profilePlaceholder.hidden = true;
    if (footerProfilePhoto && footerProfilePhoto.src) {
      footerProfilePhoto.hidden = false;
    }
    if (footerBrandFallback && footerProfilePhoto && footerProfilePhoto.src) {
      footerBrandFallback.hidden = true;
    }
  }

  function setProfileImage(url, { disableCors = false, forceReload = false } = {}) {
    const nextUrl = typeof url === 'string' && /^(blob:|https?:)/i.test(url) ? url : '';
    const sameLoadedUrl = Boolean(
      !forceReload &&
      nextUrl &&
      profileImageUrl === nextUrl &&
      (profilePhoto.currentSrc === nextUrl || profilePhoto.src === nextUrl) &&
      profilePhoto.complete &&
      profilePhoto.naturalWidth > 0
    );
    if (profileImageUrl && profileImageUrl !== nextUrl && profileImageUrl.startsWith('blob:')) {
      URL.revokeObjectURL(profileImageUrl);
    }
    profileImageUrl = nextUrl;
    if (!profileImageUrl) {
      profileCurrentUsesCors = false;
      syncProfilePreloadHint('');
      if (profilePhoto.classList) profilePhoto.classList.remove('is-image-loading');
      profilePhoto.hidden = true;
      profilePhoto.removeAttribute('src');
      profilePhoto.removeAttribute('crossorigin');
      profilePlaceholder.hidden = false;
      if (footerProfilePhoto) {
        footerProfilePhoto.hidden = true;
        footerProfilePhoto.removeAttribute('src');
        footerProfilePhoto.removeAttribute('crossorigin');
      }
      if (footerBrandFallback) footerBrandFallback.hidden = false;
      return;
    }
    if (sameLoadedUrl) {
      finishHeroProfileReveal();
      return;
    }
    const wantsCors = !disableCors && isCorsCacheShareableUrl(profileImageUrl);
    profileCurrentUsesCors = wantsCors;
    footerTriedWithoutCors = !wantsCors;
    syncProfilePreloadHint(profileImageUrl, { disableCors: !wantsCors });
    if (wantsCors) {
      profilePhoto.crossOrigin = 'anonymous';
    } else {
      profilePhoto.removeAttribute('crossorigin');
    }
    if (forceReload) {
      profilePhoto.removeAttribute('src');
    }
    profilePhoto.decoding = 'async';
    profilePhoto.fetchPriority = 'high';
    if (profilePhoto.classList) profilePhoto.classList.add('is-image-loading');
    profilePhoto.src = profileImageUrl;
    profilePhoto.hidden = false;
    if (!forceReload && profilePhoto.complete && profilePhoto.naturalWidth > 0) {
      finishHeroProfileReveal();
    } else {
      profilePlaceholder.hidden = false;
    }
    if (footerProfilePhoto) {
      footerProfilePhoto.loading = 'lazy';
      footerProfilePhoto.decoding = 'async';
      if (wantsCors) {
        footerProfilePhoto.crossOrigin = 'anonymous';
      } else {
        footerProfilePhoto.removeAttribute('crossorigin');
      }
      if (forceReload) {
        footerProfilePhoto.removeAttribute('src');
      }
      footerProfilePhoto.src = profileImageUrl;
      footerProfilePhoto.hidden = false;
    }
    if (footerBrandFallback) footerBrandFallback.hidden = true;
  }

  function applyProfilePhotoAsset(profileAsset) {
    const { preferredUrl, fallbackUrl } = resolveAssetUrls(profileAsset);
    profileFallbackUrl = fallbackUrl;
    profileTriedWithoutCors = false;
    setProfileImage(preferredUrl);
    updateFaviconFromAsset(profileAsset);
  }

  function applyContactPhotoAsset(contactAsset) {
    const { preferredUrl, fallbackUrl } = resolveAssetUrls(contactAsset);
    contactFallbackUrl = fallbackUrl;
    setContactImage(preferredUrl);
  }

  function setContactImage(url) {
    if (contactImageUrl && contactImageUrl.startsWith('blob:')) URL.revokeObjectURL(contactImageUrl);
    contactImageUrl = typeof url === 'string' && /^(blob:|https?:)/i.test(url) ? url : '';
    if (!contactProfilePhoto || !contactProfilePlaceholder) return;
    const container = contactProfilePhoto.closest('.contact-profile-image');
    if (!contactImageUrl) {
      contactFallbackUrl = '';
      contactProfilePhoto.hidden = true;
      contactProfilePhoto.removeAttribute('src');
      contactProfilePlaceholder.hidden = false;
      if (container) {
        container.classList.remove('has-contact-image');
        container.style.removeProperty('--contact-photo-aspect');
      }
      return;
    }
    contactProfilePhoto.loading = 'lazy';
    contactProfilePhoto.decoding = 'async';
    contactProfilePhoto.onload = () => {
      if (container && contactProfilePhoto.naturalWidth > 0 && contactProfilePhoto.naturalHeight > 0) {
        container.style.setProperty(
          '--contact-photo-aspect',
          `${contactProfilePhoto.naturalWidth} / ${contactProfilePhoto.naturalHeight}`
        );
      }
    };
    contactProfilePhoto.src = contactImageUrl;
    contactProfilePhoto.hidden = false;
    contactProfilePlaceholder.hidden = true;
    if (container) container.classList.add('has-contact-image');
  }

  function renderAcademicProfiles(profiles) {
    const mount = document.getElementById('academicProfilesMount');
    if (!mount) return;
    mount.replaceChildren();
    const visibleProfiles = (Array.isArray(profiles) ? profiles : [])
      .filter((profile) => profile && profile.enabled === true &&
        typeof profile.label === 'string' && profile.label.trim() &&
        window.PortfolioResearch.safeWebUrl(profile.url))
      .sort((left, right) => left.displayOrder - right.displayOrder || left.label.localeCompare(right.label));
    if (!visibleProfiles.length) return;

    const section = createElement('section', 'section dynamic-section academic-profiles-section');
    section.dataset.builtinSection = 'research';
    const container = createElement('div', 'container academic-profiles-bar');
    const heading = createElement('div', 'section-heading');
    heading.append(
      createElement('p', 'eyebrow', 'ACADEMIC PROFILES'),
      createElement('h2', '', 'Researcher profiles.')
    );
    const links = createElement('div', 'academic-profile-links');
    visibleProfiles.forEach((profile) => {
      const url = window.PortfolioResearch.safeWebUrl(profile.url);
      if (!url) return;
      const link = createElement('a', 'button button-secondary', `${profile.label} ↗`);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      links.append(link);
    });
    if (!links.childElementCount) return;
    container.append(heading, links);
    section.append(container);
    mount.append(section);
    if (window.PortfolioAnimations) window.PortfolioAnimations.initialize(section);
    renumberSections();
  }

  function orderedPublished(records) {
    return (Array.isArray(records) ? records : [])
      .map((record, index) => ({ record, index }))
      .filter(({ record }) => record && record.published !== false)
      .sort((left, right) => {
        const leftOrder = Number.isFinite(left.record.displayOrder) ? left.record.displayOrder : left.index;
        const rightOrder = Number.isFinite(right.record.displayOrder) ? right.record.displayOrder : right.index;
        return leftOrder - rightOrder || left.index - right.index;
      })
      .map(({ record }) => record);
  }

  function setSplitHeading(id, primary, accent) {
    const heading = document.getElementById(id);
    if (!heading) return;
    heading.replaceChildren(
      document.createTextNode(primary ? `${primary.trim()} ` : ''),
      createElement('span', 'text-gradient', accent || '')
    );
  }

  function setLinkLabel(link, label) {
    if (!link) return;
    const textNode = [...link.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
    if (textNode) textNode.nodeValue = label ? `${label.trim()} ` : '';
  }

  function safeSectionHref(value, fallback) {
    if (typeof value !== 'string' || !/^#[A-Za-z][A-Za-z0-9_-]*$/.test(value.trim())) return fallback;
    return document.getElementById(value.trim().slice(1)) ? value.trim() : fallback;
  }

  function renderServices(records) {
    const grid = document.getElementById('servicesGrid');
    if (!grid) return;
    grid.replaceChildren();
    orderedPublished(records).forEach((service, index) => {
      if (typeof service.title !== 'string' || !service.title.trim()) return;
      const card = createElement('article', 'service-card');
      card.append(createElement('span', 'service-index', String(index + 1).padStart(2, '0')));
      const body = createElement('div', 'service-body');
      body.append(createElement('h3', '', service.title.trim()));
      if (service.description) body.append(createElement('p', '', service.description));
      if (service.supportingDetails) body.append(createElement('span', 'service-tools', service.supportingDetails));
      card.append(body);
      grid.append(card);
    });
  }

  function isValidExperienceDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function formatExperienceMonth(value) {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(parsed);
  }

  function isCurrentExperienceRecord(record) {
    if (isValidExperienceDate(record.startDate) && !record.endDate) return true;
    const legacy = [record.date, record.dateRange, record.period]
      .find((value) => typeof value === 'string' && value.trim());
    if (!legacy) return false;
    return /(?:–|—|-|to)\s*(present|current|ongoing)\s*$/i.test(legacy.trim());
  }

  function formatExperienceDateRange(record) {
    if (isValidExperienceDate(record.startDate)) {
      const start = formatExperienceMonth(record.startDate);
      if (!record.endDate) return `${start} – Present`;
      return isValidExperienceDate(record.endDate)
        ? `${start} – ${formatExperienceMonth(record.endDate)}`
        : start;
    }

    const legacy = [record.date, record.dateRange, record.period]
      .find((value) => typeof value === 'string' && value.trim());
    if (!legacy) return '';
    const value = legacy.trim();
    if (isValidExperienceDate(value)) return formatExperienceMonth(value);
    const ongoing = value.match(/^(\d{4}-\d{2}-\d{2})\s*(?:–|—|-|to)\s*(present|current|ongoing)$/i);
    if (ongoing && isValidExperienceDate(ongoing[1])) {
      return `${formatExperienceMonth(ongoing[1])} – Present`;
    }
    const range = value.match(/^(\d{4}-\d{2}-\d{2})\s*(?:–|—|-|to)\s*(\d{4}-\d{2}-\d{2})$/i);
    if (range && isValidExperienceDate(range[1]) && isValidExperienceDate(range[2]) && range[2] >= range[1]) {
      return `${formatExperienceMonth(range[1])} – ${formatExperienceMonth(range[2])}`;
    }
    return value;
  }

  function renderTimeline(containerId, records, kind) {
    const timeline = document.getElementById(containerId);
    if (!timeline) return;
    timeline.replaceChildren();
    orderedPublished(records).forEach((record, index) => {
      const title = kind === 'experience'
        ? record.role
        : record.qualification || record.institution;
      if (typeof title !== 'string' || !title.trim()) return;
      const isCurrent = kind === 'experience' && isCurrentExperienceRecord(record);
      const item = createElement(
        'article',
        `timeline-item${kind === 'education' ? ' education-item' : ' experience-item'}${isCurrent ? ' is-current-role' : ''}`
      );
      item.append(createElement('span', 'timeline-dot'));
      const dateLabel = kind === 'experience'
        ? formatExperienceDateRange(record)
        : record.date;
      if (dateLabel || isCurrent) {
        const metaRow = createElement('div', 'timeline-meta-row');
        if (dateLabel) metaRow.append(createElement('div', 'timeline-date', dateLabel));
        if (isCurrent) metaRow.append(createElement('span', 'timeline-current-badge', 'CURRENT'));
        if (kind === 'education') metaRow.append(createElement('span', 'timeline-order-badge', String(index + 1).padStart(2, '0')));
        item.append(metaRow);
      }
      item.append(createElement('h3', '', title.trim()));
      const organization = kind === 'experience' ? record.organization : record.institution;
      if (organization && organization !== title) item.append(createElement('p', kind === 'experience' ? 'experience-org' : '', organization));
      if (record.description) {
        if (kind === 'experience') {
          const summaryText = extractExperienceSummary(record.description);
          if (summaryText) {
            item.append(createElement('p', 'experience-summary', summaryText));
          }
          const toggleRow = createElement('div', 'experience-toggle-row');
          const toggleButton = createElement('button', 'card-expand-toggle', 'View Details');
          toggleRow.append(toggleButton);
          item.append(toggleRow);

          bindModalCardTrigger(item, toggleButton, (triggerEl) => {
            const modalBadges = [
              dateLabel && { label: dateLabel, className: 'details-modal-badge' },
              isCurrent && { label: 'CURRENT', className: 'details-modal-badge is-current' }
            ].filter(Boolean);

            openDetailsModal({
              eyebrow: 'EXPERIENCE',
              title: title.trim(),
              subtitle: organization || '',
              badges: modalBadges,
              triggerElement: triggerEl,
              renderBody: (modalBody) => {
                const descriptionBlock = createElement('div', 'experience-description');
                renderSafeMarkdown(descriptionBlock, record.description);
                modalBody.append(descriptionBlock);
              }
            });
          });
        } else {
          item.append(createElement('small', '', record.description));
        }
      }
      timeline.append(item);
    });
  }

  function renderFooterNavigation(links, hiddenSectionIds) {
    const navigation = document.getElementById('footerNavigation');
    if (!navigation) return;
    navigation.replaceChildren();
    orderedPublished(links).forEach((item) => {
      const href = safeSectionHref(item.href, '');
      if (!href || typeof item.label !== 'string' || !item.label.trim()) return;
      const sectionKey = builtInSectionKeysByHref[href];
      if (sectionKey && hiddenSectionIds.has(sectionKey)) return;
      const link = createElement('a', '', item.label.trim());
      link.href = href;
      navigation.append(link);
    });
  }

  function applyBuiltInSectionVisibility(hiddenSectionIds) {
    Object.entries(builtInSectionElementIds).forEach(([sectionKey, elementId]) => {
      const section = document.getElementById(elementId);
      if (section) section.hidden = hiddenSectionIds.has(sectionKey);
    });
    const footer = document.querySelector('footer.footer');
    if (footer) footer.hidden = hiddenSectionIds.has('footer');
    document.querySelectorAll('#mainContent [data-builtin-section="research"]').forEach((section) => {
      section.hidden = hiddenSectionIds.has('research');
    });
    document.querySelectorAll('#mainContent [data-section-id]').forEach((section) => {
      const sectionId = section.dataset.sectionId;
      const key = section.dataset.builtinSection
        ? `builtin:${section.dataset.builtinSection}`
        : `custom:${sectionId}`;
      section.hidden = archivedPortfolioSections.has(key) ||
        Boolean(section.dataset.builtinSection && hiddenSectionIds.has(section.dataset.builtinSection));
    });
    const academicProfiles = document.getElementById('academicProfilesMount');
    if (academicProfiles) academicProfiles.hidden = hiddenSectionIds.has('research');
    document.querySelectorAll('.nav-links a[href^="#"], #footerNavigation a[href^="#"]').forEach((link) => {
      const sectionKey = builtInSectionKeysByHref[link.getAttribute('href')];
      if (sectionKey) link.hidden = hiddenSectionIds.has(sectionKey);
    });
    resumeNavigationLinks.forEach((link) => { link.hidden = hiddenSectionIds.has('resume'); });
    if (heroResumeLink) heroResumeLink.hidden = hiddenSectionIds.has('resume') || !publicResumeUrl;
    const publicResumeLink = document.getElementById('publicResumeLink');
    if (publicResumeLink) publicResumeLink.hidden = hiddenSectionIds.has('resume') || !publicResumeUrl;
    const publicResumeDownload = document.getElementById('publicResumeDownload');
    if (publicResumeDownload) publicResumeDownload.hidden = hiddenSectionIds.has('resume') || !publicResumeUrl;
    renumberSections();
  }

  function applyMainSectionOrder(rawSectionOrder, rawBuiltInOrder, archivedKeys) {
    const main = document.getElementById('mainContent');
    if (!main) return;
    const normalized = window.PortfolioStore && window.PortfolioStore.normalizeGlobalSectionOrder
      ? window.PortfolioStore.normalizeGlobalSectionOrder(
          rawSectionOrder,
          rawBuiltInOrder,
          currentDynamicSections,
          archivedKeys
        ).all
      : (Array.isArray(rawSectionOrder) ? rawSectionOrder : []);
    if (!normalized.length) return;

    const nodes = [];
    const seen = new Set();
    const pushNode = (node) => {
      if (!node || seen.has(node)) return;
      if (node.parentElement === main || node.dataset && node.dataset.dynamicCustomSection === 'true') {
        seen.add(node);
        nodes.push(node);
      }
    };
    const pushId = (id) => {
      if (!id) return;
      pushNode(document.getElementById(id));
    };

    normalized.forEach((key) => {
      if (key === 'builtin:footer' || key === 'footer') return;
      if (key === 'builtin:research' || key === 'research') {
        pushId('dynamicSectionsMount');
        pushId('academicProfilesMount');
        return;
      }
      if (key.startsWith('builtin:')) {
        pushId(builtInSectionElementIds[key.slice('builtin:'.length)]);
        return;
      }
      if (key.startsWith('custom:')) {
        pushId(`portfolio-section-${key.slice('custom:'.length)}`);
        return;
      }
      pushId(builtInSectionElementIds[key]);
    });

    const currentChildren = [...main.children];
    const desiredOrderMatches = nodes.length === currentChildren.length &&
      nodes.every((node, idx) => currentChildren[idx] === node);
    if (!desiredOrderMatches && nodes.length) {
      nodes.forEach((node) => main.append(node));
    }
  }

  function applySettings(savedSettings) {
    const defaults = window.PortfolioDefaultSettings || {};
    const settings = { ...defaults, ...(savedSettings || {}) };
    hiddenBuiltInSections = new Set(Array.isArray(settings.hiddenPortfolioSections)
      ? settings.hiddenPortfolioSections
      : []);
    archivedPortfolioSections = new Set(Array.isArray(settings.archivedPortfolioSections)
      ? settings.archivedPortfolioSections
      : []);
    archivedPortfolioSections.forEach((key) => {
      if (key.startsWith('builtin:')) hiddenBuiltInSections.add(key.slice('builtin:'.length));
    });
    applyMainSectionOrder(
      settings.sectionOrder,
      settings.builtInSectionOrder,
      settings.archivedPortfolioSections
    );
    const name = typeof settings.name === 'string' && settings.name.trim()
      ? settings.name.trim()
      : 'Koppala Naveen';
    document.querySelectorAll('[data-profile-name]').forEach((element) => {
      element.textContent = name;
    });
    const heroKicker = document.getElementById('heroKicker');
    if (heroKicker) heroKicker.textContent = settings.heroKicker || defaults.heroKicker || '';
    const heroEyebrow = document.getElementById('heroEyebrowText');
    if (heroEyebrow) heroEyebrow.textContent = settings.heroEyebrow || defaults.heroEyebrow || '';
    document.querySelectorAll('#profileCaption, #contactProfileCaption').forEach((element) => {
      element.textContent = settings.profileCaption || defaults.profileCaption || 'SOFTWARE · MOBILE · LEARNING';
    });
    document.getElementById('heroTitle').setAttribute('aria-label', name);
    document.getElementById('professionalTitle').textContent = settings.professionalTitle || defaults.professionalTitle || '';
    document.getElementById('heroIntroduction').textContent = settings.heroIntroduction || defaults.heroIntroduction || '';
    setLinkLabel(document.getElementById('heroProjectsLink'), settings.heroProjectsLabel || defaults.heroProjectsLabel || '');
    setLinkLabel(document.getElementById('heroContactLink'), settings.heroContactLabel || defaults.heroContactLabel || '');
    const heroResumeLabel = settings.heroResumeLabel || defaults.heroResumeLabel || '';
    setLinkLabel(heroResumeLink, heroResumeLabel);
    const clampPhotoSize = (value, min, max, fallback) => {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return fallback;
      return Math.round(Math.min(max, Math.max(min, parsed)));
    };
    const desktopPhotoSize = clampPhotoSize(settings.heroPhotoSizeDesktop, 100, 400, defaults.heroPhotoSizeDesktop || 176);
    const mobilePhotoSize = clampPhotoSize(settings.heroPhotoSizeMobile, 80, 350, defaults.heroPhotoSizeMobile || 138);
    const contactWidthDesktop = clampPhotoSize(settings.contactPhotoWidthDesktop, 140, 420, defaults.contactPhotoWidthDesktop || 200);
    const contactHeightDesktop = clampPhotoSize(settings.contactPhotoHeightDesktop, 140, 480, defaults.contactPhotoHeightDesktop || 200);
    const contactWidthMobile = clampPhotoSize(settings.contactPhotoWidthMobile, 120, 360, defaults.contactPhotoWidthMobile || 168);
    const contactHeightMobile = clampPhotoSize(settings.contactPhotoHeightMobile, 120, 420, defaults.contactPhotoHeightMobile || 168);
    const contactAvatarDesktop = clampPhotoSize(Math.min(contactWidthDesktop, contactHeightDesktop), 120, 260, 200);
    const contactAvatarMobile = clampPhotoSize(Math.min(contactWidthMobile, contactHeightMobile), 100, 220, 168);
    const contactPosXDesktop = clampPhotoSize(settings.contactPhotoPosXDesktop, 0, 100, defaults.contactPhotoPosXDesktop ?? 50);
    const contactPosYDesktop = clampPhotoSize(settings.contactPhotoPosYDesktop, 0, 100, defaults.contactPhotoPosYDesktop ?? 50);
    const contactPosXMobile = clampPhotoSize(settings.contactPhotoPosXMobile, 0, 100, defaults.contactPhotoPosXMobile ?? 50);
    const contactPosYMobile = clampPhotoSize(settings.contactPhotoPosYMobile, 0, 100, defaults.contactPhotoPosYMobile ?? 50);
    const defaultContactOrder = ['image', 'name', 'designation', 'social'];
    const rawContactOrder = Array.isArray(settings.contactCardOrder) ? settings.contactCardOrder : defaultContactOrder;
    const validContactOrder = defaultContactOrder.every((key) => rawContactOrder.includes(key)) && rawContactOrder.length === 4
      ? rawContactOrder
      : defaultContactOrder;
    const normalizeContactAlign = (value, fallback) => (
      ['left', 'center', 'right'].includes(value) ? value : fallback
    );
    const alignToFlex = { left: 'flex-start', center: 'center', right: 'flex-end' };
    const nameAlign = normalizeContactAlign(settings.contactNameAlign, defaults.contactNameAlign || 'left');
    const designationAlign = normalizeContactAlign(settings.contactDesignationAlign, defaults.contactDesignationAlign || 'left');
    const socialAlign = normalizeContactAlign(settings.contactSocialAlign, defaults.contactSocialAlign || 'left');
    if (document.body) {
      document.body.style.setProperty('--hero-photo-size-desktop', `${desktopPhotoSize}px`);
      document.body.style.setProperty('--hero-photo-size-mobile', `${mobilePhotoSize}px`);
      document.body.style.setProperty('--contact-photo-width-desktop', `${contactWidthDesktop}px`);
      document.body.style.setProperty('--contact-photo-height-desktop', `${contactHeightDesktop}px`);
      document.body.style.setProperty('--contact-photo-width-mobile', `${contactWidthMobile}px`);
      document.body.style.setProperty('--contact-photo-height-mobile', `${contactHeightMobile}px`);
      document.body.style.setProperty('--contact-avatar-size-desktop', `${contactAvatarDesktop}px`);
      document.body.style.setProperty('--contact-avatar-size-mobile', `${contactAvatarMobile}px`);
      document.body.style.setProperty('--contact-photo-pos-x-desktop', `${contactPosXDesktop}%`);
      document.body.style.setProperty('--contact-photo-pos-x-desktop-ratio', (contactPosXDesktop / 100).toFixed(4));
      document.body.style.setProperty('--contact-photo-pos-y-desktop', `${contactPosYDesktop}%`);
      document.body.style.setProperty('--contact-photo-pos-x-mobile', `${contactPosXMobile}%`);
      document.body.style.setProperty('--contact-photo-pos-x-mobile-ratio', (contactPosXMobile / 100).toFixed(4));
      document.body.style.setProperty('--contact-photo-pos-y-mobile', `${contactPosYMobile}%`);
      document.body.style.setProperty('--contact-image-order', String(validContactOrder.indexOf('image') + 1));
      document.body.style.setProperty('--contact-name-order', String(validContactOrder.indexOf('name') + 1));
      document.body.style.setProperty('--contact-designation-order', String(validContactOrder.indexOf('designation') + 1));
      document.body.style.setProperty('--contact-social-order', String(validContactOrder.indexOf('social') + 1));
      document.body.style.setProperty('--contact-name-align', nameAlign);
      document.body.style.setProperty('--contact-name-justify', alignToFlex[nameAlign]);
      document.body.style.setProperty('--contact-designation-align', designationAlign);
      document.body.style.setProperty('--contact-designation-justify', alignToFlex[designationAlign]);
      document.body.style.setProperty('--contact-social-align', socialAlign);
      document.body.style.setProperty('--contact-social-justify', alignToFlex[socialAlign]);
      document.body.style.setProperty('--contact-social-align-self', alignToFlex[socialAlign]);
    }
    if (contactProfilePhoto) {
      contactProfilePhoto.alt = `Contact section image for ${settings.name || defaults.name || 'Koppala Naveen'}`;
    }
    document.getElementById('heroProjectsLink').href = safeSectionHref(settings.heroProjectsHref, '#projects');
    document.getElementById('heroContactLink').href = safeSectionHref(settings.heroContactHref, '#contact');
    document.getElementById('aboutLead').textContent = settings.aboutLead || defaults.aboutLead || '';
    setSplitHeading('aboutHeading', settings.aboutHeadingPrimary || defaults.aboutHeadingPrimary, settings.aboutHeadingAccent || defaults.aboutHeadingAccent);
    setSplitHeading('skillsHeading', settings.skillsHeadingPrimary || defaults.skillsHeadingPrimary, settings.skillsHeadingAccent || defaults.skillsHeadingAccent);
    setSplitHeading('servicesHeading', settings.servicesHeadingPrimary || defaults.servicesHeadingPrimary, settings.servicesHeadingAccent || defaults.servicesHeadingAccent);
    setSplitHeading('learningHeading', settings.learningHeadingPrimary || defaults.learningHeadingPrimary, settings.learningHeadingAccent || defaults.learningHeadingAccent);
    setSplitHeading('experienceHeading', settings.experienceHeadingPrimary || defaults.experienceHeadingPrimary, settings.experienceHeadingAccent || defaults.experienceHeadingAccent);
    setSplitHeading('educationHeading', settings.educationHeadingPrimary || defaults.educationHeadingPrimary, settings.educationHeadingAccent || defaults.educationHeadingAccent);
    document.getElementById('skillsSubtitle').textContent = settings.skillsSubtitle || defaults.skillsSubtitle || '';
    document.getElementById('servicesSubtitle').textContent = settings.servicesSubtitle || defaults.servicesSubtitle || '';
    document.getElementById('experienceSubtitle').textContent = settings.experienceSubtitle || defaults.experienceSubtitle || '';
    document.getElementById('learningSubtitle').textContent = settings.learningSubtitle || defaults.learningSubtitle || '';
    const contactHeading = document.getElementById('contactHeading');
    if (contactHeading) {
      contactHeading.textContent = settings.contactHeading || defaults.contactHeading || '';
      contactHeading.style.whiteSpace = 'pre-line';
    }
    document.getElementById('contactCopy').textContent = settings.contactCopy || defaults.contactCopy || '';
    const servicesCta = document.getElementById('servicesContactCta');
    if (servicesCta) {
      setLinkLabel(servicesCta, settings.servicesCtaLabel || defaults.servicesCtaLabel || '');
      servicesCta.href = safeSectionHref(settings.servicesCtaHref, '#contact');
    }
    const footerBackToTop = document.getElementById('footerBackToTop');
    if (footerBackToTop) setLinkLabel(footerBackToTop, settings.footerBackToTopLabel || defaults.footerBackToTopLabel || '');
    renderFooterNavigation(settings.footerLinks || defaults.footerLinks, hiddenBuiltInSections);
    const seoTitle = typeof settings.seoTitle === 'string' && settings.seoTitle.trim()
      ? settings.seoTitle.trim().slice(0, 120)
      : `${name} | Software Developer`;
    document.title = seoTitle;
    const description = settings.metaDescription || `${name} is a software developer focused on Flutter applications, Python, backend development, and practical software projects.`;
    document.getElementById('metaDescription').content = description.slice(0, 300);
    profilePhoto.alt = `Profile photo of ${name}`;

    const aboutContainer = document.getElementById('aboutParagraphs');
    aboutContainer.replaceChildren();
    (Array.isArray(settings.aboutParagraphs) ? settings.aboutParagraphs : []).forEach((paragraph) => {
      aboutContainer.append(createElement('p', '', paragraph));
    });
    const aboutTags = document.getElementById('aboutTags');
    aboutTags.replaceChildren();
    (Array.isArray(settings.aboutTags) ? settings.aboutTags : []).forEach((tag, idx) => {
      if (typeof tag === 'string' && tag.trim()) {
        const span = createElement('span', '', tag.trim());
        span.dataset.tagIndex = String(idx + 1).padStart(2, '0');
        aboutTags.append(span);
      }
    });

    const skillsGrid = document.getElementById('skillsGrid');
    skillsGrid.replaceChildren();
    const skillIcons = ['⌘', '◈', '▤', '⌁', '▦', '✳'];
    orderedPublished(settings.skills).forEach((group, index) => {
      if (!group || typeof group !== 'object') return;
      const category = typeof group.category === 'string' && group.category.trim()
        ? group.category.trim()
        : 'Skills';
      const variantSlug = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'general';
      const card = createElement('article', 'skill-card');
      card.dataset.skillIndex = String(index + 1).padStart(2, '0');
      card.dataset.skillVariant = variantSlug;

      const topRow = createElement('div', 'skill-card-top');
      topRow.append(createElement('div', 'skill-icon', skillIcons[index % skillIcons.length]));
      const items = Array.isArray(group.items)
        ? group.items.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
        : [];
      topRow.append(createElement('span', 'skill-index', `${String(index + 1).padStart(2, '0')} · ${items.length} ${items.length === 1 ? 'tool' : 'tools'}`));
      card.append(topRow);
      card.append(createElement('h3', '', category));

      const technologies = createElement('ul', 'skill-technologies');
      items.forEach((item) => {
        const li = createElement('li', 'skill-tech-item');
        const btn = createElement('button', 'skill-tech-btn', item);
        btn.type = 'button';
        btn.setAttribute('aria-pressed', 'false');
        btn.addEventListener('click', () => {
          const wasActive = btn.classList.contains('is-selected');
          skillsGrid.querySelectorAll('.skill-tech-btn.is-selected').forEach((other) => {
            other.classList.remove('is-selected');
            other.setAttribute('aria-pressed', 'false');
          });
          if (!wasActive) {
            btn.classList.add('is-selected');
            btn.setAttribute('aria-pressed', 'true');
          }
        });
        li.append(btn);
        technologies.append(li);
      });
      if (technologies.childElementCount) card.append(technologies);
      skillsGrid.append(card);
    });
    renderServices(settings.services);
    renderTimeline('experienceTimeline', settings.experience, 'experience');
    renderTimeline('educationTimeline', settings.education, 'education');

    const socialContainer = document.getElementById('profileSocialLinks');
    const contactSocialContainer = document.getElementById('contactSocialLinks');
    const footerSocialContainer = document.getElementById('footerSocialLinks');
    socialContainer.replaceChildren();
    contactSocialContainer.replaceChildren();
    footerSocialContainer.replaceChildren();

    const seenProfileUrls = new Set();
    const primarySocialEntries = [];
    Object.entries(settings.socialLinks || {}).forEach(([key, url]) => {
      if (typeof url !== 'string' || !url.trim()) return;
      const defaultLabel = key === 'github' ? 'GitHub' : (key === 'linkedin' ? 'LinkedIn' : '');
      const created = createSocialAnchor(url, defaultLabel, key);
      if (!created || seenProfileUrls.has(created.normalizedUrl)) return;
      seenProfileUrls.add(created.normalizedUrl);
      primarySocialEntries.push(created);
    });
    if (Array.isArray(settings.extraSocialLinks)) {
      settings.extraSocialLinks.forEach((item) => {
        const rawUrl = typeof item === 'string' ? item : item && item.url;
        const customLabel = typeof item === 'object' && item ? item.label : '';
        const created = createSocialAnchor(rawUrl, customLabel, '');
        if (!created || seenProfileUrls.has(created.normalizedUrl)) return;
        seenProfileUrls.add(created.normalizedUrl);
        primarySocialEntries.push(created);
      });
    }

    primarySocialEntries.forEach(({ anchor }) => {
      socialContainer.append(anchor);
      contactSocialContainer.append(anchor.cloneNode(true));
      footerSocialContainer.append(anchor.cloneNode(true));
    });

    const footerSeenUrls = new Set(seenProfileUrls);
    if (Array.isArray(settings.academicProfiles)) {
      settings.academicProfiles
        .filter((profile) => profile && profile.enabled === true && profile.url)
        .sort((left, right) => (left.displayOrder || 0) - (right.displayOrder || 0))
        .forEach((profile) => {
          const safeUrl = window.PortfolioResearch && typeof window.PortfolioResearch.safeWebUrl === 'function'
            ? window.PortfolioResearch.safeWebUrl(profile.url)
            : profile.url;
          const created = createSocialAnchor(safeUrl, profile.label || profile.provider, profile.provider);
          if (!created || footerSeenUrls.has(created.normalizedUrl)) return;
          footerSeenUrls.add(created.normalizedUrl);
          footerSocialContainer.append(created.anchor);
        });
    }

    const hasPrimaryLinks = primarySocialEntries.length > 0;
    const hasFooterLinks = footerSocialContainer.childElementCount > 0;
    socialContainer.hidden = !hasPrimaryLinks;
    contactSocialContainer.hidden = !hasPrimaryLinks;
    footerSocialContainer.hidden = !hasFooterLinks;
    document.getElementById('profileLinksNote').hidden = hasPrimaryLinks;
    document.getElementById('contactSocialLinksNote').hidden = hasPrimaryLinks;
    const footerYear = document.getElementById('footerYear');
    if (footerYear) footerYear.textContent = String(new Date().getFullYear());
    const footerCopyright = document.getElementById('footerCopyright');
    if (footerCopyright) {
      footerCopyright.textContent = String(settings.footerCopyrightTemplate || defaults.footerCopyrightTemplate || '© {year} {name}')
        .replace(/\{year\}/g, String(new Date().getFullYear()))
        .replace(/\{name\}/g, name);
    }

    const contactLink = document.getElementById('publicContactLink');
    const publicUrl = settings.contactDetails && settings.contactDetails.publicUrl;
    try {
      const parsed = new URL(publicUrl);
      if (['http:', 'https:'].includes(parsed.protocol)) {
        contactLink.href = parsed.href;
        contactLink.textContent = settings.publicContactLabel || defaults.publicContactLabel || 'Public contact link';
        contactLink.hidden = false;
      } else {
        contactLink.hidden = true;
      }
    } catch {
      contactLink.hidden = true;
    }
    renderAcademicProfiles(settings.academicProfiles);
    applyBuiltInSectionVisibility(hiddenBuiltInSections);
  }

  function extractBundleViewData(bundle) {
    if (!bundle || typeof bundle !== 'object') return null;
    const assets = bundle.assets || {};
    const settings = bundle.settings || {
      id: 'portfolio',
      ...(window.PortfolioDefaultSettings || {})
    };
    const profileId = bundle.profilePhotoId || settings.profilePhotoAssetId;
    const contactId = bundle.contactPhotoId || settings.contactPhotoAssetId;
    const resumeMeta = bundle.resume || null;
    return {
      projects: Array.isArray(bundle.projects) ? bundle.projects : [],
      entries: Array.isArray(bundle.learningEntries) ? bundle.learningEntries : [],
      sections: Array.isArray(bundle.sections) ? bundle.sections : [],
      sectionEntries: Array.isArray(bundle.sectionEntries) ? bundle.sectionEntries : [],
      settings,
      profileAsset: profileId && assets[profileId] ? assets[profileId] : null,
      contactAsset: contactId && assets[contactId] ? assets[contactId] : null,
      resume: {
        metadata: resumeMeta,
        asset: resumeMeta && resumeMeta.assetId && assets[resumeMeta.assetId] ? assets[resumeMeta.assetId] : null
      }
    };
  }

  async function renderPortfolioData(data, fallbackProjects) {
    deferSectionReflow = true;
    try {
      setProjects(data.projects.length ? data.projects : fallbackProjects);
      setLearningEntries(data.entries);
      await renderDynamicSections(data.sections, data.sectionEntries);
      applySettings(data.settings);
      await renderResume(data.resume);
      applyProfilePhotoAsset(data.profileAsset);
      applyContactPhotoAsset(data.contactAsset);
    } finally {
      deferSectionReflow = false;
    }
    renumberSections();
  }

  function cancelPublicRecoveryRetry() {
    if (publicRecoveryTimer !== null) {
      clearTimeout(publicRecoveryTimer);
      publicRecoveryTimer = null;
    }
  }

  function schedulePublicRecoveryRetry(error) {
    if (!window.PortfolioConfig || !window.PortfolioConfig.isCentralizedEnabled()) return;
    if (publicRecoveryAttempt >= PUBLIC_RECOVERY_DELAYS_MS.length) return;
    const isRetryable = window.PortfolioStore && typeof window.PortfolioStore.isRetryablePublicBundleError === 'function'
      ? window.PortfolioStore.isRetryablePublicBundleError(error)
      : true;
    if (!isRetryable) return;
    cancelPublicRecoveryRetry();
    const delayMs = PUBLIC_RECOVERY_DELAYS_MS[publicRecoveryAttempt];
    publicRecoveryAttempt += 1;
    publicRecoveryTimer = setTimeout(async () => {
      publicRecoveryTimer = null;
      if (window.PortfolioStore && typeof window.PortfolioStore.invalidateRemoteCache === 'function') {
        window.PortfolioStore.invalidateRemoteCache();
      }
      await loadLocalPortfolio({ isBackgroundRetry: true });
    }, delayMs);
    if (publicRecoveryTimer && typeof publicRecoveryTimer.unref === 'function') {
      publicRecoveryTimer.unref();
    }
  }

  async function loadLocalPortfolio({ isBackgroundRetry = false } = {}) {
    const fallbackProjects = (window.PortfolioSeedProjects || []).filter((project) => project.published === true);
    const centralizedEnabled = Boolean(window.PortfolioConfig && window.PortfolioConfig.isCentralizedEnabled());
    if (!isBackgroundRetry && centralizedEnabled && window.PortfolioStore &&
        typeof window.PortfolioStore.readCachedPublicBundle === 'function') {
      const cachedBundle = window.PortfolioStore.readCachedPublicBundle();
      const cachedData = extractBundleViewData(cachedBundle);
      if (cachedData) {
        try {
          await renderPortfolioData(cachedData, fallbackProjects);
          renderedFromCachedBundle = true;
        } catch (cacheRenderError) {
          console.error('Cached portfolio data could not be rendered.', cacheRenderError);
        }
      }
    }
    try {
      if (!window.PortfolioStore) throw new Error('IndexedDB portfolio storage module is unavailable.');
      await window.PortfolioStore.initialize(window.PortfolioSeedProjects || []);
      const [projects, entries, sections, sectionEntries, settings, profileAsset, contactAsset, resume] = await Promise.all([
        window.PortfolioStore.listProjects(),
        window.PortfolioStore.listLearning(),
        window.PortfolioStore.listSections(),
        window.PortfolioStore.listSectionEntries(),
        window.PortfolioStore.getPortfolioSettings(),
        window.PortfolioStore.getProfilePhoto(),
        window.PortfolioStore.getContactPhoto(),
        window.PortfolioStore.getResume()
      ]);
      cancelPublicRecoveryRetry();
      publicRecoveryAttempt = 0;
      renderedFromCachedBundle = false;
      await renderPortfolioData(
        { projects, entries, sections, sectionEntries, settings, profileAsset, contactAsset, resume },
        fallbackProjects
      );
    } catch (error) {
      console.error('Local portfolio data could not be loaded; showing the checked-in defaults.', error);
      if (!renderedFromCachedBundle) {
        deferSectionReflow = true;
        try {
          setProjects(fallbackProjects);
          setLearningEntries([]);
          await renderDynamicSections([], []);
          applySettings(window.PortfolioDefaultSettings || {});
          await renderResume(null);
          setProfileImage('');
          updateFaviconFromAsset(null);
          setContactImage('');
        } finally {
          deferSectionReflow = false;
        }
        renumberSections();
        projectStatus.textContent = centralizedEnabled
          ? 'Portfolio server is waking up; showing default preview while reconnecting.'
          : 'Showing the default portfolio because local storage is unavailable.';
        projectStatus.hidden = false;
      }
      if (centralizedEnabled) {
        schedulePublicRecoveryRetry(error);
      }
    }
  }

  function handleProfilePhotoError() {
    if (!profileImageUrl) return;
    if (profileFallbackUrl && profileImageUrl !== profileFallbackUrl) {
      const nextFallback = profileFallbackUrl;
      profileFallbackUrl = '';
      profileTriedWithoutCors = false;
      setProfileImage(nextFallback);
      return;
    }
    if (profileCurrentUsesCors && !profileTriedWithoutCors) {
      profileTriedWithoutCors = true;
      setProfileImage(profileImageUrl, { disableCors: true, forceReload: true });
      return;
    }
    profileFallbackUrl = '';
    profileTriedWithoutCors = false;
    profileCurrentUsesCors = false;
    if (profileImageUrl && profileImageUrl.startsWith('blob:')) URL.revokeObjectURL(profileImageUrl);
    profileImageUrl = '';
    if (profilePhoto.classList) profilePhoto.classList.remove('is-image-loading');
    profilePhoto.hidden = true;
    profilePhoto.removeAttribute('src');
    profilePhoto.removeAttribute('crossorigin');
    profilePlaceholder.hidden = false;
    if (footerProfilePhoto) {
      footerProfilePhoto.hidden = true;
      footerProfilePhoto.removeAttribute('src');
      footerProfilePhoto.removeAttribute('crossorigin');
    }
    if (footerBrandFallback) footerBrandFallback.hidden = false;
    updateFaviconFromAsset(null);
    projectStatus.textContent = 'The published profile photo could not be displayed.';
    projectStatus.hidden = false;
  }

  function handleFooterProfilePhotoError() {
    if (!footerProfilePhoto) return;
    const currentSrc = footerProfilePhoto.getAttribute('src') || footerProfilePhoto.src || '';
    if (currentSrc && footerProfilePhoto.crossOrigin === 'anonymous' && !footerTriedWithoutCors) {
      footerTriedWithoutCors = true;
      footerProfilePhoto.removeAttribute('crossorigin');
      footerProfilePhoto.removeAttribute('src');
      footerProfilePhoto.src = currentSrc;
      return;
    }
    footerProfilePhoto.hidden = true;
    footerProfilePhoto.removeAttribute('src');
    footerProfilePhoto.removeAttribute('crossorigin');
    if (footerBrandFallback) footerBrandFallback.hidden = false;
  }

  function handleContactPhotoError() {
    if (!contactImageUrl) return;
    if (contactFallbackUrl && contactImageUrl !== contactFallbackUrl) {
      const nextFallback = contactFallbackUrl;
      contactFallbackUrl = '';
      setContactImage(nextFallback);
      return;
    }
    contactFallbackUrl = '';
    if (contactImageUrl && contactImageUrl.startsWith('blob:')) URL.revokeObjectURL(contactImageUrl);
    contactImageUrl = '';
    if (contactProfilePhoto) {
      contactProfilePhoto.hidden = true;
      contactProfilePhoto.removeAttribute('src');
      const container = contactProfilePhoto.closest('.contact-profile-image');
      if (container) container.classList.remove('has-contact-image');
    }
    if (contactProfilePlaceholder) contactProfilePlaceholder.hidden = false;
  }

  profilePhoto.addEventListener('load', finishHeroProfileReveal);
  profilePhoto.addEventListener('error', handleProfilePhotoError);
  if (footerProfilePhoto) footerProfilePhoto.addEventListener('error', handleFooterProfilePhotoError);
  if (contactProfilePhoto) contactProfilePhoto.addEventListener('error', handleContactPhotoError);

  window.addEventListener('pagehide', () => {
    cancelPublicRecoveryRetry();
    closeDetailsModal();
    stopVisitorCounterPolling();
    if (profileImageUrl) URL.revokeObjectURL(profileImageUrl);
    if (contactImageUrl) URL.revokeObjectURL(contactImageUrl);
    if (publicResumeUrl) URL.revokeObjectURL(publicResumeUrl);
    if (resumeChannel) resumeChannel.close();
    if (settingsChannel) settingsChannel.close();
  });

  const VISITOR_COOKIE_NAME = 'kn_portfolio_vid';
  const ANALYTICS_OPTOUT_KEY = 'kn_portfolio_analytics_optout';
  const ANALYTICS_SESSION_KEY = 'kn_portfolio_visit_id';
  const VISITOR_COUNT_REFRESH_MS = 45000;
  let visitorCountInFlight = null;
  let visitorCountForceQueued = false;
  let visitorCountIntervalId = null;
  let visitorCountLastFetchedAt = 0;

  function isAnalyticsOptedOut() {
    const nav = typeof navigator !== 'undefined' ? navigator : (window && window.navigator);
    if (nav && (nav.doNotTrack === '1' || nav.doNotTrack === 'yes')) return true;
    if (window.doNotTrack === '1') return true;
    try {
      return Boolean(window.localStorage && window.localStorage.getItem(ANALYTICS_OPTOUT_KEY) === '1');
    } catch {
      return false;
    }
  }

  function readFirstPartyCookie(name) {
    try {
      const cookies = String(document.cookie || '').split(';');
      for (const entry of cookies) {
        const eq = entry.indexOf('=');
        if (eq === -1) continue;
        const key = entry.slice(0, eq).trim();
        if (key === name) {
          const val = decodeURIComponent(entry.slice(eq + 1).trim());
          if (/^[A-Za-z0-9_-]{16,64}$/.test(val)) return val;
        }
      }
    } catch {
      // Ignore cookie read error
    }
    return '';
  }

  function writeFirstPartyCookie(name, value, maxAgeSeconds) {
    try {
      const secureFlag = window.location && window.location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax${secureFlag}`;
    } catch {
      // Ignore cookie write error
    }
  }

  function generateAnonymousId(prefix = 'vid_') {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return `${prefix}${globalThis.crypto.randomUUID().replace(/-/g, '')}`;
    }
    const bytes = [];
    for (let i = 0; i < 16; i += 1) {
      bytes.push(Math.floor(Math.random() * 256).toString(16).padStart(2, '0'));
    }
    return `${prefix}${bytes.join('')}`;
  }

  function getOrCreateAnonymousVisitorId() {
    const existing = readFirstPartyCookie(VISITOR_COOKIE_NAME);
    if (existing) {
      writeFirstPartyCookie(VISITOR_COOKIE_NAME, existing, 31536000);
      return existing;
    }
    const fresh = generateAnonymousId('vid_');
    writeFirstPartyCookie(VISITOR_COOKIE_NAME, fresh, 31536000);
    return fresh;
  }

  function getPageVisitToken() {
    if (window.__portfolioAnalyticsVisitToken) return window.__portfolioAnalyticsVisitToken;
    const token = generateAnonymousId('vst_');
    window.__portfolioAnalyticsVisitToken = token;
    return token;
  }

  function updateFooterVisitorCount(count) {
    const countText = document.getElementById('footerVisitorCountText');
    if (!countText) return;
    if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
      const normalized = Math.floor(count);
      countText.textContent = `${normalized.toLocaleString('en-US')} Visitors`;
      return;
    }
    countText.textContent = 'Visitors —';
  }

  async function refreshPublicVisitorCounter(options = {}) {
    const force = Boolean(options && options.force);
    const countText = document.getElementById('footerVisitorCountText');
    if (!countText) return;
    if (visitorCountInFlight) {
      if (force) {
        visitorCountForceQueued = true;
        await visitorCountInFlight.catch(() => {});
        if (visitorCountForceQueued) {
          visitorCountForceQueued = false;
          return refreshPublicVisitorCounter({ force: false });
        }
      }
      return visitorCountInFlight;
    }

    const apiBase = window.PortfolioConfig && typeof window.PortfolioConfig.getApiBaseUrl === 'function'
      ? window.PortfolioConfig.getApiBaseUrl()
      : '';
    if (!apiBase || typeof fetch !== 'function') {
      updateFooterVisitorCount(null);
      return;
    }

    visitorCountInFlight = (async () => {
      try {
        const res = await fetch(`${apiBase}/api/analytics/public-summary`, {
          method: 'GET',
          cache: 'no-store'
        });
        if (!res || !res.ok) {
          if (!visitorCountLastFetchedAt) updateFooterVisitorCount(null);
          return;
        }
        const data = await res.json().catch(() => null);
        if (data && typeof data.unique_visitors === 'number' && Number.isFinite(data.unique_visitors) && data.unique_visitors >= 0) {
          visitorCountLastFetchedAt = Date.now();
          updateFooterVisitorCount(data.unique_visitors);
        } else if (!visitorCountLastFetchedAt) {
          updateFooterVisitorCount(null);
        }
      } catch {
        if (!visitorCountLastFetchedAt) updateFooterVisitorCount(null);
      } finally {
        visitorCountInFlight = null;
      }
    })();
    return visitorCountInFlight;
  }

  function stopVisitorCounterPolling() {
    if (visitorCountIntervalId !== null) {
      clearTimeout(visitorCountIntervalId);
      visitorCountIntervalId = null;
    }
  }

  function startVisitorCounterPolling() {
    stopVisitorCounterPolling();
    if (document.hidden || document.visibilityState === 'hidden') return;
    visitorCountIntervalId = setTimeout(async () => {
      visitorCountIntervalId = null;
      if (document.hidden || document.visibilityState === 'hidden') return;
      await refreshPublicVisitorCounter();
      startVisitorCounterPolling();
    }, VISITOR_COUNT_REFRESH_MS);
    if (visitorCountIntervalId && typeof visitorCountIntervalId.unref === 'function') {
      visitorCountIntervalId.unref();
    }
  }

  function bindVisitorCounterVisibilityLifecycle() {
    if (window.__portfolioVisitorCounterLifecycleBound) return;
    window.__portfolioVisitorCounterLifecycleBound = true;
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || document.visibilityState === 'hidden') {
          stopVisitorCounterPolling();
          return;
        }
        if (Date.now() - visitorCountLastFetchedAt >= 15000) {
          refreshPublicVisitorCounter();
        }
        startVisitorCounterPolling();
      });
    }
    startVisitorCounterPolling();
  }

  async function postAnalyticsEvent(payload) {
    try {
      const apiBase = window.PortfolioConfig && typeof window.PortfolioConfig.getApiBaseUrl === 'function'
        ? window.PortfolioConfig.getApiBaseUrl()
        : '';
      if (!apiBase || typeof fetch !== 'function') return;
      const res = await fetch(`${apiBase}/api/analytics/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true
      });
      if (res.ok) {
        const body = await res.json().catch(() => null);
        if (body && typeof body.visitor_id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(body.visitor_id)) {
          writeFirstPartyCookie(VISITOR_COOKIE_NAME, body.visitor_id, 31536000);
        }
        if (payload && payload.event_type === 'page_view') {
          await refreshPublicVisitorCounter({ force: true });
        }
      }
    } catch {
      // Never block or surface analytics errors on the public site
    }
  }

  function startSectionAnalyticsObserver(visitorId, publicPath) {
    if (typeof IntersectionObserver !== 'function' || window.__portfolioSectionObserverStarted) return;
    window.__portfolioSectionObserverStarted = true;
    const seenSections = new Set();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.35) return;
        const target = entry.target;
        const rawKey = target.dataset && target.dataset.sectionId
          ? target.dataset.sectionId
          : (target.id || '');
        const cleanSection = String(rawKey).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 64);
        if (!cleanSection || seenSections.has(cleanSection)) return;
        seenSections.add(cleanSection);
        observer.unobserve(target);
        if (isAnalyticsOptedOut()) return;
        postAnalyticsEvent({
          visitor_id: visitorId,
          visit_id: `${getPageVisitToken()}_${cleanSection}`.slice(0, 64),
          event_type: 'section_view',
          path: publicPath,
          section: cleanSection,
          source: 'public'
        });
      });
    }, { threshold: [0.35] });

    document.querySelectorAll('#mainContent section.section').forEach((section) => {
      if (!section.hidden) observer.observe(section);
    });
  }

  function schedulePublicAnalytics() {
    const pathname = window.location && window.location.pathname ? window.location.pathname : '/';
    if (/\/admin/i.test(pathname) || document.body && document.body.classList.contains('admin-page')) return;

    refreshPublicVisitorCounter();
    bindVisitorCounterVisibilityLifecycle();

    if (isAnalyticsOptedOut()) return;
    if (window.__portfolioAnalyticsPageTracked) return;
    window.__portfolioAnalyticsPageTracked = true;

    const trigger = () => {
      if (isAnalyticsOptedOut()) return;
      const visitorId = getOrCreateAnonymousVisitorId();
      const visitId = getPageVisitToken();
      try {
        if (window.sessionStorage && window.sessionStorage.getItem(ANALYTICS_SESSION_KEY) === visitId) {
          return;
        }
        if (window.sessionStorage) window.sessionStorage.setItem(ANALYTICS_SESSION_KEY, visitId);
      } catch {
        // Ignore sessionStorage restrictions
      }
      const cleanPath = pathname.length > 120 ? pathname.slice(0, 120) : (pathname || '/');
      postAnalyticsEvent({
        visitor_id: visitorId,
        visit_id: visitId,
        event_type: 'page_view',
        path: cleanPath,
        source: 'public'
      }).finally(() => {
        startSectionAnalyticsObserver(visitorId, cleanPath);
      });
    };

    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(trigger, { timeout: 2500 });
    } else {
      setTimeout(trigger, 0);
    }
  }

  window.PortfolioPublic = Object.freeze({ setProjects, setLearningEntries, setProfileImage, setContactImage, renderDynamicSections });

  const centralizedBoot = Boolean(window.PortfolioConfig && window.PortfolioConfig.isCentralizedEnabled());
  if (!centralizedBoot) {
    setProjects(PortfolioSeedProjects);
    setLearningEntries([]);
    renderDynamicSections([], []);
    applySettings(window.PortfolioDefaultSettings || {});
  }
  loadLocalPortfolio().finally(() => {
    schedulePublicAnalytics();
  });
})();
