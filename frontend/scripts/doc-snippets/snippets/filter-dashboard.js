// Sheets and dashboards → Filter the whole dashboard: a tile with the global filters.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Scatter plot');
    await d.app.place('Island', d.app.filtersShelf());
    await d.app.filterScopeButton().click();
    await d.app.newDashboard('Scatter plot');
    await d.app.splitTile('Scatter plot', 'below', 'Beeswarm');
    await d.pause(1500);
  },

  async record(d) {
    await d.pause(600);
    await d.step('Open the menu of a tile and split it', d.app.tileMenuButton('Beeswarm'));
    await d.click(d.app.tileMenuButton('Beeswarm'));
    await d.endStep();
    await d.click(d.app.menuEntry('Split right'));
    await d.step('Choose Global filters', d.app.tileChoice('Global filters'));
    await d.click(d.app.tileChoice('Global filters'), { pauseAfter: 300 });
    await d.endStep();
    const biscoe = d.page.locator('[class*="Dashboard_filterPanel__"] label').filter({ hasText: /^Biscoe$/ });
    await biscoe.waitFor();
    await d.step('Untick a value: all tiles follow', biscoe);
    await d.click(biscoe, { pauseAfter: 2600 });
    await d.endStep();
    await d.pause(1400);
  },
};
