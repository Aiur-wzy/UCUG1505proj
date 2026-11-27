# Contact input: setup and play

This guide covers the implemented CC1 contact input. The original game rules, five maps and keyboard controls remain available. Use the local Windows installation, not a remote HTTPS page connected to an insecure local socket.

## 准备与就绪

从菜单选择瞄准方式后，主画面和控制台会同时显示瞄准来源、确认方式和下一步。选键鼠即可开始。选手套后启动摄像头或模拟色块，按中立、近距、远距的顺序校准。看到 3/3 后核对方向与力度，再保存校准。双人模式分别提示 A、B 的进度。

保存校准后，识别到双手连线即就绪，任意有效手距都可以选鸟和瞄准。短暂干扰时会持续匹配并将箭头保留最多约 0.2 秒；持续丢失时暂停瞄准，一旦重新识别就自动恢复。双步锁定后可将两手移出画面，在锁定后 5 秒内再次触碰并松开铜片发射。模拟输入可勾选「手套色块断裂与同色噪点」复测。铜片测试完毕后点击「结束触碰测试」。

## Quick start without hardware

1. Run `Start-Game.cmd` at the repository root and open `http://127.0.0.1:4173/`. Refresh an already open game after a new build.
2. For a single screen, clear **Separate game and controls** in the menu. The player must be able to see the controls, whether combined or on a second display.
3. In **Player controls**, choose **Virtual contact**, then **Connect virtual device**. Wait for **Contact ready**. This runs without the serial bridge, UNO or camera permission.
4. Enable **Contact test only**, press **Tap** three times and check the counter. Disable test mode afterwards; allow the contact to rearm.
5. Choose **Set up / use gloves** in player options. Choose **Start simulated gloves**. The noisy colored image is processed by the real local OpenCV Worker.
6. Calibrate the three poses. In the synthetic controls, use angle 0 (one glove above the other) and distances 100 for neutral, 50 for close, and 180 for far. Select the corresponding player **Record ... pose** option: a 1.5-second countdown lets you release the contact and adopt the pose; sampling then needs one stable second. Check the direction/power readings and select **Direction and power correct: save calibration**. Leave aim inversion off for direct alignment with the preview line.
7. Start a solo game. After calibration, the first detected hand vector enables glove input at any distance. Choose a bird, then vary **Aim angle** and **Hand distance** gradually. The rink arrow updates continuously.
8. Use **Tap** to lock, separate for at least 100 ms and wait for the 350 ms lock guard, then tap again to launch. The Tap convenience button is a real 100 ms simulated contact, not a direct FIRE call.
9. **Hold 3 s** runs a continuous contact timer. From aiming it pauses; from a locked shot it cancels the lock. In pause, choose **Use Direct confirmation** to try one short tap that locks and launches atomically.

Mouse-clicking a player option also works. To navigate with contact alone, enable **Scan options automatically** and tap while the desired option is highlighted. Keep scanning enabled while tapping; disabling scanning restores glove pointing. A press freezes the highlighted target until release. Outside scanning, the glove midpoint points at on-screen options; bird pointing follows the actual cards beside the rink, even with detached controls.

The **Touch / Hold** button supports pointer capture and focused Space down/up. Release outside still ends the touch; pointer cancellation or losing focus cancels it. **Cancel touch** abandons a simulated gesture. Dragging the colored blocks changes vision only and never clicks or fires.

## Actions

Direction now follows the actual line between the hands in the mirrored preview: vertical is 0 degrees, leaning right is positive, and leaning left is negative. The upward-pointing end determines the shot, regardless of glove color order. Simulation and camera input use the same rule. Neutral calibration records a stable pose but does not rotate this direction; close/far poses still set power. Two separately visible green gloves may align vertically. At exactly horizontal, the axis has no upward end; right is the deterministic tie-break. Avoid that boundary for ordinary forward shots. Aim inversion is an explicit optional left/right reversal.

中文复测：刷新后重新校准，保持「反转瞄准方向」关闭。模拟「瞄准角度」0° 时两色块应一上一下，游戏箭头向上；+30° 时色块连线和箭头都向右倾 30°；−30° 时都向左倾 30°。间距改变力度，拖动角度不应再产生互余映射。真实手套按镜像预览中的同一连线方向操作。

| Situation | Short release | Continuous 3-second contact |
| --- | --- | --- |
| Menu / result / pause | Activate highlighted option | Result: menu; pause: resume; root menu: no action |
| Calibration | Start next pose countdown or confirm/save | Back one pose / abandon current sample |
| Choosing a bird | Select highlighted available bird | Pause |
| Aiming, Two-step | Freeze the pre-contact preview and lock | Pause without launching |
| Locked, either mode | Launch after a separate contact and guard | Cancel lock once |
| Aiming, Direct | Freeze and launch once | Pause without launching |
| Flight | Discard | Discard |

The short window is 8–1500 ms after firmware filtering. Releasing after 1500 ms but before 3000 ms does nothing. A long hold never also emits a click on release. Locks normally expire after 5 seconds. A cancellation hold begun before the deadline may finish, but never permits a launch after that original deadline. Separate fingers and start a new gesture after a phase/player change, fault or recovery.

**Enter locks, Space launches, Esc cancels** in both confirmation modes. Arrow keys/mouse still control the keyboard preview. Numeric values remain in the control deck. Camera tracking continues when keyboard aiming is selected; **Stop input** explicitly stops it.

The landing estimate is initially off. Toggle **Show landing preview** in controls, or hold to pause and select **Show aiming estimate**. It includes banks and walls, stops at first bird contact, and does not predict special effects. It is presentation only and is disabled during a pending contact. Amber indicates a pending or locked snapshot; gray indicates unavailable glove tracking. Releasing an abandoned gesture restores the live preview.

## Real UNO and copper pads

1. Wire UNO **D2 → pad A** and **GND → pad B**. D2 uses `INPUT_PULLUP`; touching is LOW. An optional 1 kohm series resistor can sit in the D2 lead. Do not connect touching pads between 5V and GND. Use insulated joints and wrist strain relief.
2. Open `firmware/copper-contact/copper-contact.ino` in Arduino IDE. Select **Arduino Uno**, identify its actual port, and upload. Close Serial Monitor/Plotter afterwards. Disconnect the game's real device first if uploading again.
3. Run `Start-Contact-Bridge.cmd`. It reuses the existing external course tool; it does not install another bridge. Run `Start-Game.cmd` separately.
4. Choose **Real Arduino (local bridge)** and **Connect local bridge**. Refresh ports, select the identified UNO, and **Open selected port**. The game uses 9600 baud. The first listed port is never opened automatically.
5. Wait for protocol readiness, then separate the copper pads for rearm. Perform three deliberate test taps before entering gameplay. Old Blink/sensor firmware is not CC1: a handshake timeout means you must check the sketch, port and exclusive serial access.
6. Choose **Start camera**, permit camera access, and calibrate neutral/close/far using your actual comfortable hand positions. Record each pose with separated contacts. Copper contact and visible glove regions are separate sensors.

For duel, share one instrumented glove set. Each player calibrates once in the current camera session. Hand over between turns, check the active A/B indicator, separate the pads and bring both gloves into view before selecting. Profiles survive retry, map changes and the lobby, but not page reload or an explicit stopped/restarted camera. Changing color settings requires calibration again.

## Another developer's computer

The game needs Node 24 and `npm ci` in `stack-starter-v2`. Virtual contact needs nothing else. The real bridge is **outside this Git repository**: obtain the already configured course `Arduino IDE/p5.serialserver-main` folder with its package/lock files, install its dependencies on that computer, and keep its existing launcher. Do not copy another machine's native `node_modules`.

Defaults resolve relative to the repository: `../../Arduino IDE/p5.serialserver-main`. To use another location, set environment variable `FLOCK_SERIAL_BRIDGE`. The bridge uses the system Node executable under Program Files on Windows; override with `FLOCK_BRIDGE_NODE` if necessary. Its Node must be 20 or newer. The game keeps its separate Node 24 runtime.

From `stack-starter-v2`, using Node 24:

```powershell
node scripts/contact-bridge.mjs check
node scripts/contact-bridge.mjs start
# End use intentionally; this stops only the configured bridge instance.
node scripts/contact-bridge.mjs stop
```

The preflight reports actual Node, bridge, serialport and ws versions and runs native port enumeration. Verified package versions here are p5.serialserver 0.0.34, serialport 13.0.0 and ws 8.22.2. The old launcher prints a historical COM8 line; use the fresh enumeration, never that old line, to choose a port.

Only one game owner should use the bridge. Close legacy p5 lab pages and Serial Monitor. The bridge allows shared port clients and has no exclusive lease: a client can close another client's port. Its HTTP 8080 page is a tool example, not the game. Keep HTTP 8080 and WebSocket 8081 on loopback. A busy port or unrelated process is reported, never killed automatically.

## Recovery and diagnostics

- **No bridge**: start the configured server, then reconnect; or choose Virtual contact.
- **No CC1 response**: check firmware, actual COM selection, 9600 baud, USB data cable, Serial Monitor and other clients. Retry is explicit; commands are not replayed.
- **Heartbeat lost / reset / sequence gap**: pending touches and dependent locks are cleared. Reconnect, separate contacts and rearm; no automatic shot.
- **Tracking lost while aiming**: brief interference holds the last aim for up to 0.2 seconds while tracking continues. After a longer loss, new locks and direct throws wait for the hands. The first valid hand vector restores aiming automatically, even with hands apart. Once locked in two-step mode, the shot uses its saved aim and power. The player can take both hands out of view and tap again within the five-second lock window. Long-hold back/pause and deliberate keyboard fallback remain available.
- **Page hidden**: reconnect contact after returning, rather than replaying buffered events.
- **Virtual fault tests**: sequence gap, duplicate, old timestamp, heartbeat stop, board reset, unplug, oversized line, and a firmware-debounce bounce model. The bounce model is not an electrical measurement. Use test-only mode before fault experiments.
- A disconnected glove wire can look exactly like an open switch. Heartbeats prove board communication, not pad continuity. Check the contact-test counter every session.

Physical acceptance still requires real gloves/UNO: 100 deliberate cycles, duplicate/miss counts, actual snapping versus slower taps, lighting and cable movement, median/P95 latency, two-player handover, and two novice user trials. Software simulation does not establish those results.
