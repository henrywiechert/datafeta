// Filter your data → Filter from the chart.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Scatter plot');
  },

  async record(d) {
    const point = await d.app.highestPoint();
    await d.step('Click a point to keep its details open', point);
    await d.click(point);
    await d.step('Click the funnel to keep only this value', d.app.pointDetails());
    await d.click(d.app.keepOnlyButton(), { pauseAfter: 300 });
    await d.endStep();
    await d.app.restCursor();
    await d.pause(800);
  },
};
