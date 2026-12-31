// Field basics: what discrete and continuous mean, shown on the same six earthquakes.
// An animation, not the app: explainers/field-basics.html.

module.exports = {
  app: false,
  async setup(d) {
    await d.openExplainer('field-basics', 'discrete');
  },
  async record(d) {
    await d.playExplainer();
  },
};
