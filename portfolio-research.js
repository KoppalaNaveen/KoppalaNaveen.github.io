(function (global) {
  const researchTypes = new Set(['research', 'publication']);

  function isResearchSection(section) {
    if (!section || typeof section !== 'object') return false;
    const type = typeof section.type === 'string' ? section.type.trim().toLowerCase() : '';
    const title = typeof section.title === 'string' ? section.title.trim() : '';
    return researchTypes.has(type) || /\b(research|publication|publications)\b/i.test(title);
  }

  function createManifest(sections, entries) {
    const sectionIds = sections.filter(isResearchSection).map((section) => section.id);
    const sectionIdSet = new Set(sectionIds);
    const entryIds = entries.filter((entry) => sectionIdSet.has(entry.sectionId)).map((entry) => entry.id);
    return { sectionIds, entryIds };
  }

  function safeWebUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value.trim());
      return ['http:', 'https:'].includes(url.protocol) && url.hostname ? url.href : null;
    } catch {
      return null;
    }
  }

  global.PortfolioResearch = Object.freeze({
    isResearchSection,
    createManifest,
    safeWebUrl
  });
})(window);
