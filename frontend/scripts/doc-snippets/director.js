/**
 * Director - human-paced UI actions for recording documentation snippets.
 *
 * Playwright acts instantly; a viewer needs to see the pointer travel, the click
 * land and the result settle. Every action here moves the (overlay) cursor along
 * an eased path first and pauses afterwards. Snippets should use these helpers
 * rather than raw locator.click() so the video stays readable.
 */

const path = require('path');
const { pathToFileURL } = require('url');

// Wide enough for a field name next to the icons of a filter card or the Color shelf.
const MIDDLE_PANEL_PX = 280;

const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const CAPTION_STYLE = 'position:fixed;background:rgba(255,255,255,0.94);color:#14141e;' +
  'font:500 18px/1.3 system-ui,sans-serif;padding:10px 18px;border-radius:8px;';

/** Caption bar at the bottom centre. */
const captionHtml = (text) =>
  `<div style="${CAPTION_STYLE}left:50%;bottom:28px;transform:translateX(-50%);max-width:80%;text-align:center">${text}</div>`;

/** Caption to the right of `box`, with a small pointer towards it; to the left where the right has no room. */
const captionBesideHtml = (text, box, viewport) => {
  const gap = 18;
  const onRight = box.x + box.width + gap + 320 < viewport.width;
  const side = onRight
    ? `left:${box.x + box.width + gap}px`
    : `right:${viewport.width - box.x + gap}px`;
  const middle = Math.min(Math.max(box.y + box.height / 2, 30), viewport.height - 30);
  return `<div style="${CAPTION_STYLE}${side};top:${middle}px;transform:translateY(-50%);` +
    `max-width:300px;box-shadow:0 4px 16px rgba(0,0,0,0.45)">${text}` +
    `<span style="position:absolute;${onRight ? 'left' : 'right'}:-6px;top:50%;width:12px;height:12px;` +
    'margin-top:-6px;background:#fff;transform:rotate(45deg)"></span></div>';
};

class Director {
  constructor(page, { pace = 1 } = {}) {
    this.page = page;
    this.pace = pace;
    const viewport = page.viewportSize() || { width: 1280, height: 800 };
    this.pos = { x: viewport.width / 2, y: viewport.height / 2 };
    this.app = new AppSteps(this);
  }

  /** Open a clip of an animation in ./explainers; such a snippet sets `app: false`. */
  async openExplainer(name, clip) {
    const file = pathToFileURL(path.join(__dirname, 'explainers', `${name}.html`));
    await this.page.goto(`${file.href}?clip=${clip}`);
    await this.page.evaluate(() => document.fonts.ready);
  }

  /** Play the opened clip to its end. */
  async playExplainer() {
    await this.page.evaluate(() => window.play());
  }

  async pause(ms = 600) {
    await this.page.waitForTimeout(ms * this.pace);
  }

  async _center(target) {
    const locator = typeof target === 'string' ? this.page.locator(target) : target;
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new Error(`Element has no bounding box: ${locator}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  /**
   * Nudge the pointer until the drop target holds still. Chromium refuses a drop when the element under
   * the pointer has just changed, and a shelf changes it itself by drawing its insertion mark there.
   */
  async _settleDrop() {
    await this.page.evaluate(() => {
      window.movesOnTarget = null;
      if (window.countsDragEvents) return;
      window.countsDragEvents = true;
      // Capturing, because some targets stop these events.
      window.addEventListener('dragenter', () => { window.movesOnTarget = 0; }, true);
      window.addEventListener('dragover', () => { window.movesOnTarget += 1; }, true);
    });
    for (let i = 1; i <= 40; i++) {
      await this.page.mouse.move(this.pos.x + (i % 2), this.pos.y);
      const moves = await this.page.evaluate(() => new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.movesOnTarget)));
      }));
      // No such events at all: the app moves this element itself, like a dashboard tile.
      if (moves >= 3 || (moves === null && i >= 3)) return;
    }
    throw new Error('The drop target does not hold still: pick another targetPosition');
  }

  /** Glide the pointer to a point; ~60 events/s so the video shows real motion. */
  async moveToPoint(x, y, { duration } = {}) {
    const from = this.pos;
    const distance = Math.hypot(x - from.x, y - from.y);
    const ms = (duration ?? Math.min(900, 250 + distance * 0.8)) * this.pace;
    const steps = Math.max(1, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      const t = easeInOut(i / steps);
      await this.page.mouse.move(from.x + (x - from.x) * t, from.y + (y - from.y) * t);
      await this.page.waitForTimeout(16);
    }
    this.pos = { x, y };
  }

  async moveTo(target, options) {
    const { x, y } = await this._center(target);
    await this.moveToPoint(x, y, options);
  }

  async click(target, { pauseAfter = 700 } = {}) {
    await this.moveTo(target);
    await this.pause(200);
    await this.page.mouse.down();
    await this.page.waitForTimeout(90);
    await this.page.mouse.up();
    await this.pause(pauseAfter);
  }

  /** Click an entry of an open submenu: sideways into it first, because it closes when the pointer leaves its row. */
  async clickInSubMenu(target, options) {
    const { x } = await this._center(target);
    await this.moveToPoint(x, this.pos.y);
    await this.click(target, options);
  }

  async rightClick(target, { pauseAfter = 700 } = {}) {
    await this.moveTo(target);
    await this.pause(200);
    await this.page.mouse.click(this.pos.x, this.pos.y, { button: 'right' });
    await this.pause(pauseAfter);
  }

  /**
   * HTML5 drag: press on the source, travel to the target, release.
   * `targetPosition` ({x, y} from the target's top-left) picks the drop point, e.g. the
   * start of a shelf so the field is inserted before the chips already on it.
   */
  async drag(source, target, { pauseAfter = 900, targetPosition } = {}) {
    await this.moveTo(source);
    await this.pause(250);
    await this.page.mouse.down();
    // A small nudge so Chromium starts the drag before the long move.
    await this.moveToPoint(this.pos.x + 8, this.pos.y + 4, { duration: 80 });
    if (targetPosition) {
      const locator = typeof target === 'string' ? this.page.locator(target) : target;
      const box = await locator.boundingBox();
      if (!box) throw new Error(`Drop target has no bounding box: ${locator}`);
      await this.moveToPoint(box.x + targetPosition.x, box.y + targetPosition.y, { duration: 900 });
    } else {
      await this.moveTo(target, { duration: 900 });
    }
    await this.pause(200);
    await this._settleDrop();
    await this.page.mouse.up();
    await this.pause(pauseAfter);
  }

  /** Drag a divider by `dx` and `dy` pixels. */
  async dragBy(target, dx, dy, { pauseAfter = 900 } = {}) {
    await this.moveTo(target);
    await this.pause(250);
    await this.page.mouse.down();
    await this.moveToPoint(this.pos.x + dx, this.pos.y + dy, { duration: 900 });
    await this.pause(200);
    await this.page.mouse.up();
    await this.pause(pauseAfter);
  }

  /**
   * Drag an MUI slider thumb (the role="slider" input) to `value`, then nudge with the
   * arrow keys if the pointer landed a step off.
   */
  async setSlider(thumbInput, value, { pauseAfter = 600 } = {}) {
    const read = async (name) => Number(await thumbInput.getAttribute(name));
    const [min, max] = [await read('aria-valuemin'), await read('aria-valuemax')];
    const thumb = thumbInput.locator('xpath=..');
    const rail = await thumbInput.locator('xpath=ancestor::*[contains(@class, "MuiSlider-root")][1]').boundingBox();
    if (!rail) throw new Error('Slider has no bounding box');
    await this.moveTo(thumb);
    await this.pause(200);
    await this.page.mouse.down();
    const x = rail.x + ((value - min) / (max - min)) * rail.width;
    await this.moveToPoint(x, this.pos.y, { duration: 600 });
    await this.page.mouse.up();
    for (let i = 0; i < 10; i++) {
      const now = await read('aria-valuenow');
      if (now === value) break;
      await thumbInput.press(now < value ? 'ArrowRight' : 'ArrowLeft');
    }
    await this.pause(pauseAfter);
  }

  async type(target, text, { delay = 70, pauseAfter = 500 } = {}) {
    await this.click(target, { pauseAfter: 200 });
    await this.page.keyboard.type(text, { delay: delay * this.pace });
    await this.pause(pauseAfter);
  }

  async press(key, { pauseAfter = 500 } = {}) {
    await this.page.keyboard.press(key);
    await this.pause(pauseAfter);
  }

  /**
   * Click a native file input's button and answer the chooser (the OS dialog never shows).
   * File paths are relative to this folder.
   */
  async chooseFiles(input, fileNames, { pauseAfter = 600 } = {}) {
    const locator = typeof input === 'string' ? this.page.locator(input) : input;
    const box = await locator.boundingBox();
    if (!box) throw new Error(`File input has no bounding box: ${locator}`);
    // The native "Choose Files" button sits at the input's left edge.
    await this.moveToPoint(box.x + Math.min(50, box.width / 2), box.y + box.height / 2);
    await this.pause(200);
    const [chooser] = await Promise.all([
      this.page.waitForEvent('filechooser'),
      (async () => {
        await this.page.mouse.down();
        await this.page.waitForTimeout(90);
        await this.page.mouse.up();
      })(),
    ]);
    await this.pause(300);
    await chooser.setFiles([].concat(fileNames).map((name) => path.resolve(__dirname, name)));
    await this.pause(pauseAfter);
  }

  /** Caption bar at the bottom of the frame for `ms`; returns at once so actions run beneath it. */
  async caption(text, { ms = 2500 } = {}) {
    // showOverlay's own `duration` blocks until it expires, so remove it on a timer instead.
    const overlay = await this.page.screencast.showOverlay(captionHtml(text));
    setTimeout(() => overlay.dispose().catch(() => {}), ms * this.pace);
  }

  /**
   * Name the next step: like caption(), but it stays until the next step or the end of the clip.
   * The caption stands beside `target` (a locator or a {x, y, width, height} box), where the viewer
   * has to look anyway; without one it is a bar at the bottom.
   */
  async step(text, target) {
    await this.endStep();
    await target?.scrollIntoViewIfNeeded?.();
    const box = target?.boundingBox ? await target.boundingBox() : target;
    this.stepOverlay = await this.page.screencast.showOverlay(
      box ? captionBesideHtml(text, box, this.page.viewportSize()) : captionHtml(text),
    );
    await this.pause(900);
  }

  /**
   * Enlarge the page around `target` until zoomOut(); captions keep their size. The left edge stays
   * in place, because what is worth a close-up sits in the panels there.
   */
  async zoomIn(target, { scale = 2.4, ms = 900 } = {}) {
    const { y } = await this._center(target);
    await this.page.evaluate(({ originY, factor, duration }) => {
      Object.assign(document.body.style, {
        transformOrigin: `0 ${originY}px`, transition: `transform ${duration}ms ease-in-out`, transform: `scale(${factor})`,
      });
    }, { originY: y, factor: scale, duration: ms });
    await this.page.waitForTimeout(ms + 100);
  }

  /** Back to the whole page. Leaves no transform behind: it would shift menus and drags. */
  async zoomOut({ ms = 900 } = {}) {
    await this.page.evaluate(() => { document.body.style.transform = 'scale(1)'; });
    await this.page.waitForTimeout(ms + 100);
    await this.page.evaluate(() => {
      Object.assign(document.body.style, { transform: '', transformOrigin: '', transition: '' });
    });
  }

  /** Take the caption away, so that it does not cover the result. */
  async endStep() {
    await this.stepOverlay?.dispose();
    this.stepOverlay = null;
  }
}

/**
 * App-specific locators and multi-step flows. Keep selectors here so a UI change
 * is fixed in one place rather than in every snippet.
 */
class AppSteps {
  constructor(director) {
    this.d = director;
    this.page = director.page;
  }

  // ---- locators -------------------------------------------------------------

  fileInput() {
    return this.page.locator('input[type=file][multiple]');
  }

  connectButton() {
    return this.page.getByRole('button', { name: 'Connect', exact: true });
  }

  /** A field chip in the Fields panel, e.g. field('Role') or field('Requests (sum)'). */
  field(label) {
    return this.page
      .locator('.field-chip')
      .filter({ hasText: new RegExp(`^[#ƒ]?\\s*${escapeRegExp(label)}$`) })
      .first();
  }

  /** A field chip in the Fields panel whose label goes on, e.g. with "- Month (timeline)". */
  fieldStartingWith(label) {
    return this.page
      .locator('.field-chip')
      .filter({ hasText: new RegExp(`^[#ƒ]?\\s*${escapeRegExp(label)}`) })
      .first();
  }

  /** The X / Y axis shelves at the top of the chart panel. */
  shelf(axis) {
    return this.page.locator('[class^="DropZone_dropZone"]').nth(axis === 'x' ? 0 : 1);
  }

  /** A chip already on an axis shelf; its label carries suffixes like "[discrete]". */
  shelfField(axis, label) {
    return this.shelf(axis)
      .locator('.field-chip')
      .filter({ hasText: new RegExp(`^[#ƒ]?\\s*${escapeRegExp(label)}(\\s|$)`) })
      .first();
  }

  /** An entry of the open field context menu, e.g. 'Continuous' or 'Dimension'. */
  menuItem(label) {
    return this.page
      .locator('[class*="menuItem"]')
      .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(label)}\\s*✔?\\s*$`) })
      .first();
  }

  /** An entry of the open field context menu that opens a submenu, e.g. 'Aggregation' or 'Timeline Parts'. */
  subMenu(label) {
    return this.page
      .locator('[class*="menuItem"]')
      .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(label)}\\b`) })
      .first();
  }

  filtersShelf() {
    return this.page.locator('[class^="FilterDropZone_dropZone"]').first();
  }

  /** Expand button of the n-th filter card in the Filters panel. */
  filterExpandButton(index = 0) {
    return this.page.locator('[class*="FilterFieldChip_expandButton"]').nth(index);
  }

  /** A value checkbox inside an expanded discrete filter. */
  filterValue(label) {
    return this.page
      .locator('label[class*="checkboxItem"]')
      .filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) })
      .first();
  }

  /** Start (0) or end (1) date of the expanded date filter. */
  filterDateInput(index) {
    return this.filtersShelf().locator('input[type="date"]').nth(index);
  }

  /** The first chart on the sheet. */
  chart() {
    return this.page.locator('svg[class^="plot"]').first();
  }

  /** The topmost dot of a scatter plot: easy to see, and rarely covered by others. */
  async highestPoint() {
    const dots = this.chart().locator('circle');
    const index = await dots.evaluateAll((circles) => {
      const tops = circles.map((circle) => circle.getBoundingClientRect().top);
      return tops.indexOf(Math.min(...tops));
    });
    return dots.nth(index);
  }

  /** The details of a clicked point. */
  pointDetails() {
    return this.keepOnlyButton().locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " custom-tooltip ")][1]');
  }

  /** "Keep only" beside the first value in the details of a clicked point. */
  keepOnlyButton() {
    return this.page.locator('.custom-tooltip__action-btn--keep').first();
  }

  applyFiltersButton() {
    return this.page.getByRole('button', { name: 'Apply' });
  }

  /** Section headers of the middle panel: 'Filters', 'Field Overrides', 'Measure Group'. */
  sectionHeader(title) {
    return this.page.getByText(title, { exact: true }).first();
  }

  /** Color shelf of the "ALL" card in Field Overrides (first property shelf). */
  colorShelf() {
    return this.page.locator('[class^="PropertyDropZone_dropZone"]').first();
  }

  /** A chart type of the "ALL" card in Field Overrides, e.g. 'area' or 'line'. */
  chartTypeButton(type) {
    return this.page.getByRole('button', { name: `${type} chart`, exact: true }).first();
  }

  /** The + beside Virtual Columns. */
  addColumnButton() {
    return this.page.getByText('Virtual Columns', { exact: true }).locator('xpath=..').getByRole('button');
  }

  /** The table picker of the Data Source card. */
  tablePicker() {
    return this.page.getByPlaceholder('Search Table');
  }

  /** The divider right of the middle panel. Its centre holds the button that collapses the panel. */
  middlePanelDivider() {
    return this.page.getByRole('separator', { name: 'Resize Properties panel' });
  }

  /** The + that adds the picked table (ClickHouse connections). */
  addTableButton() {
    return this.page.getByRole('button', { name: 'Add table', exact: true });
  }

  /** The "rows · columns" figure beside a selected table. */
  tableSize() {
    return this.page.locator('[class*="SelectedTablesList_stats"]').first();
  }

  /** The picker for a further table to stack on the first (file and SQLite connections). */
  unionPicker() {
    return this.page.getByPlaceholder('Add table (UNION ALL)');
  }

  /** An entry of an open picker, e.g. a table or a column. */
  option(label) {
    return this.page.getByRole('option', { name: label, exact: true });
  }

  /** The File button beside the app's name. */
  fileMenuButton() {
    return this.page.getByRole('button', { name: 'File', exact: true });
  }

  /** An entry of the open File menu, e.g. 'Save' or 'Share...'; "Save" also carries its shortcut. */
  fileMenuItem(label) {
    return this.page.getByRole('menuitem', { name: new RegExp(`^${escapeRegExp(label)}(\\s*(⌘|Ctrl).*)?$`) });
  }

  /** A text field of the open dialog, e.g. 'Name'. */
  dialogField(label) {
    return this.page.getByRole('dialog').getByLabel(label, { exact: true });
  }

  /** A button of the open dialog, by its text or tooltip. */
  dialogButton(name) {
    return this.page.getByRole('dialog').getByRole('button', { name, exact: true });
  }

  /** The tab of a sheet or dashboard in the bottom bar. */
  tab(name) {
    return this.page.getByRole('tab', { name, exact: true });
  }

  /** The + beside the tabs. */
  addTabButton() {
    return this.page.getByRole('button', { name: 'Add sheet or dashboard' });
  }

  /** An entry of an open menu of a tab, of the + beside the tabs, or of a dashboard tile. */
  menuEntry(label) {
    return this.page.getByRole('menuitem', { name: label, exact: true });
  }

  /** The icon before the n-th filter in the Filters panel: a page, or a globe for a filter on all sheets. */
  filterScopeButton(index = 0) {
    return this.filtersShelf().locator('button[value="session"]').nth(index);
  }

  /** The area of the open dashboard that holds the tiles. */
  dashboard() {
    return this.page.locator('[class*="Dashboard_layout__"]');
  }

  /** The title of a dashboard tile, which also is the handle to drag the tile by. */
  tileTitle(name) {
    return this.page.locator('[class*="Dashboard_title__"]').filter({ hasText: new RegExp(`^${escapeRegExp(name)}$`) });
  }

  tileMenuButton(name) {
    return this.page.getByRole('button', { name: `Tile menu for ${name}`, exact: true });
  }

  /** An entry of an empty tile: the name of a sheet, or 'Global filters'. */
  tileChoice(name) {
    return this.page.locator('[class*="Dashboard_picker__"]').getByRole('button', { name, exact: true });
  }

  /** The dividers between dashboard tiles. */
  tileDividers() {
    return this.page.getByRole('separator', { name: 'Resize tile' });
  }

  /** The Size icon button of the "ALL" card; opens the size slider popover. */
  sizeButton() {
    return this.page.getByRole('button', { name: 'Size', exact: true }).first();
  }

  /** Size shelf of the "ALL" card: the drop zone next to the Size button. */
  sizeShelf() {
    return this.sizeButton().locator('xpath=..').locator('[class^="PropertyDropZone_dropZone"]');
  }

  /**
   * Thumb(s) of the open size popover: one ("Thickness", a fixed dot size) without a
   * field on Size, two (range low/high) with one.
   */
  sizeSliderThumb(index = 0) {
    return this.page.locator('.MuiPopover-root').getByRole('slider').nth(index);
  }

  // ---- flows ----------------------------------------------------------------

  /** Move the pointer off controls (no hover tooltips) into the empty foot of the middle panel. */
  async restCursor() {
    const viewport = this.page.viewportSize();
    await this.d.moveToPoint(330, viewport.height - 70);
  }

  /** Instant drag for setup steps that are not part of the recording. */
  async place(fieldLabel, target) {
    await this.field(fieldLabel).dragTo(target);
  }

  /** Instant field-menu change in the Fields panel, e.g. turn 'CPU (%) (sum)' into a dimension. */
  async setFieldType(fieldLabel, menuLabel = 'Dimension') {
    await this.chooseFromMenu(this.field(fieldLabel), menuLabel);
  }

  /** Instant choice from the menu of any chip, e.g. 'Discrete' for a chip on a shelf. */
  async chooseFromMenu(chip, menuLabel) {
    await chip.click({ button: 'right' });
    await this.menuItem(menuLabel).click();
  }

  /** Instant change of a measure's aggregation in the Fields panel, e.g. from 'Requests (sum)' to 'avg'. */
  async setAggregation(fieldLabel, aggregation) {
    await this.field(fieldLabel).click({ button: 'right' });
    await this.subMenu('Aggregation').click();
    await this.menuItem(aggregation).click();
  }

  /** Instant grouping of a date field in the Fields panel by a part of its timeline, e.g. 'Month'. */
  async setTimelinePart(fieldLabel, part) {
    await this.field(fieldLabel).click({ button: 'right' });
    await this.subMenu('Timeline Parts').click();
    await this.menuItem(part).click();
  }

  /** Instant File → Save under a new name. Writes to the snapshot store of the app that is recorded. */
  async saveSnapshot(name, folder) {
    await this.fileMenuButton().click();
    await this.fileMenuItem('Save').click();
    await this.dialogField('Name').fill(name);
    await this.dialogField('Folder').fill(folder);
    await this.dialogButton('Save').click();
    await this.page.getByRole('dialog').waitFor({ state: 'detached' });
  }

  /** Add an empty sheet and open it. */
  async newSheet() {
    await this.addTabButton().click();
    await this.menuEntry('New sheet').click();
    await this.waitForFields();
    await this.setMiddlePanelWidth();
  }

  /** Instant new dashboard with one sheet, for setup. */
  async newDashboard(sheetName) {
    await this.addTabButton().click();
    await this.menuEntry('New dashboard').click();
    await this.tileChoice(sheetName).click();
    await this.waitForChart();
  }

  /** Instant split of a dashboard tile, 'right' or 'below', showing `choice` in the new one, for setup. */
  async splitTile(name, side, choice) {
    await this.tileMenuButton(name).click();
    await this.menuEntry(`Split ${side}`).click();
    await this.tileChoice(choice).click();
  }

  /**
   * Instant change of the band thickness (width of bars and of the boxes of a discrete axis),
   * 0.1 to 3. A toolbar that is too narrow keeps the slider in its ⋮ menu.
   */
  async setBandThickness(value) {
    const button = this.page.getByRole('button', { name: 'Band thickness (bar/tick/gantt)' });
    if (await button.count()) {
      await button.click();
    } else {
      await this.page.locator('.chart-controls-toolbar button').filter({ has: this.page.locator('[data-testid="MoreVertIcon"]') }).click();
      await this.page.getByRole('menuitem', { name: 'Band thickness' }).click();
    }
    const thumb = this.sizeSliderThumb();
    await thumb.focus();
    const current = async () => Number(await thumb.getAttribute('aria-valuenow'));
    for (let i = 0; i < 60 && Math.abs((await current()) - value) > 0.05; i++) {
      await thumb.press((await current()) < value ? 'ArrowRight' : 'ArrowLeft');
    }
    // Once for the slider, once more for the ⋮ menu if the slider came from there.
    await this.closePopover();
    if (await this.page.locator('.MuiPopover-root').count()) await this.closePopover();
  }

  /**
   * Close an MUI popover. Escape hands focus back to the opening button, whose tooltip
   * would then stay on screen, so focus is dropped as well.
   */
  async closePopover() {
    await this.page.keyboard.press('Escape');
    await this.page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await this.d.pause(300);
  }

  /** Instant dot-size change through the Size popover (no field on Size). */
  async setDotSize(size) {
    await this.sizeButton().click();
    const thumb = this.sizeSliderThumb();
    await thumb.focus();
    for (let i = 0; i < 60 && Number(await thumb.getAttribute('aria-valuenow')) !== size; i++) {
      await thumb.press(Number(await thumb.getAttribute('aria-valuenow')) < size ? 'ArrowRight' : 'ArrowLeft');
    }
    await this.closePopover();
  }

  /** One dot per penguin on a new sheet of the penguins sample (setup for scatter snippets). */
  async buildScatter() {
    await this.openSample('penguins');
    await this.newSheet();
    await this.setFieldType('Flipper length (mm) (sum)');
    await this.setFieldType('Body mass (g) (sum)');
    await this.place('Flipper length (mm)', this.shelf('x'));
    await this.place('Body mass (g)', this.shelf('y'));
    await this.waitForChart();
  }

  /** Connect files (paths relative to this folder) and select a table, for setup. */
  async connectFiles(fileNames, table) {
    await this.page.goto('/');
    await this.fileInput().setInputFiles(fileNames.map((name) => path.resolve(__dirname, name)));
    await this.connectButton().click();
    await this.page.getByRole('link', { name: 'Go to Visualization' }).click();
    await this.tablePicker().click();
    await this.option(table).click();
    await this.waitForFields();
    await this.setMiddlePanelWidth();
  }

  /** Connect to a ClickHouse server (clickhouse://user:pass@host:port) and pick a database, for setup. */
  async connectClickHouse(connectionString, database) {
    await this.page.goto('/');
    await this.page.locator('select').first().selectOption('clickhouse');
    await this.page.getByPlaceholder('clickhouse://user:pass@host:port/db').fill(connectionString);
    await this.connectButton().click();
    await this.page.getByRole('link', { name: 'Go to Visualization' }).click();
    await this.page.getByPlaceholder(/Database/i).first().click();
    await this.option(database).click();
  }

  /** Wait until the query has answered and its chart is drawn, for charts that take seconds. */
  async waitForDrawnChart(action) {
    const answered = this.page.waitForResponse(/\/query-arrow/, { timeout: 30000 });
    await action();
    await answered;
    await this.d.pause(500);
    await this.page.getByText('Processing...').waitFor({ state: 'hidden', timeout: 30000 });
    await this.waitForChart();
  }

  /** Open a sheet of a bundled sample dataset (backend/demo_datasets), for setup. */
  async openSample(id, sheetName) {
    await this.page.goto(`/?demo=${id}`);
    await this.waitForFields();
    if (sheetName) await this.page.getByRole('tab', { name: sheetName, exact: true }).click();
    await this.waitForChart();
    await this.setMiddlePanelWidth();
  }

  /**
   * Drag the Properties divider so the middle panel is `width` px wide. The default
   * (15% ≈ 180px at the recording viewport) truncates chips in filter cards and the
   * Color shelf down to their icon.
   */
  async setMiddlePanelWidth(width = MIDDLE_PANEL_PX) {
    const propertiesHandle = this.page.getByRole('separator', { name: 'Resize Properties panel' });
    const fieldsHandle = await this.page.getByRole('separator', { name: 'Resize Fields panel' }).boundingBox();
    const handle = await propertiesHandle.boundingBox();
    if (!fieldsHandle || !handle) throw new Error('Panel dividers not found');
    const current = handle.x - (fieldsHandle.x + fieldsHandle.width);
    // Grab above the centre: the handle's collapse button sits in the middle.
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height * 0.25;
    // hover() waits until nothing covers the handle: a menu that closes does so for a moment.
    await propertiesHandle.hover({ position: { x: handle.width / 2, y: handle.height * 0.25 } });
    await this.page.mouse.down();
    await this.page.mouse.move(x + (width - current), y, { steps: 10 });
    await this.page.mouse.up();
  }

  /** Wait until the Fields panel lists the connected table's columns. */
  async waitForFields() {
    await this.page.locator('.field-chip').first().waitFor();
  }

  /** Wait until a table is on screen, which is what discrete fields alone give. */
  async waitForTable() {
    await this.page.locator('[data-table-cell-id]').first().waitFor();
  }

  /** Wait until an Observable Plot chart is on screen. */
  async waitForChart() {
    await this.page.locator('svg[class^="plot"]').first().waitFor({ timeout: 15000 });
  }
}

module.exports = { Director };
