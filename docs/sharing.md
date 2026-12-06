---
description: "Share a Technologia library through a link over WebRTC, export a library or a category to a JSON file, import a file, and learn where the data lives."
---

# Sharing and files

## Where the data lives

--8<-- "README.md:data"

## Share a library

1. Click **Share** in the sidebar.
2. Click **Make a link**.
3. Click **Copy link** and send the link to the other people.

Everyone who opens the link sees the whole library and can change it. The
button shows how many other people are connected.

When you open a share link, the app asks before it joins. If you agree, the
app saves the library on your device next to your own libraries. You keep
that copy when the sharing stops.

To stop, click the button again and click **Stop sharing**. The app makes a
new link each time you start sharing, so an old link stops working.

The link holds a key. The browsers use the key to encrypt the messages that
go through the signaling server. The app removes the key from the address bar
when it reads the link. Give the link only to people who may change the
library.

## Export to a file

- To export the open library, open the library menu and choose **Export to a
  file**.
- To export one category, open the menu of the category and choose **Export
  to a file**.

Each command writes one JSON file. [File format](file-format.md) describes
it.

## Import from a file

Open the library menu and choose **Import from a file…**. The app adds the
content of the file to the open library.

A category or label in the file replaces the one with the same id. If you
import an old export, the app removes the nodes that you added to those
categories after the export. Categories and labels with new ids are added.

The import fails when a field is missing or has the wrong type, and the
library stays as it was.
