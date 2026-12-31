// Build a chart → Put fields on the axes; also Your First Chart: a dimension on X, a measure on Y.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins');
    await d.app.newSheet();
    await d.app.setBandThickness(2.5);
  },

  async record(d) {
    await d.step('Drag a dimension to the X axis', d.app.field('Species'));
    await d.drag(d.app.field('Species'), d.app.shelf('x'));
    await d.step('Drag a measure to the Y axis', d.app.field('Body mass (g) (sum)'));
    await d.drag(d.app.field('Body mass (g) (sum)'), d.app.shelf('y'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(800);
  },
};
