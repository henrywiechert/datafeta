// Build a chart → Add color; also Your First Chart, step 3: split the bars by a dimension's colour.
// Counts rather than body mass, because the parts of a stacked bar have to add up to something.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins');
    await d.app.newSheet();
    await d.app.setBandThickness(2.5);
    await d.app.setAggregation('Body mass (g) (sum)', 'count');
    await d.app.place('Species', d.app.shelf('x'));
    await d.app.place('Body mass (g) (count)', d.app.shelf('y'));
    await d.app.waitForChart();
  },

  async record(d) {
    await d.step('Open Field Overrides', d.app.sectionHeader('Field Overrides'));
    await d.click(d.app.sectionHeader('Field Overrides'));
    await d.step('Drag a dimension to Color', d.app.colorShelf());
    await d.drag(d.app.field('Island'), d.app.colorShelf(), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(800);
  },
};
