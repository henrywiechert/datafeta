// Sheets and dashboards → Keep several charts: a copy as the start for a variation.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Scatter plot');
  },

  async record(d) {
    await d.step('Right-click a tab and choose Duplicate', d.app.tab('Scatter plot'));
    await d.rightClick(d.app.tab('Scatter plot'));
    await d.endStep();
    await d.click(d.app.menuEntry('Duplicate'));
    await d.app.waitForChart();
    await d.step('Change the copy', d.app.field('Island'));
    await d.drag(d.app.field('Island'), d.app.shelf('x'), { targetPosition: { x: 12, y: 16 }, pauseAfter: 200 });
    await d.endStep();
    await d.pause(1300);
    const copy = d.app.tab('Scatter plot (Copy)');
    await d.step('Give it a name of its own', copy);
    await d.rightClick(copy);
    await d.endStep();
    await d.click(d.app.menuEntry('Rename'));
    const name = d.app.dialogField('Sheet Name');
    await d.click(name, { pauseAfter: 200 });
    await name.selectText();
    await d.page.keyboard.type('By island', { delay: 70 });
    await d.pause(400);
    await d.click(d.app.dialogButton('Rename'));
    await d.step('The first sheet is unchanged', d.app.tab('Scatter plot'));
    await d.click(d.app.tab('Scatter plot'), { pauseAfter: 1600 });
    await d.endStep();
    await d.app.restCursor();
    await d.pause(900);
  },
};
