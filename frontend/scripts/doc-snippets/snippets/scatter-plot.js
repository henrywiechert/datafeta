// Build a chart → Show every row; also Chart Types, Scatter Plot: numeric fields turned into
// dimensions are not summarised, so with one on each axis every row becomes a dot.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins');
    await d.app.newSheet();
  },

  async record(d) {
    await d.step('Right-click a number and choose Dimension', d.app.field('Flipper length (mm) (sum)'));
    await d.rightClick(d.app.field('Flipper length (mm) (sum)'));
    await d.endStep();
    await d.click(d.app.menuItem('Dimension'), { pauseAfter: 400 });
    await d.step('The same for the second number', d.app.field('Body mass (g) (sum)'));
    await d.rightClick(d.app.field('Body mass (g) (sum)'));
    await d.endStep();
    await d.click(d.app.menuItem('Dimension'), { pauseAfter: 400 });
    await d.step('Drag one to the X axis', d.app.field('Flipper length (mm)'));
    await d.drag(d.app.field('Flipper length (mm)'), d.app.shelf('x'));
    await d.step('Drag the other to the Y axis', d.app.field('Body mass (g)'));
    await d.drag(d.app.field('Body mass (g)'), d.app.shelf('y'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(800);
  },
};
