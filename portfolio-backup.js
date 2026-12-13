(function (global) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
  const MAX_PDF_BYTES = 25 * 1024 * 1024;
  const MAX_RECORDS = 1000;

  function crc32(bytes) {
    let crc = -1;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) {
        crc = (crc >>> 1) ^ (-(crc & 1) & 0xedb88320);
      }
    }
    return (crc ^ -1) >>> 0;
  }

  function write16(view, offset, value) {
    view.setUint16(offset, value, true);
  }

  function write32(view, offset, value) {
    view.setUint32(offset, value >>> 0, true);
  }

  function makeZipEntry(name, data) {
    const nameBytes = encoder.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    write32(localView, 0, 0x04034b50);
    write16(localView, 4, 20);
    write16(localView, 6, 0x0800);
    write16(localView, 8, 0);
    write32(localView, 14, crc);
    write32(localView, 18, data.length);
    write32(localView, 22, data.length);
    write16(localView, 26, nameBytes.length);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    write32(centralView, 0, 0x02014b50);
    write16(centralView, 4, 20);
    write16(centralView, 6, 20);
    write16(centralView, 8, 0x0800);
    write16(centralView, 10, 0);
    write32(centralView, 16, crc);
    write32(centralView, 20, data.length);
    write32(centralView, 24, data.length);
    write16(centralView, 28, nameBytes.length);
    central.set(nameBytes, 46);
    return { local, data, central, nameBytes };
  }

  function buildZip(entries) {
    const zipEntries = entries.map((entry) => makeZipEntry(entry.name, entry.data));
    const localSize = zipEntries.reduce((total, entry) => total + entry.local.length + entry.data.length, 0);
    const centralSize = zipEntries.reduce((total, entry) => total + entry.central.length, 0);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    write32(endView, 0, 0x06054b50);
    write16(endView, 8, zipEntries.length);
    write16(endView, 10, zipEntries.length);
    write32(endView, 12, centralSize);
    write32(endView, 16, localSize);

    const parts = [];
    zipEntries.forEach((entry) => parts.push(entry.local, entry.data));
    zipEntries.forEach((entry) => parts.push(entry.central));
    parts.push(end);
    return new Blob(parts, { type: 'application/zip' });
  }

  async function readZipEntry(zipBytes, targetName) {
    const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
    const minimum = Math.max(0, zipBytes.length - 65557);
    let endOffset = -1;
    for (let offset = zipBytes.length - 22; offset >= minimum; offset -= 1) {
      if (view.getUint32(offset, true) === 0x06054b50) {
        endOffset = offset;
        break;
      }
    }
    if (endOffset < 0) throw new Error('The selected file is not a valid portfolio ZIP backup.');

    if (view.getUint16(endOffset + 4, true) !== 0 || view.getUint16(endOffset + 6, true) !== 0 ||
        view.getUint16(endOffset + 8, true) !== view.getUint16(endOffset + 10, true)) {
      throw new Error('Multi-disk or inconsistent ZIP backups are not supported.');
    }
    const entryCount = view.getUint16(endOffset + 10, true);
    let cursor = view.getUint32(endOffset + 16, true);
    for (let index = 0; index < entryCount; index += 1) {
      if (cursor + 46 > zipBytes.length || view.getUint32(cursor, true) !== 0x02014b50) {
        throw new Error('The ZIP backup directory is invalid.');
      }
      const checksum = view.getUint32(cursor + 16, true);
      const method = view.getUint16(cursor + 10, true);
      const compressedSize = view.getUint32(cursor + 20, true);
      const uncompressedSize = view.getUint32(cursor + 24, true);
      const nameLength = view.getUint16(cursor + 28, true);
      const extraLength = view.getUint16(cursor + 30, true);
      const commentLength = view.getUint16(cursor + 32, true);
      const localOffset = view.getUint32(cursor + 42, true);
      const name = decoder.decode(zipBytes.subarray(cursor + 46, cursor + 46 + nameLength));

      if (name === targetName) {
        if (method !== 0) throw new Error('The backup uses an unsupported compression method.');
        if (uncompressedSize > MAX_IMPORT_BYTES || compressedSize !== uncompressedSize) {
          throw new Error('The backup data size is invalid or too large to restore.');
        }
        if (localOffset + 30 > zipBytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
          throw new Error('The ZIP backup entry is invalid.');
        }
        const localNameLength = view.getUint16(localOffset + 26, true);
        const localExtraLength = view.getUint16(localOffset + 28, true);
        const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
        const dataEnd = dataOffset + compressedSize;
        if (dataEnd > zipBytes.length) throw new Error('The ZIP backup entry is truncated.');
        const data = zipBytes.slice(dataOffset, dataEnd);
        if (crc32(data) !== checksum) throw new Error('The ZIP backup entry failed its integrity check.');
        return data;
      }
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    throw new Error('The ZIP backup does not contain portfolio.json.');
  }

  function validatePayload(payload) {
    if (!payload || payload.format !== 'koppala-portfolio' || ![1, 2, 3, 4, 5].includes(payload.version)) {
      throw new Error('Unsupported portfolio data format or version.');
    }
    if (!Array.isArray(payload.projects) || !Array.isArray(payload.learningEntries)) {
      throw new Error('Portfolio data must contain projects and learningEntries arrays.');
    }
    if (payload.projects.length > MAX_RECORDS || payload.learningEntries.length > MAX_RECORDS) {
      throw new Error(`Portfolio imports are limited to ${MAX_RECORDS} projects and learning entries each.`);
    }
    if (payload.version >= 3 &&
        (!Array.isArray(payload.sections) || !Array.isArray(payload.sectionEntries) ||
         payload.sections.length > MAX_RECORDS || payload.sectionEntries.length > MAX_RECORDS)) {
      throw new Error(`Version 3 backups must contain sections and section entries, limited to ${MAX_RECORDS} records each.`);
    }
    if (payload.version >= 4 && !Object.prototype.hasOwnProperty.call(payload, 'resume')) {
      throw new Error('Version 4 backups must include Resume metadata or explicitly mark the Resume as empty.');
    }
    if (payload.version >= 5 &&
        (!payload.research || !Array.isArray(payload.research.sectionIds) ||
         !Array.isArray(payload.research.entryIds) || !payload.settings ||
         !Array.isArray(payload.settings.academicProfiles))) {
      throw new Error('Version 5 backups must include research references and academic profiles.');
    }
    const projectIds = new Set();
    const allowedCategories = new Set(['mobile', 'web', 'browser', 'ai', 'research']);
    payload.projects.forEach((project) => {
      if (!project || typeof project.id !== 'string' || !project.id.trim() ||
          typeof project.title !== 'string' || !project.title.trim() ||
          typeof project.shortDescription !== 'string' || !project.shortDescription.trim() ||
          typeof project.overview !== 'string' || !project.overview.trim() ||
          typeof project.status !== 'string' || !Array.isArray(project.categories) ||
          !project.categories.every((category) => allowedCategories.has(category)) ||
          !project.technologies || typeof project.technologies !== 'object' ||
          Object.values(project.technologies).some((values) => !Array.isArray(values) || values.some((value) => typeof value !== 'string')) ||
          !project.details || typeof project.details !== 'object' ||
          !project.links || typeof project.links !== 'object' ||
          Object.values(project.links).some((url) => typeof url !== 'string') ||
          !project.media || !Array.isArray(project.media.screenshotAssetIds) ||
          project.media.screenshotAssetIds.some((id) => typeof id !== 'string') ||
          (project.media.thumbnailAssetId !== null && typeof project.media.thumbnailAssetId !== 'string')) {
        throw new Error('A project record is missing required fields or has an invalid structure.');
      }
      Object.values(project.links).filter(Boolean).forEach((url) => {
        let parsed;
        try {
          parsed = new URL(url);
        } catch {
          throw new Error('A project link in the import is not a valid web URL.');
        }
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
          throw new Error('Project links in the import must use http or https.');
        }
      });
      if (projectIds.has(project.id)) throw new Error('The import contains duplicate project IDs.');
      projectIds.add(project.id);
    });
    const learningIds = new Set();
    payload.learningEntries.forEach((entry) => {
      if (!entry || typeof entry.id !== 'string' || !entry.id.trim() ||
          typeof entry.topic !== 'string' || !entry.topic.trim() ||
          typeof entry.category !== 'string' || !entry.category.trim() ||
          typeof entry.date !== 'string' || !entry.date.trim() ||
          !Array.isArray(entry.technologies) ||
          entry.technologies.some((technology) => typeof technology !== 'string') ||
          typeof entry.codeUrl !== 'string' ||
          !['Started', 'In Progress', 'Practiced', 'Completed'].includes(entry.status)) {
        throw new Error('A learning entry is missing required fields or has an invalid status.');
      }
      if (learningIds.has(entry.id)) throw new Error('The import contains duplicate learning entry IDs.');
      learningIds.add(entry.id);
      if (entry.codeUrl) {
        let parsed;
        try {
          parsed = new URL(entry.codeUrl);
        } catch {
          throw new Error('A learning entry link in the import is not a valid web URL.');
        }
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
          throw new Error('Learning entry links in the import must use http or https.');
        }
      }
    });
    const sections = payload.sections || [];
    const sectionIds = new Set();
    sections.forEach((section) => {
      if (!section || typeof section.id !== 'string' || !section.id.trim() ||
          typeof section.title !== 'string' || !section.title.trim() ||
          typeof section.type !== 'string' || !section.type.trim() ||
          typeof section.description !== 'string' ||
          !Number.isInteger(section.displayOrder) || section.displayOrder < 0 ||
              typeof section.published !== 'boolean' ||
              (section.coverAssetId !== undefined && section.coverAssetId !== null && typeof section.coverAssetId !== 'string')) {
        throw new Error('A dynamic section is missing required fields or has an invalid structure.');
      }
      if (sectionIds.has(section.id)) throw new Error('The backup contains duplicate section IDs.');
      sectionIds.add(section.id);
    });
    const sectionEntryIds = new Set();
    (payload.sectionEntries || []).forEach((entry) => {
      if (!entry || typeof entry.id !== 'string' || !entry.id.trim() ||
          typeof entry.sectionId !== 'string' || !sectionIds.has(entry.sectionId) ||
          typeof entry.title !== 'string' || !entry.title.trim() ||
          typeof entry.shortDescription !== 'string' ||
          !Number.isInteger(entry.displayOrder) || entry.displayOrder < 0 ||
          typeof entry.published !== 'boolean' ||
          (entry.details !== undefined && (!entry.details || typeof entry.details !== 'object' || Array.isArray(entry.details))) ||
          (entry.fullDescription !== undefined && typeof entry.fullDescription !== 'string') ||
          (entry.coverAssetId !== undefined && entry.coverAssetId !== null && typeof entry.coverAssetId !== 'string') ||
          (entry.imageAssetId !== undefined && entry.imageAssetId !== null && typeof entry.imageAssetId !== 'string') ||
          (entry.pdfAssetId !== undefined && entry.pdfAssetId !== null && typeof entry.pdfAssetId !== 'string') ||
          (entry.supplementaryAssetIds !== undefined &&
            (!Array.isArray(entry.supplementaryAssetIds) ||
             entry.supplementaryAssetIds.some((id) => typeof id !== 'string'))) ||
          (entry.tags !== undefined && (!Array.isArray(entry.tags) || entry.tags.some((tag) => typeof tag !== 'string'))) ||
          (entry.externalLinks !== undefined && (!Array.isArray(entry.externalLinks) ||
            entry.externalLinks.some((link) => !link || typeof link.label !== 'string' || typeof link.url !== 'string')))) {
        throw new Error('A section content entry is missing required fields or refers to an unavailable section.');
      }
      if (sectionEntryIds.has(entry.id)) throw new Error('The backup contains duplicate section content IDs.');
      sectionEntryIds.add(entry.id);
    });
    if (payload.assets !== undefined && !Array.isArray(payload.assets)) {
      throw new Error('Portfolio backup assets must be an array.');
    }
    if (!Array.isArray(payload.assets) && payload.projects.some((project) =>
      project.media.thumbnailAssetId || project.media.screenshotAssetIds.length)) {
      throw new Error('JSON imports cannot contain image references without image assets.');
    }
    if (payload.version >= 2 && (!Array.isArray(payload.assets) || !payload.settings || typeof payload.settings !== 'object')) {
      throw new Error('A complete version 2 backup must include images and portfolio settings.');
    }
    if (payload.settings) {
      const settings = payload.settings;
      if ((settings.name !== undefined && typeof settings.name !== 'string') ||
          (settings.professionalTitle !== undefined && typeof settings.professionalTitle !== 'string') ||
          (settings.heroIntroduction !== undefined && typeof settings.heroIntroduction !== 'string') ||
          (settings.aboutLead !== undefined && typeof settings.aboutLead !== 'string') ||
          (settings.aboutParagraphs !== undefined &&
            (!Array.isArray(settings.aboutParagraphs) || settings.aboutParagraphs.some((value) => typeof value !== 'string'))) ||
          (settings.skills !== undefined &&
            (!Array.isArray(settings.skills) || settings.skills.some((group) =>
              !group || typeof group.category !== 'string' || !Array.isArray(group.items) ||
              group.items.some((item) => typeof item !== 'string')))) ||
          (settings.socialLinks !== undefined &&
            (!settings.socialLinks || typeof settings.socialLinks !== 'object' || Array.isArray(settings.socialLinks))) ||
          (settings.extraSocialLinks !== undefined &&
            (!Array.isArray(settings.extraSocialLinks) || settings.extraSocialLinks.length > MAX_RECORDS)) ||
          (settings.contactDetails !== undefined &&
            (!settings.contactDetails || typeof settings.contactDetails !== 'object' || Array.isArray(settings.contactDetails))) ||
          (settings.academicProfiles !== undefined && (!Array.isArray(settings.academicProfiles) ||
            settings.academicProfiles.length > MAX_RECORDS)) ||
          (settings.hiddenPortfolioSections !== undefined &&
            (!Array.isArray(settings.hiddenPortfolioSections) ||
             settings.hiddenPortfolioSections.length > MAX_RECORDS ||
             settings.hiddenPortfolioSections.some((sectionId) => typeof sectionId !== 'string'))) ||
          (settings.archivedPortfolioSections !== undefined &&
            (!Array.isArray(settings.archivedPortfolioSections) ||
             settings.archivedPortfolioSections.length > MAX_RECORDS ||
             settings.archivedPortfolioSections.some((key) =>
               typeof key !== 'string' || !/^(builtin|custom):.+$/.test(key)) ||
             new Set(settings.archivedPortfolioSections).size !== settings.archivedPortfolioSections.length))) {
        throw new Error('Portfolio settings in the backup have an invalid structure.');
      }
      const academicProfileIds = new Set();
      (settings.academicProfiles || []).forEach((profile) => {
        const providers = new Set(['Google Scholar', 'Scopus Author', 'ORCID', 'ResearchGate', 'Other']);
        const url = global.PortfolioResearch && global.PortfolioResearch.safeWebUrl(profile && profile.url);
        if (!profile || typeof profile.id !== 'string' || !profile.id.trim() ||
            academicProfileIds.has(profile.id) || !providers.has(profile.provider) ||
            typeof profile.label !== 'string' || !profile.label.trim() || !url ||
            typeof profile.enabled !== 'boolean' || !Number.isInteger(profile.displayOrder) ||
            profile.displayOrder < 0) {
          throw new Error('An academic profile in the backup is invalid.');
        }
        academicProfileIds.add(profile.id);
      });
      ['github', 'linkedin'].forEach((key) => {
        const url = settings.socialLinks && settings.socialLinks[key];
        if (url !== undefined && typeof url !== 'string') throw new Error(`The ${key} profile URL in the backup is invalid.`);
        if (url) {
          let parsed;
          try {
            parsed = new URL(url);
          } catch {
            throw new Error(`The ${key} profile URL in the backup is invalid.`);
          }
          if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
            throw new Error(`The ${key} profile URL in the backup must use http or https.`);
          }
        }
      });
      (settings.extraSocialLinks || []).forEach((item) => {
        const rawUrl = typeof item === 'string' ? item : item && item.url;
        if (!rawUrl || typeof rawUrl !== 'string') {
          throw new Error('An additional social profile link in the backup is invalid.');
        }
        let parsed;
        try {
          parsed = new URL(rawUrl);
        } catch {
          throw new Error('An additional social profile URL in the backup is invalid.');
        }
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
          throw new Error('An additional social profile URL in the backup must use http or https.');
        }
      });
      const publicUrl = settings.contactDetails && settings.contactDetails.publicUrl;
      if (publicUrl !== undefined && typeof publicUrl !== 'string') {
        throw new Error('The public contact URL in the backup is invalid.');
      }
      if (publicUrl) {
        let parsed;
        try {
          parsed = new URL(publicUrl);
        } catch {
          throw new Error('The public contact URL in the backup is invalid.');
        }
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname) {
          throw new Error('The public contact URL in the backup must use http or https.');
        }
      }
    }
    if (payload.version >= 5) {
      const expected = global.PortfolioResearch.createManifest(sections, payload.sectionEntries);
      const sectionIds = payload.research.sectionIds;
      const entryIds = payload.research.entryIds;
      if (sectionIds.some((id) => typeof id !== 'string') ||
          entryIds.some((id) => typeof id !== 'string') ||
          new Set(sectionIds).size !== sectionIds.length ||
          new Set(entryIds).size !== entryIds.length ||
          sectionIds.length !== expected.sectionIds.length ||
          entryIds.length !== expected.entryIds.length ||
          expected.sectionIds.some((id) => !sectionIds.includes(id)) ||
          expected.entryIds.some((id) => !entryIds.includes(id))) {
        throw new Error('The backup research references do not match its saved sections and entries.');
      }
      const researchSectionIds = new Set(sectionIds);
      const researchEntryIds = new Set(entryIds);
      const paperUrls = [
        'googleScholarPaperUrl', 'scopusDocumentUrl', 'orcidProfileUrl',
        'doiUrl', 'publisherUrl', 'researchGateUrl'
      ];
      payload.sectionEntries.filter((entry) => researchEntryIds.has(entry.id)).forEach((entry) => {
        const details = entry.details || {};
        ['authors', 'publicationName', 'conferenceJournal', 'publicationYear',
          'publicationDate', 'researchDomain', 'paperType', 'doi', ...paperUrls].forEach((key) => {
          if (details[key] !== undefined && typeof details[key] !== 'string') {
            throw new Error(`The ${key} field in a research paper is invalid.`);
          }
        });
        if (details.publicationYear && !/^\d{4}$/.test(details.publicationYear)) {
          throw new Error('A research paper publication year must use four digits.');
        }
        if (details.paperType && !['Journal', 'Conference', 'Preprint', 'Other'].includes(details.paperType)) {
          throw new Error('A research paper type is invalid.');
        }
        paperUrls.forEach((key) => {
          if (details[key] && !global.PortfolioResearch.safeWebUrl(details[key])) {
            throw new Error(`The ${key} URL in a research paper is invalid.`);
          }
        });
        if (details.doi && !/^10\.\d{4,9}\/\S+$/i.test(details.doi) &&
            !global.PortfolioResearch.safeWebUrl(details.doi)) {
          throw new Error('A research paper DOI identifier is invalid.');
        }
        (entry.externalLinks || []).forEach((link) => {
          if (!global.PortfolioResearch.safeWebUrl(link.url)) {
            throw new Error('An additional research link must use http or https.');
          }
        });
        if (entry.supplementaryAssetIds &&
            new Set(entry.supplementaryAssetIds).size !== entry.supplementaryAssetIds.length) {
          throw new Error('A research paper contains duplicate supplementary file IDs.');
        }
      });
      if (sectionIds.some((id) => !sections.some((section) => section.id === id)) ||
          entryIds.some((id) => !payload.sectionEntries.some((entry) => entry.id === id &&
            researchSectionIds.has(entry.sectionId)))) {
        throw new Error('A research backup reference points to a missing section or paper.');
      }
    }
    if (Array.isArray(payload.assets)) {
      const assetIds = new Set();
      payload.assets.forEach((asset) => {
        if (!asset || typeof asset.id !== 'string' || !asset.id.trim() || assetIds.has(asset.id) ||
            typeof asset.type !== 'string' || !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(asset.type) ||
            typeof asset.data !== 'string' || asset.data.length > MAX_IMPORT_BYTES * 1.4) {
          throw new Error('The backup contains a missing or duplicate managed file ID.');
        }
        assetIds.add(asset.id);
      });
      payload.projects.forEach((project) => {
        const referencedIds = [
          project.media.thumbnailAssetId,
          ...project.media.screenshotAssetIds
        ].filter(Boolean);
        if (referencedIds.some((id) => !assetIds.has(id))) {
          throw new Error(`The backup is missing image data for project "${project.title}".`);
        }
      });
      sections.forEach((section) => {
        if (section.coverAssetId && !assetIds.has(section.coverAssetId)) {
          throw new Error(`The backup is missing the cover image for section "${section.title}".`);
        }
        if (section.coverAssetId) {
          const asset = payload.assets.find((item) => item.id === section.coverAssetId);
          if (asset.ownerId !== section.id || !asset.type.startsWith('image/')) {
            throw new Error(`The cover file relationship for section "${section.title}" is invalid.`);
          }
        }
      });
      (payload.sectionEntries || []).forEach((entry) => {
        [entry.coverAssetId, entry.imageAssetId, entry.thumbnailAssetId, entry.pdfAssetId].filter(Boolean).forEach((id) => {
          if (!assetIds.has(id)) throw new Error(`The backup is missing a file for section entry "${entry.title}".`);
          const asset = payload.assets.find((item) => item.id === id);
          if (asset.ownerId !== entry.id ||
              (id === entry.pdfAssetId ? asset.type !== 'application/pdf' : !asset.type.startsWith('image/'))) {
            throw new Error(`A file relationship for section entry "${entry.title}" is invalid.`);
          }
        });
        if (payload.version >= 5 && entry.supplementaryAssetIds) {
          entry.supplementaryAssetIds.forEach((id) => {
            if (!assetIds.has(id)) throw new Error(`The backup is missing a supplementary PDF for "${entry.title}".`);
            const asset = payload.assets.find((item) => item.id === id);
            if (asset.ownerId !== entry.id || asset.type !== 'application/pdf') {
              throw new Error(`A supplementary file relationship for "${entry.title}" is invalid.`);
            }
          });
        }
        if (payload.version >= 5 && payload.research.entryIds.includes(entry.id)) {
          [
            [entry.pdfAssetId, 'application/pdf'],
            [entry.imageAssetId || entry.coverAssetId, 'image/']
          ].filter(([id]) => id).forEach(([id, type]) => {
            const asset = payload.assets.find((item) => item.id === id);
            if (!asset || asset.ownerId !== entry.id ||
                (type === 'image/' ? !asset.type.startsWith('image/') : asset.type !== type)) {
              throw new Error(`A research file relationship for "${entry.title}" is invalid.`);
            }
          });
        }
      });
      if (payload.profilePhotoId && !assetIds.has(payload.profilePhotoId)) {
        throw new Error('The backup profile photo is missing its image data.');
      }
      if (payload.settings && payload.settings.profilePhotoAssetId &&
          !assetIds.has(payload.settings.profilePhotoAssetId)) {
        throw new Error('The backup profile photo setting is missing its image data.');
      }
      if (payload.profilePhotoId && payload.settings && payload.settings.profilePhotoAssetId &&
          payload.profilePhotoId !== payload.settings.profilePhotoAssetId) {
        throw new Error('The backup contains conflicting profile photo references.');
      }
      if (payload.settings && payload.settings.contactPhotoAssetId &&
          !assetIds.has(payload.settings.contactPhotoAssetId)) {
        throw new Error('The backup Contact image setting is missing its image data.');
      }
      if (payload.version >= 4 && payload.resume !== null) {
        const resume = payload.resume;
        if (!resume || typeof resume.assetId !== 'string' || !resume.assetId ||
            typeof resume.filename !== 'string' || !resume.filename.trim() ||
            !/\.pdf$/i.test(resume.filename) || resume.mimeType !== 'application/pdf' ||
            !Number.isInteger(resume.size) || resume.size < 1 || resume.size > MAX_PDF_BYTES ||
            typeof resume.uploadedAt !== 'string' || !Number.isFinite(Date.parse(resume.uploadedAt)) ||
            typeof resume.updatedAt !== 'string' || !Number.isFinite(Date.parse(resume.updatedAt))) {
          throw new Error('The backup Resume metadata is invalid.');
        }
        const resumeAsset = payload.assets.find((asset) => asset.id === resume.assetId);
        if (!resumeAsset || resumeAsset.type !== 'application/pdf' ||
            resumeAsset.ownerId !== 'resume' || resumeAsset.role !== 'resume' ||
            resumeAsset.name !== resume.filename) {
          throw new Error('The backup is missing the current Resume PDF or its asset relationship is invalid.');
        }
      }
    }
    return payload;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
    }
    return btoa(binary);
  }

  function base64ToBytes(encoded) {
    if (typeof encoded !== 'string' || encoded.length > MAX_IMPORT_BYTES * 1.4) {
      throw new Error('An image in the backup is invalid or too large.');
    }
    let binary;
    try {
      binary = atob(encoded);
    } catch {
      throw new Error('An image in the backup has invalid encoded data.');
    }
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }

  async function createBackupBlob() {
    const [projects, learningEntries, assets, settings, sections, sectionEntries] = await Promise.all([
      global.PortfolioStore.listProjects(),
      global.PortfolioStore.listLearning(),
      global.PortfolioStore.listAssets(),
      global.PortfolioStore.getPortfolioSettings(),
      global.PortfolioStore.listSections(),
      global.PortfolioStore.listSectionEntries()
    ]);
    const profilePhoto = await global.PortfolioStore.getProfilePhoto();
    const assetRecords = await Promise.all(assets.map(async (asset) => {
      let bytes;
      if (asset.blob instanceof Blob) {
        bytes = new Uint8Array(await asset.blob.arrayBuffer());
      } else if (typeof asset.url === 'string' && /^https?:\/\//i.test(asset.url)) {
        const res = await fetch(asset.url);
        if (!res.ok) throw new Error(`Could not download asset "${asset.name || asset.id}" for backup.`);
        bytes = new Uint8Array(await res.arrayBuffer());
      } else {
        throw new Error(`Asset "${asset.name || asset.id}" has no binary source for backup.`);
      }
      return {
        id: asset.id,
        ownerId: asset.ownerId || null,
        name: asset.name || 'managed-file',
        type: asset.type || 'application/octet-stream',
        role: asset.role || 'project-image',
        data: bytesToBase64(bytes)
      };
    }));
    const payload = {
      format: 'koppala-portfolio',
      version: 5,
      exportedAt: new Date().toISOString(),
      profilePhotoId: profilePhoto ? profilePhoto.id : null,
      projects,
      learningEntries,
      sections,
      sectionEntries,
      resume: await global.PortfolioStore.getResumeMetadata(),
      research: global.PortfolioResearch.createManifest(sections, sectionEntries),
      settings: {
        ...settings,
        academicProfiles: Array.isArray(settings.academicProfiles) ? settings.academicProfiles : []
      },
      assets: assetRecords
    };
    const serialized = JSON.stringify(payload, null, 2);
    if (encoder.encode(serialized).length > MAX_IMPORT_BYTES) {
      throw new Error('This portfolio backup exceeds the 100 MB restore limit. Reduce the number or size of saved images and try again.');
    }
    return new Blob([serialized], { type: 'application/json' });
  }

  async function parseBackup(file) {
    if (!file || file.size > MAX_IMPORT_BYTES) throw new Error('The backup file is too large or unavailable.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let jsonBytes = bytes;
    const firstCharacter = decoder.decode(bytes.subarray(0, Math.min(bytes.length, 32))).trimStart()[0];
    if (firstCharacter !== '{') jsonBytes = await readZipEntry(bytes, 'portfolio.json');
    let payload;
    try {
      payload = validatePayload(JSON.parse(decoder.decode(jsonBytes)));
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error('The selected backup contains invalid JSON.');
      throw error;
    }
    if (!Array.isArray(payload.assets)) throw new Error('The backup does not contain image assets.');
    const assets = payload.assets.map((asset) => {
      if (!asset || typeof asset.id !== 'string' || typeof asset.type !== 'string') {
        throw new Error('The backup contains an invalid image record.');
      }
      const imageBytes = base64ToBytes(asset.data);
      const maxAssetBytes = asset.type === 'application/pdf' ? MAX_PDF_BYTES : 12 * 1024 * 1024;
      if (imageBytes.length > maxAssetBytes) {
        throw new Error(asset.type === 'application/pdf'
          ? 'A PDF in the backup exceeds the 25 MB limit.'
          : 'An image in the backup exceeds the 12 MB limit.');
      }
      if (asset.type === 'application/pdf') {
        const header = new TextDecoder().decode(imageBytes.subarray(0, Math.min(1024, imageBytes.length)));
        if (!header.includes('%PDF-')) throw new Error(`The PDF file "${asset.name || 'in the backup'}" is corrupt.`);
      }
      if (payload.resume && asset.id === payload.resume.assetId) {
        const header = new TextDecoder().decode(imageBytes.subarray(0, Math.min(1024, imageBytes.length)));
        if (!header.includes('%PDF-') || imageBytes.length !== payload.resume.size) {
          throw new Error('The Resume PDF data is corrupt or does not match its saved size.');
        }
      }
      return {
        id: asset.id,
        ownerId: asset.ownerId || null,
        name: asset.name || 'image.webp',
        type: asset.type,
        role: asset.role || 'project-image',
        blob: new Blob([imageBytes], { type: asset.type })
      };
    });
    if (payload.profilePhotoId && !assets.some((asset) => asset.id === payload.profilePhotoId)) {
      throw new Error('The ZIP backup profile photo is missing its image data.');
    }
    return { ...payload, assets };
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  global.PortfolioBackup = Object.freeze({
    validatePayload,
    createBackupBlob,
    parseBackup,
    downloadBlob,
    exportJson(projects, learningEntries) {
      return new Blob([JSON.stringify({
        format: 'koppala-portfolio',
        version: 1,
        exportedAt: new Date().toISOString(),
        projects: projects.map((project) => ({
          ...project,
          media: { thumbnailAssetId: null, screenshotAssetIds: [] }
        })),
        learningEntries
      }, null, 2)], { type: 'application/json' });
    },
    async parseJsonFile(file) {
      if (!file || file.size > MAX_IMPORT_BYTES) throw new Error('The JSON file is too large or unavailable.');
      let payload;
      try {
        payload = JSON.parse(await file.text());
      } catch (error) {
        if (error instanceof SyntaxError) throw new Error('The selected file does not contain valid JSON.');
        throw error;
      }
      const validated = validatePayload(payload);
      if (validated.version !== 1 || validated.assets) {
        throw new Error('Record merging accepts the version 1 records-only export. Use Restore backup for a complete backup with images and settings.');
      }
      return validated;
    }
  });
})(window);
