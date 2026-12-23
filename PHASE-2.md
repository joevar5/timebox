# Phase 2: sign in and see your tasks on every device

**Status:** planned, not built yet.

## The goal

Sign in with Google on your laptop and your phone, and see the same tasks on both. Add a task on one and it appears on the other within seconds.

Signing in stays optional. Without it, Timebox works exactly as it does today.

## Today and after phase 2

| | Today | After phase 2 |
|---|---|---|
| Where tasks are saved | In one browser | In your account, with a copy on each device |
| Laptop and phone | Separate lists | Same list |
| Clearing browser data | Deletes your tasks | They come back when you sign in |
| Sending all tasks to Google Calendar | Download a file and import it | One click, after you allow it |
| Sending all tasks to Teams / Outlook | Download a file and import it | No change |

## What Firebase does

Firebase is a Google service that gives an app sign-in and a database, so we don't have to run a server. We use two parts:

- **Authentication** is the front door. It opens Google's sign-in window and tells the app who you are. Timebox never sees your password.
- **Firestore** is the storage room. It keeps your tasks and sends changes to your other devices.

The website stays on GitHub Pages at the same address.

```
Laptop ──┐                                         ┌── Phone
         ├── sign in ──> Firebase Authentication <─┤
         └── tasks <───> Firestore database <──────┘
```

### Example

1. You add "Call the bank, 3 pm" on your laptop.
2. The app saves it on the laptop and sends it to Firestore.
3. Firestore sends it to your phone.
4. If the phone is offline, it catches up when it reconnects.

## Keeping tasks private

Each person's tasks sit in their own folder, and a rule in the database guards it:

```
match /users/{userId}/tasks/{taskId} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
```

In plain words: you can only open a folder if you are signed in as its owner.

- **Safe to have in this public repo:** the Firebase config and the Google client ID. They identify the app and don't give access to anyone's tasks.
- **Never put in this repo:** a client secret, a service account key or any private key file.
- **Worth knowing:** the owner of the Firebase project can technically see stored tasks. The privacy page must say so.

## Cost

The plan is to stay on Firebase's free plan, which doesn't need a card. It allows about 50,000 reads and 20,000 writes a day and 1 GB of storage, shared by everyone who uses the app. That should cover roughly 50 people using it every day (an estimate). If a limit is reached, syncing stops until it resets, and there is no bill.

Check the [current limits](https://firebase.google.com/pricing) before opening the app to many people.

## The plan

### Step 1: set up Firebase (project owner)

- [ ] Create a project in the [Firebase console](https://console.firebase.google.com), without adding a card
- [ ] Authentication: turn on Google sign-in
- [ ] Authentication settings: add `timebox.joel-varghese.top` and `localhost` as authorized domains
- [ ] Firestore: create a database in production mode. The location can't be changed later
- [ ] Project settings: add a web app and copy its `firebaseConfig`

### Step 2: sign in

- [ ] Add "Sign in with Google" and "Sign out" buttons
- [ ] Stay signed in on each device

**Done when:** you can sign in on a laptop and a phone, and still be signed in the next day.

### Step 3: sync tasks

- [ ] Publish the database rule above
- [ ] At first sign-in, copy the tasks already in the browser to the account, without duplicates
- [ ] Send only the task that changed, not the whole list
- [ ] Sync deleted tasks too, so they don't come back
- [ ] Keep working offline and catch up later

**Done when:** adding, editing, completing and deleting all show up on the other device, and a test proves one account can't read another's tasks.

### Step 4: post to Google Calendar

The code for this is already in the app and has only been tested against a simulated Google.

- [ ] Turn on the Google Calendar API in the same project
- [ ] Add the client ID to `app.js`
- [ ] Test with a real account

Calendar access is a separate permission. The app asks for it only when you use **Block all**.

**Done when:** Block all adds the events, and using it again updates them instead of adding copies.

### Step 5: release to the public

Sign-in and sync go public first:

- [ ] Add a privacy page: what is stored, where, who can see it, and that voice stays on the device
- [ ] Add a "Delete my account and tasks" button
- [ ] Limit the size of a saved task in the database rules, so one person can't use up the free plan
- [ ] Publish the Google sign-in screen, so people other than test users can sign in
- [ ] Update the README, which says there is no sign-up and tasks stay in the browser
- [ ] Check usage in the Firebase console every week for the first month

One-click Google Calendar posting goes public later:

- [ ] Complete Google's review for calendar access
- [ ] Until then, only test users get one-click posting. Everyone else keeps the file download

### Step 6: turn a sentence into a task

Type or dictate "Call the bank tomorrow at 3 pm for half an hour" and the task form opens already filled in. Simple rules in the app do this; no AI model is needed. It doesn't depend on Firebase.

Voice works from this step on, because a phone keyboard's microphone or a Mac dictation app can type into the box.

- [ ] Pick out the title, date, start time and length, with tests for common phrases
- [ ] When something is unclear, leave that field at its normal default and don't guess
- [ ] Open the filled-in form for a check, never save straight away

**Done when:** the example sentence fills in the right title, day, time and length.

### Step 7: microphone button

Tap the microphone and speak. Whisper, a free speech-to-text model, turns it into text on your own device, and step 6 does the rest.

- [ ] Use Transformers.js with `Xenova/whisper-tiny.en` (English only), loaded from Hugging Face
- [ ] Download it only when someone first taps the microphone. Say how big it is and show progress
- [ ] Keep the page responsive while it works
- [ ] Show a clear message if the microphone is refused, the download fails or nothing was heard
- [ ] Test on a laptop and a phone, including the installed app

**Done when:** saying the example sentence on a laptop and a phone opens the right form, and people who never tap the microphone download nothing extra.

If it mishears too often, try the larger `base` version. For other languages, use a version without `.en` in its name.

## Order to build

Steps 6 and 7 can be built while Firebase is being set up. Do step 5 last, so the public release covers everything.

| Order | Step | Needs first |
|---|---|---|
| 1 | Step 6: sentence to task | Nothing |
| 2 | Step 7: microphone button | Step 6 |
| 3 | Steps 1 and 2: Firebase and sign-in | The `firebaseConfig` |
| 4 | Step 3: sync | Step 2 |
| 5 | Step 4: Google Calendar | The Google client ID |
| 6 | Step 5: public release | Everything above |

## Decisions to make

| Question | Suggestion |
|---|---|
| Is this for personal use or for the public? | **Decided:** public, with only a few users expected at first |
| What if the same task is edited on two devices at once? | The latest edit wins |
| What happens to the copy on a device when you sign out? | Remove it once everything is synced, in case the device is shared |

## Not in phase 2

- An AI model for long or complicated requests. If the rules miss too much, look at Gemini through Firebase AI Logic, which needs no key in the code. Check its limits and privacy terms first
- Sharing tasks with other people
- Direct posting to Teams, which may need approval from a company's IT team
- Bringing calendar events into Timebox
- Reminders while the app is closed

## Notes for building

- Plain HTML, CSS and JavaScript on GitHub Pages, with no build step. Keep it that way and load libraries from a CDN at a fixed version.
- `logic.js` holds logic that doesn't touch the page, tested in `logic.test.js` (`npm test`). `app.js` holds the interface. Clicks are wired with `data-click` and the `ACTIONS` list at the bottom of `app.js`.
- `parseTitleDuration` in `logic.js` already reads lengths such as "Audit, 1.5h". Build step 6 on it.
- `openModalForEdit(null, draft)` opens the form filled in with an unsaved task. Use it for steps 6 and 7.
- Tasks are saved in `localStorage` under `cf_plain_tasks`, by `saveState` in `app.js`.
- **Sync risk:** each device moves unfinished tasks to today and creates repeating tasks when it opens. A device that has been closed for days must load the latest tasks from the account before doing either, or it will overwrite newer changes.
- **Sync risk:** the sample task `pt-01` exists on every new device. Don't copy it to the account.
- "Latest edit wins" needs a last-changed time on each task, which tasks don't have yet.
- `GOOGLE_CLIENT_ID` at the top of `app.js` is empty. While it is empty, Block all gives Google a file download.
