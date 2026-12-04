# Architecture

bandter is one Node server ([Hono](https://hono.dev)) that renders HTML on the server.
It runs on Cloud Run, stores everything in Firestore, and uses Firebase Auth for Google
sign-in. There is no build step and no client-side framework.

## One server, four sites

`src/app.js` looks at the `Host` header and hands the request to one of four small apps:

| Host | Routes in | Purpose |
| --- | --- | --- |
| `bandter.org` | `src/sites/main.js` | Front page, band blogs, fan pages, forms |
| `login.bandter.org` | `src/sites/login.js` | Sign in / sign out |
| `admin.bandter.org` | `src/sites/admin.js` | Approvals and moderation |
| `bestof.bandter.org` | `src/sites/bestof.js` | Top 1% by claps |

`www.bandter.org` redirects to the apex. Locally the same thing runs on
`bandter.localhost:8080` and its sub-domains.

### URLs on the main site

```
/                         front page
/bands                    every approved band
/next                     hop to a random band ("next blog »")
/register                 registration form (signed in)
/me                       your fan name, your bands, your requests (signed in)
/fan/<fan-name>           public fan profile
/<band>/                  a band's blog (?year=2005, ?page=2)
/<band>/feed.xml          Atom feed
/<band>/new               write an entry (band admins)
/<band>/drafts            drafts (band admins)
/<band>/settings          band details and admin e-mails (band admins)
/<band>/<entry>           one entry, its claps and comments
/<band>/<entry>/edit      edit (band admins)
/<band>/<entry>/history   every published version, with diffs
```

Band slugs start with a letter and entry slugs start with the show date
(`2005-06-11-the-rust-room`), so the two can never collide with each other. Words the
site needs for itself are reserved in `src/lib/slug.js`.

## Sign-in and sessions

1. The login page runs the Firebase Auth browser SDK and opens Google's sign-in popup
   (`public/js/login.js`).
2. The browser posts the resulting ID token to `POST login.bandter.org/session`.
3. The server verifies it and sets a 14-day Firebase **session cookie** with
   `Domain=bandter.org`, so every sub-site sees the same sign-in (`src/auth.js`).

The cookie is `HttpOnly`, `Secure` and `SameSite=Lax`. On top of that, every
state-changing request must carry an `Origin` header from one of our own hosts; that is
the CSRF defence. Pages send a strict Content-Security-Policy (only the login site may
load Google's sign-in scripts).

**Who can do what**

- *Site admins* are the Google accounts listed in the `ADMIN_EMAILS` environment
  variable. They can use the admin site and can edit any band's blog.
- *Band admins* are matched by verified e-mail against the band's `adminEmails` (the
  person who registered plus any extra addresses they listed).
- *Superfans* are everyone else who is signed in.

## Data model (Firestore)

The browser never talks to Firestore; `firestore.rules` denies everything and all access
goes through `src/data/*` using the Admin SDK.

| Collection | Document | Notes |
| --- | --- | --- |
| `users/{uid}` | `fanName`, `email`, `createdAt`, `lastCommentAt` | E-mail is private |
| `fanNames/{name}` | `uid` | Keeps fan names unique |
| `registrations/{id}` | submitted band details, `requesterUid`, `status` | `pending` → `approved` / `rejected` |
| `bands/{slug}` | band details, `adminEmails`, `status`, `entryCount` | `approved` or `suspended` |
| `entries/{band}.{slug}` | `showDate`, `title`, `venue`, `city`, `setlist`, `body`, `status`, `version`, `clapTotal`, `clapCount`, `commentCount` | `draft` or `published` |
| `entries/…/versions/{n}` | snapshot of the content fields | One per published change |
| `claps/{entryId}_{uid}` | `value` (1–11) plus entry title/date for profiles | One per fan per entry |
| `comments/{id}` | `entryId`, `uid`, `fanName`, `body` | Plain text |

Counters on the entry (`clapTotal`, `clapCount`, `commentCount`) are updated in the same
transaction as the clap or comment, so list pages never add anything up. The composite
indexes the queries need are in `firestore.indexes.json`.

### Version history

Each time the *published* content of an entry changes, `version` goes up by one and a
snapshot is written to `versions/{n}`. Draft saves before the first publish are not
versioned. The history page diffs version *n* against *n − 1* (`src/lib/history.js`).

### Best-of ranking

An entry's rank is its total claps. The best-of page shows the top
`max(11, ceil(1% × published entries))`. Both numbers live in `src/lib/rank.js`.

## Content safety

- Banter is Markdown rendered with `marked`, then cleaned with `sanitize-html` down to a
  short allow-list (no images, no raw HTML, links get `rel="nofollow ugc"`).
- Setlists and comments are plain text and escaped on output.
- Views are built with Hono's `html` tag, which escapes every interpolated value.

## Things deliberately left out (good first projects)

- Image uploads (setlist photos, band avatars)
- E-mail notifications when a registration is approved or rejected
- Threaded comments, comment reporting
- Search
- Per-band themes beyond the automatic accent colour
