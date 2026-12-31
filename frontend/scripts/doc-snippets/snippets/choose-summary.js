// Build a chart → Choose how to summarise. The sum says more about the number of penguins
// than about their weight: only the average shows that Gentoo are the heaviest.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins');
    await d.app.newSheet();
    await d.app.setBandThickness(2.5);
    await d.app.place('Species', d.app.shelf('x'));
    await d.app.place('Body mass (g) (sum)', d.app.shelf('y'));
    await d.app.waitForChart();
  },

  async record(d) {
    const measure = d.app.shelfField('y', 'Body mass (g)');
    await d.step('Right-click the measure', measure);
    await d.rightClick(measure);
    await d.endStep();
    await d.click(d.app.subMenu('Aggregation'));
    await d.step('Choose how to summarise', d.app.menuItem('avg'));
    await d.clickInSubMenu(d.app.menuItem('avg'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1000);
  },
};
