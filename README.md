# Lanternfall

Lanternfall is an original arcade-style shooter that runs in the browser. You fly a paper lantern along the bottom of a night sky while swarms of moths gather in formation above you and swoop down to put your light out.

It is plain HTML and JavaScript: no build step, no libraries, no downloads. All the art is drawn in code and all the sounds and tunes are made in the browser with Web Audio.

## How to play

Open `index.html` in a browser (or the GitHub Pages link, once it's turned on) and press **Enter** or tap the screen.

- Moths fly in, settle into a formation and then dive at you, dropping glowing dust.
- Shoot them all to clear the stage. Shooting a moth while it flies is worth more than shooting it in formation.
- **Hawkmoths** (the big purple ones) take two hits. Each one you bring down drops a **firefly**. Catch it and it flies beside you as a wingmate: it shoots with you, and it takes one hit for you. You can have two.
- **Magpies** are thieves. When you have fireflies, a magpie swoops low to snatch one and carries it back to the formation in a cage. Shoot that magpie (1,000 points) and the firefly falls free. Catch it to get it back.
- A hawkmoth that dives with its two escorts still flying is worth double or triple.
- Every fourth stage from stage 3 (3, 7, 11 and so on) is a **Moonlit Flight** bonus round. The moths don't attack. You get 100 points for each one you catch, or 10,000 for catching all 40.
- You start with 3 lanterns. You get another at 20,000 points, then at 70,000 and every 50,000 after that.
- Stages get faster and busier as you go: more moths dive at once, and from stage 4 the formation itself starts dropping dust.
- Your top 5 scores are kept in your browser.

### Controls

| Action | Keyboard | Mouse | Touch |
| --- | --- | --- | --- |
| Move | Left/Right arrows or A/D | Move the mouse | Drag |
| Fire | Space, Z, W or Up (hold to keep firing) | Hold the button | Keep a finger down |
| Pause | P or Esc | Pause button (top right) | Pause button |
| Sound on/off | M | Speaker button (top right) | Speaker button |
| Start | Enter | Click | Tap |

The game also pauses by itself when you switch to another tab.

### Points

| Enemy | In formation | Flying |
| --- | --- | --- |
| Dustwing | 50 | 100 |
| Lunaria | 80 | 160 |
| Hawkmoth (2 hits) | 150 | 400, up to 1,200 with escorts |
| Magpie | 200 | 500, or 1,000 while carrying a firefly |

Catching a firefly when you already have two is worth 500 points.

## Running it locally

Open `index.html` directly in a browser, or serve the folder with any static file server, for example:

```
npx serve .
```

`npm run bundle` writes `dist/lanternfall.html`, a single file with everything inlined, for hosting the game as one page.

## Tests

```
npm test
```

The tests use Node's built-in test runner (Node 18 or newer), so there is nothing to install. They cover the game rules in `src/core.js` (scoring, extra lives, wingmates, the magpie, bonus stages, stage progress, high scores) and run the browser front end in `src/game.js` against a stand-in canvas to catch errors in the drawing and controls code.

## Putting it on GitHub Pages

1. On GitHub, open the repository and go to **Settings > Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Pick the **main** branch and the **/ (root)** folder, then **Save**.
4. After a minute or two the game is live at `https://klongshore.github.io/Galaga/`. GitHub Pages addresses are case sensitive, so keep the capital G.

## Files

- `index.html`: the page.
- `src/core.js`: game rules and simulation, with no browser code.
- `src/game.js`: drawing, sound and controls.
- `test/`: the tests.
- `scripts/bundle.js`: builds the single-file version.

Lanternfall is an original game with its own name, characters, art, sound and stages.
