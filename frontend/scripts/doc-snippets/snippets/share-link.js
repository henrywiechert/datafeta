// Save and share → Share a link. The work is saved already, so the dialog offers the link at once.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Facets');
    await d.app.saveSnapshot('Penguins by island', 'Biology');
    await d.page.getByText('Saved "Penguins by island"').waitFor({ state: 'detached' });
  },

  async record(d) {
    await d.step('Open the File menu', d.app.fileMenuButton());
    await d.click(d.app.fileMenuButton());
    await d.step('Choose Share', d.app.fileMenuItem('Share...'));
    await d.click(d.app.fileMenuItem('Share...'));
    await d.step('Copy the link and send it', d.app.dialogButton('Copy link'));
    await d.click(d.app.dialogButton('Copy link'), { pauseAfter: 900 });
    await d.endStep();
    await d.pause(600);
  },
};
