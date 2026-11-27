# Flock & Flick

A local bird-curling game for UCUG1505 Creative Coding and Interactive Art. Play five solo levels or take turns in a two-player duel using keyboard, mouse or calibrated colored gloves.

现场为单人体验。使用手套时，建议一位协助者操作键鼠，帮助玩家记录校准姿势。保存校准后，识别到双手连线即可瞄准。[中文 PDF](docs/Flock-and-Flick-单人游玩指南.pdf) · [中文 Word](docs/Flock-and-Flick-单人游玩指南.docx)

The station is set up for one player. For glove play, ask a helper to use the keyboard and mouse, record the player’s calibration poses. Once calibrated, the first visible hand vector enables aiming. [English PDF](docs/Flock-and-Flick-Solo-Player-Guide-EN.pdf) · [English Word](docs/Flock-and-Flick-Solo-Player-Guide-EN.docx)

## 中文 / English

游戏支持简体中文和英文。在主窗口顶部或控制台标题旁选择 **中文 / English**，两处会同步切换。首次启动跟随浏览器语言，之后记住你的选择；切换不会重开游戏、重置投掷或清除设备连接与校准。源码更新后重新运行 `Start-Game.cmd` 并刷新页面即可。

Use the language selector in the main header or control panel to switch between Simplified Chinese and English. The choice is saved locally and synchronized with detached controls, without resetting gameplay or devices. See [bilingual requirements and maintenance](docs/Bilingual-UI.md).

## Copper contact input

The game now supports an UNO R3 copper-pad contact through the existing local p5.serialserver, plus a fully virtual contact device. Choose Two-step lock/launch or Direct launch; continuous 3-second contact cancels or pauses. Keyboard controls remain available. Camera calibration persists across rounds and menus, with player-controlled navigation and guided calibration.

Start with [Contact setup and play](docs/Contact-Input-User-Guide.md). Developers/agents should read [implementation and contract 1.2](docs/Contact-Input-Implementation.md) and [validation evidence](tasks/records/Contact-input-20261122.md). For real input run `Start-Contact-Bridge.cmd` as well as `Start-Game.cmd`; virtual input needs no board or bridge. The external bridge is not included in a clone of this repository.

## Play

On Windows, double-click `Start-Game.cmd` at the repository root, then open http://127.0.0.1:4173/. The launcher builds the current source. This machine has a private Node 24 runtime in `.local/node24`; other machines need Node 24 installed.

Desktop play opens a separate control window by default. The main game screen keeps the entire portrait rink and all bird choices. Solo choices form one compact vertical column beside the right edge of the rink: **Sunny, Puff, Orbit, Peach**, matching keys **1–4** from top to bottom. Each icon has a lower-right **2× / 1× / 0×** badge showing remaining inventory. In duel, A has its own column on the left and B on the right, with separate counts and only the active side enabled. Counts update immediately on a successful launch and restore on retry. Hover with the mouse, focus with the keyboard, or move the glove midpoint onto a bird to reveal its ability bubble. Duel bubbles open toward available space.

The control window contains exact aim angles and power percentages, launch, input settings, camera preview and calibration. The game area has no aim or power numbers and no instruction sidebar; a longer rink arrow indicates more power. Closing it or choosing **Dock controls** moves those controls back below the game. **Controls** opens it again. If popups are blocked, the controls remain available on the game page. Disable the separate-window option on the menu to start with combined controls.

Use **Fullscreen** for a larger game display. The rink is fitted to the available viewport without cropping or stretching; the four bird choices stay on the right.

## Controls

| Action | Keyboard / mouse |
| --- | --- |
| Choose a bird | 1–4 or click a bird on the right |
| Aim | Mouse movement or left/right arrows |
| Power | Mouse wheel, up/down arrows or the control slider |
| Lock | Enter |
| Launch | Space |
| Cancel / unlock | Esc |

The game footer shows a brief turn status; detailed steps and instructions stay in the control panel. A lock expires after five seconds. Turns advance only when all birds and effects have settled. The final throw opens the result screen in both windows. Input fields and sliders retain their normal keyboard behavior.

In solo the top bar shows **Target**, **Current score** and **Throws** in that order, with the current score highlighted. In duel, A and its score sit on the far left, B and its score mirror them on the far right, and Throws sits at the top right of the game heading. Scores update after each throw settles and match the control window. The active team is highlighted, and the same scores appear in the control window.

## Maps

1. **First Light**
2. **Ramparts of Thorns**
3. **Rivals in the Narrows**
4. **Fortune on Every Wind**
5. **Hearts in Harmony**

Switch solo levels directly by clicking a name in the row above the score. On narrow screens, use the Level dropdown instead. Navigation remains available in fullscreen. Switching starts the chosen level with its original birds, inventory and score, and updates the same control window. Clicking the current level leaves the round unchanged. Switching is temporarily disabled during a throw or glove calibration.

## Current rules

- The physical rink is **480 × 720**, a vertical-to-horizontal ratio of **3:2** (width-to-height **2:3**). It has rebound walls on the left, right and top; the bottom is open.
- The launch point is (240, 680), 40 units above the bottom edge. Alternative launch slots share the same height; the full bird stays inside the rink.
- The standard inventory is one Normal, one Repel, one Attract and one Sticky bird. Level 3 adds a second Normal; Level 4 adds a second Sticky. Both use five throws. Duels retain four birds per player.
- Solo levels require 6, 11, 12, 14 and 14 points. Each bird, including an initially placed bird, scores the highest region containing its **center point**, regardless of how much of its body crosses the boundary; nested regions never add together.
- Level 1 follows a 700-wide by 1050-high sketch, uniformly scaled by 24/35. Two solid side triangles have 137.14-unit legs, upper vertices at y=274.29 and bases at y=411.43, leaving a 205.71-unit central gap. They rebound exactly like the walls (0.85 normal restitution, unchanged tangential velocity).
- Level 1 has nested dashed regions worth 1, 2 and 4 points. The outer region fills the upper basin. The 2-point rectangle spans x=137.14–342.86 and y=20–274.29. The centered 4-point square is 137.14 by 137.14, with a 36-unit top margin. These top offsets keep all three boundaries separate while retaining the square's requested size. Its pass target is 6 points after four throws. Only dashes beside the solid rails are pulled inward for visibility; playable region edges follow their actual scoring boundaries.
- Level 3 uses the 480-wide sketch, with shared borders inset to leave clear gaps: the outer 1-point region extends to y=480, the 2-point rectangle spans x=20–460, y=20–240, and the upper-right 4-point rectangle spans x=240–450, y=80–230. Side triangles have vertices (0,400)/(80,480)/(0,560) and (480,240)/(480,400)/(400,320). The central rectangle is estimated from the sketch at (240,320)/(320,400)/(280,440)/(200,360), satisfying the centered top vertex and collinear lower-right/upper-left bank edges (x+y=720).
- Level 4 has concentric 480-, 200- and 100-unit squares centered at (240,240), worth 1, 2 and 4 points. Three inward-pointing right-isosceles triangles have 60-unit hypotenuses on x=60, y=60 and x=420. Four diagonal rectangles each cover the area of four such triangles (3600 square units), with vertices on the extended hypotenuse lines. Pencil construction lines are omitted.
- Level 4 begins with two ordinary yellow birds centered at (240,122) and (240,358), externally tangent to the 2-point square. They start with no effect, remain dynamic, score normally, and do not consume inventory or throws. The initial score is 2. Retry restores them to these positions.
- Level 2 has centered scoring squares with sides 480, 320 and 110, worth 1, 2 and 4 points. Their top edges are y=0, 40 and 48, retaining a small visible gap above the 4-point zone. The bowtie obstacle consists of two side triangles and a central diamond, equivalent to four right-isosceles triangles with hypotenuse 80; its center is (240,259), halfway between the inner scoring zones' bottom edges. One ordinary yellow bird starts at (240,420), halfway between the outer two bottom edges. The initial score is 1, with four throws and target 11.
- Level 5 has a 480-square 1-point region, an actually inset 440-by-240 2-point region at (20,80), and two 100-square 4-point regions at (40,180) and (340,180). The nominal 480-wide second region is reduced by 20 on each side; its paint, dashes and scoring boundary agree. Each upper chevron is three joined squares with diagonals 80. The lower bank joins five such squares and one right-isosceles triangle with hypotenuse 80. Convex sensor pieces share a single exterior collision outline, retaining concave notches without internal bounce seams.
- Level 5 starts ordinary yellow birds at (240,516), (240,342) and (240,198): below the 1-point bottom edge, above the lower bank's central horizontal edge, and below the line joining both 4-point top edges. Their centers score 0, 1 and 2 respectively, so the initial total is 3. The lowest bird is 18 units below its original tangent position; the other two retain their tangencies. They are effect-free, dynamic, restored on retry, and do not spend throws. One of each bird type gives four throws; the target is 14.
- Duels offer the same five maps, with all environmental geometry enlarged uniformly by 1.3: rink 624 by 936, launch (312,884), scoring borders, obstacles and painted markings. Bird radius remains 18; throw speeds and special effects remain the same. No preplaced birds appear in duel. The full rink still fits the viewport. Select a map before starting or use **Map** in the top toolbar to begin a fresh round on another arena. Map changes are disabled while birds are moving.
- A duel has eight alternating throws. Both teams independently add the highest 1/2/4-point region containing each of their bird centers. A rematch exchanges the first player.
- Aim ranges from −90° to +90°. Maximum launch speed is 26.25 (75% of the previous 35), with 15% default power. Special effects apply only during the bird’s own throw.
- Repel and Attract remain anchored while their effect is active. Sticky birds separate after settling.
- Solo birds have no team letters. Duels retain the A/B labels.
- Normal play shows only the direction arrow, whose length increases with power and freezes when the shot is locked. Use **Show landing preview** in either mode’s control panel to reveal an estimated path and landing marker. It includes walls and banks, ends at first bird contact, and excludes later bird movement and special effects. The toggle works in detached controls and preserves the locked shot.

## Glove input

Choose **Colored gloves + keyboard** on the menu. In the control window, start the camera or the synthetic simulation and record neutral, close and far poses. The simulation uses the same local OpenCV pipeline as camera input and requests no camera permission.

The hand line in the mirrored preview now aligns directly with the shot: one hand above the other means straight ahead (0°), leaning right aims right, and leaning left aims left. The simulator's angle slider uses the same convention. Calibration sets comfortable distance/power limits, without rotating the hand line to a new zero. Leave **Invert aim direction** off for direct alignment. Separated vertical gloves work in both red/green and double-green modes. After this update, refresh and repeat calibration.

Once the calibrated hand vector is visible, move the hand midpoint over the active bird column: right in solo; left for A and right for B in duel. Move vertically to preview abilities; keep the close pose over a bird for 600 ms to select it. Glove hit areas follow the visible cards after resizing or detaching controls. Leaving a card clears dwell progress. Rotate the hand pair for direction and spread the hands for power. Enter, Space and Esc remain available for confirmation. Two-player mode calibrates each player independently.

Real gloves, lighting, camera placement and latency still require hands-on testing. Images stay on the local device.

## Development and verification

The game project is `stack-starter-v2/`; `interface-v1.1/` mirrors shared defaults, contracts and fixtures. Development continues on `game-work`, incorporating the glove-input baseline from `motion-work` at `6e71d5d`. The earlier local version is preserved as `backup/pre-ui-20261121`.

Use Node 24 and the committed lock file:

```powershell
cd stack-starter-v2
npm.cmd ci
npm.cmd run doctor
npm.cmd run check:vendor
npm.cmd run check:english
npm.cmd test
npm.cmd run build
npm.cmd run preview
```

`npm.cmd run dev` serves the development build on http://127.0.0.1:5173/. On macOS/Linux use `npm` instead of `npm.cmd`.

Diagnostics: `/dev/game.html` for game input and physics, `/dev/motion.html` for glove tracking and calibration, and `/dev/stack.html` for the original environment check. These pages are included in the build.

All game content must remain English. `AGENTS.md` records this requirement; `check:english` runs automatically during the build and rejects Chinese text in game source, assets and HTML metadata. Shared protocol versions remain 1.1 for public input and 1.0 for the vision worker.

Latest verification: [In-game level navigation](tasks/records/Level-navigation-20261122.md). Earlier coverage: [Duel maps and landing preview](tasks/records/Duel-maps-preview-20261122.md).
