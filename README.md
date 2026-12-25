# TAVI trainer: an unofficial Navitor Vision model

> **Unofficial training model.** Not an Abbott product, not the Navitor IFU and not medical advice. No endorsement is implied.
> Sizes and procedure rules come from the Navitor Instructions for Use (IFU) and other public sources. Forces, friction and pacing effects are teaching estimates.
> Always follow the current IFU and your local protocol.

**[Open the trainer](https://rodnieoro08.github.io/navitor-3d-simulator/)**. It runs in the browser on a computer, tablet or phone. There is nothing to install.

![The home screen: the case, the valve, the handle, the results and the nine steps](docs/v19-home.jpg)

![The check at 80%, X-ray view with the 3D view beside it](docs/v17-check-at-80.jpg)

## What you do

You take one patient from the groin to closure in nine short steps. It takes about five minutes.

| Step | What it teaches |
|---|---|
| 1. Get in | Follow the wire round a calcified bend without force |
| 2. Set the rotation | In the descending aorta, level with the annulus: 2 Vision markers on the inner curve, 1 on the outer |
| 3. Round the arch | Keep the capsule in the middle of the vessel |
| 4. Cross the valve | Cusp-overlap view, inner-shaft marker on the annulus, then check the commissure posts again |
| 5. Land the valve | Turn the wheel slowly to the lock at 80%, aiming for 3 mm below the annulus |
| 6. Check at 80% | Both sides in the 3-cusp view, wire at mid-ventricle, system neutral, and only then unlock |
| 7. Release | Finish the wheel slowly |
| 8. Take the system out | Three tabs free in two views, back to the descending aorta, then close the nosecone |
| 9. Check and close | Aortogram, wire and pigtail out, iliac angiogram, two closure devices, bleeding stopped |

Everything starts from the home screen, and *Home* leads back to it at any time. The case waits there until you continue.

- **Guided case**: one instruction at a time, and only the control you need for it. *Show me* does the step for you and *Why?* gives the reason.
- **On my own**: every control, no hints.
- **One step**: start at any of the nine. The simulator does the ones before it, and only the rest is scored.
- **Look at the valve**: turn it, open and close the capsule, and tap a part to see what it is for.

A score sheet of ten checks at the end says what went well and what to change next time.

| | |
|---|---|
| ![Lining up the posts](docs/v17-posts.jpg) | ![The final aortogram](docs/v17-aortogram.jpg) |
| ![The valve on its own](docs/v17-valve.jpg) | ![The guided case on a phone](docs/v17-phone.jpg) |

## What is real and what is not

- **The valve and the delivery system** are drawn from published sizes: a 27 mm valve, 48 mm tall, 36 cells in four rows of nine, three Vision markers 3 mm above the inflow edge, on a 6.3 mm capsule. How far the frame stretches when it is crimped is calculated from those sizes.
- **The procedure rules** follow the IFU: 3 mm target depth, at most two re-sheaths, a full re-sheath before the valve is moved, the wire at mid-ventricle before release, and the tabs checked in two views at right angles. Checking both sides at 80% and keeping the system neutral before release come from the published supplement listed below.
- **The lock** engages at 80%. Up to there the valve can be taken back into the capsule. After it, it cannot. At the lock the wheel still turns, with a clicking sound, but the valve does not move until the lock button is pressed.
- **The marker pattern** is worked out from the vessels of this patient. Posts that match the native commissures give two markers on the inner curve and one on the outer.
- **The patient is invented**: a 24 mm annulus, severe stenosis and a calcified iliac bend. It is not taken from a real scan. Each new case is a little different: eight tested variations of the starting rotation and of how far the arch turns the valve.
- **The X-ray picture** is calculated from the thickness and density of everything the beam passes through. It is not a dose or image-quality model.
- **Forces, friction, pacing effects and speeds are estimates.** They show the direction of an effect, not its size.

### Sources

- Navitor and FlexNav Instructions for Use
- [INTENSIVE study protocol, ClinicalTrials.gov NCT07359898](https://cdn.clinicaltrials.gov/large-docs/98/NCT07359898/Prot_SAP_000.pdf): valve dimensions by size; implant steps at 3 mm and at 80%
- [Navitor TAVI system project page, Medical Device Network](https://www.medicaldevice-network.com/projects/navitor-transcatheter-aortic-valve-implantation-tavi-system-us/): 9 cells in the annulus section of the stent
- [Navitor supplement, Cardiac Interventions Today, Sep/Oct 2024](https://assets.bmctoday.net/citoday/pdfs/cit0924_Abbott_Supp_JPAUS.pdf): recapturable until the lock at 80%; check cusp overlap and LAO there; neutral system before release
- [Self-expanding valve for native aortic insufficiency: rationale and technique, PMC13643569](https://pmc.ncbi.nlm.nih.gov/articles/PMC13643569): controlled ventricular pacing at 120 beats/min during a Navitor deployment
- [TAVR technique and current approaches, IntechOpen](https://www.intechopen.com/chapters/88242): controlled pacing at 90-130/min when needed (written about the CoreValve/Evolut family)

<details>
<summary>All 69 numbers in the model: 9 from the IFU, 11 from other public sources, 7 calculated from those, 42 estimates</summary>

| Name | Value | Unit | Meaning | From |
|---|---|---|---|---|
| valveMm | 27 | mm | Navitor Vision valve size (NVRO-27) | IFU |
| annulusRangeMm | 23-25 | mm | labelled annulus diameter range for the 27 mm valve (case annulus 24 mm) | IFU |
| stentHeightMm | 48 | mm | stent height excluding the retainer tabs, fully expanded | public |
| commissureHeightMm | 24 | mm | height of the commissure attachment feature above the inflow edge | public |
| halfCellHeightMm | 8 | mm | half cell height of the inflow lattice (the 3 mm target depth is below the first node row) | public |
| cuffHeightMm | 10 | mm | height of the NaviSeal outer cuff | public |
| inflowDiaMm | 27 | mm | valve inflow diameter (non-flared annulus section) | public |
| outflowDiaMm | 27 | mm | valve outflow diameter at the leaflets | public |
| aorticStentDiaMm | 44 | mm | free diameter of the aortic crown (constrained by the aorta in situ) | public |
| markerHeightMm | 3 | mm | Vision tantalum markers sit this far above the inflow edge, one under each commissure | IFU |
| inflowStruts | 9 | - | cells in one ring of the frame at the annulus | public |
| retainerTabs | 3 | - | retainer tabs held in the retainer receptacle until full deployment | IFU |
| capsuleOdMm | 6.3 | mm | FlexNav LG valve capsule outer diameter (15 F equivalent) | IFU |
| workingLengthCm | 107 | cm | FlexNav delivery system working length | IFU |
| targetDepthMm | 3 | mm | how far the inflow edge should sit below the annulus (non-coronary side: not less than 3 mm, and less than the length of the membranous septum) | IFU |
| maxResheaths | 2 | - | do not re-sheath more than two times before final release | IFU |
| frameCrimpRadiusMm | 2.6 | mm | crimped frame radius = capsule bore (OD - 2 x wall) with running clearance | calculated |
| strutLenMm | 9.28 | mm | length of one inflow-lattice strut (9 cells of 27 mm circumference, 8 mm half cell) | calculated |
| stretchLower | 1.17 | - | crimped / expanded height of the lattice below the commissures (struts keep their length) | calculated |
| stretchUpper | 1.2 | - | the same for the crown, which flares from 27 to 44 mm | calculated |
| frameCrimpLenMm | 57 | mm | crimped stent length: all four rows of cells stretched | calculated |
| frameFreeLenMm | 48 | mm | expanded stent length (= stent height) | public |
| capsuleTravelMm | 59.2 | mm | capsule retraction that frees the retainer tabs (100% on the wheel) | calculated |
| releaseRampMm | 9.2 | mm | a cell opens over one crimped half-cell of capsule travel (its upper node must clear the mouth) | calculated |
| frameFreeRadiusMm | 13.5 | mm | free inflow radius | public |
| annulusRadiusMm | 12 | mm | native annulus radius of this case (24 mm annulus, inside the 23-25 mm range) | IFU |
| wheelTurnsFull | 20 | turns | wheel turns for full retraction -> turns per mm = wheelTurnsFull / capsuleTravelMm | estimate |
| lockFraction | 0.8 | - | partial deployment lock: the wheel clicks and the lock button must be pressed to continue; no recapture past it (gray zone) | public |
| safeSpeedMmS | 4.4 | mm/s | capsule speed below the lock that stays under control | estimate |
| safeSpeedPost80MmS | 3.9 | mm/s | the same after the lock, while the crown is being freed | estimate |
| annulusCompliance | 0.25 | - | fraction of the oversize the calcified annulus yields to | estimate |
| hysteresisMm | 4 | mm | play of the frame: on resheath it stays open until the capsule has travelled this far back | estimate |
| cofRefN | 42 | N | chronic outward force of the 27 mm frame at the bottom of its range (23 mm) | estimate |
| cofSlopePerMm | 0.06 | 1/mm | relative fall of the chronic outward force per mm of annulus diameter across the use range | estimate |
| gripForceScaleN | 26 | N | radial force at which the frame grips ~63% (grip = 1-exp(-F/scale)) | estimate |
| seatDropMm | 4.2 | mm | depth the inflow edge settles to once the frame wedges in the root | estimate |
| foreshortCouplingMm | 0.16 | - | fraction of the frame shortening that pulls an UN-gripped inflow edge up toward the aorta (the tabs are fixed) | estimate |
| kPressMm | 1.8 | mm per unit | depth shift per unit of system forward pressure above/below neutral (0.5) | estimate |
| kWireMm | 1.5 | mm per unit | depth shift per unit of wire tension above/below neutral (0.3), at wire stiffness 1.0 | estimate |
| wireStiffness | 1 | - | default wire stiffness factor (1 = pre-shaped super stiff; >1 stiffer) | estimate |
| kStiffTiltMm | 0.35 | mm | extra NCC-vs-left-cusp tilt per +1.0 of wire stiffness above 1.0 (straightened root) | estimate |
| tiltPerInstabilityMm | 0.7 | mm | tilt added at zero stability (poor pressure / wire tension) | estimate |
| tiltPerLateralMm | 0.06 | mm/mm | tilt added per mm of lateral offset of the shaft | estimate |
| kWirePushTiltMm | 0.9 | mm | how much pushing the ventricular wire lifts the left cusp side | estimate |
| kSysTiltMm | 0.8 | mm | how much pushing the whole system lifts the left cusp side, or pulling it back lowers it | estimate |
| septumDepthMm | 5 | mm | NCC depth at which the frame meets the membranous septum (soft stop) | estimate |
| septumStiffness | 0.4 | - | fraction of the further push that passes the septum stop | estimate |
| fricBaseNcc | 0.12 | mm | static friction against the native NCC leaflet, before grip | estimate |
| fricBaseLcc | 0.22 | mm | static friction against the left-cusp leaflet and calcium, before grip | estimate |
| fricGripMm | 0.3 | mm | extra static friction at full grip (radial force x friction coefficient) | estimate |
| fricCalcLccVarMm | 0.15 | mm | case-dependent extra calcium friction on the left cusp (0..1 x this) | estimate |
| kineticRatio | 0.5 | - | kinetic / static friction (sliding after break-away) | estimate |
| slipRatePerS | 7 | 1/s | how fast a slipping side closes the gap to its target | estimate |
| rootAssistMm | 0.12 | mm per mm | root motion shakes the frame free: mm of break-away help per mm of root swing | estimate |
| paceOff | 1 | - | root motion / ejection drag factor without pacing | estimate |
| pace120 | 0.45 | - | factor at controlled pacing ~120 bpm (used during unsheathing only if needed) | estimate |
| paceRapid | 0.15 | - | factor at rapid pacing | estimate |
| flowPushN | 0.9 | - | LV ejection push toward the aorta without pacing (scaled by pace factor) | estimate |
| forwardPushN | 0.6 | - | resting forward push of the stiff system toward the LV | estimate |
| netForceScale | 0.5 | - | scale of tanh() that turns net force into a migration direction | estimate |
| migrationMmPerMmS | 0.23 | mm per (mm/s) per s | uncontrolled migration per mm/s of wheel speed above the safe speed | estimate |
| popPerMmS | 0.2 | mm per (mm/s) | spring-back jump of the crown per mm/s above the safe speed after the lock | estimate |
| popUnpacedMm | 1.3 | mm | spring-back pop toward the aorta at release when the heart is not rapid-paced (case-card release) | estimate |
| popRadialRelief | 0.3 | - | fraction of a pop absorbed by grip (pop x (1 - this x grip)) | estimate |
| resheathBaseN | 4 | N | drag of the capsule sliding back over the shaft | estimate |
| resheathPerExpN | 14 | N | added resheath force at full mean expansion | estimate |
| resheathLockRiseN | 22 | N | extra force that builds as the lock is approached | estimate |
| resheathHystN | 5 | N | extra force on the way back (recapture hysteresis) | estimate |
| resheathMaxN | 45 | N | force that fills the feel gauge | estimate |

</details>

## Changed in version 17

The interface is new, and several teaching points were corrected. **If you used an earlier version, please read these:**

1. **Rotation in the descending aorta** is 2 markers on the inner curve and 1 on the outer. Earlier versions taught it the other way round.
2. **FlexNav has no flex control.** The old "Flex" buttons are gone. What keeps the capsule central is tension on the wire.
3. **The MICRO wheel** closes a gap between the capsule and the nosecone. It is not a fine re-sheath control.
4. **To move the valve**, re-sheath it fully first, at most twice. Earlier versions accepted a partial re-sheath and a pull on the wire.
5. **The deployment wheel** turns in the direction of the arrow on the handle.
6. **Before release**: wire at mid-ventricle, no push or pull on the system.
7. **After release**: check that the three tabs are free, in two views at right angles, before anything moves.
8. **Rapid pacing at release** is off unless the case card asks for it.
9. **Depth on the left cusp side** passes from 2.5 mm. The non-coronary side still passes from 3 to 4.5 mm.
10. The score is out of ten. *Release routine* is a new line.

### Version 17.1: phones and tablets

- **Bigger picture, nothing to scroll.** On a phone the picture takes all the room the controls leave, and the controls sit at the bottom, under the thumb. A phone on its side and a tablet held upright get the same treatment.
- **The C-arm map** follows the finger exactly. On shorter phones a tap landed about 10° away, so the yellow dot would not go into the green circle.
- **Messages** drop over the title bar, so they no longer cover the picture. A tap puts them away.
- **The small picture** moves out of the way of the depth on the left cusp side and of the coronaries.
- **The yellow line** in step 2 can always be found: until it comes into view, an arrow says which way it is and how far.
- **On the way out** the C-arm turns to the arch view by itself, so you can see the nosecone close.

### Version 19: the home screen

- **One place for everything.** Start a whole case or any one step, pick one of the eight patients, see whether the handle is connected, and see your own results.
- **Turn the real wheel and the valve on the home screen opens with it**, before any case is started.
- **Starting at a later step is scored fairly.** The steps before it are left off the score sheet and are not counted as misses.
- **The handle by camera.** A webcam reads the marker in the handle's window. See below.
- **The tab check after a skipped step** now names the view that is at a right angle to the first one. It could ask for the view you were already in.

### Version 18: the real handle

- **Use the real handle.** The case can be worked with a FlexNav handle in a sensor cradle. The home screen has a set-up: connect, move each part once, set the end points.
- **One instruction still, in the words of the handle.** Buttons for anything the handle does are gone from the screen. Controls without a sensor stay on it.
- **Out of step.** A real wheel keeps turning when the simulator refuses it. The screen then says how far to turn it back, and shows both positions.
- **No signal.** The case pauses, and carries on when the signal is back or with the on-screen controls.
- **Your landing.** The score sheet draws the depth of both sides and the capsule speed. Finished cases are kept in the browser, by trainee, and can be saved as a spreadsheet.
- **Starting place in step 5.** In the guided case one push now stops with the marker where it should be. Letting go a moment early could make the valve land just out of range.

The notes on versions 4 to 16 are in [docs/history.md](docs/history.md).

## The real handle

![A case worked with the practice handle](docs/v18-handle-case.jpg)

> The sensor boards have not been run on real hardware yet. Everything here was tested with a practice handle that sends the same data.

Use Chrome or Edge on a computer: other browsers may not be able to connect. *Use the real handle* on the home screen, then USB cable or Bluetooth. *Practice handle* needs no hardware and goes through the same link.

The first time, set the end points: five short moves teach the simulator where this handle clicks and stops, so the number of wheel turns does not have to be known. Until then the link assumes 5 turns, which is only a stand-in: the real wheel probably takes about 20. The sensor board counts from power-up, so each time it is connected turn the wheel back until it stops and press *The wheel is all the way back*. Use only a demo or training handle that will never be used on a patient.

**By camera.** *Camera* in the same set-up needs nothing on the handle. A webcam, or an iPhone used as one, looks at the deployment window, and the page reads where the marker stands. Click the two ends of the window once, with the wheel all the way back. It may look at the window at a slant, like the small camera planned for a clip on the handle. The camera reads the deployment wheel only, so the other controls stay on the screen, unless the sensor boards are connected beside it (*Add the base unit*): then the camera reads the wheel and the boards the rest. When the marker moves on past the 80% lock, the lock button must have been pressed, and the trainer unlocks too. The picture stays in the browser: nothing is recorded or sent. Tested with a drawn handle in front of a pretend camera, not yet with a real one.

| Set-up | Score sheet |
|---|---|
| ![Handle set-up](docs/v18-handle-setup.jpg) | ![The landing graphs](docs/v18-score.jpg) |

## For developers

The whole trainer is one file, `index.html`, built from `src/` and [three.js](https://threejs.org).

```
npm install
npm run build        # writes index.html
npm test             # logic, physics, anatomy, guide and bone tests, about 6 seconds
npm run test:handle  # connects the practice handle and plays the case with it (needs Chrome)
npm run test:camera  # reads a drawn handle, then deploys the valve with it in front of a pretend camera, about 2 minutes (needs Chrome)
npm run test:ui      # plays the case at eleven screen sizes by following the on-screen instructions, about 7 minutes (needs Chrome). Tests the home screen first
```

`npm run test:ui -- some/folder` also saves a screenshot of every step. `ONLY="iPhone 15 in Safari" npm run test:ui` runs one size. If Chrome is not at `/usr/bin/google-chrome`, set `CHROME_PATH`.

| File | What it holds |
|---|---|
| `src/sim.js` | The state of the case and every rule of the procedure |
| `src/physics.js` | Published sizes, estimates and their sources, and how the valve opens and settles |
| `src/guide.js` | The next instruction, the reason behind it, and *Show me* |
| `src/scoring.js` | The score sheet |
| `src/anatomy.js`, `src/scene.js`, `src/bones.js` | Vessels, heart, contrast and bones |
| `src/device.js`, `src/tube.js`, `src/centreline.js` | The valve and the delivery system |
| `src/view.js`, `src/overlays.js` | The X-ray and 3D views, labels and measurements |
| `src/handle/`, `firmware/` | The link to the real handle, and the program on its sensor boards |
| `src/handle-ui.js`, `src/camera-ui.js` | Handle set-up, prompts, signal loss, the practice handle, and the camera's picture |
| `src/session.js`, `src/debrief.js` | Recording the landing, its graphs, and the list of past cases |
| `src/ui.js`, `src/dom.js`, `src/bench.js`, `src/main.js`, `src/style.css`, `src/template.html` | The interface, the valve on its own, start-up |

Open the page with `?test` at the end of the address to stop its clock and step it from the console through `window.__sim`.
