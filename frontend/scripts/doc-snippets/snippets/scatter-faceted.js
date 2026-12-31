// Build a chart → Split into small charts; also Faceting: a discrete field on X gives one panel per value.

module.exports = {
  async setup(d) {
    await d.app.buildScatter();
  },

  async record(d) {
    await d.step('Drag a dimension to the X axis', d.app.field('Island'));
    await d.drag(d.app.field('Island'), d.app.shelf('x'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1000);
  },
};
