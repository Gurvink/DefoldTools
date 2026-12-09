# Audit Tool

The Audit Tool provides one page for testing Defold HTML5 builds. It combines a test checklist, the running game, live stats and an event log, so a tester can play a build and check it off in the same place. The tool runs as a small local web server and needs no npm packages. Run `npm start` inside the [AuditTool](.) folder and open http://localhost:8080.

## Typical workflow

1. **Start the tool** - Run `npm start` in the AuditTool folder and open http://localhost:8080 in the browser.
2. **Load a build** - Drop the HTML5 bundle folder or a .zip of it onto the game panel, or open a link to a hosted build. Recent builds can be reopened from the Recent list.
3. **Set up the test situation** - Choose a screen size, rotate or zoom the game, and force a date if a specific day has to be tested.
4. **Play and check the tests** - Mark each test as working or not working and add comments where needed. Automatic tests check themselves while the game runs.
5. **Export the results** - Download the test results as JSON with the Export button.

## How it works

The tool loads the game in an iframe and injects the [bridge](bridge.js) into it. The bridge reads the console, network requests, errors and performance of the game and sends everything to the panels of the tool:

1. The build is stored by the browser (Cache Storage and a service worker) or uploaded to the server, depending on how the tool is opened.
2. The game is started in the game panel with the bridge inside it.
3. When the game logs its `game_config`, the [game detector](game_specific/game-detector.js) loads the module for that game.
4. The game module adds its own tests and can read or change the save data of the game.
5. All events are shown in the event log and used by the stats and automatic tests.

## Panels

| Panel | Description |
|---|---|
| Tests | Checklist of tests for the loaded game. Tests can be marked as working or not working, can have a comment, and are exported as JSON. |
| Game | Runs the build. Contains the controls for loading, screen size, zoom, forced date and resetting the save data. |
| Stats | Live performance of the game: FPS, frame time, JS heap, WASM memory, build size, downloaded size, load time and save size. |
| Event log | Every event from the game, such as console logs, network requests, errors and custom events. Events can be filtered by type or text. |

## Game Controls

These controls are found in the header of the game panel.

| Control | Type | Default | Description |
|---|---|---|---|
| Reset today | Button | - | Removes the save data of the current (or forced) day, so the puzzle of that day can be played again. Only works for supported games. |
| Game date | Date | Empty | Forces the date the game sees. Empty uses the real date. Changing it reloads the game. |
| Screen size | Select | `Fill panel` | Screen size of the game, taken from [sizes.json](panels/sizes.json). New sizes can be added with `+ Add size…`. |
| Rotate | Button | - | Swaps the width and height of the selected screen size. |
| Zoom | Buttons | Fitted | Zooms in or out on the game. Clicking the percentage fits the game to the panel again. |
| Reload | Button | - | Reloads the game. |
| Fullscreen | Button | - | Shows the game in fullscreen. |
| Open in new tab | Button | - | Opens the game in a new browser tab. |
| Unload | Button | - | Closes the game and returns to the drop screen. |

## Options

The options are opened from the banner at the top of the page and are saved in the browser.

| Setting | Key | Type | Default | Options | Description |
|---|---|---|---|---|---|
| Style | `theme` | Select | `dark` | `dark`, `light`, `midnight`, `contrast` | Colour theme of the tool. |
| Language | `language` | Select | `en` | `en`, `nl` | Language of the tool and the tests. |

## Tests

The default tests are in [tests.json](panels/tests.json) and are shown for every game. Games can add their own tests in [game_specific/tests](game_specific/tests).

| Field | Required | Description |
|---|---|---|
| `id` | Yes | Unique id of the test. Used to pause on, complete or export the test. |
| `title_en` | Yes | English title of the test. |
| `title_nl` | Yes | Dutch title of the test. |
| `description_en` | Yes | English description of what has to be checked. |
| `description_nl` | Yes | Dutch description of what has to be checked. |
| `auto` | No | Name of an automatic check in [auto-tests.js](panels/auto-tests.js). The test is then checked by the tool and can't be changed by hand. |

### Automatic tests

| Check | Description |
|---|---|
| `no-errors` | Fails as soon as an error appears in the console of the game. Shows the number of errors and the first error. |

## Game API

The bridge adds `window.AuditTool` to the game, so a game can talk to the tool directly. A game without these calls still works with the tool.

| Function | Description |
|---|---|
| `AuditTool.event(name, data)` | Adds a custom event with data to the event log. |
| `AuditTool.log(...args)` | Adds a custom log message to the event log. |
| `AuditTool.pause(tests, message)` | Pauses the game and highlights the given tests, so they can be checked at that moment. The tester resumes with Continue. |
| `AuditTool.addTests(tests, category)` | Adds extra tests to the checklist under the given category. |
| `AuditTool.completeTest(id, result)` | Marks a test as working (`true`) or not working (`false`). |

## Supported Games

| Game | Game id | Module | Features |
|---|---|---|---|
| Rode Draad | `RODE_DRAAD` | [rodeDraad.js](game_specific/rodeDraad.js) | Game-specific tests, forced date for the puzzle, answers of the day in the event log, save size and reset of the save data. |
| Memoku | `SUDOKU` | [memoku.js](game_specific/memoku.js) | Game-specific tests, forced date for the puzzle, save size and reset of the save data. |

### Adding a new game

1. Add a case for the game id in [game-detector.js](game_specific/game-detector.js).
2. Add a module for the game in [game_specific](game_specific) with an `init(gameConfig)` function.
3. Add a JSON file with the tests of the game in [game_specific/tests](game_specific/tests). Every test needs an English and Dutch title and description.

## Server

The tool is served by [server.js](server.js). [vite.config.mjs](vite.config.mjs) can be used instead as a dev server with the same features.

| Setting | Type | Default | Description |
|---|---|---|---|
| Port | Argument / `PORT` | `8080` | Port of the server. Can be given as the first argument or the `PORT` environment variable. |
| `HTTPS_KEY` | Environment variable | Empty | Path to the PEM key file. Enables https together with `HTTPS_CERT`. |
| `HTTPS_CERT` | Environment variable | Empty | Path to the PEM certificate file. Enables https together with `HTTPS_KEY`. |

### Storage modes

Browsers only allow service workers on https or localhost, so the tool picks a storage mode by itself:

| Mode | Used when | Description |
|---|---|---|
| Service worker | https or localhost | Dropped builds are stored in the browser and served by [sw.js](sw.js). |
| Server | http from another machine (e.g. `http://192.168.x.x:8080`) | Dropped builds are uploaded to the server and stored in a temp folder. Builds are removed after 24 hours, with a maximum of 1 GB per file and 5 GB in total. |

Hosted builds that are opened with a link go through [proxy.js](proxy.js), which adds the bridge to the game. Users on other machines can't use the proxy to reach local or private addresses.
