# Match Result Memes

`getAvailableResultMediaMap()` in `src/lib/artFiles.ts` automatically detects files placed here (or inside `win/`, `loss/`, `draw/` subfolders) and rotates randomly per match outcome:

- **Win:** `Captain America Dance GIF.gif`, `Chris Evans Avengers GIF.gif`, `Infinity War Yes GIF by MOODMAN.gif`, `Robert Downey Jr Avengers GIF.gif` (plus any `win*.*` or `win/` files)
- **Loss:** `Angry Loki GIF.gif`, `Doctor Doom GIF.gif`, `Endgame Sigh GIF.gif` (plus any `loss*.*` or `loss/` files)
- **Draw:** `Blaming Spider-Man GIF.gif`, `Civil War Trailer GIF.gif` (plus any `draw*.*` or `draw/` files)
