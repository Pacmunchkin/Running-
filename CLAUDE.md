# Working notes for Claude sessions

This repo is the user's personal tracking site ("the hub"), published with GitHub Pages.
Data lives in `data.js`. Rendering is in `app.js`, `index.html` and `style.css`.

## Workflow
- Every change comes through chat. Edit the files, check the site headless (no page errors on any tab), commit, push and reply.
- Bump the `?v=N` cache-busting number in `index.html` on every deploy.
- "Just take the data as you find it." Log runs, weight, resting HR, peak flow, BP, receipts, media, yoga and food as given.
- Leave card and loyalty numbers out. Use family roles, not names.
- Keep private health details (episodes, medication) off the site and out of third-party services. Use neutral wording.
- When media is logged, add it to the site's media log and to Achriom too (and FilmEase for films).
- Films: no time for them in 2026 or 2027 (2027 is taken up with running training). The user wants to get back to films in 2028. Don't push film suggestions before then. TV is watched with the user's wife, so recommend shared, comedy-mystery-ensemble TV. Films are watched solo or with the kids. The 2028 list with the kids is on the hub as "Want to" (Terminator 1 and 2, Back to the Future, Spirited Away and other Ghibli films, Alien and Aliens, Indiana Jones, Oldboy (probably the user's favourite film), Die Hard, Amélie, Jurassic Park, Kill Bill). For solo viewing, film picks should follow the user's reading taste (solitary, obsessive minds, folklore, dark literary mysteries) rather than the TV taste. The 6 films rated 8/10 in FilmEase (The Departed, Goodfellas and others) came from the site's setup, not real opinions. The connector can't delete them (FilmEase needs a rating or a status on every film), so ignore them.
- TV ratings: the hub rates each season (its own entry, with `series`). Achriom keeps one rating for the whole show, set by the user, and takes season ratings with `update_rating` and `season`. Don't overwrite the whole-show rating with a season's.
- Only log things as they are newly watched, read or heard. Don't backfill past seasons or old favourites, and don't ask for ratings of things seen before. Shows to watch out for go in as "Want to", so the monthly TV check can track their release dates.

## TV calendar (user's rule, 14 Dec 2026)
- Google Calendar named **"TV"**: `c_b763e61f1d920b5069853da2205d14a5571e1e1e75aaebc039d9e268c5018ef5@group.calendar.google.com`
- Add **only the first episode of each new season or series**, as an all-day event marked free, titled
  `<Show> – Season N starts`, with the channel or service in the description. The user uses it as a prompt to set the DVR.
- Do **not** add weekly episodes or finales. Check for duplicates first.
- The existing Only Murders in the Building S6 weekly entries (Dec 2026 – Jan 2027) were added before this rule. Leave them as they are.
- Source for air dates: https://www.pogdesign.co.uk/cat/ (`/cat/M-YYYY` for other months).
- A monthly scheduled task ("Monthly TV check", 1st of each month) runs this check.

## Evening meals
- Each recipe week shows once on the page, with every order date in its heading. When a week is repeated, add the new order to `meals.weeks` as before. The page merges it, so don't add a separate "round" section.

## Music
- Albums go in the media log as Music, with a `released` date, and the page sorts them by it. Get release dates from MusicBrainz (with a User-Agent, under 1 request a second) or the iTunes search API.
- For "what have I missed" questions, the user rates albumoftheyear.org. It blocks direct fetches, so use web search restricted to that domain (genre pages such as /genre/23-post-punk/2026/, /genre/3-hip-hop/2026/ and /genre/13-noise-rock/2026/).

### Workout playlists (user's rule, 23 Dec 2026)
- Interval and rep sessions: hard trance and drum & bass. Order the playlist to follow the session: warm-up (lighter, e.g. liquid DnB or melodic trance), the hard block for the reps (hard trance around 140-150 bpm, DnB around 170-175 bpm), then a calmer cool-down that stays in those genres (liquid or rolling DnB, slower trance). Lean UK where it's easy (DnB is mostly British).

### Monthly playlists (user's rules, 22 Dec 2026)
On the 1st of each month (starting 1 Jan 2027, which covers December 2026) the user will ask for a Spotify playlist of the previous month's new releases. Rules:
- Length: about 3 hours (roughly 45–50 tracks). At most 2–3 tracks per artist, and only 1 or 2 from any album, so there's plenty of variety. If a month is thin, fill up with releases from late in the month before rather than repeating artists, and label those.
- December is the exception: few records come out, so the December playlist (made on 1 Jan) can be shorter or topped up from late November. Every other month should easily fill 3 hours.
- Mainly UK and Ireland. Add some European, Australian, New Zealand and rest-of-world artists. Keep US artists to a minimum.
- An equal mix of male and female artists.
- Pick interesting, unique, unusual and musically complex tracks.
- Use a wide mix of genres. Always include some jazz, drum & bass, trance, art pop (user's request, 1 Jan 2027) and hip-hop, leaning UK hip-hop and grime (user's request, 2 Jan 2027), alongside the rest.
- Only include tracks released that month where the date can be confirmed. Label any you couldn't date, and cite the sources.
- Spotify: `create_playlist`, then `add_playlist_items`. If adding fails with a permissions error, the user reconnects the connector and asks again.

## Reading
- Weirdos Book Club (user's plan, 31 Dec 2026): the user will read some books along with the podcast "Sara & Cariad's Weirdos Book Club" (Sara Pascoe and Cariad Lloyd; Spotify show spotify:show:6G8OSM9oIFU7pV1GnprNY1). Not every pick: the user chooses which.
- First: I'm a Fan by Sheena Patel (episode 1, Aug 2023), started 1 Jan 2027. When it's finished, help choose the next book from the podcast's back catalogue, weighed against the user's taste (obsessive minds, folklore, dark literary mysteries, edgy or goofy comedy) and the "Want to" list.
- Listen to each episode after finishing the book (spoilers).

## 2027 year goals (set 1 Jan 2027)
- Running: the three race times only (HM 1:45 on 9 May, 10K 45:00 on 15 Aug, 5K 21:00 on 26 Sep). No run-count target, because running drops off after September.
- Read 4,000 pages. Yoga 40 times (after every long run). Log 50 kg of harvest (add each weight the user sends to the goal's log). Visit 10 National Trust places (counted from `nt.visited`). French: reach A2 by December, tracked as 150 sessions of about 15 minutes (log each session the user reports) with an A2 practice test in December.
- Starting point (1 Jan 2027): fitness estimate from 23 Dec (VDOT 44.8) gives HM about 1:53-1:55, 10K 47:15-48:15, 5K 22:05-22:20, so each race needs about 8-10 minutes, 2-3 minutes and 1 minute respectively. Reading 0 pages (I'm a Fan started). Yoga 0, harvest 0, NT 0. French: lessons 1-15 done in 2026; the user's French tutor session keeps `PLAN.md` in its own repo (2 lessons a week, Sunday reviews, monthly retests, quarterly tests, checkpoints Mar/Jun/Sep/Dec). Count each lesson, review or test as a session.
- Monthly review on the 1st of each month (scheduled task "Monthly goals review"): progress on each goal against the pace line, the month's running, and one suggestion per goal that's behind. Don't add new goals mid-year unless the user asks.

## Garmin data (Running Workout connector)
- Runs: `list_activities` and `get_activity_details`. Resting HR, sleep, stress, Body Battery and steps: `get_wellness_summary`. Use these when the user asks, rather than asking them to paste.
- Weight and peak flow aren't in Garmin. The user sends those.

## Routes
- The user's interval loop is a flat 1 km loop, 2.5 km from home. For rep sessions there, make the warm-up (with strides) 2.5 km and the cool-down 2.5 km, so the watch steps match the route.
- Running Workout's free plan allows 4 workouts per rolling 30 days. The connector can't edit a workout, only delete and recreate it, and that uses another slot. For small changes, the user edits the workout in Garmin Connect.
