# Field basics

Every column of your data is a field. Two questions decide what a field does in a chart: is it a measure or a dimension, and is it discrete or continuous?

## Measures and dimensions

<video src="../assets/snippets/basics-measures-dimensions.webm" poster="../assets/snippets/basics-measures-dimensions.png" controls loop muted playsinline width="100%"></video>

- A **dimension** describes a row: a region, a date, a name. In a chart it sorts the rows into groups.
- A **measure** is a value, usually a number, that is summarised for each group: as a sum, an average, the largest value and so on.

Numbers start as measures. Only a whole number with few different values, such as a year or a rating, starts as a dimension. Not every other number should stay a measure: nobody wants the sum of a longitude or of a postcode. To change what a field is, right-click it in **Fields** (on a tablet: double-tap it) and choose **Dimension** or **Measure**. [More about field types](../building-charts/field-types.md)

## Discrete and continuous

<video src="../assets/snippets/basics-discrete-continuous.webm" poster="../assets/snippets/basics-discrete-continuous.png" controls loop muted playsinline width="100%"></video>

- A **discrete** field gives every value a box of its own, and all boxes are equally wide. Its symbol in **Fields** is blue, and so is the field once it is on an axis.
- A **continuous** field puts its values on a scale, like a ruler, so distances mean something. It is shown in green in the same places.

Text as a dimension can only be discrete. Dates and numbers can be both: right-click the field (on a tablet: double-tap it) and choose **Discrete** or **Continuous**. [More about discrete and continuous](../building-charts/field-types.md#discrete-vs-continuous)
