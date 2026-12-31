// Chart Types, Scatter Plot: a measure on Size turns the scatter plot into a bubble chart.
// One bubble per airline: how far it flies, how late it departs, and how many flights it has.

module.exports = {
  async setup(d) {
    await d.app.openSample('flights');
    await d.app.newSheet();
    await d.app.setAggregation('flights.Distance (mi) (sum)', 'avg');
    await d.app.setAggregation('flights.Departure delay (min) (sum)', 'avg');
    await d.app.setAggregation('flights.Air time (min) (sum)', 'count');
    await d.app.place('flights.Distance (mi) (avg)', d.app.shelf('x'));
    await d.app.place('flights.Departure delay (min) (avg)', d.app.shelf('y'));
    await d.app.sectionHeader('Field Overrides').click();
    await d.app.place('flights.Carrier', d.app.colorShelf());
    await d.app.waitForChart();
  },

  async record(d) {
    await d.step('Drag a measure to Size', d.app.sizeShelf());
    await d.drag(d.app.field('flights.Air time (min) (count)'), d.app.sizeShelf(), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1000);
  },
};
