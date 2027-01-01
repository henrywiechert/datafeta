// Sheets and dashboards → Filter all sheets at once.

module.exports = {
  async setup(d) {
    // Each sheet has its own panel widths: at the default one the filter's name does not fit.
    await d.app.openSample('penguins', 'Beeswarm');
    await d.app.tab('Scatter plot').click();
    await d.app.waitForChart();
    await d.app.setMiddlePanelWidth();
    await d.app.place('Island', d.app.filtersShelf());
    await d.app.filterExpandButton().click();
    await d.app.filterValue('Biscoe').click();
    await d.app.applyFiltersButton().click();
    await d.app.waitForChart();
  },

  async record(d) {
    await d.pause(600);
    await d.step('Click the icon before the filter', d.app.filterScopeButton());
    await d.click(d.app.filterScopeButton(), { pauseAfter: 1400 });
    await d.step('The globe means: on all sheets', d.app.filterScopeButton());
    await d.pause(1300);
    await d.step('Open another sheet', d.app.tab('Beeswarm'));
    await d.click(d.app.tab('Beeswarm'), { pauseAfter: 300 });
    await d.app.waitForChart();
    await d.step('The filter is here too', d.app.filterScopeButton());
    await d.pause(1800);
    await d.endStep();
    await d.app.restCursor();
    await d.pause(1000);
  },
};
