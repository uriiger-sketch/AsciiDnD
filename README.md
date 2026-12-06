# SUNDOWN

**A western in 95 characters.** A real-time action game drawn entirely in the printable ASCII
set, in a 3D world lit by sun, moon, muzzle flash and firelight. WebGL2, no dependencies, one
HTML file.

## Chapter one: LEFT FOR DEAD

Silas Crowe's gang took your horse, your gun and your name, and left you by the rails. You start
with your boots. About 30 to 45 minutes, seventeen stages, seven fights, each with its own hour
and sky:

1. **Dawn mist, the rails.** A skinning knife and three coyotes.
2. **Morning, the corral.** A rusty .45 that sticks, a pack, and the big yellow one leading it.
3. **Noon dust, Main Street.** Your first gunfight: knife men and gunmen outside the saloon.
4. **Night, Crowe's camp.** Go in unseen; a rifleman on the rise, a dynamiter, powder kegs by the fire.
5. **Storm, the ford.** Riders. Lightning.
6. **Mist, the falls.** Riflemen in the rocks above the pool, and the mesa people's stolen herd.
7. **Sundown, Main Street.** Three waves out of the setting sun, then Silas Crowe.

Between them: Dot the grey mare (ride her, whistle for her), a sheriff who is sixty-one, a store,
a doctor, a saloon that trades in advice, Grey Heron and Dawn Runner of the mesa, a well, a bell
you probably should not ring, and coyotes in the open country.

### Fighting

Everything dangerous announces itself in glyphs before it lands, and the fight is about reading
those and not being there:

- a rifleman's **red line** tracks you, turns white, and then is a bullet
- dynamite lands in a **ring** with a number counting down in it
- a rider marks the **lane** before the charge
- bullets are slow enough to see and a **roll** goes clean through them (not through a blast)
- gunmen fire six and then fumble; knife men wind up; coyotes crouch before they spring
- **red kegs** take everything near them when shot
- hitting someone who has not seen you counts for more, and they see less far at night

You aim by marking: hold FIRE to shoot whoever is in the `[ ]`, or tap an enemy to choose. Moving
spreads your shots; standing still gets you hit. Six rounds, then you are loading.

**Hard but fair.** However many of them there are, only a couple attack you at the same moment;
the rest move, flank and wait their turn. Someone who has just spotted you takes a moment to
react, and a gunman's (or a rifleman's) first shot is a warning that kicks dust at your feet.
At night, men sitting by their fire are blind to the dark beyond it, and anyone who has not seen
you only sees what is in front of them: come up behind one with the knife and it makes no sound.
Out of a fight you get your breath back, part of the way. Three settings, chosen in the ledger
(`[=]`) and offered on the death screen after a second death in the same place:
**GREENHORN** (one attacker at a time, softer hits, full breath back), **GUNFIGHTER** (the
default), **DEAD OR ALIVE** (more of them at once, no breath back, Crowe at full strength).

**What you do, you become.** Eight deeds (reload under fire, kill with the last round, kill from
the saddle, win at a quarter health ...) each earn a name and a lasting edge.

## Play

Open `index.html` in a modern browser, desktop or phone. Progress is kept on the device; every
stage and the approach to every fight is a checkpoint.

- **getting about:** tap the ground and you walk there, round any building in the way; tap a
  person to walk up and talk; tap `[ GO ]` on the objective (or press `T`) to be taken to it,
  stopping short of a fight. Whistle and ride for the long hauls.
- **touch:** the left thumb is a stick anywhere in the lower left: push to move, and sideways
  also turns the view, so you steer as you go and forward is always where you are headed.
  Drag the picture to look, tap an enemy to mark them;
  `FIRE` `ROLL` `LOAD` `SWAP` `HEAL` `DYN` and a context button (`TALK`, `RIDE`, `WHISTLE` ...)
- **keys:** `W A S D` or the arrows move and steer (by key position, so any keyboard layout
  works), mouse aims and fires, right-drag looks, `Space` roll, `R` load, `Q` swap, `H` heal,
  `G` dynamite, `E` act, `T` go to the objective, `Esc` ledger and pause
- **Tour the land** on the title screen is the engine showcase: ten camera set-ups, time of day, weather

## Build and test

```
npm install
npm run build        # writes index.html (standalone) and dist/artifact.html (body fragment)
npm run playtest     # a simple gunfighter plays chapter one start to finish in headless Chromium
npm run playtest -- --shots   # the same, saving a picture of every fight to shots/
node scripts/stage.cjs 14 shots/falls.png          # jump to one stage and take a still
node scripts/phoneshot.cjs                         # phone-sized stills of the HUD, talk, ledger
node scripts/inputtest.cjs                         # real touches, keys and mouse against the controls
node scripts/balance.cjs novice 10,16 4 normal   # plays big fights again and again, counts the deaths
npm run shot -- shots/out.png "shot=main&ui=0" 1280 720 3     # an engine still
```

## Deploy

The game is one static file, so anything that serves `index.html` will do.

**GitHub Pages.** `.github/workflows/pages.yml` rebuilds the page from source on every push and
publishes it at https://uriiger-sketch.github.io/AsciiDnD/ . It needs one setting, once:
Settings > Pages > Build and deployment > Source: **GitHub Actions**. After that, every push
deploys (or run the workflow by hand from the Actions tab).

**Railway.** The repository also carries a container set-up for Railway:

- `Dockerfile` builds the page from source and serves it with `scripts/serve.mjs`
  (no dependencies; brotli and gzip, ETag, a strict Content-Security-Policy, `/healthz`).
- `railway.json` pins the Dockerfile builder and the health check.
- `npm start` runs the same server locally on `PORT` (default 8080).
- `SUNDOWN_URL=http://localhost:8080/ npm run playtest` plays a served copy instead of the file.

## The engine

1. **Light chooses the letter.** Each material owns a palette of characters. At start-up the
   engine rasterises the device's own monospace font, measures the ink coverage of every glyph,
   and sorts each palette into a ramp. Per glyph, per frame, the lit colour picks a level on it.
2. **Glyphs are signed distance fields**, built at run time: crisp at any size, weight follows
   brightness, neighbouring ramp levels morph instead of popping.
3. **The ground is a glyph field with no stored glyphs.** A quadtree picks tiles on the CPU; the
   GPU derives every character from the tile id and `gl_InstanceID`. Density on screen is
   constant from your boots to the horizon, and every glyph is anchored to a place in the world.
4. **Grass is free strokes** that lean with a gusting wind field and part around anything that moves.
5. **Shadows are height fields.** Per ground texel, the height below which a point is in shadow.
   One coarse map for the whole land, one sharp map that follows the camera and takes every
   glyph object as an occluder.
6. **Sculpted glyph objects.** Shapes are soft unions of distance-field primitives baked into a
   one-voxel shell of glyph cards with normals, ambient occlusion and bone indices.
7. **Architecture is typeset** in three sizes; the shader shows whichever is legible.
8. **Live text.** Signs, names, shouted words, damage, aim lines, blast rings and charge lanes
   are written into the world every frame by the same shaders as everything else.
9. **The sky is a terminal**: a grid of cells with a sun of `@#O`, a phased moon, stars, clouds.
10. Order-independent ink (`MAX` blend), HDR bloom, light shafts, heat shimmer, filmic grade.
11. **The paper is painted.** Under the ink lies the land's own colour, lit and at a quarter
    strength, worked out per pixel: sandstone beds with a groove under each, water stains down
    the cliffs, wind ripples, the sky lying on the water.
12. **Outlines are drawn, not shaded.** Where something stands in front of something much further
    away, its edge is set in `| - / \ _` on the screen's own character grid, in the colour of the
    thing it outlines.
13. **The air is written.** Mist lies across the low country in strata of `~ - =`, anchored in the
    world, drifting with the wind; fire licks in `( ) ^`, smoke curls in `( ) ~`, rain rings lie
    flat on the ground.
14. **The sky is ruled, not filled.** Air is drawn as fine horizontal rules over a smooth wash,
    close at the horizon and opening out toward an empty zenith; clouds are drawn shapes with
    `( )` billows, `_` bases and gold rims toward a low sun; storms hang slanted rain curtains;
    the moon is shaded from its own seas; now and then a meteor.
15. **Grain.** Cloth, hide and hair know which way they run, and a glyph on a figure is picked
    from the stroke that matches it on screen: trousers fall in `|`, sleeves follow the arm,
    a hat brim is an ellipse of `- / \`, a mane streams. Figures are solid poster colour with a
    drawn outline, an eye glint under the brim, a gun belt and buckle.
16. **The ground is drawn in lines.** Wheel ruts wander down the roads, sandstone lies in level
    beds of `=` and `-` cracked by joints, dunes ripple in `~`, the salt pan crazes into
    polygons, and wave crests travel across the water with sun glitter on them. Grass grows in
    tufts, dark at the root and lit at the tip.
17. **Every building is set in its own material.** Lap siding in `= -` with staggered joints,
    board and batten, brick in running bond, adobe with the plaster falling off, `^` shingle
    and seamed tin; framed windows with curtains and lamplit panes, batwing doors, painted
    signboards, a mission with a bell.
18. **You can always be seen.** Whatever stands between the camera and you is cut open in a soft
    hole round you, its edge set in smaller type.
19. **Rows wrap the form.** Some things are not glyphs on a lattice but rows laid along their own
    curvature, evenly spaced on the surface so they crowd toward the silhouette: tipi covers ring
    up the cone with their painted bands as rows, saguaros stand in ribs with spine tufts, hat
    crowns spiral to the top, barrels are staves and hoops, Crowe's duster hangs in its folds.
    Each row glyph turns with the surface: face-on `S 8 o`, curving away `( ) 3 c`, along the edge
    `- |`.
20. **Metals have their own type.** Iron `#%:`, blued steel `@%.`, brass `&o,`, silver `$s.`,
    gold `8o.`. Each gun is sculpted in them; the first time you are given one it turns alone on
    black under a single warm light, and the ARMOURY in the ledger shows what you do not own yet
    as bare line art.
21. **Motion is drawn.** Blows, shots, charges, lunges, a roll and a thrown fuse leave ribbons of
    glyphs along their real paths that taper and cool from the head; the air carries drifting
    clusters (`o*o`, `. * .`) of seed down, dandelion clocks, ash and night motes.
22. **Fight dressing.** Rim light on figures, a white flash on a hit, bodies that come apart into
    their own glyphs, short-lived lights for muzzle flashes and blasts, tracers, shock rings,
    camera shake, a slow-motion sepia beat on the last kill of a fight.

## Layout

```
src/engine/   atlas, glsl, terrain, batch, sculpt, shadows, sky, particles, text, post, atmosphere
src/world/    land (terrain), props, town (buildings + signs), people, actors (horses), world
src/game/     game (you, guns, camera), combat (enemies, bullets, dynamite), chapter1, ui, signs, sfx
src/tour.js   the engine showcase        src/main.js   boot, title, mode switching
scripts/      build, playtest, inputtest, stage, phoneshot, shot, uitest, serve
```

Writing more of the game: a chapter is one file like `src/game/chapter1.js`. It adds people
(`g.addNpc`) and things to use (`g.addThing`), lists each stage's hour, sky and fight (who
spawns where), says what the objective is, and advances with `g.stage(n)`. New enemies are a
row in `ENEMY` plus a brain method in `src/game/combat.js`.

Verified in headless Chromium on a software rasteriser: the automated playthrough reaches the
end of the chapter and there are no console errors. The test gunfighter is deliberately
imperfect and usually dies one to four times on the way. Not yet played by hand on a physical
phone or measured on desktop GPUs; the page lowers resolution, then glyph density, if the frame
rate drops.
