// Combine tables → Add rows from another table: one file per year, stacked and told apart by color.

module.exports = {
  async setup(d) {
    await d.app.connectFiles(['files/penguins-2007.csv', 'files/penguins-2008.csv'], 'penguins_2007');
    await d.app.setBandThickness(2.5);
    await d.app.setAggregation('Body mass (g) (sum)', 'count');
    await d.app.place('Species', d.app.shelf('x'));
    await d.app.place('Body mass (g) (count)', d.app.shelf('y'));
    await d.app.waitForChart();
    await d.app.sectionHeader('Field Overrides').click();
  },

  async record(d) {
    await d.step('Choose the second table under Union', d.app.unionPicker());
    await d.click(d.app.unionPicker());
    await d.click(d.app.option('penguins_2008'));
    const add = d.page.getByRole('button', { name: 'Add table as UNION ALL' });
    await d.step('Click +', add);
    await d.click(add);
    await d.step('Its rows are included now', d.page.getByText('penguins_2008', { exact: true }).last());
    await d.pause(1200);
    const source = d.app.field('_source_table');
    await d.step('Drag _source_table to Color', source);
    await d.drag(source, d.app.colorShelf(), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1200);
  },
};
