// Home page: a scatter chart of hundreds of millions of rows, split into panels. Needs the trips that
// load-taxi-trips.sh loads, and DOC_CLICKHOUSE_URL, e.g. clickhouse://user:pass@localhost:8123.
// The waiting times are real: don't cut them, speed is what the clip is about.

module.exports = {
  needsEnv: 'DOC_CLICKHOUSE_URL',

  async setup(d) {
    await d.app.connectClickHouse(process.env.DOC_CLICKHOUSE_URL, 'nyc_taxi');
    await d.click(d.app.sectionHeader('Field Overrides'), { pauseAfter: 300 });
  },

  async record(d) {
    await d.step('Pick a table', d.app.tablePicker());
    await d.click(d.app.tablePicker(), { pauseAfter: 300 });
    await d.click(d.app.option('yellow_trips'), { pauseAfter: 300 });
    await d.endStep();
    await d.click(d.app.addTableButton(), { pauseAfter: 300 });
    await d.app.waitForFields();
    await d.app.tableSize().filter({ hasText: /\d+.* · \d+/ }).waitFor();

    await d.zoomIn(d.app.tableSize());
    const rows = (await d.app.tableSize().innerText()).split(' · ')[0].replace('M', ' million');
    await d.step(`${rows} rows`, d.app.tableSize());
    await d.pause(900);
    // The tooltip with the exact number opens where the caption stands.
    await d.endStep();
    await d.moveTo(d.app.tableSize());
    await d.pause(1600);
    await d.zoomOut();

    await d.step('Turn two numbers into dimensions', d.app.field('distance_miles (sum)'));
    await d.rightClick(d.app.field('distance_miles (sum)'), { pauseAfter: 300 });
    await d.endStep();
    await d.click(d.app.menuItem('Dimension'), { pauseAfter: 100 });
    await d.rightClick(d.app.field('fare_usd (sum)'), { pauseAfter: 300 });
    await d.click(d.app.menuItem('Dimension'), { pauseAfter: 100 });

    await d.step('Distance on X, fare on Y', d.app.field('distance_miles'));
    await d.app.waitForDrawnChart(() => d.drag(d.app.field('distance_miles'), d.app.shelf('x'), { pauseAfter: 0 }));
    await d.endStep();
    await d.app.waitForDrawnChart(() => d.drag(d.app.field('fare_usd'), d.app.shelf('y'), { pauseAfter: 0 }));
    await d.pause(500);

    // Choosing a table resets the dot size, so it cannot be part of the setup.
    await d.step('Smaller dots', d.app.sizeButton());
    await d.click(d.app.sizeButton(), { pauseAfter: 300 });
    await d.endStep();
    await d.setSlider(d.app.sizeSliderThumb(), 1);
    await d.app.closePopover();
    // Seven panels need the width of the middle panel.
    await d.click(d.app.middlePanelDivider(), { pauseAfter: 500 });

    await d.step('Split by rate', d.app.field('rate'));
    await d.app.waitForDrawnChart(async () => {
      await d.drag(d.app.field('rate'), d.app.shelf('x'), { targetPosition: { x: 45, y: 16 }, pauseAfter: 0 });
      await d.endStep();
    });
    await d.app.restCursor();
    await d.pause(600);
    await d.caption(`${rows} taxi trips, explored without code`, { ms: 2800 });
    await d.pause(3000);
  },
};
