// Sheets and dashboards → Arrange the tiles.

module.exports = {
  async setup(d) {
    await d.app.openSample('penguins', 'Scatter plot');
    await d.app.newDashboard('Histogram');
    await d.app.splitTile('Histogram', 'right', 'Scatter plot');
    await d.app.splitTile('Scatter plot', 'right', 'Beeswarm');
    await d.pause(1500);
  },

  async record(d) {
    await d.pause(600);
    const layout = await d.app.dashboard().boundingBox();
    await d.step('Drag a tile by its title to an edge', d.app.tileTitle('Histogram'));
    await d.drag(d.app.tileTitle('Histogram'), d.app.dashboard(), {
      targetPosition: { x: layout.width / 2, y: layout.height - 6 }, pauseAfter: 200,
    });
    await d.endStep();
    await d.pause(1600);
    await d.step('Drop it on another tile to swap the two', d.app.tileTitle('Scatter plot'));
    await d.drag(d.app.tileTitle('Scatter plot'), d.app.dashboard(), {
      targetPosition: { x: layout.width * 0.75, y: layout.height * 0.25 }, pauseAfter: 200,
    });
    await d.endStep();
    await d.pause(1600);
    // The divider between the two rows; the one between the upper tiles comes first or second.
    const dividers = await d.app.tileDividers().all();
    const boxes = await Promise.all(dividers.map((divider) => divider.boundingBox()));
    const between = dividers[boxes.findIndex((box) => box.width > box.height)];
    await d.step('Drag the line between tiles to resize them', { x: layout.width / 2, y: layout.y + layout.height / 2, width: 10, height: 6 });
    await d.dragBy(between, 0, -60, { pauseAfter: 200 });
    await d.endStep();
    // Off the divider, which stays highlighted under the pointer.
    await d.moveToPoint(layout.width / 2, 22);
    await d.pause(2200);
  },
};
