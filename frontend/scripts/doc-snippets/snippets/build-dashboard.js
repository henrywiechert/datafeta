// Sheets and dashboards → Put sheets on a dashboard.

/** The entries of an empty tile are as wide as the tile; the caption belongs beside the text. */
async function besideText(entry) {
  const box = await entry.boundingBox();
  return { ...box, width: 110 };
}

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Scatter plot');
  },

  async record(d) {
    await d.step('Click + and choose New dashboard', d.app.addTabButton());
    await d.click(d.app.addTabButton());
    await d.endStep();
    await d.click(d.app.menuEntry('New dashboard'));
    await d.step('Choose a sheet', await besideText(d.app.tileChoice('Scatter plot')));
    await d.click(d.app.tileChoice('Scatter plot'), { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.pause(900);
    await d.step('Open the menu of the tile', d.app.tileMenuButton('Scatter plot'));
    await d.click(d.app.tileMenuButton('Scatter plot'));
    await d.step('Split below makes room for another', d.app.menuEntry('Split below'));
    await d.click(d.app.menuEntry('Split below'));
    await d.step('Choose the next sheet', await besideText(d.app.tileChoice('Beeswarm')));
    await d.click(d.app.tileChoice('Beeswarm'), { pauseAfter: 200 });
    await d.endStep();
    await d.pause(2600);
  },
};
