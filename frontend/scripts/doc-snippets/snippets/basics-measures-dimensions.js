// Field basics: what dimensions and measures are, shown on a table of six earthquakes.
// An animation, not the app: explainers/field-basics.html.

module.exports = {
  app: false,
  async setup(d) {
    await d.openExplainer('field-basics', 'measures');
  },
  async record(d) {
    await d.playExplainer();
  },
};
