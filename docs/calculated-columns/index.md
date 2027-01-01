# Calculate new columns

You can make new columns out of the ones you have: a ratio, a group, a range. They are called **virtual columns** in the app. Your data itself does not change.

## Write a formula

<video src="../assets/snippets/calculate-column.webm" poster="../assets/snippets/calculate-column.png" controls loop muted playsinline width="100%"></video>

1. In **Fields**, click **+** beside **Virtual Columns**.
2. Enter a name. It can have letters, numbers and underscores.
3. Write the formula. **Insert column** adds the name of a column for you.
4. Click **Create**. If something is wrong with the formula, a message tells you what.

Column names with spaces or special characters need double quotes, as in `"Bill length (mm)"`. The new column is marked with **ƒ** and starts as a discrete dimension. Right-click it (on a tablet: double-tap it) to change that. A number or a date can for example become **Continuous**. [What a formula can contain](../advanced/virtual-columns.md#sql-expressions)

## Sort rows into groups

With **CASE** you give each row a group, depending on its values. The first condition that is true counts:

```sql
CASE
  WHEN "Body mass (g)" < 3500 THEN 'light'
  WHEN "Body mass (g)" < 4500 THEN 'medium'
  ELSE 'heavy'
END
```

Text goes in single quotes. Combine conditions with **AND** and **OR**. Drag the new column to **Color** or to an axis to compare the groups. [More examples](../advanced/virtual-columns.md#sql-expressions)

## Make bins of a number

<video src="../assets/snippets/create-bins.webm" poster="../assets/snippets/create-bins.png" controls loop muted playsinline width="100%"></video>

1. Right-click a number in **Fields** (on a tablet: double-tap it) and choose **Create Bins…**.
2. Choose the width. The preview shows how the rows spread.
3. Click **Create** and drag the bins to the **X axis**.

With a count on the **Y axis**, this is a histogram. For a count, right-click any measure and choose **Aggregation**, then **count**. [More about bins](../advanced/virtual-columns.md#numeric-binning)

## Group dates

Dates need no formula. Right-click a date field (on a tablet: double-tap it):

- **Timeline Parts** puts the dates into steps along the time, such as every month of every year.
- **Distinct Parts** puts the same part of all dates together, such as all Mondays.

[See it in a clip](../building-charts/index.md#show-a-trend-over-time)

## Change or remove a column

Click the column under **Virtual Columns** to change its formula. To remove it, point at it and click the **×** on its right. Both apply to all sheets that use the column.

If a chart stays empty and **Query** turns red, a column that the formula uses may be missing in the data. Open the virtual column and save it again: the message tells you which one. It does not report a name in double quotes without a space, which then counts as text. Check those yourself.
