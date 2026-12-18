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

This repo starts as a working copy of the Powerline Design Field App
(pole/locate inventory, job numbers, photos, Export ZIP, satellite pole map
and Google Earth KMZ), renamed to Field Design Pro with its own on-device
storage, so its records never mix with the first app's. The preliminary
design pieces above get added step by step.

Data lives on the device (IndexedDB + localStorage). Export the ZIP often —
that's the backup. The app needs https for GPS and camera, opens offline
after a first load with signal, and quietly picks up the newest version
whenever it has signal.
