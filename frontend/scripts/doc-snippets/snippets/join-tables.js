// Combine tables → Add columns from another table. The flights know only a two-letter code of the
// airline; its name is in a second table.

const FLIGHTS = '../../../backend/demo_datasets/flights/';

module.exports = {
  async setup(d) {
    await d.app.connectFiles([`${FLIGHTS}flights.parquet`, `${FLIGHTS}airlines.parquet`], 'flights');
  },

  async record(d) {
    const join = d.page.getByRole('button', { name: 'Join a table to flights' });
    await d.step('Click the link icon', join);
    await d.click(join);
    await d.step('Choose the other table', d.app.option('airlines'));
    await d.click(d.app.option('airlines'));
    const key = (table) => d.page.getByRole('combobox', { name: `${table} key column 1` });
    await d.step('Choose the column that both share', d.page.getByRole('dialog'));
    for (const table of ['flights', 'airlines']) {
      await d.click(key(table), { pauseAfter: 400 });
      // The picker writes the data type behind the column's name.
      await d.click(d.page.getByRole('option').filter({ hasText: /^Carrier/ }).first(), { pauseAfter: 400 });
    }
    await d.step('Click Save', d.app.dialogButton('Save'));
    await d.click(d.app.dialogButton('Save'));
    const airline = d.app.field('airlines.Airline');
    await airline.waitFor();
    await d.step('Its fields are here now', airline);
    await d.drag(airline, d.app.shelf('y'));
    await d.endStep();
    await d.drag(d.app.field('flights.Distance (mi) (sum)'), d.app.shelf('x'), { pauseAfter: 200 });
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1200);
  },
};
