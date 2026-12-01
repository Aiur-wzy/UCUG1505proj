# Flock & Flick

A local bird-curling game for UCUG1505 Creative Coding and Interactive Art. Play five solo levels or take turns in a two-player duel using keyboard, mouse or calibrated colored gloves.

现场为单人体验。手套使用默认校准即可开始。需要个人校准时，建议一位协助者操作键鼠记录姿势。识别到双手连线即可瞄准。[中文 PDF](docs/Flock-and-Flick-单人游玩指南.pdf) · [中文 Word](docs/Flock-and-Flick-单人游玩指南.docx)

The station is set up for one player. Glove play starts with default calibration. For a personal fit, a helper can record poses with the mouse. On either profile, the first visible hand vector enables aiming. [English PDF](docs/Flock-and-Flick-Solo-Player-Guide-EN.pdf) · [English Word](docs/Flock-and-Flick-Solo-Player-Guide-EN.docx)

## 中文 / English

**Windows 桌面入口**　双击 `Start-Game.cmd`，游戏会在项目专用的 Flock & Flick SerialControl 中打开。选「手套」并开始游戏，在独立控制面板点「连接桌面 USB」，选择 UNO 的实际 COM 口，再点「打开所选串口」。单人和双人都显示 D2/D3；单人仅 D2 操作，双人按回合启用对应玩家。上传固件后请关闭 Arduino 串口监视器。桌面模式直接访问 USB。开发用 `Start-Game.cmd --lab`，浏览器兼容入口用 `Start-Game.cmd --web`。

游戏支持简体中文和英文。在主窗口顶部或控制台标题旁选择 **中文 / English**，两处会同步切换。首次启动跟随系统或浏览器语言，之后记住你的选择。更新源码后，关闭游戏并重新运行 `Start-Game.cmd`。

Use the language selector in the main header or control panel to switch between Simplified Chinese and English. The choice is saved locally and synchronized with detached controls, without resetting gameplay or devices. See [bilingual requirements and maintenance](docs/Bilingual-UI.md).

## Copper contact input

The desktop app opens the UNO R3 over native USB serial. The browser edition uses the course p5.serialserver. Both support the virtual contact device, two-step or direct launch, and a continuous three-second hold to cancel or pause.

Start with [Contact setup and play](docs/Contact-Input-User-Guide.md). See [implementation and interfaces](docs/Contact-Input-Implementation.md) for the desktop and browser paths. For real USB in browser mode only, also run `Start-Contact-Bridge.cmd`.

## Play

On Windows, double-click `Start-Game.cmd` to build and launch the desktop game. Choose Gloves, start the game, then select **Connect desktop USB → UNO port → Open selected port** in Player controls. Other machines need Node 24 and internet for the first dependency installation. Use `Start-Game.cmd --lab` for the desktop development lab or `Start-Game.cmd --web` for the browser at http://127.0.0.1:4173/.

Controls always open in an independent window on desktop and mobile. The main game screen keeps the entire portrait rink and all bird choices. In keyboard mode, solo choices form one compact vertical column beside the right edge of the rink: **Sunny, Puff, Orbit, Peach**, matching keys **1–4** from top to bottom. Each icon has a lower-right **2× / 1× / 0×** badge showing remaining inventory. In duel, A has its own column on the left and B on the right, with separate counts and only the active side enabled. Counts update immediately on a successful launch and restore on retry. Hover with the mouse, focus with the keyboard, or move the glove midpoint onto a bird to reveal its ability bubble. Duel bubbles open toward available space.

The control window places its title and language switch at the top, followed by the same keyboard/glove selector as the game sidebar, landing preview and aim/power sliders. Glove mode keeps that base visible and appends device connection, glove tracking/preview, three-pose calibration, then collapsed color settings, in that order. Repeated guidance, phase steps, shot buttons, diagnostic controls and duplicate navigation are removed in both modes. Real-device port selection remains available; draggable simulation is available in the development lab. Use Enter to lock, Space to launch and Esc to cancel. The main game shows a live power percentage at the top right while aiming. Closing the control window keeps its live contents hidden; **Controls** reopens the same session. If the browser blocks it, allow popups and retry. An initial blocked window keeps the player on the menu instead of starting inaccessible calibration. There is no dock action or separate-window checkbox.

Use **Fullscreen** for a larger game display. The rink is fitted to the available viewport without cropping or stretching; the four bird choices stay on the right.

## Expanded rink, live camera and shot feedback

The desktop game puts navigation, scores and actions in a left sidebar. The complete rink uses the available height and a 2-3x render buffer adapted to the display; physics and aiming keep the same world coordinates. Fullscreen uses the full viewport width even with detached controls. Repel and Attract birds have no permanent outer rings. Their radial effect appears only while the skill is active. Sticky birds have no permanent red dots outside the body.

In glove mode, four birds form a horizontal row directly above a larger tracked camera, with matching widths. In duel the row shows the active team's inventory. Raise the hand midpoint into the top band of the mirrored camera and move left/right: the corresponding bird highlights and shows its ability immediately. A bright midpoint cursor points into four illustrated zones matching the bird row. Leaving the band clears the target. With copper connected, tap while the same available bird is highlighted. Without copper, bring the gloves close and hold the cursor over a bird until its 600 ms progress ring fills. Both windows share the same stream, including when the control window is closed and reopened.

Phase transitions appear in the center for 1.6 seconds, at most once per turn, even after pause/resume, unlocking or cancelling a selection. Launching clears the preceding phase notice and does not display a glide notice. Each settled shot shows its net change (`+4`, `−2` or “No score change” / “分数不变”) in a centered card for 2.4 seconds, then disappears. Duel feedback identifies the shooter and both team changes. Final-shot feedback finishes before the result screen appears. No permanent phase or score-change card remains beside the rink.

Original Web Audio sounds provide a launch whoosh, strength-sensitive bird and bank impacts, water-like Repel pulses and an inward Attract wind. Sounds are synthesized or served from bundled local recordings, and all follow the sound toggle.

A compact power card at the top right shows the live percentage and a meter while aiming with either keyboard/mouse or gloves. Locking preserves the shot's power and changes the card to a warm locked style. It stays outside the rink and camera, and hides during selection, flight, pause and results.

## Controls

| Action | Keyboard / mouse |
| --- | --- |
| Choose a bird | 1–4 or click a bird on the right |
| Aim | Mouse movement or left/right arrows |
| Power | Mouse wheel, up/down arrows or the control slider |
| Lock | Enter |
| Launch | Space |
| Cancel / unlock | Esc |

Brief centered notifications mark selection/aiming phase changes; locked aim is shown only by the gold lock badge on the right-side power card. The badge disappears when the lock ends. Glove setup instructions stay in the control panel. A lock expires after five seconds. Turns advance only when all birds and effects have settled. The final throw opens the result screen in both windows. Input fields and sliders retain their normal keyboard behavior.

Sound output is boosted to 1.8x after compression (20% above the previous 1.5x). Successful bird selection uses a short Kenney CC0 pluck. Every score recap plays the three-note ascending cue; when the final recap finishes and results appear, victory plays a local CC0 applause/cheer mix and defeat plays an original descending arcade phrase. Duel ties use a neutral chime. Audio sources/licenses are in `stack-starter-v2/public/audio`; muting or leaving/restarting cancels pending and active sounds. Sticky bonds and motion trails render beneath all bird bodies to avoid colored overlays on a partner.

In solo the top bar shows **Target**, **Current score** and **Throws** in that order, with the current score highlighted. In duel, A and its score sit on the far left, B and its score mirror them on the far right, and Throws sits at the top right of the game heading. Scores update after each throw settles and match the control window. The active team is highlighted, and the same scores appear in the control window.

## Maps

1. **First Light / 初来乍到**
2. **Ramparts of Thorns / 荆棘护栏**
3. **Rivals in the Narrows / 冤家路窄**
4. **Fortune on Every Wind / 八方来财**
5. **When Smiles Bloom / 喜笑颜开**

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

Solo uses A’s pair (D2/GND). Duel uses two glove pairs, one UNO R3 and one camera: A uses D2/GND, B uses D3/GND. Both players start with the default range; each may customize it. On a turn change the outgoing player steps out and the active player enters. Both pairs use the configured tracking colours. Upload the dual-channel sketch for duel.

Choose **Colored gloves** on the menu, then click **Start a flight** to enter the game and open its independent control window/camera. Menu choices alone do not start play or calibration. During play, **Gloves** in either window starts the camera immediately, with **Two green gloves** selected by default. Use the Three-pose calibration section to record neutral, close and far poses. Solo is locked to Player A; duel lets you choose A or B without changing the game turn. Switching keeps completed pose samples for each player. Saved players are listed at the bottom of the device connection section. The sidebar’s **Mouse & keys** button also exits calibration and restores keyboard play. Browser camera permission is still required. The development simulation uses the same local OpenCV pipeline and requests no camera permission.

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

Player-facing game content supports Simplified Chinese and English. The header brand/tagline, menu eyebrow/title, illustration note/sticker and site footer remain English in both languages. The two-line menu subtitle is removed. `AGENTS.md` records the requirements; `check:i18n` validates the bilingual catalog during the build (`check:english` is its compatibility alias).

Latest verification: [In-game level navigation](tasks/records/Level-navigation-20261122.md). Earlier coverage: [Duel maps and landing preview](tasks/records/Duel-maps-preview-20261122.md).
