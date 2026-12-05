# Board layout

The board screen follows the designers' Layout frame in Figma (11 · Layout).
Chalkline owns the chrome around the canvas; Excalidraw still draws and edits
the scene. Tracking issue: #87.

## Canvas

- The canvas shows the `--chalkline-color-canvas` token. Excalidraw's dark
  theme inverts everything painted on its canvas, so the board sets
  `viewBackgroundColor` to `transparent` and lets the token show through.
  Excalidraw's background colour picker is turned off, and `App.tsx` puts the
  transparent background back whenever an action such as Clear canvas resets
  it.
- Grid mode is always on with a 20px grid (`--spacing-grid`), so new and moved
  shapes snap to it. These are local view settings in Excalidraw's app state;
  scene sync sends elements only, so they never enter the shared document.
- The design uses a dot grid, but Excalidraw 0.18.1 can only draw dashed
  lines. `frontend/patches/@excalidraw%2Fexcalidraw@0.18.1.patch` turns its
  grid drawing into a no-op while keeping grid snapping. The board then draws
  dots in CSS behind the transparent canvas, coloured by
  `--chalkline-color-grid-dot`. `useDotGrid` in
  `frontend/src/layout/boardCanvas.ts` moves them on Excalidraw's
  `onScrollChange` so they stay on the snapping points, and hides them below
  10px spacing, as Excalidraw does.
- **Upgrading Excalidraw:** the patch targets the bundled `strokeGrid`
  function (`g7` in the minified build) and fails to apply if those files
  change. Re-create it, or drop it if the new version can draw dots.

## Hidden Excalidraw controls

The design has no main menu, library or shape properties panel (stroke, fill,
sloppiness). The library and properties panel are hidden with `display: none` in
`frontend/src/toolbar/excalidrawAdapter.css`, which keeps every
version-specific selector in one place. Hiding the properties panel also
removes Excalidraw's mouse controls for layer order, alignment and text
formatting; their keyboard shortcuts still work. Component settings come from
Chalkline's own property panel (#62), not from Excalidraw's.

The main menu stays visible for now because **Export image** lives there. Its
GitHub and social links are hidden. Hide the whole menu once Chalkline has its
own export (#97). Image exports start with Background unchecked
(`exportBackground: false`); when it is checked, the Excalidraw patch exports
on white instead of the transparent board background.

Excalidraw's zoom buttons and help button are hidden too, because Chalkline's
zoom controls take the bottom-right corner. Undo and redo stay in Excalidraw's
bottom-left footer. Every zoom shortcut, and `?` for the help dialog, still
works.

## Zoom controls

`ZoomControls` sits in the bottom-right corner of the canvas, matching Figma
"11 · Layout" item 5: a compact bar of 28px buttons for zoom out, the zoom
level (click to reset to the default zoom), zoom in, and recenter to fit
(Tabler `focus-centered`). Excalidraw still owns the view:

- Boards open at 80% (`DEFAULT_ZOOM` in `frontend/src/layout/zoom.ts`), because
  Excalidraw's 100% shows only a few component cards on a laptop screen.
  Clicking the zoom level returns to it. Excalidraw's own reset shortcut
  (Ctrl/Cmd 0) still goes to 100%, so the button doesn't advertise it.

- Zoom in and out step by 10% and keep the centre of the canvas still, like
  Excalidraw's own buttons. Limits are 10% and 3000%, copied from Excalidraw
  0.18.1 in `frontend/src/layout/zoom.ts`.
- Fit to screen calls Excalidraw's `scrollToContent` with `fitToContent`, the
  same as Shift+1, which never zooms past 100%. On an empty board it returns
  to the default zoom at the origin.
- The zoom level comes from Excalidraw's `onScrollChange`, so wheel and
  keyboard zooming update it too. View changes never enter undo history or the
  shared board.
- The controls are inside the canvas area, which shrinks when the property
  panel (#62) opens beside it. In Excalidraw's phone layout they move up above
  its bottom toolbar (undo, redo, duplicate, delete). Floating panels on narrow
  screens stop 128px from the bottom (`BoardLayout`), so they never cover the
  zoom controls.

## Empty board

While the board has no shapes, its centre follows Figma "09 · On the board":
the Gaegu line "start by dragging a component onto the board", a chalk-style
arrow towards the toolbar, and an outlined **Add component** button. Figma's
second button, **Browse templates**, comes with templates (#92). The arrow is
hidden once the toolbar is moved off the left edge, since it would point at
nothing. The button opens the components panel if it is closed and moves focus
to its search box. Only the button takes pointer events, so people can still
draw behind the hint. It waits until the board has caught up after joining or
reconnecting, so it never flashes over a board that is still loading. It
disappears as soon as anyone adds a shape, including a collaborator, and comes
back if every shape is deleted.

## Open question

- **Default zoom:** 80% is a placeholder. Design should pick the level boards
  open at; changing `DEFAULT_ZOOM` updates the reset and empty-board fit too.

- **Dot style:** 2.5px round dots in `--chalkline-color-grid-dot` (`#2a3348`
  dark, `#c9d2e4` light). Both sit at about 1.4:1 contrast against the canvas,
  matching a design reference of `#d9d9d9` dots on white, so the grid stays in
  the background. Confirm with the designers.
- **Dot spacing:** the reference spaces dots 25px apart; the board uses 20px
  because the dots must sit on Excalidraw's snapping grid (`--spacing-grid`).
  Changing it changes snapping too.

## Acceptance scenarios

```gherkin
Feature: Board canvas

  Scenario: Opening a board
    When I open a board
    Then the canvas is navy, matching the canvas design token
    And a dot grid is shown across the canvas, with no grid lines

  Scenario: Dots follow the canvas
    When I pan or zoom the canvas
    Then the dots move with it
    And every shape corner I snap still sits on a dot

  Scenario: Zooming far out
    When I zoom out until dots would be closer than 10px apart
    Then the dots are hidden
    And they come back when I zoom in again

  Scenario: Snapping a shape to the grid
    Given the rectangle tool is active
    When I draw a rectangle
    Then its corners land on grid points

  Scenario: Grid settings stay local
    Given two people are on the same board
    When one of them pans or zooms
    Then the other person's view and grid do not change

  Scenario: Excalidraw-only controls are hidden
    When I open a board
    Then there is no Library button
    And the main menu has Export image but no GitHub or social links
    And selecting a shape shows no stroke, fill or sloppiness panel
    And pressing Tab never focuses a hidden control

  Scenario: Shape shortcuts still work without the panel
    Given a shape is selected
    When I press Delete
    Then the shape is removed

Feature: Zoom controls

  Scenario: Opening a board
    When I open a board
    Then the board is at 80%
    And the dots line up with the snapping grid at that zoom

  Scenario: Zooming with the buttons
    Given the board is at 100%
    When I click Zoom in
    Then the board is at 110%
    And the point at the centre of the canvas stays where it was
    When I click Zoom out twice
    Then the board is at 90%

  Scenario: Resetting the zoom
    Given the board is at 250%
    When I click the zoom level
    Then the board is at 80%

  Scenario: The zoom level follows other ways of zooming
    When I zoom with the mouse wheel or a keyboard shortcut
    Then the zoom level shows the new zoom

  Scenario: Fitting the board to the screen
    Given shapes are spread beyond the visible canvas
    When I click Fit to screen
    Then every shape is visible
    And the zoom is no more than 100%

  Scenario: Fitting an empty board
    Given the board is empty and zoomed to 300%
    When I click Fit to screen
    Then the board is at 80%

  Scenario: Zoom limits
    When the board is at 10%
    Then Zoom out is disabled
    When the board is at 3000%
    Then Zoom in is disabled

  Scenario: Zooming does not affect anyone else
    Given two people are on the same board
    When one of them zooms
    Then the other person's zoom does not change
    And undo does not undo the zoom

  Scenario: Zoom controls stay clear of the property panel
    Given a component is selected and its property panel is open
    Then the zoom controls are fully visible and do not overlap the panel

Feature: Empty board

  Scenario: Opening an empty board
    When I open a board with no shapes
    Then I see "start by dragging a component onto the board"
    And an arrow pointing towards the toolbar
    And an Add component button

  Scenario: Moving the toolbar away from the arrow
    Given the board is empty
    When I move the toolbar off the left edge
    Then the arrow is hidden

  Scenario: Adding a component from the hint
    Given the components panel is closed
    When I click Add component
    Then the components panel opens
    And focus moves into the panel

  Scenario: The hint gets out of the way
    Given the board is empty
    When I or a collaborator adds a shape
    Then the hint disappears
    When every shape is deleted
    Then the hint comes back

  Scenario: No hint before the board arrives
    Given I open a board that already has shapes
    While the board is catching up
    Then the empty-board hint is not shown

  Scenario: Drawing behind the hint
    Given the board is empty
    When I draw a rectangle that starts under the hint text
    Then the rectangle is drawn
```
