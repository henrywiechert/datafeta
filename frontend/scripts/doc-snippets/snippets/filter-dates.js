// Filter your data → Filter by date.

module.exports = {
  async setup(d) {
    await d.app.openSample('flights', 'Day by day');
  },

  async record(d) {
    await d.step('Drag a date field to Filters', d.app.field('flights.Departure hour'));
    await d.drag(d.app.field('flights.Departure hour'), d.app.filtersShelf());
    // The sample already has a filter on all sheets, so the new one is the second.
    await d.step('Open the filter', d.app.filterExpandButton(1));
    await d.click(d.app.filterExpandButton(1));
    await d.step('Set the start and the end', d.app.filtersShelf());
    for (const [index, date] of ['2013-02-01', '2013-02-28'].entries()) {
      const input = d.app.filterDateInput(index);
      await d.click(input, { pauseAfter: 200 });
      await input.fill(date);
      await d.pause(500);
    }
    await d.step('Click Apply', d.app.applyFiltersButton());
    await d.click(d.app.applyFiltersButton(), { pauseAfter: 300 });
    await d.endStep();
    await d.app.restCursor();
    await d.pause(800);
  },
};
