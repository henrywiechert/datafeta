// Calculated columns → Make bins of a number: a histogram of the flipper length.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins');
    await d.app.newSheet();
    await d.app.setAggregation('Body mass (g) (sum)', 'count');
    await d.app.place('Body mass (g) (count)', d.app.shelf('y'));
    await d.app.waitForChart();
  },

  async record(d) {
    const number = d.app.field('Flipper length (mm) (sum)');
    await d.step('Right-click a number', number);
    await d.rightClick(number);
    await d.endStep();
    await d.click(d.app.menuItem('Create Bins...'), { pauseAfter: 900 });
    const width = d.page.getByRole('slider', { name: 'Bin width' });
    await d.step('Choose the width', d.page.getByRole('dialog'));
    await d.setSlider(width, Number(await width.getAttribute('aria-valuenow')) - 1, { pauseAfter: 900 });
    await d.step('Click Create', d.app.dialogButton('Create'));
    await d.click(d.app.dialogButton('Create'));
    const bins = d.app.fieldStartingWith('Flipper_length');
    await d.step('Drag the bins to the X axis', bins);
    await d.drag(bins, d.app.shelf('x'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1200);
  },
};
