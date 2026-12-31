// Faceting: colour the panels of scatter-faceted by a second discrete field. Adelie live on all
// three islands, the other two species on one each.

module.exports = {
  async setup(d) {
    await d.app.buildScatter();
    await d.app.place('Island', d.app.shelf('x'));
    await d.app.waitForChart();
  },

  async record(d) {
    await d.step('Open Field Overrides', d.app.sectionHeader('Field Overrides'));
    await d.click(d.app.sectionHeader('Field Overrides'));
    await d.step('Drag a dimension to Color', d.app.colorShelf());
    await d.drag(d.app.field('Species'), d.app.colorShelf(), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(800);
  },
};
