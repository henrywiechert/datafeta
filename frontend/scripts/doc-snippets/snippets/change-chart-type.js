// Build a chart → Change the chart type. Miles flown, because the parts of a stacked area add up.

module.exports = {
  async setup(d) {
    await d.app.openSample('flights');
    await d.app.newSheet();
    await d.app.setTimelinePart('flights.Departure hour', 'Month');
    await d.app.fieldStartingWith('flights.Departure hour').dragTo(d.app.shelf('x'));
    await d.app.place('flights.Distance (mi) (sum)', d.app.shelf('y'));
    await d.app.waitForChart();
    await d.app.chooseFromMenu(d.app.shelfField('x', 'flights.Departure hour'), 'Continuous');
    await d.app.sectionHeader('Field Overrides').click();
    await d.app.place('flights.Origin', d.app.colorShelf());
    await d.app.waitForChart();
    // Closed again: the clip shows where the chart types are.
    await d.app.sectionHeader('Field Overrides').click();
  },

  async record(d) {
    await d.step('Open Field Overrides', d.app.sectionHeader('Field Overrides'));
    await d.click(d.app.sectionHeader('Field Overrides'));
    await d.step('Click a chart type, here Area', d.app.chartTypeButton('CDF'));
    await d.click(d.app.chartTypeButton('area'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1000);
  },
};
