# The reading screen on a phone: design record

This folder keeps the videos and pictures of the redesign of January 2027: what we tried, and what we chose.
The rules that came out of it are in the [`motion` skill](../../../../.claude/skills/motion/SKILL.md).

The captions in the prototype videos are in Russian. The book in them is *Frankenstein*. The other screens show test data.

## The word card

**Problem.** The tools wrapped to two uneven rows, the colours and buttons did not match the brand, and the card disappeared with no motion.

**Chosen.** Two even rows: four colours and Note, then the tools and Save. The card grows out of the word and goes back into it.

| File | What it shows |
|---|---|
| [card-before.png](card-before.png) | The card before the change, in three themes |
| [card-after.png](card-after.png) | The card after the change, in three themes |
| [card-motion.mp4](card-motion.mp4) | The card opens and closes, in the app on an emulator (Pixel 7 Pro). It shows an earlier Save button, which we rejected |
| [buttons.png](buttons.png) | The main buttons of the app in the brand colour, dark and light |

## The Save button

**Problem.** The first version was a wide green button. It was the loudest thing on the card, but the word is the main thing.

| Variant | Result |
|---|---|
| 1. A plus next to the word | Not chosen: a new reader cannot tell what the plus adds to |
| 2. A small pill "Save" | **Chosen.** The word stays, the size is small. The pill closes into a circle, a ring turns, then a tick |
| 3. A plus in the tools row | Not chosen, for the same reason as 1 |

| File | What it shows |
|---|---|
| [save-variants.png](save-variants.png) | The three variants, before and after a save |
| [save-variants.mp4](save-variants.mp4) | The three variants in motion (prototype) |
| [save-capsule.mp4](save-capsule.mp4) | The chosen pill in the app, in a browser at phone width |

## The side menu

**Problem.** The top bar and the contents panel hold too many controls, and a reader gets lost in them.

**Chosen.** Variant 1: a full-screen menu that opens on the chapters, with the other sections as icons at the top and the bottom.
A quiet wave at the right edge opens it. While the reader reads, only a trace of the wave is visible.

**The edge of the screen.** With gesture navigation, Android takes a swipe from the right edge for its Back. The app asks Android to leave
the area of the handle to the page (`setEdgeHandle` in `ShellPlugin.java`, native level 8). An older app keeps working:
the Back that comes right after a touch of the handle opens the menu.

| File | What it shows |
|---|---|
| [menu-all-three.mp4](menu-all-three.mp4) | The three variants side by side (prototype) |
| [menu-variant-1.mp4](menu-variant-1.mp4) | Icons at the top and the bottom. **Chosen** |
| [menu-variant-2.mp4](menu-variant-2.mp4) | All icons at the bottom |
| [menu-variant-3.mp4](menu-variant-3.mp4) | Icons at the side |
| [menu-app.png](menu-app.png) | The menu in the app, in three themes |
| [menu-app.mp4](menu-app.mp4) | The menu in the app on an emulator (Pixel 7 Pro) |
| [menu-handle-wave.mp4](menu-handle-wave.mp4) | The chosen handle: the wave, and how a saved word flies into it |
