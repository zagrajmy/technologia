---
description: "Share a Technologia library through a link over WebRTC, export a library or a category to a JSON file, import a file, and learn where the data lives."
---

# Sharing and files

## Where the data lives

<!-- --8<-- [start:data] -->

A library lives in the browser's IndexedDB, and in the files you export. A
site that runs the save service can also keep a copy. Shared changes travel between browsers over WebRTC.

WebRTC needs a signaling server so that two browsers can find each other. The
server passes connection messages and stores nothing. An invite link works while
at least one person has the library open and shared.

A site can also run the save service, which is optional. The app then shows a
**Log in** button. The service knows an owner by a passkey and keeps no login name,
no email and no password. An owner can take a public
[nickname](guide.md#take-a-public-nickname), which logs nobody in. The service
keeps the public key of each passkey in a PostgreSQL database, with the label
that the owner gives it. A new owner gets recovery codes, and one code logs the
owner in when the passkey is lost. The service keeps only the hash of a code.
A logged-in owner saves a library to the service and
loads it on another device. The owner can turn on a view link, which shows the
saved library to everyone who has the link. The service keeps a saved library
as its export file, not encrypted. Without the service the app shows no login, and everything else works.
<!-- --8<-- [end:data] -->

## Share a library

1. Click **Share** in the bar over the canvas.
2. Click **Make an invite link**.
3. Click **Copy link** and send the link to the other people.

Everyone who opens the link sees the whole library and can change it. The
button shows how many other people are connected.

When you open an invite link, the app asks before it joins. If you agree, the
app saves the library on your device next to your own libraries. You keep
that copy when the sharing stops.

To stop, click the button again and click **Stop sharing**. This disconnects
only your device. The people who joined stay connected to each other. The old
link still works while one of them has the library open, and anyone who opens
it joins them and gets the library. The next time you start sharing, the app
makes a new link.

The link holds a key. The browsers use the key to encrypt the messages that
go through the signaling server. The app removes the key from the address bar
when it reads the link. Give the link only to people who may change the
library.

## Show a library without sharing it

The **Share** panel also makes a view link, when the site runs a save
service. A view link shows the online copy of the library, and nobody can change
the library through it. Read
[Show an online copy with a view link](guide.md#show-an-online-copy-with-a-view-link).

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

A category, a label, a text or a saved theme in the file replaces the one with the same id. If you
import an old export, the app removes the nodes that you added to those
categories after the export. Categories, labels, texts and saved themes with new ids are added. A theme in
the file replaces the theme of the library.
An export of a whole library also holds its theme and its saved themes.

The import fails when a field is missing or has the wrong type, and the
library stays as it was.
