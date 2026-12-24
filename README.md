# Nale

Nale is a simple global chat page. Everybody who opens it writes in the same room, and every message appears on all screens at once. It is a plain web page (HTML, CSS and JavaScript) that keeps its messages in a Firebase Realtime Database.

Open it: https://mjakamwise.github.io/Nale/

## What it does

- Join with a name, read the newest 300 messages and write your own.
- Pick a person in the list to see only their messages.
- Nobody can take a name while it is in use. It is free again after logging out, or about three minutes after the page was closed.
- Works on a computer and on a phone, in a dark and a light theme.

There are no accounts: names are not checked, everybody can read the chat, and a message cannot be taken back. Only the owner of the database can delete messages, in the Firebase console.

## Start it on your computer

There is nothing to install or build. Start a small web server in this folder and open http://localhost:8000 in a browser:

```
python3 -m http.server 8000
```

The page then uses the database that is set in `nale.js`, so what you write is seen by everybody in that chat. To try things out, use a database of your own.

## Use a database of your own

1. Create a project in the [Firebase console](https://console.firebase.google.com) and add a Realtime Database to it.
2. Add a web app to the project, and copy its configuration into `firebaseConfig` at the top of `nale.js`.
3. Publish the rules (next step).

## Database rules

`database.rules.json` decides who can read and write what. In the Firebase console open **Realtime Database > Rules**, replace everything there with the content of this file, and press **Publish**. Nothing else has to be switched on.

This chat and the [3D smart home](https://github.com/MjakaMwise/Smart-Home-Three-JS-Project) share one database, so both repos hold the same rules file. If you change it, change it in both and publish it again.

## Tests

The tests start the Firebase emulator on your computer and never touch a real database. They need Node.js 20 or newer, Java 21 or newer, and an internet connection.

```
cd tests
npm install
npx playwright install chromium
npm test
```

## Put it online

Upload the folder as it is to any web host. On GitHub: **Settings > Pages > Deploy from a branch**, branch `main`, folder `/ (root)`.
