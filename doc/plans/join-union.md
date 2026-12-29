# Combining JOIN and UNION

**Status:** the small first version below is built. All five steps are done.
**Last updated:** 2026-12-27

## First version

The use case (from the user, 2026-12-27): two ClickHouse databases with the same
tables. Select a table in the first one, join another table on common columns, then
add the second database. Both databases, each with its own joined tables, are in the
analysis and can be told apart by `_source_database`.

```sql
SELECT ..., 'db1' AS _source_database FROM db1.a LEFT JOIN db1.b ON <keys>
UNION ALL
SELECT ..., 'db2' AS _source_database FROM db2.a LEFT JOIN db2.b ON <keys>
```

It is the [proposal](#proposal-join-inside-each-branch) with one simplification: every
added database must have the joined tables and their key columns. If something is
missing, the database is not added and the message names it. Not included: "joins 1/2"
badges, NULL columns for missing joined tables, and the shared-dimension switch.

Columns other than the keys may still differ between the databases. They follow
today's union rules, see findings 1 and 2.

### Steps

1. **Unmatched rows (done):** ClickHouse now returns NULL for them, see finding 4.
2. **Backend queries (done):** a virtual table with `mode: 'union'` can also carry
   `joined_tables`. Every union source then repeats the joins in its own database, with
   fields named `table.column`, for normal, CDF and box plot queries
   (`UnionQueryBuilder`). A union table with another name than the primary table is
   rejected. Nothing in the interface sends such a request yet. Two fixes came with it,
   for joins without a union too: a CDF left out the join and failed, and a box plot
   read a column from the primary table when both tables had a column of that name.
3. **Field statistics and distinct counts (done):** Quick View and the distinct count
   read a field from its own table in every database of the union
   (`databases_with_column`); a database that lacks the column is left out. Filter value
   lists do the same since step 2. Fixed on the way, for plain unions too: the count of
   `_source_database` left out the primary table's database, and the count of
   `_source_table` counted the same table name once per database.
4. **Interface (done):** joins stay active when the primary table of another database
   is added (`joinsApplyToUnion`), without a confirmation. Before the add, the
   merged-columns request checks that the database has the joined tables and their key
   columns; if not, nothing is added and a notice names what is missing. Saved files
   keep the joins together with the unions. A union table with another name still turns
   the joins off, after the confirmation. Fixed on the way, for joins without a union
   too: a chart with `_source_database` or `_source_table` failed.
5. **User manual (done):** "Joins together with unions" in `docs/advanced/joins.md`
   replaces "Joins and unions don't combine".

Known limits after step 4:

- Adding a join while another database is already unioned is not checked beforehand.
  If that database lacks the table, the Data Source card shows the error and the join
  has to be removed again (read from the code, not tried).
- Joins that are inactive when a file is saved are not saved with it.
- Calculated columns and bins made before a join stop working after it when a column
  name starts with its table's name and a dot (`orders.items.price` in table `orders`).
  Decided on 2026-12-27: no special handling, this naming is particular to one kind of
  dataset. Create the bins again while the join is active.

Until then: a view with the same name in each database that contains the join, and a
union of the two views.

## Question

DataSlicer supports joins and unions, but not both in one selection. Is that a
SQL limitation or our design?

## Answer: our design

SQL allows either order:

```sql
-- join inside each branch
SELECT ... FROM db_a.orders o LEFT JOIN db_a.customers c ON ...
UNION ALL
SELECT ... FROM db_b.orders o LEFT JOIN db_b.customers c ON ...

-- union first, then join
SELECT ... FROM (SELECT * FROM a UNION ALL SELECT * FROM b) u
LEFT JOIN customers c ON ...
```

What rules it out today:

- `VirtualTableDefinition.mode` is `'join' | 'union'`, although it carries both
  `joined_tables` and `union_tables`.
- `UnionQueryBuilder` (`backend/services/query_components/union/union_query_builder.py`)
  sets `virtual_table = None` on each branch, so branches are single-table.
- Join mode names fields `table.column`, union mode plain `column`. Union column
  alignment, NULL filling and filter scoping work on the plain names.
- It is enforced on purpose: commit `28173d2f` added the confirm dialog on the
  first union and the greyed-out join rows. See
  [docs/advanced/joins.md](../../docs/advanced/joins.md).

## Proposal: join inside each branch

Joins are defined once, on the primary table, and applied to every union source.
The use case is one schema per tenant or region: each database joins its own
`orders` to its own `customers`, then the results are stacked. This also avoids
matching one tenant's `customer_id` against another tenant's customer, which
"union, then join" can do unless the source is part of the join key.

First version: joins stay active only when all union members have the primary's
table name. Otherwise keep today's behaviour (joins greyed out).

### Missing keys or tables

Key columns do **not** have to exist in every source. Rows should always be
kept; today's union rules do not do that, see
[Findings from the code check](#findings-from-the-code-check).

| In a union source | Result for its rows |
|---|---|
| Both key columns and the joined table exist | Normal left join |
| `orders` has no `customer_id` | `customers.*` is NULL |
| No `customers` table, or it lacks the key | `customers.*` is NULL |
| An earlier join in the chain failed (`customers` for `regions`) | `regions.*` is NULL too |

Keys must exist in the primary and joined table when the join is defined, as
today. Other sources are matched by name; a differently named column counts as
missing.

### GUI

```
Selected Tables
  P  prod_us.orders
  J  └ customers      on customer_id
  J     └ regions     on region_id · via customers

  U  prod_eu.orders          joins 2/2
  U  prod_ap.orders          joins 1/2  ⚠
```

- Join rows stay active and the link icon stays enabled after adding a union.
- Union rows do not repeat the joined tables. The badge says how many joins that
  source can satisfy; hover (or expand) shows what is missing.
- No join icon on union rows: joins do not differ per source.
- Drop the "adding a union deactivates your joins" confirmation for the
  supported case.
- Field names stay `table.column`, without a database prefix, next to
  `_source_database` and `_source_table`. Adding a union no longer renames
  fields or invalidates the chart.
- Add union (and ⊞, add database) adds only the primary's counterparts; joined
  tables follow automatically.
- With joins defined, a union table with another name is disabled in the picker,
  with a tooltip giving the reason. This applies to adding it in the supported
  case; how to treat existing mixed selections is the fallback above.
- Rewrite "Joins and unions don't combine" in `docs/advanced/joins.md`.

### Implementation work

A medium-sized feature that starts with a refactor:

1. Field naming: `prod_us.orders` and `prod_eu.orders` both expose `orders.amount`.
2. Branches keep the joins and resolve them in their own database.
3. NULL columns for joins a source cannot satisfy.
4. Column discovery, NULL filling and filter scoping across several tables per
   branch.
5. Filter value lists, field stats and the frontend's handling of `mode`.

### Findings from the code check

Checked against the code on 2026-12-27. Points 1 to 3 were confirmed by generating
the SQL of plain unions, point 4 on ClickHouse 23.7.

1. **Sources can drop out of the result.** `UnionQueryBuilder` skips a source that
   has none of the table-specific fields in the chart, or none of its measures. A
   count by `customers.segment` would lose all `orders` of a source without
   `customers`, instead of showing them as NULL.
2. **Filters keep them instead.** A filter on a column a source lacks is ignored for
   that source (`filter_scoping.py`; only filters that exclude NULLs drop it).
   `customers.segment = 'retail'` would keep every order of a source without
   `customers`.
3. **A missing table makes the query fail.** `_get_table_columns` returns an empty
   result when the lookup fails, and empty means "assume all columns exist". The
   "joins 1/2" badge and the NULL columns need a separate "table missing" state.
4. **Unmatched rows were not NULL on ClickHouse (fixed).** Its default,
   `join_use_nulls = 0`, fills them with `0`, an empty string or 1970-01-01 unless the
   column is Nullable. This made averages and minimums of joined fields wrong. The
   connector now sets `join_use_nulls` and `cast_keep_nullable`; without the second one,
   casts of joined fields (`INT(...)`, changed column types) would fail on the NULLs. A
   user with `readonly = 1` cannot change settings and keeps the old behaviour, with a
   warning in the log. Both settings are sent only with queries that contain an outer
   join, `cast_keep_nullable` only if there is a cast to a type that is not Nullable (Dec 29, 2026): ClickHouse
   applies them inside views too, and a view with a JOIN then fails with code 80 if they
   make one of its columns Nullable (an outer join, or a cast of a Nullable column). If
   that happens, the query runs again with fewer settings; without `join_use_nulls` its
   unmatched rows are not NULL.
5. **The first version is for ClickHouse only.** It needs the same table name in
   several databases, and the other connections offer at most one. It also excludes
   unions of differently named tables, such as `dlFdSchedData` and `ulFdSchedData`.

## What SQL can do that the proposal cannot

| Case | Example |
|---|---|
| Different joins per branch | `prod_us` joins `customers`, `prod_eu` joins `clients` |
| One shared dimension from one database | all `orders` against `master.customers` |
| Union only on the joined side | `orders` against `customers_2025 ∪ customers_2026` |
| Differently named primary tables with joins | `orders_2025 ∪ orders_2026` |
| Differently named columns | `customer_id` here, `cust_id` there |

The shared dimension is the most likely one to matter. It could be a switch on
the join row ("from each source" / "always from `prod_us`") and needs both
databases reachable in one query, as on a single ClickHouse server. The name
mismatches would need a mapping UI; wait for a real need. A database view covers
the rest.

### Limits of the join model that exist regardless

- The UI creates left joins only (the backend also accepts inner, right, full).
- The same table cannot usefully be joined twice (billing and shipping customer):
  `table_context_builder.py` keys tables by `table_name`. Read from the code,
  not tried.
- Join conditions are key pairs, so no range conditions such as
  `date BETWEEN valid_from AND valid_to`.

Limits of unions, found while testing steps 2 and 3:

- "Value at maximum/minimum" (`arg_max`, `arg_min`) of a text field is empty in any
  ClickHouse union, because union measures are cast to numbers.
- In a union without joins, the distinct count of a field reads only the primary table.

## Comparison: Tableau

Tableau cannot union tables from different databases
([Union Your Data](https://help.tableau.com/current/pro/desktop/en-us/union.htm)),
and a join in its physical layer applies to the union result, not to each branch.
The example above needs Custom SQL with the joins repeated per branch (or Tableau
Prep, or a database view).

## Open decisions

- Should a source without the joined table keep its rows in charts and under filters
  on that table (findings 1 and 2)?
