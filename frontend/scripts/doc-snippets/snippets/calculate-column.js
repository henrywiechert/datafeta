// Calculated columns → Write a formula. The ratio of two measurements tells the three species apart
// better than either of them alone.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins');
    await d.app.newSheet();
    await d.app.setBandThickness(2.5);
    await d.app.place('Species', d.app.shelf('y'));
    await d.app.waitForTable();
  },

  async record(d) {
    await d.step('Click + beside Virtual Columns', d.app.addColumnButton());
    await d.click(d.app.addColumnButton());
    const name = d.page.locator('#virtual-column-name');
    await d.step('Give the column a name', name);
    await d.type(name, 'Bill_ratio');
    const type = d.page.locator('#virtual-column-type');
    await d.step('Choose Numeric for a number', type);
    await d.click(type, { pauseAfter: 400 });
    await d.click(d.app.option('Numeric'), { pauseAfter: 400 });
    const formula = d.page.locator('#expression-input');
    await d.step('Write the formula', formula);
    await d.type(formula, '"Bill length (mm)" / "Bill depth (mm)"', { delay: 45 });
    await d.step('Click Create', d.app.dialogButton('Create'));
    await d.click(d.app.dialogButton('Create'));
    await d.step('Right-click it and choose Continuous', d.app.field('Bill_ratio'));
    await d.rightClick(d.app.field('Bill_ratio'));
    await d.endStep();
    await d.click(d.app.menuItem('Continuous'));
    await d.step('Use it like any other field', d.app.field('Bill_ratio'));
    await d.drag(d.app.field('Bill_ratio'), d.app.shelf('x'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1200);
  },
};
