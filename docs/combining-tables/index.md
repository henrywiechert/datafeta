# Combine tables

There are two ways to combine tables. A **join** adds columns: it looks up matching rows in a second table, such as the name of an airline for its code. A **union** adds rows: it stacks tables with the same columns, such as one file per year.

## Add columns from another table

<video src="../assets/snippets/join-tables.webm" poster="../assets/snippets/join-tables.png" controls loop muted playsinline width="100%"></video>

1. In **Selected Tables**, click the link icon beside your table.
2. Choose the other table.
3. Choose the column that both tables share, once for each table.
4. Click **Save**.

The fields of both tables are now in **Fields**, with the table's name in front. A table listed under **Suggested** is joined at once, because DataSlicer has recognised the shared column. All rows of your first table stay, also those without a match. [More about joins](../advanced/joins.md#table-joins)

## Add rows from another table

<video src="../assets/snippets/union-tables.webm" poster="../assets/snippets/union-tables.png" controls loop muted playsinline width="100%"></video>

1. Beside **Union**, choose the second table.
2. Click **+**.

Charts you have already made include the new rows at once. To tell the tables apart, drag **_source_table** to **Color** or to an axis (on a tablet: tap it and choose the place). Columns that only one table has stay empty for the rows of the other.

With ClickHouse, choose the database and the table instead, and click **+**. You can also add the same tables of a whole database in one step. [More about unions](../advanced/joins.md#unions)

## Load another file

Both tables have to be in the same connection. To add a file to the ones you have loaded, click **Add more files** in the header of **Data Source**. You can then join it or stack it as above.

## Choose the right shared column

The shared column should have each value only once in the second table, like the code in a list of airlines. When you have chosen the columns, a note below them tells you whether that is so:

- **Keys unique:** all is well, each row has at most one match.
- **Keys repeat:** DataSlicer cannot tell which row of the second table you mean, and leaves those rows out. Click **+ Key column** and add another shared column that tells the rows apart, such as the date.

If you want every match instead, change **Rows**. If the values repeat in both tables, rows are then counted several times and sums are too high. A warning sign beside the joined table reminds you. Choose *one → one* only if the values repeat in neither table: rows of your first table with a repeated value are then left out as well. To change the columns later, click the key icon there. [More about join keys](../advanced/joins.md#defining-relationships-yourself)

## Remove a table

Click the bin beside the table in **Selected Tables**. The first table, marked **P**, carries the others: if you remove it, they all go, so DataSlicer asks first.
