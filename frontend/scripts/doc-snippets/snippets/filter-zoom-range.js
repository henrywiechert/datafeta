// Filter your data → Zoom to a range.

module.exports = {
  async setup(d) {
    await d.app.openSample('flights', 'Day by day');
  },

  async record(d) {
    const chart = await d.app.chart().boundingBox();
    const y = chart.y + chart.height * 0.4;
    // Beside the range, in the gap between the two lines.
    const range = { x: chart.x + chart.width * 0.08, y: chart.y + chart.height * 0.5, width: chart.width * 0.16, height: 0 };
    await d.step('Hold Ctrl (⌘ on a Mac) and drag across the range', range);
    await d.moveToPoint(range.x, y);
    await d.page.keyboard.down('Control');
    await d.page.mouse.down();
    await d.moveToPoint(range.x + range.width, y, { duration: 1200 });
    await d.pause(300);
    await d.page.mouse.up();
    await d.page.keyboard.up('Control');
    await d.step('The range is now a filter', d.app.filterExpandButton(1));
    await d.moveTo(d.app.filterExpandButton(1));
    await d.pause(1200);
  },
};
