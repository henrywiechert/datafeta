# Export & Import Configuration

In addition to server-side snapshots, you can export your visualization configuration as a local JSON file and import it on any DataSlicer instance.

---

## Exporting to a file

1. Open the **File** menu and choose **Export to File…** (**Save Configuration** on a server without snapshots).
2. Choose a name and a place, if your browser asks for them. The `.json` file contains the full configuration: data source details, field assignments, filters, properties, and all sheets. Passwords and the data itself are not in it.

This is useful for:

- Backing up a configuration locally
- Sharing a configuration with a colleague who is on a different DataSlicer instance
- Checking a configuration into version control

---

## Importing from a file

1. On the **Data Sources** page, click **Import Config from File…**, or choose **Import from File…** (**Load Configuration** on a server without snapshots) in the **File** menu. If you are connected, DataSlicer asks before it leaves the current data source.
2. Select the `.json` file exported previously.
3. DataSlicer reads the configuration and pre-fills the connection form and all visualization settings.
4. Click **Connect** to apply it.

### Swapping the data source (same schema)

When reconnecting to a saved configuration, you can keep all sheet layouts and table selections while pointing at different data:

- **ClickHouse:** check **Same schema — swap database only**, change the database if needed, then connect. Table names must exist in the new database.
- **CSV / file:** pick the data files (several at once if the view was built on several), then connect. Joins, unions and the selected tables are restored when the files provide the saved tables. Tables of workbook sheets, JSON sections and record types are named after the part, not the file, so a saved view also works with differently named files of the same kind — the saved sheets, sections or record types are loaded from each file that has them. For a single-table file under another name, check **Same schema — swap file only**; column headers must match.
- **InfluxDB:** change the **Database** (or click **List databases** and pick one), and optionally click **Load measurements** to change which measurements are loaded, or change the **Time range**. The saved choices are preselected. The measurements your sheets use must exist in the new database.

After connecting, a **Schema check** dialog appears only if referenced columns (or joined tables) are missing in the new source.

While exploring, turn on the keep-tables toggle (swap icon next to the ClickHouse database picker) to change the database without clearing your table selection.

---

## Difference from Snapshots

| | Export/Import | Snapshots |
|---|---|---|
| Storage | Your local file system | DataSlicer server |
| Sharing | Send the file manually | Share via URL or gallery |
| Works offline | Yes | Requires server access |
| Appears in gallery | No | Yes |
