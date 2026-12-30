# Disney World 2027

The [GitHub Pages app](https://duncanlevings.github.io/disney-2027/) uses Google sign-in and Firestore. GitHub publishes the app shell. The trip guide and shared park order live in Firestore.

## Firebase setup

The app is configured against the existing shared trip backend. Authorize the Pages hostname in Firebase Authentication and enable the Google provider. Merge the Disney access rules into the project’s active Firestore rules, preserving any existing trip rules.

After Google sign-in, the trip administrator can find each traveller’s Firebase UID in **Authentication → Users**. Add a Firestore document at `trips/disney-2027/members/<uid>` with a string field `role` set to `editor` or `reader`. Members can swap park dates and editors can also publish a new itinerary.

On the site, sign in as an editor and upload the private guide JSON under **Update the trip guide**. Both travellers will see the published guide, park date swaps and shared itinerary checkmarks. Progress is stored by park and stop ID, so it follows a park when its date moves. Park date changes here are separate from Disney bookings.

Each park has an interactive map that uses artwork from Disney's guide map. Itinerary and dining links select and zoom to the corresponding pin. Off-site dining locations open in Google Maps. Disney's full guide map and legend are also available. The itinerary includes separate directions from and back to Coronado Springs.

Arrival and Departure are fixed travel days with shared checklists. Park swaps apply only to the five park days.

Keep itinerary JSON, personal previews and service account keys outside this public repository. The Firebase web configuration identifies the project. Firestore rules enforce access.
