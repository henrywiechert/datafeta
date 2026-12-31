// Getting Started → Connecting to Data: choose a file and open the workspace.

const PENGUINS = '../../../backend/demo_datasets/penguins/penguins.parquet';

module.exports = {
  async setup(d) {
    await d.page.goto('/');
    await d.app.fileInput().waitFor();
  },

  async record(d) {
    await d.step('Choose one or more files', d.app.fileInput());
    await d.chooseFiles(d.app.fileInput(), PENGUINS);
    await d.step('Click Connect', d.app.connectButton());
    await d.click(d.app.connectButton(), { pauseAfter: 200 });
    await d.endStep();
    const goToVisualization = d.page.getByRole('link', { name: 'Go to Visualization' });
    await goToVisualization.waitFor();
    await d.step('Open the first sheet', goToVisualization);
    await d.click(goToVisualization, { pauseAfter: 200 });
    await d.endStep();
    await d.app.waitForFields();
    await d.app.restCursor();
  },
};
