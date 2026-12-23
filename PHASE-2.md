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

The plan is to stay on Firebase's free plan, which doesn't need a card. It allows about 50,000 reads and 20,000 writes a day and 1 GB of storage, far more than one person needs. If a limit is reached, syncing stops until it resets, and there is no bill.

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

### Step 5: open it to everyone (only if we want to)

- [ ] Add a privacy page
- [ ] Add a "Delete my account and tasks" button
- [ ] Complete Google's review for calendar access
- [ ] Update the README, which says there is no sign-up and tasks stay in the browser

## Decisions to make

| Question | Suggestion |
|---|---|
| Is this for personal use or for the public? | Start personal. Do step 5 only when others need it |
| What if the same task is edited on two devices at once? | The latest edit wins |
| What happens to the copy on a device when you sign out? | Remove it once everything is synced, in case the device is shared |

## Not in phase 2

- Sharing tasks with other people
- Direct posting to Teams, which may need approval from a company's IT team
- Bringing calendar events into Timebox
- Reminders while the app is closed
