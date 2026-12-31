// Build a chart → Show a trend over time; also Chart Types, Line Chart.
// Grouped by month before it goes to the axis, because the sample has one value per hour. Such a
// date starts out discrete (bars); Continuous turns the bars into a line.

const DATE = 'flights.Departure hour';

module.exports = {
  async setup(d) {
    await d.app.openSample('flights');
    await d.app.newSheet();
    await d.app.setAggregation('flights.Departure delay (min) (sum)', 'avg');
    await d.app.place('flights.Departure delay (min) (avg)', d.app.shelf('y'));
    await d.app.waitForChart();
  },

  async record(d) {
    await d.step('Right-click a date field', d.app.field(DATE));
    await d.rightClick(d.app.field(DATE));
    await d.endStep();
    await d.click(d.app.subMenu('Timeline Parts'));
    await d.step('Choose the time step', d.app.menuItem('Month'));
    await d.clickInSubMenu(d.app.menuItem('Month'));
    await d.step('Drag the date to the X axis', d.app.fieldStartingWith(DATE));
    await d.drag(d.app.fieldStartingWith(DATE), d.app.shelf('x'));
    const chip = d.app.shelfField('x', DATE);
    await d.step('Right-click it and choose Continuous', chip);
    await d.rightClick(chip);
    await d.endStep();
    await d.click(d.app.menuItem('Continuous'), { pauseAfter: 200 });
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1000);
  },
};
