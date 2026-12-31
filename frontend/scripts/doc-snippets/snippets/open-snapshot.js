// Save and share → Open saved work, from the start page.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Facets');
    await d.app.saveSnapshot('Penguins by island', 'Biology');
    // File → New leaves the data source, so that the clip starts on an empty start page.
    await d.app.fileMenuButton().click();
    await d.app.fileMenuItem('New').click();
    await d.app.fileInput().waitFor();
  },

  async record(d) {
    const open = d.page.getByRole('button', { name: 'Saved Configurations...' });
    await d.step('Click Saved Configurations', open);
    await d.click(open);
    const folder = d.page.getByRole('dialog').getByText('Biology', { exact: true });
    await d.step('Open the folder', folder);
    await d.click(folder);
    const load = d.page.getByRole('dialog').getByLabel('Load', { exact: true }).first();
    await d.step('Click Load', load);
    await d.click(load, { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForChart();
    await d.app.restCursor();
    await d.pause(1200);
  },
};
