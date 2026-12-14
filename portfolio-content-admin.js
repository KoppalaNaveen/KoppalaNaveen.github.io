(function () {
  const defaults = window.PortfolioDefaultSettings || {};
  const dialog = document.getElementById('contentRecordDialog');
  const form = document.getElementById('contentRecordForm');
  const fields = document.getElementById('contentRecordFields');
  const error = document.getElementById('contentRecordError');
  let settings = { ...defaults };
  let activeEditor = null;
  let returnFocus = null;
  let saving = false;
  let reorderingSections = false;
  let toastTimer;
  let footerDraft = [];
  const routedPanels = new Map();

  function showSectionToast(message, isError) {
    const toast = document.getElementById('managementToast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle('is-error', Boolean(isError));
    toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 5000);
  }

  const recordConfigs = {
    service: {
      collection: 'services',
      title: 'Manage service',
      fields: [
        { name: 'title', label: 'Service title', required: true, maxLength: 120 },
        { name: 'description', label: 'Description', type: 'textarea', required: true, maxLength: 700 },
        { name: 'supportingDetails', label: 'Supporting details / technologies', maxLength: 240 },
        { name: 'published', label: 'Published on the public portfolio', type: 'checkbox' }
      ]
    },
    experience: {
      collection: 'experience',
      title: 'Manage experience',
      fields: [
        { name: 'role', label: 'Role', required: true, maxLength: 160 },
        { name: 'organization', label: 'Organization', required: true, maxLength: 160 },
        { name: 'startDate', label: 'Start Date', type: 'date', required: true, help: 'Required for new experience records.' },
        { name: 'endDate', label: 'End Date', type: 'date', help: 'Leave blank if this experience is ongoing.' },
        { name: 'description', label: 'Description', type: 'textarea' },
        { name: 'published', label: 'Published on the public portfolio', type: 'checkbox' }
      ]
    },
    education: {
      collection: 'education',
      title: 'Manage education',
      fields: [
        { name: 'qualification', label: 'Qualification', maxLength: 180 },
        { name: 'institution', label: 'Institution', maxLength: 180 },
        { name: 'date', label: 'Date or period', maxLength: 100 },
        { name: 'description', label: 'Description', type: 'textarea', maxLength: 800 },
        { name: 'published', label: 'Published on the public portfolio', type: 'checkbox' }
      ]
    },
    skillGroup: {
      collection: 'skills',
      title: 'Manage skill group',
      fields: [
        { name: 'category', label: 'Group name', required: true, maxLength: 100 },
        { name: 'published', label: 'Published on the public portfolio', type: 'checkbox' }
      ]
    },
    skill: {
      title: 'Manage skill',
      fields: [
        { name: 'item', label: 'Skill', required: true, maxLength: 100 }
      ]
    }
  };

  function makeId(prefix) {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return `${prefix}-${globalThis.crypto.randomUUID()}`;
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function collection(name) {
    if (!Array.isArray(settings[name])) settings[name] = [];
    return settings[name];
  }

  function orderedRecords(name) {
    return collection(name)
      .map((record, sourceIndex) => ({ record, sourceIndex }))
      .sort((left, right) => {
        const leftOrder = Number.isFinite(left.record.displayOrder) ? left.record.displayOrder : left.sourceIndex;
        const rightOrder = Number.isFinite(right.record.displayOrder) ? right.record.displayOrder : right.sourceIndex;
        return leftOrder - rightOrder || left.sourceIndex - right.sourceIndex;
      });
  }

  function setStatus(id, message, isError) {
    const status = document.getElementById(id);
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', Boolean(isError));
  }

  function setSectionCardStatus(card, count, source, stateMeta) {
    const status = card.querySelector('.portfolio-section-card-meta');
    if (status) status.textContent = `${count} · ${source}`;
    const countPill = card.querySelector('.section-meta-count');
    if (countPill) countPill.textContent = count;
    const sourcePill = card.querySelector('.section-meta-source');
    if (sourcePill && stateMeta && stateMeta.sourceLabel) {
      sourcePill.textContent = stateMeta.sourceLabel;
    }
    const statusBadge = card.querySelector('.section-status-badge');
    if (statusBadge && stateMeta) {
      statusBadge.textContent = stateMeta.statusLabel;
      statusBadge.className = `section-status-badge ${stateMeta.badgeClass}`;
    }
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, action, className) {
    const control = element('button', className || 'button button-secondary', label);
    control.type = 'button';
    if (label === '↑') control.setAttribute('aria-label', 'Move up');
    if (label === '↓') control.setAttribute('aria-label', 'Move down');
    control.addEventListener('click', action);
    return control;
  }

  function mergeSettings(saved) {
    settings = { ...defaults, ...(saved || {}) };
    ['skills', 'services', 'experience', 'education', 'footerLinks'].forEach((key) => {
      settings[key] = Array.isArray(settings[key]) ? clone(settings[key])
        : Array.isArray(defaults[key]) ? clone(defaults[key]) : [];
    });
  }

  async function loadSettings() {
    const saved = await PortfolioStore.getPortfolioSettings();
    mergeSettings(saved);
    renderAll();
    await renderPortfolioSections();
  }

  async function saveSettings() {
    if (saving) return false;
    const previous = clone(settings);
    saving = true;
    try {
      await PortfolioStore.savePortfolioSettings(settings);
      mergeSettings(await PortfolioStore.getPortfolioSettings());
      renderAll();
      return true;
    } catch (failure) {
      settings = previous;
      renderAll();
      throw failure;
    } finally {
      saving = false;
    }
  }

  function run(operation, statusId, successMessage) {
    return operation().then((saved) => {
      if (saved !== false && successMessage) setStatus(statusId, successMessage, false);
      return saved;
    }).catch((failure) => {
      console.error('Portfolio content could not be saved.', failure);
      setStatus(statusId, failure.message || 'The changes could not be saved.', true);
      return false;
    });
  }

  function titleFor(kind, record) {
    if (kind === 'service') return record.title || 'Untitled service';
    if (kind === 'experience') return record.role || 'Untitled experience';
    if (kind === 'education') return record.qualification || record.institution || 'Untitled education';
    return record.category || 'Untitled skill group';
  }

  function statusBadge(published) {
    return element('span', `content-status-badge${published === false ? ' is-unpublished' : ''}`,
      published === false ? 'Unpublished' : 'Published');
  }

  function moveRecord(name, sortedIndex, direction, statusId) {
    return run(async () => {
      const sorted = orderedRecords(name).map(({ record }) => record);
      const destination = sortedIndex + direction;
      if (destination < 0 || destination >= sorted.length) return false;
      [sorted[sortedIndex], sorted[destination]] = [sorted[destination], sorted[sortedIndex]];
      settings[name] = sorted.map((record, index) => ({ ...record, displayOrder: index }));
      return saveSettings();
    }, statusId, 'Order saved.');
  }

  function createRecordCard(kind, name, record, sortedIndex, sourceIndex, statusId) {
    const card = element('article', 'management-record content-managed-record');
    const copy = element('div', 'management-record-copy');
    const title = element('h4', '', titleFor(kind, record));
    const recordDate = kind === 'experience'
      ? [record.startDate, record.endDate].filter(Boolean).join(' – ') || record.date || record.dateRange || record.period
      : record.date;
    const summary = kind === 'service'
      ? [record.description, record.supportingDetails].filter(Boolean).join(' · ')
      : [record.organization || record.institution, recordDate, record.description].filter(Boolean).join(' · ');
    copy.append(title, element('p', '', summary || 'No description provided.'), statusBadge(record.published));
    const actions = element('div', 'management-record-actions');
    actions.append(
      button('↑', () => moveRecord(name, sortedIndex, -1, statusId), 'button button-secondary content-order-button'),
      button('↓', () => moveRecord(name, sortedIndex, 1, statusId), 'button button-secondary content-order-button'),
      button('Edit', () => openEditor(kind, sourceIndex, null), 'button button-secondary'),
      button(record.published === false ? 'Publish' : 'Unpublish',
        () => run(async () => {
          collection(name)[sourceIndex].published = record.published === false;
          return saveSettings();
        }, statusId, 'Publication status saved.'), 'button button-secondary'),
      button('Delete', async () => {
        const accepted = window.confirm(`Delete "${titleFor(kind, record)}"? This cannot be undone.`);
        if (!accepted) return;
        await run(async () => {
          collection(name).splice(sourceIndex, 1);
          settings[name] = orderedRecords(name).map(({ record: item }, index) => ({ ...item, displayOrder: index }));
          return saveSettings();
        }, statusId, 'Record deleted.');
      }, 'button button-danger')
    );
    actions.querySelectorAll('button').forEach((control, index) => {
      if (index === 0) control.disabled = sortedIndex === 0;
      if (index === 1) control.disabled = sortedIndex === orderedRecords(name).length - 1;
    });
    card.append(copy, actions);
    return card;
  }

  function renderRecordList(name, kind, mountId, countId, emptyId, statusId) {
    const mount = document.getElementById(mountId);
    const records = orderedRecords(name);
    mount.replaceChildren();
    records.forEach(({ record, sourceIndex }, sortedIndex) => {
      mount.append(createRecordCard(kind, name, record, sortedIndex, sourceIndex, statusId));
    });
    document.getElementById(countId).textContent =
      `${records.length} ${kind === 'service' ? 'service' : kind === 'experience' ? 'experience record' : 'education record'}${records.length === 1 ? '' : 's'} · ${records.filter(({ record }) => record.published !== false).length} published`;
    document.getElementById(emptyId).hidden = records.length > 0;
  }

  function renderSkillGroups() {
    const mount = document.getElementById('skillGroupsList');
    const groups = orderedRecords('skills');
    mount.replaceChildren();
    groups.forEach(({ record, sourceIndex }, sortedIndex) => {
      const card = element('section', 'skill-group-admin');
      const heading = element('div', 'skill-group-admin-heading');
      const copy = element('div', 'management-record-copy');
      copy.append(element('h4', '', record.category || 'Skills'), element('p', '', `${Array.isArray(record.items) ? record.items.length : 0} skills`), statusBadge(record.published));
      const actions = element('div', 'management-record-actions');
      actions.append(
        button('↑', () => moveRecord('skills', sortedIndex, -1, 'skillsAdminStatus'), 'button button-secondary content-order-button'),
        button('↓', () => moveRecord('skills', sortedIndex, 1, 'skillsAdminStatus'), 'button button-secondary content-order-button'),
        button('Edit group', () => openEditor('skillGroup', sourceIndex, null), 'button button-secondary'),
        button(record.published === false ? 'Publish' : 'Unpublish',
          () => run(async () => {
            collection('skills')[sourceIndex].published = record.published === false;
            return saveSettings();
          }, 'skillsAdminStatus', 'Skill group status saved.'), 'button button-secondary'),
        button('Delete group', async () => {
          const accepted = window.confirm(`Delete the "${record.category}" skill group and all its skills? This cannot be undone.`);
          if (!accepted) return;
          await run(async () => {
            collection('skills').splice(sourceIndex, 1);
            settings.skills = orderedRecords('skills').map(({ record: item }, index) => ({ ...item, displayOrder: index }));
            return saveSettings();
          }, 'skillsAdminStatus', 'Skill group deleted.');
        }, 'button button-danger')
      );
      actions.querySelectorAll('button').forEach((control, index) => {
        if (index === 0) control.disabled = sortedIndex === 0;
        if (index === 1) control.disabled = sortedIndex === groups.length - 1;
      });
      heading.append(copy, actions);
      const skillList = element('ul', 'content-skill-list');
      const items = Array.isArray(record.items) ? record.items : [];
      items.forEach((skill, itemIndex) => {
        const row = element('li', 'content-skill-row');
        row.append(element('span', '', skill));
        const controls = element('span', 'content-skill-actions');
        controls.append(
          button('↑', () => reorderSkill(sourceIndex, itemIndex, -1), 'button button-secondary content-order-button'),
          button('↓', () => reorderSkill(sourceIndex, itemIndex, 1), 'button button-secondary content-order-button'),
          button('Edit', () => openEditor('skill', itemIndex, sourceIndex), 'button button-secondary'),
          button('Remove', async () => {
            const accepted = window.confirm(`Remove "${skill}" from ${record.category}?`);
            if (!accepted) return;
            await run(async () => {
              collection('skills')[sourceIndex].items.splice(itemIndex, 1);
              return saveSettings();
            }, 'skillsAdminStatus', 'Skill removed.');
          }, 'button button-danger')
        );
        controls.querySelectorAll('button').forEach((control, index) => {
          if (index === 0) control.disabled = itemIndex === 0;
          if (index === 1) control.disabled = itemIndex === items.length - 1;
        });
        row.append(controls);
        skillList.append(row);
      });
      card.append(heading, skillList, button('Add skill', () => openEditor('skill', -1, sourceIndex), 'button button-secondary'));
      mount.append(card);
    });
    setStatus('skillsAdminStatus', `${groups.length} skill groups · ${groups.reduce((total, { record }) =>
      total + (Array.isArray(record.items) ? record.items.length : 0), 0)} skills`, false);
  }

  function reorderSkill(groupIndex, itemIndex, direction) {
    run(async () => {
      const items = collection('skills')[groupIndex].items;
      const destination = itemIndex + direction;
      if (destination < 0 || destination >= items.length) return false;
      [items[itemIndex], items[destination]] = [items[destination], items[itemIndex]];
      return saveSettings();
    }, 'skillsAdminStatus', 'Skill order saved.');
  }

  function autoResizeTextarea(textarea) {
    if (!textarea || textarea.tagName !== 'TEXTAREA') return;
    textarea.style.height = 'auto';
    const measuredHeight = textarea.scrollHeight;
    if (measuredHeight > 0) {
      textarea.style.height = `${Math.min(Math.max(measuredHeight, 112), 360)}px`;
    }
  }

  function resizeEditorTextareas() {
    fields.querySelectorAll('textarea').forEach((textarea) => autoResizeTextarea(textarea));
  }

  function appendEditorField(spec, value) {
    const label = element('label', '', spec.label);
    let control;
    if (spec.type === 'textarea') {
      control = document.createElement('textarea');
      control.rows = 4;
      control.addEventListener('input', () => autoResizeTextarea(control));
      control.addEventListener('paste', () => {
        if (typeof queueMicrotask === 'function') {
          queueMicrotask(() => autoResizeTextarea(control));
        } else {
          setTimeout(() => autoResizeTextarea(control), 0);
        }
      });
    } else {
      control = document.createElement('input');
      control.type = ['checkbox', 'date'].includes(spec.type) ? spec.type : 'text';
    }
    control.name = spec.name;
    if (spec.required) control.required = true;
    if (Number.isInteger(spec.maxLength) && spec.maxLength > 0) control.maxLength = spec.maxLength;
    if (spec.type === 'checkbox') {
      control.checked = value !== false;
      label.className = 'content-checkbox-field';
      label.prepend(control);
    } else {
      control.value = value == null ? '' : String(value);
      label.append(control);
    }
    if (spec.help) label.append(element('small', 'field-help', spec.help));
    fields.append(label);
    if (spec.type === 'textarea') autoResizeTextarea(control);
  }

  function isValidIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }

  function legacyExperienceDate(record) {
    for (const key of ['date', 'dateRange', 'period']) {
      if (typeof record[key] === 'string' && record[key].trim()) {
        return { key, value: record[key].trim() };
      }
    }
    return null;
  }

  function parseLegacyExperienceDate(value) {
    const ongoing = value.match(/^(\d{4}-\d{2}-\d{2})\s*(?:–|—|-|to)\s*(present|current|ongoing)$/i);
    if (ongoing && isValidIsoDate(ongoing[1])) return { startDate: ongoing[1], endDate: '' };
    const range = value.match(/^(\d{4}-\d{2}-\d{2})\s*(?:–|—|-|to)\s*(\d{4}-\d{2}-\d{2})$/i);
    if (!range || !isValidIsoDate(range[1]) || !isValidIsoDate(range[2]) || range[2] < range[1]) return null;
    return { startDate: range[1], endDate: range[2] };
  }

  function experienceDateValues(record) {
    const legacy = legacyExperienceDate(record);
    const parsedLegacy = legacy ? parseLegacyExperienceDate(legacy.value) : null;
    return {
      startDate: isValidIsoDate(record.startDate) ? record.startDate : parsedLegacy && parsedLegacy.startDate || '',
      endDate: isValidIsoDate(record.endDate) ? record.endDate : parsedLegacy && parsedLegacy.endDate || '',
      legacy,
      legacyUnparsed: Boolean(legacy && !parsedLegacy && !isValidIsoDate(record.startDate))
    };
  }

  function bindExperienceDateValidation() {
    const startDate = form.elements.startDate;
    const endDate = form.elements.endDate;
    const update = () => {
      endDate.min = startDate.value || '';
      const startMessage = startDate.required && !startDate.value ? 'Start Date is required.' : '';
      const endMessage = endDate.value && !startDate.value
        ? 'Enter a Start Date before choosing an End Date.'
        : endDate.value && endDate.value < startDate.value
          ? 'End Date cannot be earlier than Start Date.'
          : '';
      startDate.setCustomValidity(startMessage);
      endDate.setCustomValidity(endMessage);
      error.textContent = endMessage || startMessage;
    };
    startDate.addEventListener('input', update);
    startDate.addEventListener('change', update);
    endDate.addEventListener('input', update);
    endDate.addEventListener('change', update);
    update();
  }

  function openEditor(kind, sourceIndex, parentIndex) {
    const config = recordConfigs[kind];
    const collectionName = config.collection;
    const existing = kind === 'skill'
      ? parentIndex >= 0 && collection('skills')[parentIndex] && collection('skills')[parentIndex].items[sourceIndex]
      : sourceIndex >= 0 && collectionName && collection(collectionName)[sourceIndex];
    activeEditor = { kind, sourceIndex, parentIndex };
    returnFocus = document.activeElement;
    document.getElementById('contentRecordTitle').textContent = sourceIndex < 0
      ? (kind === 'skill' ? `Add skill to ${collection('skills')[parentIndex].category}` : `Add ${kind === 'skillGroup' ? 'skill group' : kind}`)
      : config.title;
    fields.replaceChildren();
    error.textContent = '';
    const experienceDates = kind === 'experience' && existing
      ? experienceDateValues(existing)
      : null;
    config.fields.forEach((spec) => {
      const value = kind === 'skill'
        ? existing || ''
        : kind === 'experience' && experienceDates && ['startDate', 'endDate'].includes(spec.name)
          ? experienceDates[spec.name]
        : existing && existing[spec.name] !== undefined
          ? existing[spec.name]
          : spec.name === 'published' ? true : '';
      appendEditorField(spec, value);
    });
    if (kind === 'experience') {
      const startDateInput = form.elements.startDate;
      startDateInput.required = !experienceDates || !experienceDates.legacyUnparsed;
      form.elements.endDate.min = experienceDates && experienceDates.startDate || '';
      if (experienceDates && experienceDates.legacyUnparsed) {
        fields.append(element('p', 'field-help section-entry-full',
          `Legacy date “${experienceDates.legacy.value}” will be preserved unless you enter structured dates.`));
      }
      bindExperienceDateValidation();
    }
    dialog.showModal();
    resizeEditorTextareas();
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(resizeEditorTextareas);
    }
  }

  function closeEditor() {
    if (dialog.open) dialog.close();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!activeEditor) return;
    const { kind, sourceIndex, parentIndex } = activeEditor;
    const existingExperience = kind === 'experience' && sourceIndex >= 0
      ? collection('experience')[sourceIndex]
      : null;
    if (kind === 'experience') {
      const startDate = form.elements.startDate.value;
      const endDate = form.elements.endDate.value;
      const startError = !startDate && form.elements.startDate.required ? 'Start Date is required.' : '';
      const endError = endDate && !startDate
        ? 'Enter a Start Date before choosing an End Date.'
        : endDate && endDate < startDate
          ? 'End Date cannot be earlier than Start Date.'
          : '';
      form.elements.startDate.setCustomValidity(startError);
      form.elements.endDate.setCustomValidity(endError);
      if (startError || endError) {
        error.textContent = endError || startError;
        (startError ? form.elements.startDate : form.elements.endDate).reportValidity();
        return;
      }
      error.textContent = '';
    }
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const config = recordConfigs[kind];
    const record = {};
    config.fields.forEach((spec) => {
      record[spec.name] = spec.type === 'checkbox'
        ? Boolean(form.elements[spec.name].checked)
        : spec.type === 'textarea'
          ? String(form.elements[spec.name].value || '').replace(/\r\n?/g, '\n').trim()
          : String(values.get(spec.name) || '').trim();
    });
    if (kind === 'experience' && !record.startDate && existingExperience) {
      if (existingExperience.startDate) record.startDate = existingExperience.startDate;
      else delete record.startDate;
      if (existingExperience.endDate) record.endDate = existingExperience.endDate;
      else delete record.endDate;
    }
    if (kind === 'education' && !record.qualification && !record.institution) {
      error.textContent = 'Enter a qualification or institution.';
      return;
    }
    if (kind === 'skill') {
      const items = collection('skills')[parentIndex].items;
      if (sourceIndex < 0) items.push(record.item);
      else items[sourceIndex] = record.item;
    } else {
      const name = config.collection;
      const list = collection(name);
      if (sourceIndex < 0) {
        const item = { ...record, id: makeId(kind), displayOrder: list.length };
        if (kind === 'skillGroup') item.items = [];
        list.push(item);
      } else {
        const current = list[sourceIndex];
        list[sourceIndex] = { ...current, ...record };
      }
    }
    const statusId = kind === 'skill' || kind === 'skillGroup' ? 'skillsAdminStatus'
      : kind === 'service' ? 'servicesHeadingStatus'
        : kind === 'experience' ? 'experienceHeadingStatus' : 'educationHeadingStatus';
    run(saveSettings, statusId, 'Record saved.').then((saved) => {
      if (saved) closeEditor();
    });
  });

  document.getElementById('closeContentRecordButton').addEventListener('click', closeEditor);
  document.getElementById('cancelContentRecordButton').addEventListener('click', closeEditor);
  dialog.addEventListener('close', () => {
    const closedKind = activeEditor && activeEditor.kind;
    activeEditor = null;
    const fallbackId = closedKind === 'service' ? 'addServiceButton'
      : closedKind === 'experience' ? 'addExperienceButton'
        : closedKind === 'education' ? 'addEducationButton' : 'addSkillGroupButton';
    const target = returnFocus && returnFocus.isConnected
      ? returnFocus
      : document.getElementById(fallbackId);
    if (target && typeof target.focus === 'function') target.focus();
  });

  function bindHeadingForm(formId, statusId, fieldsMap, cancelButtonId) {
    const headingForm = document.getElementById(formId);
    Object.entries(fieldsMap).forEach(([fieldName, settingName]) => {
      headingForm.elements[fieldName].value = settings[settingName] || '';
    });
    if (headingForm.dataset.bound === 'true') return;
    headingForm.dataset.bound = 'true';
    headingForm.addEventListener('submit', (event) => {
      event.preventDefault();
      Object.entries(fieldsMap).forEach(([fieldName, settingName]) => {
        settings[settingName] = headingForm.elements[fieldName].value.trim();
      });
      run(saveSettings, statusId, 'Section settings saved.');
    });
    document.getElementById(cancelButtonId).addEventListener('click', () => {
      Object.entries(fieldsMap).forEach(([fieldName, settingName]) => {
        headingForm.elements[fieldName].value = settings[settingName] || '';
      });
      setStatus(statusId, 'Unsaved heading edits discarded.', false);
    });
  }

  const footerTargets = [
    ['#home', 'Home'], ['#about', 'About'], ['#skills', 'Skills / Toolkit'],
    ['#services', 'Services'], ['#projects', 'Projects'], ['#learning', 'Learning'],
    ['#experience', 'Experience'], ['#education', 'Education'], ['#research', 'Research'],
    ['#resume', 'Resume'], ['#contact', 'Contact']
  ];

  function renderFooterDraft() {
    const mount = document.getElementById('footerLinksList');
    mount.replaceChildren();
    footerDraft.forEach((link, index) => {
      const row = element('div', 'footer-link-admin-row');
      const label = element('label', '', 'Link label');
      const text = document.createElement('input');
      text.type = 'text';
      text.maxLength = 80;
      text.value = link.label || '';
      text.required = true;
      text.addEventListener('input', () => { link.label = text.value; });
      label.append(text);
      const destination = element('label', '', 'Destination');
      const select = document.createElement('select');
      footerTargets.forEach(([href, name]) => {
        const option = element('option', '', name);
        option.value = href;
        select.append(option);
      });
      if (!footerTargets.some(([href]) => href === link.href)) {
        const option = element('option', '', `Unsupported destination (${link.href || 'missing'})`);
        option.value = link.href || '';
        select.append(option);
      }
      select.value = link.href || '';
      select.addEventListener('change', () => { link.href = select.value; });
      destination.append(select);
      const publishedLabel = element('label', 'content-checkbox-field', 'Published');
      const published = document.createElement('input');
      published.type = 'checkbox';
      published.checked = link.published !== false;
      published.addEventListener('change', () => { link.published = published.checked; });
      publishedLabel.prepend(published);
      const actions = element('div', 'management-record-actions');
      const move = (direction) => {
        const target = index + direction;
        if (target < 0 || target >= footerDraft.length) return;
        [footerDraft[index], footerDraft[target]] = [footerDraft[target], footerDraft[index]];
        renderFooterDraft();
      };
      actions.append(
        button('↑', () => move(-1), 'button button-secondary content-order-button'),
        button('↓', () => move(1), 'button button-secondary content-order-button'),
        button('Remove', () => {
          const accepted = window.confirm(`Remove the "${link.label || 'unnamed'}" footer link?`);
          if (!accepted) return;
          footerDraft.splice(index, 1);
          renderFooterDraft();
        }, 'button button-danger')
      );
      actions.children[0].disabled = index === 0;
      actions.children[1].disabled = index === footerDraft.length - 1;
      row.append(label, destination, publishedLabel, actions);
      mount.append(row);
    });
  }

  function renderFooterForm() {
    const footerForm = document.getElementById('footerSettingsForm');
    footerForm.elements.copyrightTemplate.value = settings.footerCopyrightTemplate || '© {year} {name}';
    footerForm.elements.backToTopLabel.value = settings.footerBackToTopLabel || '';
    footerDraft = clone(collection('footerLinks'));
    renderFooterDraft();
  }

  function sectionCard(id, title, description, action, { serialLabel = '', isArchived = false } = {}) {
    const card = element('article', 'portfolio-section-card');
    card.dataset.sectionId = id;
    card.dataset.sectionKind = 'builtin';
    card.dataset.sectionArchiveKey = `builtin:${id}`;

    const buttonElement = element('button', 'portfolio-section-card-open');
    buttonElement.type = 'button';
    buttonElement.setAttribute('aria-label', `Open ${title} section editor`);

    const topArea = element('div', 'section-card-top');
    const headingWrap = element('span', 'section-card-heading-wrap');
    if (serialLabel) {
      const serialBadge = element('span', 'section-serial-badge', serialLabel);
      serialBadge.setAttribute('aria-label', `Display order ${serialLabel}`);
      headingWrap.append(serialBadge);
    } else if (isArchived) {
      const archivedSerial = element('span', 'section-serial-badge is-archived', '—');
      archivedSerial.setAttribute('aria-hidden', 'true');
      headingWrap.append(archivedSerial);
    }
    headingWrap.append(element('span', 'portfolio-section-card-title', title));
    topArea.append(headingWrap);
    const badges = element('span', 'section-card-badges');
    badges.append(element('span', 'section-type-badge is-builtin', 'Built-in'));
    badges.append(element('span', 'section-status-badge', 'Loading…'));
    topArea.append(badges);

    const middleArea = element('div', 'section-card-middle');
    middleArea.append(element('span', 'portfolio-section-card-description', description));
    const metaRow = element('span', 'section-card-meta-row');
    metaRow.append(
      element('span', 'section-meta-pill section-meta-count', 'Loading…'),
      element('span', 'section-meta-pill section-meta-source', ''),
      element('span', 'portfolio-section-card-meta visually-hidden', 'Loading…')
    );
    middleArea.append(metaRow);

    buttonElement.append(topArea, middleArea);
    buttonElement.addEventListener('click', action);

    const footer = element('div', 'section-card-footer');
    const openAction = element('button', 'portfolio-section-card-action', 'Open section →');
    openAction.type = 'button';
    openAction.setAttribute('aria-label', `Open ${title} section`);
    openAction.addEventListener('click', action);
    footer.append(openAction);

    card.dataset.sectionKey = id;
    card.append(buttonElement, footer);
    return card;
  }

  const publicSections = [
    { id: 'hero', title: 'Hero / Profile', description: 'Name, headline, introduction, profile image and hero calls to action.', panel: 'profilePanel', target: 'profileHeroSettings' },
    { id: 'about', title: 'About', description: 'About heading, description paragraphs and profile tags.', panel: 'profilePanel', target: 'profileAboutSettings' },
    { id: 'skills', title: 'Toolkit / Skills', description: 'Skill groups, individual skills, ordering and publication.', panel: 'skillsPanel' },
    { id: 'services', title: 'How I Can Help / Freelancing Services', description: 'Service cards, section copy, contact call to action and publication.', panel: 'servicesPanel' },
    { id: 'projects', title: 'Selected Work / Projects', description: 'Published and draft project records, images, technologies and case studies.', panel: 'projectsPanel' },
    { id: 'research', title: 'Research & Publications', description: 'Research records, paper links and academic profile links.', panel: 'researchPanel' },
    { id: 'learning', title: 'Learning Through Practice', description: 'Learning records and their publication state.', panel: 'learningPanel' },
    { id: 'experience', title: 'Experience', description: 'Experience records, descriptions, ordering and publication.', panel: 'experiencePanel' },
    { id: 'education', title: 'Education', description: 'Education records, descriptions, ordering and publication.', panel: 'educationPanel' },
    { id: 'resume', title: 'Resume', description: 'Existing Resume PDF preview, download and management.', panel: 'resumePanel' },
    { id: 'contact', title: 'Contact', description: 'Contact copy, supported public contact link and social URLs.', panel: 'profilePanel', target: 'profileContactSettings' },
    { id: 'footer', title: 'Footer', description: 'Footer copyright text, navigation and back-to-top label.', panel: 'footerPanel' }
  ];

  async function renderPortfolioSections() {
    const mount = document.getElementById('portfolioSectionCards');
    if (!mount) return;
    const [projects, learning, sections, entries, resume, savedSettings] = await Promise.all([
      PortfolioStore.listProjects(),
      PortfolioStore.listLearning(),
      PortfolioStore.listSections(),
      PortfolioStore.listSectionEntries(),
      PortfolioStore.getResume(),
      PortfolioStore.getStoredPortfolioSettings()
    ]);
    const researchManifest = window.PortfolioResearch
      ? window.PortfolioResearch.createManifest(sections, entries)
      : { entryIds: [] };
    const researchIds = new Set(researchManifest.entryIds || []);
    const papers = entries.filter((entry) => researchIds.has(entry.id));
    const profile = { ...defaults, ...(savedSettings || {}) };
    const hiddenSections = new Set(Array.isArray(profile.hiddenPortfolioSections)
      ? profile.hiddenPortfolioSections
      : []);
    const archivedSections = new Set(Array.isArray(profile.archivedPortfolioSections)
      ? profile.archivedPortfolioSections
      : []);
    const countPublished = (records) => records.filter((record) => record.published === true).length;
    const source = (key) => savedSettings && Array.isArray(savedSettings[key]) ? 'Saved settings' : 'Built-in defaults';
    const publishedRecordText = (records) => `${records.length} record${records.length === 1 ? '' : 's'} · ${countPublished(records)} published`;
    const isCentralized = Boolean(window.PortfolioConfig && window.PortfolioConfig.isCentralizedEnabled());
    const dbSource = isCentralized ? 'Centralized DB' : 'IndexedDB';
    const settingsCounts = {
      hero: ['1 profile', savedSettings ? 'Saved settings' : 'Built-in defaults'],
      about: [`${(profile.aboutParagraphs || []).length} paragraphs`, source('aboutParagraphs')],
      skills: [
        `${(profile.skills || []).length} groups · ${(profile.skills || []).reduce((total, group) => total + (group.items || []).length, 0)} skills · ${(profile.skills || []).filter((group) => group.published !== false).length} groups published`,
        source('skills')
      ],
      services: [publishedRecordText(profile.services || []), source('services')],
      projects: [
        projects.length
          ? publishedRecordText(projects)
          : (isCentralized && Array.isArray(window.PortfolioSeedProjects)
            ? `${window.PortfolioSeedProjects.length} built-in defaults`
            : publishedRecordText(projects)),
        projects.length ? dbSource : (isCentralized ? 'Built-in defaults' : dbSource)
      ],
      research: [publishedRecordText(papers), dbSource],
      learning: [publishedRecordText(learning), dbSource],
      experience: [publishedRecordText(profile.experience || []), source('experience')],
      education: [publishedRecordText(profile.education || []), source('education')],
      resume: [resume && resume.metadata && resume.asset &&
        resume.asset.type === 'application/pdf' &&
        (Boolean(resume.asset.url) || (resume.asset.blob instanceof Blob && resume.asset.blob.type === 'application/pdf'))
        ? '1 available PDF' : '0 available PDFs', 'Resume manager'],
      contact: ['1 contact configuration', savedSettings ? 'Saved settings' : 'Built-in defaults'],
      footer: [publishedRecordText(profile.footerLinks || []), source('footerLinks')]
    };

    async function moveBuiltInSection(sectionId, sectionTitle, direction) {
      if (reorderingSections || saving || window.__portfolioSectionReorderInFlight) return;
      reorderingSections = true;
      window.__portfolioSectionReorderInFlight = true;
      document.querySelectorAll('#sectionsPanel .section-move-btn').forEach((btn) => {
        btn.disabled = true;
      });
      try {
        const latestSettings = (await PortfolioStore.getPortfolioSettings()) || settings;
        const latestSections = await PortfolioStore.listSections();
        const latestArchived = Array.isArray(latestSettings.archivedPortfolioSections)
          ? latestSettings.archivedPortfolioSections
          : [];
        const moved = PortfolioStore.computeMovedGlobalOrder(
          latestSettings.sectionOrder,
          latestSettings.builtInSectionOrder,
          latestSections,
          latestArchived,
          `builtin:${sectionId}`,
          direction
        );
        if (!moved) return;

        const saved = await PortfolioStore.saveSectionOrder({
          sectionOrder: moved.sectionOrder,
          builtInSectionOrder: moved.builtInSectionOrder,
          customSectionOrder: moved.customSectionOrder
        });
        settings.sectionOrder = (saved && saved.sectionOrder) || moved.sectionOrder;
        settings.builtInSectionOrder = (saved && saved.builtInSectionOrder) || moved.builtInSectionOrder;
        const serialText = PortfolioStore.formatSectionSerial(moved.nextIndex);
        await renderPortfolioSections();
        if (window.PortfolioSectionsAdmin && window.PortfolioSectionsAdmin.refreshSections) {
          await window.PortfolioSectionsAdmin.refreshSections();
        }
        showSectionToast(`“${sectionTitle}” moved to global position ${serialText}.`, false);
      } catch (failure) {
        await renderPortfolioSections().catch(() => null);
        showSectionToast((failure && failure.message) || 'Could not reorder portfolio sections.', true);
      } finally {
        reorderingSections = false;
        window.__portfolioSectionReorderInFlight = false;
        document.querySelectorAll('#sectionsPanel .section-move-btn').forEach((btn) => {
          btn.disabled = false;
        });
      }
    }

    const globalOrder = PortfolioStore.normalizeGlobalSectionOrder(
      profile.sectionOrder,
      profile.builtInSectionOrder,
      sections,
      profile.archivedPortfolioSections
    );
    const byId = new Map(publicSections.map((sec) => [sec.id, sec]));
    const activeBuiltIn = globalOrder.active
      .filter((key) => key.startsWith('builtin:'))
      .map((key) => byId.get(key.slice('builtin:'.length)))
      .filter(Boolean);
    const archivedBuiltIn = globalOrder.archived
      .filter((key) => key.startsWith('builtin:'))
      .map((key) => byId.get(key.slice('builtin:'.length)))
      .filter(Boolean);
    const totalGlobalActive = globalOrder.active.length;

    mount.replaceChildren();
    [...activeBuiltIn, ...archivedBuiltIn].forEach((section) => {
      const archived = archivedSections.has(`builtin:${section.id}`);
      const globalKey = `builtin:${section.id}`;
      const globalActiveIndex = globalOrder.activeIndexMap.get(globalKey);
      const serialLabel = !archived && globalActiveIndex !== undefined
        ? PortfolioStore.formatSectionSerial(globalActiveIndex)
        : '';
      const card = sectionCard(
        section.id,
        section.title,
        section.description,
        () => openPortfolioSection(section),
        { serialLabel, isArchived: archived }
      );
      if (serialLabel) card.dataset.sectionSerial = serialLabel;
      const [count, from] = settingsCounts[section.id];
      const sectionHidden = hiddenSections.has(section.id);
      card.dataset.sectionArchived = String(archived);
      card.dataset.sectionVisible = String(!archived && !sectionHidden);
      card.dataset.sectionInvisible = String(!archived && sectionHidden);
      const footer = card.querySelector('.section-card-footer');
      const cardActions = element('div', 'section-card-actions');
      if (!archived) {
        const upBtn = element('button', 'button button-secondary section-move-btn', '↑ Move Up');
        upBtn.type = 'button';
        upBtn.disabled = reorderingSections || Boolean(window.__portfolioSectionReorderInFlight) || globalActiveIndex === 0;
        upBtn.setAttribute('aria-label', `Move ${section.title} up`);
        upBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          moveBuiltInSection(section.id, section.title, -1);
        });

        const downBtn = element('button', 'button button-secondary section-move-btn', '↓ Move Down');
        downBtn.type = 'button';
        downBtn.disabled = reorderingSections || Boolean(window.__portfolioSectionReorderInFlight) || globalActiveIndex === totalGlobalActive - 1;
        downBtn.setAttribute('aria-label', `Move ${section.title} down`);
        downBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          moveBuiltInSection(section.id, section.title, 1);
        });
        cardActions.append(upBtn, downBtn);
      }
      if (archived) {
        const restoreButton = element('button', 'button button-secondary section-restore-btn', 'Restore Section');
        restoreButton.type = 'button';
        restoreButton.addEventListener('click', (event) => {
          event.stopPropagation();
          if (window.PortfolioSectionsAdmin) {
            window.PortfolioSectionsAdmin.openArchiveConfirmation(section.id, 'builtin');
          }
        });
        cardActions.append(restoreButton);
      } else if (sectionHidden) {
        const publishButton = element('button', 'button button-secondary', 'Publish / Make Visible');
        publishButton.type = 'button';
        publishButton.addEventListener('click', (event) => {
          event.stopPropagation();
          if (window.PortfolioSectionsAdmin) {
            window.PortfolioSectionsAdmin.requestSectionPublication('builtin', section.id, true);
          }
        });
        const archiveButton = element('button', 'button button-secondary', 'Archive Section');
        archiveButton.type = 'button';
        archiveButton.addEventListener('click', (event) => {
          event.stopPropagation();
          if (window.PortfolioSectionsAdmin) {
            window.PortfolioSectionsAdmin.openArchiveConfirmation(section.id, 'builtin');
          }
        });
        cardActions.append(publishButton, archiveButton);
      } else {
        cardActions.append(element('span', 'section-footer-note', 'Active on public site'));
      }
      if (footer) footer.prepend(cardActions);
      const statusLabel = archived
        ? 'Archived'
        : sectionHidden ? 'Unpublished / Invisible' : 'Published / Visible';
      const badgeClass = archived
        ? 'is-archived'
        : sectionHidden ? 'is-invisible' : 'is-visible';
      setSectionCardStatus(card, count, `${from} · ${statusLabel}`, {
        statusLabel,
        badgeClass,
        sourceLabel: from
      });
      mount.append(card);
    });
    window.dispatchEvent(new CustomEvent('portfolio:section-catalog-rendered'));
    if (window.PortfolioSectionsAdmin) window.PortfolioSectionsAdmin.refreshFilters();
  }

  function backToPortfolioSections() {
    if (!document.getElementById('sectionContentsPanel').hidden) {
      document.getElementById('backToSectionsButton').click();
    }
    document.getElementById('tab-sections').click();
    document.getElementById('portfolioSectionsIndex').hidden = false;
    document.getElementById('portfolioSectionDetail').hidden = true;
    document.getElementById('portfolioSectionDetail').dataset.sectionId = '';
    document.getElementById('portfolioSectionDetail').dataset.sectionKind = '';
    document.getElementById('portfolioSectionArchiveStatus').textContent = '';
    document.getElementById('dynamicCustomEditor').hidden = true;
    document.getElementById('portfolioSectionCards').querySelector('button')?.focus();
    loadSettings().catch((failure) => {
      console.error('Portfolio section list could not be refreshed.', failure);
    });
  }

  function openEmbeddedPanel(section) {
    const panel = document.getElementById(section.panel);
    const originalParent = panel.parentElement;
    routedPanels.set(section.panel, {
      parent: originalParent,
      role: panel.getAttribute('role'),
      labelledBy: panel.getAttribute('aria-labelledby')
    });
    panel.removeAttribute('role');
    panel.removeAttribute('aria-labelledby');
    panel.hidden = false;
    document.getElementById('portfolioSectionCards').closest('#portfolioSectionsIndex').hidden = true;
    document.getElementById('dynamicCustomEditor').hidden = true;
    const detail = document.getElementById('portfolioSectionDetail');
    detail.hidden = false;
    detail.dataset.sectionId = section.id;
    detail.dataset.sectionKind = 'builtin';
    document.getElementById('portfolioSectionDetailTitle').textContent = section.title;
    const hiddenSections = new Set(Array.isArray(settings.hiddenPortfolioSections)
      ? settings.hiddenPortfolioSections
      : []);
    const archivedSections = new Set(Array.isArray(settings.archivedPortfolioSections)
      ? settings.archivedPortfolioSections
      : []);
    const archived = archivedSections.has(`builtin:${section.id}`);
    const status = archived
      ? `Archived · ${hiddenSections.has(section.id) ? 'Unpublished' : 'Published'} · publication settings preserved`
      : hiddenSections.has(section.id) ? 'Unpublished / Invisible' : 'Published / Visible';
    document.getElementById('portfolioSectionDetailSummary').textContent = `${section.description} · ${status}`;
    if (window.PortfolioSectionsAdmin) {
      window.PortfolioSectionsAdmin.updateArchiveEditorControls(section.id, section.title, 'builtin');
    }
    document.getElementById('portfolioSectionEditorMount').replaceChildren(panel);
    detail.scrollIntoView({ block: 'start' });
    document.getElementById('backToPortfolioSectionsButton').focus();
  }

  function openPortfolioSection(section) {
    openEmbeddedPanel(section);
    if (section.target) {
      const target = document.getElementById(section.target);
      if (target) {
        target.scrollIntoView({ block: 'center' });
        target.focus({ preventScroll: true });
      }
    }
  }

  function restoreEmbeddedPanels() {
    routedPanels.forEach((state, panelId) => {
      const panel = document.getElementById(panelId);
      if (!panel) return;
      state.parent.append(panel);
      if (state.role === null) panel.removeAttribute('role');
      else panel.setAttribute('role', state.role);
      if (state.labelledBy === null) panel.removeAttribute('aria-labelledby');
      else panel.setAttribute('aria-labelledby', state.labelledBy);
    });
    routedPanels.clear();
  }

  function renderAll() {
    document.getElementById('skillsHeadingPrimary').value = settings.skillsHeadingPrimary || '';
    document.getElementById('skillsHeadingAccent').value = settings.skillsHeadingAccent || '';
    document.getElementById('skillsSubtitle').value = settings.skillsSubtitle || '';
    renderSkillGroups();
    renderRecordList('services', 'service', 'managedServices', 'servicesCount', 'servicesEmpty', 'servicesHeadingStatus');
    renderRecordList('experience', 'experience', 'managedExperience', 'experienceCount', 'experienceEmpty', 'experienceHeadingStatus');
    renderRecordList('education', 'education', 'managedEducation', 'educationCount', 'educationEmpty', 'educationHeadingStatus');
    bindHeadingForm('servicesHeadingForm', 'servicesHeadingStatus', {
      headingPrimary: 'servicesHeadingPrimary',
      headingAccent: 'servicesHeadingAccent',
      subtitle: 'servicesSubtitle',
      ctaLabel: 'servicesCtaLabel',
      ctaHref: 'servicesCtaHref'
    }, 'cancelServicesHeadingButton');
    bindHeadingForm('experienceHeadingForm', 'experienceHeadingStatus', {
      headingPrimary: 'experienceHeadingPrimary',
      headingAccent: 'experienceHeadingAccent',
      subtitle: 'experienceSubtitle'
    }, 'cancelExperienceHeadingButton');
    bindHeadingForm('educationHeadingForm', 'educationHeadingStatus', {
      headingPrimary: 'educationHeadingPrimary',
      headingAccent: 'educationHeadingAccent'
    }, 'cancelEducationHeadingButton');
    renderFooterForm();
  }

  document.getElementById('addSkillGroupButton').addEventListener('click', () => openEditor('skillGroup', -1, null));
  document.getElementById('addServiceButton').addEventListener('click', () => openEditor('service', -1, null));
  document.getElementById('addExperienceButton').addEventListener('click', () => openEditor('experience', -1, null));
  document.getElementById('addEducationButton').addEventListener('click', () => openEditor('education', -1, null));

  document.getElementById('saveSkillsButton').addEventListener('click', () => {
    settings.skillsHeadingPrimary = document.getElementById('skillsHeadingPrimary').value.trim();
    settings.skillsHeadingAccent = document.getElementById('skillsHeadingAccent').value.trim();
    settings.skillsSubtitle = document.getElementById('skillsSubtitle').value.trim();
    run(saveSettings, 'skillsAdminStatus', 'Skills / Toolkit saved.');
  });

  document.getElementById('cancelSkillsButton').addEventListener('click', () => {
    run(loadSettings, 'skillsAdminStatus', 'Unsaved heading edits discarded.');
  });

  document.getElementById('addFooterLinkButton').addEventListener('click', () => {
    footerDraft.push({
      id: makeId('footer-link'),
      label: '',
      href: '#contact',
      displayOrder: footerDraft.length,
      published: true
    });
    renderFooterDraft();
    const inputs = document.querySelectorAll('#footerLinksList input[type="text"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  document.getElementById('cancelFooterSettingsButton').addEventListener('click', () => {
    renderFooterForm();
    setStatus('footerSettingsStatus', 'Unsaved footer edits discarded.', false);
  });

  document.getElementById('footerSettingsForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const validTargets = new Set(footerTargets.map(([href]) => href));
    for (const link of footerDraft) {
      if (!String(link.label || '').trim()) {
        setStatus('footerSettingsStatus', 'Every footer link needs a label.', true);
        return;
      }
      if (!validTargets.has(link.href)) {
        setStatus('footerSettingsStatus', 'Choose a supported portfolio section for each footer link.', true);
        return;
      }
    }
    const form = event.currentTarget;
    settings.footerCopyrightTemplate = form.elements.copyrightTemplate.value.trim();
    settings.footerBackToTopLabel = form.elements.backToTopLabel.value.trim();
    settings.footerLinks = footerDraft.map((link, index) => ({ ...link, displayOrder: index }));
    run(saveSettings, 'footerSettingsStatus', 'Footer settings saved.');
  });

  document.getElementById('backToPortfolioSectionsButton').addEventListener('click', () => {
    restoreEmbeddedPanels();
    backToPortfolioSections();
  });
  document.getElementById('backToBuiltInSectionsButton').addEventListener('click', backToPortfolioSections);
  document.getElementById('tab-sections').addEventListener('click', () => {
    restoreEmbeddedPanels();
    document.querySelectorAll('.portfolio-section-return').forEach((toolbar) => {
      toolbar.classList.remove('is-contextual');
    });

    document.querySelectorAll('[data-management-tab]').forEach((tab) => {
      if (tab.id !== 'tab-sections') tab.addEventListener('click', restoreEmbeddedPanels);
    });
    document.getElementById('portfolioSectionsIndex').hidden = false;
    document.getElementById('portfolioSectionDetail').hidden = true;
    document.getElementById('dynamicCustomEditor').hidden = true;
    renderPortfolioSections().catch((failure) => {
      console.error('Portfolio section list could not be loaded.', failure);
      document.getElementById('portfolioSectionCards').textContent = 'Portfolio sections could not be loaded.';
    });
  });

  window.addEventListener('portfolio:settings-updated', () => {
    if (saving) return;
    loadSettings().catch((failure) => {
      console.error('Updated portfolio settings could not be loaded in management.', failure);
    });
  });

  const settingsChannel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel('portfolio-settings-updates')
    : null;
  if (settingsChannel) {
    settingsChannel.addEventListener('message', (event) => {
      if (saving || !event.data || event.data.type !== 'settings-updated') return;
      loadSettings().catch((failure) => {
        console.error('Updated portfolio settings could not be loaded in management.', failure);
      });
    });
  }

  loadSettings().catch((failure) => {
    console.error('Portfolio content settings could not be loaded.', failure);
    setStatus('skillsAdminStatus', 'Portfolio content could not be loaded. See the browser console for details.', true);
  });

  window.PortfolioContentAdmin = Object.freeze({
    refreshSections: renderPortfolioSections
  });
})();
