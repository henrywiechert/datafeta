// Save and share → Save your work.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Facets');
  },

  async record(d) {
    await d.step('Open the File menu', d.app.fileMenuButton());
    await d.click(d.app.fileMenuButton());
    await d.step('Choose Save', d.app.fileMenuItem('Save'));
    await d.click(d.app.fileMenuItem('Save'));
    await d.step('Give it a name', d.app.dialogField('Name'));
    await d.type(d.app.dialogField('Name'), 'Penguins by island');
    await d.step('Add a folder if you like', d.app.dialogField('Folder'));
    await d.type(d.app.dialogField('Folder'), 'Biology');
    await d.step('Click Save', d.app.dialogButton('Save'));
    await d.click(d.app.dialogButton('Save'), { pauseAfter: 300 });
    await d.endStep();
    await d.app.restCursor();
    await d.pause(800);
  },
};
