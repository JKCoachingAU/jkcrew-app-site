# JKCREW 2.14.244

New in the Shred Zone: **Park Finder**.

- Find skate parks, pump tracks and BMX tracks near a city or near you, in Australia, Germany, the USA and the UK. Filter by type and distance (10 to 100 km), or search by name across the whole country.
- Favourite parks with the heart. Favourites are private to the account.
- Plan a trip: add up to 10 parks, sort them into the shortest order from the start, open the route in maps, and save it by name (for example "Sydney trip"). Saved trips can be opened, changed and deleted.

Coaches: the More hub and the More menu now open the Shred Zone too (Garage, Yard, Tricktionary, Trick Tracker and Park Finder). The More hub no longer repeats Bike Garage (it is in the Shred Zone) or Command (always in the main menu).

Coaches: a gold leader button in the top bar shows who leads the weekly board and opens the full Board in one tap. On phones it shows the trophy and first name; on desktop "#1" and the first name. It loads the light weekly board at most once a minute, waits about 15 seconds after a failed load, and steps aside on 320 px phones. On phones the coach More page is now one compact row per item, so everything fits on one screen.

Privacy: "Near me" uses the device location on that screen only and never sends it anywhere. A trip started from it is saved with a position rounded to about 1 km. Favourites and trips are visible only to the person who saved them (not coaches, parents or other riders).

Data: parks come from OpenStreetMap (© OpenStreetMap contributors, ODbL), refreshed weekly by `.github/workflows/update-skateparks.yml` into the `skateparks` data branch. The app shows the credit on the Park Finder screen.

Database: `20261223230000_park_finder.sql` adds `park_favourites` and `park_trips` with owner-only row security, shape checks and per-person limits (300 favourites, 50 trips). Apply to staging first, then JKCREW, then the GB Squad project before rebuilding `gb/`.

Checks: `tests/park-finder-db.cjs`, `tests/park-finder-ui.cjs`, `tests/skateparks-data.cjs`; `tests/shred-zone-ui.cjs` now expects five Shred Zone destinations.
