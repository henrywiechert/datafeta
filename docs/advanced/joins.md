# Joins & Unions

DataSlicer can combine data from multiple tables before visualizing it, using joins (for related tables in the same database) or unions (for appending rows from multiple tables or databases). Both work together when you union the same table from several databases.

New to this? [Combine tables](../combining-tables/index.md) shows both in short clips.

---

## Table Joins

A join merges tables **horizontally** — matching rows of your primary table with rows of a related table on a common key. Joins work between tables of the same database, for ClickHouse, SQLite, Kaggle and InfluxDB sources, and between uploaded files (CSV, Parquet, JSON, Excel — including the sheets, sections and record types of one file).

**Steps:**

1. Select a table in the **Data Source** card. It becomes the primary table, marked **P** in **Selected Tables**.
2. Click the link icon on the primary table's row, next to its bin. A **Join table…** list opens below the primary. Tables that DataSlicer recognises as related (from key naming such as `customer_id` → `customers`) are listed first, under **Suggested**. Tables of workbook sheets, JSON sections and record types are named after the part, so `customer_id` in sheet `orders` suggests sheet `customers`. When such tables hold several files, the join also matches `_source_file`, so rows of different files never join — see [Several files of the same kind](../reference/data-sources.md#several-files-of-the-same-kind).
3. Pick a suggested table to join it. It appears under the primary with a **J** badge and the key it joins on, e.g. *on customer_id*. A table joined through another joined table says so: *on region_id · via customers*.

Joins are **left joins**: every row of the primary table is kept, and the joined table's columns are empty where no row matches. Hover the **J** badge to see this. The one exception is *one → one* under **Rows**, see [Defining relationships yourself](#defining-relationships-yourself).

!!! note "ClickHouse users with read-only access"
    If your ClickHouse user is not allowed to change settings (`readonly = 1`), the server fills these columns with `0`, an empty text or 1970-01-01 instead, and averages and minimums include those values. Ask your administrator to set `join_use_nulls = 1` for the user.

    Columns are also filled this way when one of the joined tables is a ClickHouse view that contains an outer join itself.

Fields of the joined tables now appear in the Fields panel, named `table.column` — the primary table's columns get the prefix too.

### Defining relationships yourself

If the table you need is not suggested, pick it from **Other tables — define keys first** in the same list. A small **Join key** popover opens: pick the key column of your primary table and the matching column of the new table, then click **Save** and the table is joined. For a composite key, add more pairs with **+ Key column**. **Rows** says how rows match (*many → one* means many primary rows share one row of the joined table). DataSlicer checks the key and warns in two cases:

- **Rows are left out:** with *many → one* and *one → one*, the joined table must have one row per key. Its rows with a repeated key are left out of the join. With *one → one*, the same goes for the primary table: its rows with a repeated key are left out, too.
- **Rows are multiplied:** with *one → many* and *many → many*, every match is joined. If the key repeats in both tables, each row counts several times, so sums and counts are too high and queries are slow. A warning sign on the **J** row shows this as well. Add a key column that tells the rows apart, for example the slot in addition to the frame.

To change the key of a table that is already joined, click the key icon on its **J** row; the same popover opens with the current key filled in.

Saving a key switches the table relationships from automatic detection to **manual**; the relationships DataSlicer had detected are kept. To review or edit all relationships at once, click **Manage relationships** in the Data Source header: each relationship is a pair of tables, its key column pairs and its row cardinality. Switch back to **Auto** there to return to automatic detection (your manual relationships are dropped).

### Joins together with unions

Joins and unions work together in one case: you union **the same table from other databases** (ClickHouse). Each database then joins its own tables, and the results are stacked. This is made for databases that share a schema — one per tenant, per region or per release.

**Steps:**

1. Select the primary table and join the related tables as described above, for example `prod_us.orders` with `customers`.
2. Add the same table from another database: stage the database and press ⊞ (see [Adding a whole database at once](#adding-a-whole-database-at-once-clickhouse)), or pick `orders` of that database in the table picker.

```
Selected Tables
  P  prod_us.orders
  J  └ customers      on customer_id
  U  prod_eu.orders
```

The **J** rows stay active and are not repeated under the **U** row: the joins are the same for every database. Fields keep their `table.column` names, so charts you have already built stay valid and now include the rows of all databases. Put `_source_database` on Color or an axis, or filter on it, to tell the databases apart.

Rows are matched within their own database only: an order from `prod_eu` is joined to a customer from `prod_eu`, never to a customer from `prod_us` that happens to have the same key.

**What the added database needs:** every joined table, with the key columns of its join. If a table or a key column is missing, the database is not added, and a short notice under the picker names what is missing — hover it for the full list. Other columns may differ between the databases, as in any union.

**Any other union table turns the joins off.** If you add a union table with a different name, or tables from files, the joins become inactive: their **J** rows turn grey with a dashed badge, the link icon is disabled, and the joined columns leave the Fields panel. The primary table's columns also lose their `table.` prefix, so fields already on the chart become invalid — which is why DataSlicer asks you to confirm first. Remove those union tables again and the joins come back as they were.

---

## Unions

A union stacks tables **vertically** — appending the rows of one table to those of another. The tables must have compatible columns and belong to the same connection. They can be in different databases of a ClickHouse server.

**Steps:**

1. Select the first table in the **Data Source** card.
2. Choose the table to add:
    - **Files and SQLite:** pick it beside **Union**. With files, add one that is not loaded yet with **Add more files** in the header of the card. A SQLite connection has no such button.
    - **ClickHouse:** pick the database, then the table.
3. Click **+**. The table appears in **Selected Tables** with a **U** badge.

DataSlicer maps columns by name. Columns that exist in only one table are empty in the rows of the other. The fields `_source_table` and `_source_database` tell where a row comes from.

### Adding a whole database at once (ClickHouse)

When your databases share a schema — one per tenant, per region or per release —
you usually want *the same tables* from another database. The Data Source card's
database row has two buttons for this. Pick a database from the dropdown first:
choosing one stages it and does nothing on its own.

| Button | What it does |
|--------|--------------|
| ⇄ | **Switch**: keep the tables you have and read them from the staged database instead. |
| ⊞ | **Add**: keep what you have *and* append the same tables from the staged database as unions. |

So with `prod_us.orders` and `prod_us.events` selected, staging `prod_eu` and
pressing ⊞ adds `prod_eu.orders` and `prod_eu.events` in one click. Hover either
button before clicking and the tooltip tells you exactly what it will do —
including how many tables it will add and any that the staged database does not
have. If a button is greyed out, its tooltip says why.

Tables that came over simply appear in **Selected Tables**. If any could not —
because the database does not have them — a short badge says so under the picker
and then fades; remove anything you did not want from Selected Tables.

Two things worth knowing:

- Only tables whose names match are added. Anything without a counterpart in the
  staged database is skipped and named in the summary.
- Once you have combined tables from more than one database, ⇄ is unavailable —
  there is no single database left to switch to. Remove the extra tables from
  **Selected Tables** to get it back.

Joined tables are not added as unions. If tables are joined to your primary table,
the added database joins its own tables of the same names — see
[Joins together with unions](#joins-together-with-unions).

### Removing the primary table

The primary table is the one marked **P**. Removing it clears the *whole*
selection — every unioned and joined table goes with it, along with detected
relationships — so DataSlicer asks first and tells you what you are about to
lose. Fields already placed on the axes are marked invalid either way.

### Removing a database again

In **Selected Tables**, rows belonging to another database carry two icons: the
usual bin removes that one table, and the brush beside it removes *every* table
of that database at once. It asks for confirmation first and lists what it is
about to drop.

The brush does not appear on rows of your primary table's own database — losing
those would clear the primary and reset your joins and relationships with it —
nor on a database contributing only one table, where the bin already does the
job.

To pick tables by a name pattern across many databases instead, use **Add by
pattern** in the Data Source header.

---

## Removing joins / unions

In **Selected Tables**, click the bin icon on a **J** (join) or **U** (union) row.
