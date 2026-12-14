(function () {
  const analyticsTab = document.getElementById('tab-analytics');
  const metricsContainer = document.getElementById('analyticsMetrics');
  const statusEl = document.getElementById('analyticsStatus');
  const emptyStateEl = document.getElementById('analyticsEmptyState');
  const detailsGridEl = document.getElementById('analyticsDetailsGrid');
  const dailyChartEl = document.getElementById('analyticsDailyChart');
  const chartRangeLabelEl = document.getElementById('analyticsChartRangeLabel');
  const monthlyTableBody = document.getElementById('analyticsMonthlyTableBody');
  const topSectionsList = document.getElementById('analyticsTopSectionsList');
  const windowNoteEl = document.getElementById('analyticsWindowNote');
  const customRangeForm = document.getElementById('analyticsCustomRangeForm');
  const startDateInput = document.getElementById('analyticsStartDate');
  const endDateInput = document.getElementById('analyticsEndDate');
  const refreshButton = document.getElementById('refreshAnalyticsButton');
  const presetButtons = [...document.querySelectorAll('.analytics-range-btn')];

  if (!analyticsTab || !metricsContainer) return;

  let activeQuery = { days: 30, startDate: '', endDate: '' };
  let loading = false;
  let activeRequestSeq = 0;

  function formatCount(value) {
    return new Intl.NumberFormat('en-US').format(Number(value) || 0);
  }

  function createEl(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function syncPresetButtons(selectedDays) {
    presetButtons.forEach((btn) => {
      const btnDays = Number(btn.dataset.analyticsDays || '0');
      btn.setAttribute('aria-pressed', String(Boolean(selectedDays) && btnDays === selectedDays));
    });
  }

  function renderMetrics(data) {
    metricsContainer.replaceChildren();
    const cards = [
      {
        label: 'Total Views',
        value: data.total_views,
        detail: `${formatCount(data.period_views)} page view(s) in selected range`,
        tone: 'blue'
      },
      {
        label: 'Estimated Unique Visitors',
        value: data.estimated_unique_visitors,
        detail: `${formatCount(data.period_unique_visitors)} distinct anonymous IDs in range`,
        tone: 'indigo'
      },
      {
        label: "Today's Visitors",
        value: data.today_visitors,
        detail: `${formatCount(data.today_views)} valid page view(s) today (UTC)`,
        tone: 'teal'
      },
      {
        label: "This Month's Visitors",
        value: data.month_visitors,
        detail: `${formatCount(data.month_views)} monthly page view(s) (UTC)`,
        tone: 'emerald'
      },
      {
        label: 'Returning Visitors',
        value: data.returning_visitors,
        detail: `${formatCount(data.period_returning_visitors)} returning in selected range`,
        tone: 'slate'
      }
    ];

    cards.forEach((item) => {
      const card = createEl('article', `overview-metric${item.value === 0 ? ' is-zero' : ''}`);
      card.dataset.metricTone = item.tone;
      card.append(
        createEl('h4', '', item.label),
        createEl('strong', '', formatCount(item.value)),
        createEl('p', '', item.detail)
      );
      metricsContainer.append(card);
    });
  }

  function renderDailyChart(dailyPoints, startDate, endDate) {
    dailyChartEl.replaceChildren();
    if (chartRangeLabelEl) {
      chartRangeLabelEl.textContent = `${startDate} to ${endDate} (UTC)`;
    }
    if (!Array.isArray(dailyPoints) || !dailyPoints.length) {
      dailyChartEl.append(createEl('p', 'management-empty', 'No daily points available for this period.'));
      return;
    }

    const maxViews = dailyPoints.reduce((max, pt) => Math.max(max, Number(pt.page_views) || 0), 0);
    const scaleMax = Math.max(maxViews, 1);
    const labelEvery = dailyPoints.length > 45 ? 10 : dailyPoints.length > 16 ? 5 : 1;

    const barsWrap = createEl('div', 'analytics-bars-wrap');
    dailyPoints.forEach((point, idx) => {
      const views = Number(point.page_views) || 0;
      const unique = Number(point.unique_visitors) || 0;
      const col = createEl('div', 'analytics-bar-col');
      const tip = `${point.date}: ${formatCount(views)} view(s), ${formatCount(unique)} unique`;
      col.title = tip;
      col.setAttribute('aria-label', tip);

      const track = createEl('div', 'analytics-bar-track');
      const viewBar = createEl('div', 'analytics-bar is-views');
      viewBar.style.height = `${views > 0 ? Math.max(6, Math.round((views / scaleMax) * 100)) : 2}%`;
      const uniqueBar = createEl('div', 'analytics-bar is-unique');
      uniqueBar.style.height = `${unique > 0 ? Math.max(5, Math.round((unique / scaleMax) * 100)) : 0}%`;
      track.append(viewBar, uniqueBar);

      const labelText = idx === 0 || idx === dailyPoints.length - 1 || idx % labelEvery === 0
        ? String(point.date || '').slice(5)
        : '';
      const axisLabel = createEl('span', 'analytics-bar-date', labelText);
      col.append(track, axisLabel);
      barsWrap.append(col);
    });
    dailyChartEl.append(barsWrap);
  }

  function renderMonthlySummary(monthlyRows) {
    monthlyTableBody.replaceChildren();
    if (!Array.isArray(monthlyRows) || !monthlyRows.length) {
      const row = createEl('tr');
      const cell = createEl('td', 'analytics-table-empty', 'No monthly visitor totals recorded yet.');
      cell.colSpan = 4;
      row.append(cell);
      monthlyTableBody.append(row);
      return;
    }
    monthlyRows.forEach((entry) => {
      const row = createEl('tr');
      row.append(
        createEl('td', '', entry.month),
        createEl('td', '', formatCount(entry.page_views)),
        createEl('td', '', formatCount(entry.unique_visitors)),
        createEl('td', '', formatCount(entry.returning_visitors))
      );
      monthlyTableBody.append(row);
    });
  }

  function renderTopSections(items) {
    topSectionsList.replaceChildren();
    if (!Array.isArray(items) || !items.length) {
      topSectionsList.append(createEl('li', 'analytics-section-empty', 'No section or page views recorded in this range.'));
      return;
    }
    const maxCount = items.reduce((max, item) => Math.max(max, Number(item.view_count) || 0), 1);
    items.forEach((item) => {
      const li = createEl('li', 'analytics-top-section-row');
      const header = createEl('div', 'analytics-top-section-meta');
      header.append(
        createEl('span', 'analytics-top-section-name', item.label || item.target),
        createEl('strong', 'analytics-top-section-count', `${formatCount(item.view_count)} view(s)`)
      );
      const meter = createEl('div', 'analytics-top-section-meter');
      const fill = createEl('div', 'analytics-top-section-fill');
      fill.style.width = `${Math.max(4, Math.round(((Number(item.view_count) || 0) / maxCount) * 100))}%`;
      meter.append(fill);
      li.append(header, meter);
      topSectionsList.append(li);
    });
  }

  async function loadAnalyticsOverview() {
    if (!window.PortfolioConfig || !window.PortfolioConfig.isCentralizedEnabled()) {
      metricsContainer.replaceChildren();
      emptyStateEl.hidden = false;
      emptyStateEl.textContent = 'Centralized visitor analytics requires the FastAPI backend API.';
      detailsGridEl.hidden = true;
      statusEl.textContent = 'Centralized API mode is inactive.';
      return;
    }
    if (!window.PortfolioStore || typeof window.PortfolioStore.getAnalyticsOverview !== 'function') {
      return;
    }

    const requestSeq = ++activeRequestSeq;
    loading = true;
    if (refreshButton) refreshButton.disabled = true;
    statusEl.textContent = 'Loading centralized visitor analytics…';

    try {
      const params = activeQuery.startDate && activeQuery.endDate
        ? { startDate: activeQuery.startDate, endDate: activeQuery.endDate }
        : { days: activeQuery.days || 30 };
      const data = await window.PortfolioStore.getAnalyticsOverview(params);
      if (requestSeq !== activeRequestSeq) return;

      renderMetrics(data);
      if (startDateInput && !activeQuery.startDate) startDateInput.value = data.start_date || '';
      if (endDateInput && !activeQuery.endDate) endDateInput.value = data.end_date || '';
      if (windowNoteEl) windowNoteEl.textContent = data.tracking_window_note || '';

      if (!data.has_data) {
        emptyStateEl.hidden = false;
        emptyStateEl.textContent = 'No visitor data collected yet.';
        detailsGridEl.hidden = true;
        statusEl.textContent = 'Analytics ready — no public visitor data collected yet.';
      } else {
        emptyStateEl.hidden = true;
        detailsGridEl.hidden = false;
        renderDailyChart(data.daily, data.start_date, data.end_date);
        renderMonthlySummary(data.monthly);
        renderTopSections(data.top_sections);
        statusEl.textContent = `Showing aggregated visitor metrics (${data.start_date} to ${data.end_date} UTC).`;
      }
    } catch (error) {
      if (requestSeq !== activeRequestSeq) return;
      statusEl.textContent = error && error.message ? error.message : 'Visitor analytics could not be loaded.';
      detailsGridEl.hidden = true;
    } finally {
      if (requestSeq === activeRequestSeq) {
        loading = false;
        if (refreshButton) refreshButton.disabled = false;
      }
    }
  }

  analyticsTab.addEventListener('click', () => {
    loadAnalyticsOverview();
  });

  if (refreshButton) {
    refreshButton.addEventListener('click', () => {
      if (loading) return;
      loadAnalyticsOverview();
    });
  }

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const days = Number(btn.dataset.analyticsDays || '30');
      activeQuery = { days, startDate: '', endDate: '' };
      syncPresetButtons(days);
      loadAnalyticsOverview();
    });
  });

  if (customRangeForm) {
    customRangeForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const startDate = startDateInput ? startDateInput.value.trim() : '';
      const endDate = endDateInput ? endDateInput.value.trim() : '';
      if (!startDate || !endDate) {
        statusEl.textContent = 'Select both From and To dates to apply a custom range.';
        return;
      }
      if (startDate > endDate) {
        statusEl.textContent = 'From date cannot be later than To date.';
        return;
      }
      activeQuery = { days: null, startDate, endDate };
      syncPresetButtons(0);
      loadAnalyticsOverview();
    });
  }

  window.PortfolioAnalyticsAdmin = Object.freeze({
    refresh: loadAnalyticsOverview
  });
})();
