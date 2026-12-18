# Field Design Pro

A powerline distribution field-design map for preliminary design, built on the
Powerline Design Field App as its base.

## What it's becoming

Jobs come from a public utility, co-op, or municipality, and are usually one
of three kinds:

1. **Powerline upgrade** — upgrading existing poles and lines
2. **Reconductor** — reconductoring an existing power line
3. **New build** — a new line to feed a new customer

The workflow follows how the work is done in the field:

1. **Data gathering / field pole inventory** — locate each pole and call out
   what's on it (GPS, assemblies, equipment, photos named by pole number).
2. **Pre-design** — find the takeoffs and control points: transformer poles,
   angle poles, dead-end poles.
3. **Pole spacing** — space poles between control points within span-length
   limits, splitting the difference. Example: 1,500 ft at ~350 ft max is
   5 spans of 300 ft, with 4 poles between the control points.
4. **Anchors and guys** — bisect angles to place anchors, normally at a 1:1
   guy lead versus above-ground pole height (a 40 ft pole set 6 ft deep gets
   its anchor at 34 ft), including dead-end poles. When there isn't room,
   note the shortened anchor — or stop the line short (~50 ft), set a
   dead-end pole anchored tight, slack over to the corner pole, then take
   off tight down the line.

## Current state

Version 1 of the design side landed on 2026-12-17, on top of the full field
inventory (pole records, job numbers, photos named by pole number, Export
ZIP, satellite pole map). Records saved before it keep working — a pole with
nothing marked on it reads as Existing. Underground locates aren't in this
app; they stay in the Powerline Design Field App (Javier, 2026-12-18).

- **Two buttons, two jobs.** The first screen offers **Existing Pole** and
  **New Pole**. Existing Pole inventories a pole that's already out there,
  with a Staying-or-coming-out switch (Existing / Removal) that stays live
  forever — inventory now, decide removal later, and flipping it changes
  only the pole's color. New Pole starts with where the pole is going, picked
  by GPS standing at the spot or by tapping a satellite map (plain fallback
  offline), then builds what's going there: size and class, assemblies,
  equipment, guys and anchors, and photos of the spot. A new pole has no pole
  year, defects, or condition, because it isn't in the ground yet.
- **Disposition on everything.** Spans and anchors are Existing, Removal, or
  New, picked with three big buttons; poles get theirs from the flow above.
  One color rule runs through the app and the maps: existing green, removal
  red, new blue.
- **Spans.** Pick a from-pole and a to-pole, and the app keeps the span as its
  own record with an optional label (blank reads like "1 to 2"). The
  pole-to-pole distance in feet comes straight from the two poles' GPS, so
  moving a pole updates every span touching it. A pole without GPS leaves the
  distance blank and says so, rather than guessing.
- **Anchors.** A pole can carry several, each with a guy lead length and a
  direction from the pole (degrees, or tap N/NE/E and so on). The app works
  out where the anchor goes in the ground and shows that point as you type.
  Notes cover things like a shortened anchor.
- **Google Earth.** Build Map / KML now produces a real design: separate
  folders for Existing poles, Removal poles, New poles, Spans, and Anchors,
  so layers toggle on and off. Poles are circles in their color, drawn by the
  app and bundled into the KMZ, so they don't depend on Google's hosted icons
  or on signal. Each span is a colored line with its label and distance at
  the midpoint ("1 to 2 — 300 ft"). Each anchor is a colored guy line off its
  pole ending in a half circle whose center is the ground point. Pole popups
  still carry the inspection details and photos.
- **Maps and spreadsheets match.** The in-app preview and `pole-map.html`
  draw the same circles, span lines with distance labels, and anchors over
  satellite imagery or the plain offline map — only real spans draw lines
  now. The Export ZIP gains `spans.csv` and `anchors.csv` when a job has
  them, and `poles.csv` gained a Disposition column. Spans and anchors follow
  their poles into a job export; a span between two jobs appears only under
  All jobs.

Still to come, once Javier has looked at this version: control points and
takeoffs, spacing poles between control points within span limits, anchor
placement that bisects an angle for you, and span callouts like conductor —
those categories haven't been given yet, so the app doesn't invent them.
Google Earth on a phone hasn't been checked yet either; the files are
verified, the phone view isn't.

Data lives on the device (IndexedDB + localStorage). Export the ZIP often —
that's the backup. The app needs https for GPS and camera, opens offline
after a first load with signal, and quietly picks up the newest version
whenever it has signal.
