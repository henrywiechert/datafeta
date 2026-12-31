// Filter your data → Keep or remove values. A new filter starts with every value ticked.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Scatter plot');
  },

  async record(d) {
    await d.step('Drag a field to Filters', d.app.field('Island'));
    await d.drag(d.app.field('Island'), d.app.filtersShelf());
    await d.step('Open the filter', d.app.filterExpandButton());
    await d.click(d.app.filterExpandButton());
    await d.step("Untick the values you don't need", d.app.filterValue('Dream'));
    await d.click(d.app.filterValue('Biscoe'), { pauseAfter: 300 });
    await d.click(d.app.filterValue('Torgersen'));
    await d.step('Click Apply', d.app.applyFiltersButton());
    await d.click(d.app.applyFiltersButton(), { pauseAfter: 300 });
    await d.endStep();
    await d.app.restCursor();
  },
};
