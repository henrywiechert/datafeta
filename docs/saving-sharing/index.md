# Save and share

Save your work to continue later, and send it to others as a link or a file. What is saved is how your charts are made, on all sheets, not the data itself.

## Save your work

<video src="../assets/snippets/save-snapshot.webm" poster="../assets/snippets/save-snapshot.png" controls loop muted playsinline width="100%"></video>

1. Open **File** at the top left and choose **Save**.
2. Enter a name and, if you like, a folder.
3. Click **Save**.

The name now stands at the bottom right. A **•** in front of it means that there are changes you haven't saved. **Save** again, or press **Ctrl+S** (**⌘S** on a Mac), updates the same snapshot. To keep both versions, choose **Save As…**. [More about snapshots](snapshots.md)

If the menu has no **Save**, this server does not store new work. Use a file instead, see [Save to a file](#save-to-a-file).

## Open saved work

<video src="../assets/snippets/open-snapshot.webm" poster="../assets/snippets/open-snapshot.png" controls loop muted playsinline width="100%"></video>

1. Click **Saved Configurations…** on the start page, or choose it in the **File** menu.
2. Open the folder and click **Load**, the first button beside the name.

DataSlicer connects to the same data source again. Passwords and uploaded files are not saved, so it asks for them. Work on a [sample dataset](../getting-started/connecting-data.md#sample-datasets) opens without asking. [More about loading](snapshots.md#loading-a-snapshot)

## Share a link

<video src="../assets/snippets/share-link.webm" poster="../assets/snippets/share-link.png" controls loop muted playsinline width="100%"></video>

1. Open **File** and choose **Share…**.
2. Click **Copy link** and send the link.

If you have unsaved changes, **Save & share** saves them first. Work that was never saved gets **Save as snapshot…** instead. If the menu has no **Share…**, this server gives out no links. The link always opens the last saved version, so others also see what you save later. They need access to this DataSlicer and to the data. [More about links](url-sharing.md)

## Save to a file

1. Open **File** and choose **Export to File…**.
2. Enter a name. Chrome and Edge also ask for the place. Other browsers put the file with your downloads.

To open it again, here or in another DataSlicer, choose **Import from File…** in the same menu. If you are not connected yet, click **Import Config from File…** on the start page. A file is a copy: later changes do not reach the people you sent it to. [More about files](export-import.md)

On a server that stores no work at all, the two menu items are called **Save Configuration** and **Load Configuration**.

## Use the same charts with other data

When you open saved work, DataSlicer shows the connection before it loads the data, unless the work uses a sample dataset. There you can choose another file or database with the same columns, for example the figures of the next month. [More about swapping the data](export-import.md#swapping-the-data-source-same-schema)
