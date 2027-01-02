// Faceting: a second discrete field in front of Species on X splits the bar chart into one
// panel per island. Each panel shows only the species that live there.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins');
    await d.app.newSheet();
    await d.app.setBandThickness(2);
    await d.app.setAggregation('Body mass (g) (sum)', 'avg');
    await d.app.place('Species', d.app.shelf('x'));
    await d.app.place('Body mass (g) (avg)', d.app.shelf('y'));
    await d.app.waitForChart();
  },

  async record(d) {
    await d.step('Drop a dimension in front of the first', d.app.shelfField('x', 'Species'));
    await d.drag(d.app.field('Island'), d.app.shelf('x'), { targetPosition: { x: 45, y: 16 }, pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1000);
  },
};
