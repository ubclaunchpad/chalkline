# Components panel

The components panel lists every catalog kind so people can add it to the
board. It follows Figma "10 · Components for core features", item 1, and
replaces the white starter sidebar (#69). Tracking issue: #87.

## Layout

- A raised card (`surface-raised`, `border`, shadow) inset from the board's
  left edge, titled "Components", with no close button: the top bar and the
  toolbar's Components button open and close it, and Escape closes it from
  inside. Its column still takes layout space, so the canvas
  shrinks beside it and the floating toolbar, zoom controls and fit to screen
  stay clear of it. On narrow screens `BoardLayout` floats the panel over the
  canvas instead.
- A "Search components" box (`surface` on `border-strong`), then `surface`
  tiles in a three-column grid under group headings. Each tile shows the
  kind's 20px Figma icon (#76) in `accent` and its name. Kind colours tint
  only the icon chip on board cards (#79), so they are not used here. The
  description is the tile's tooltip and part of its accessible name.
- The icons come from the catalog (`entry.icon` in `sidebar/catalog.ts`), the
  same SVGs the board cards draw, so the panel and cards never disagree. They
  draw strokes in `currentColor`, which an image cannot recolour, so
  `Sidebar.tsx` uses each SVG as a CSS mask over a coloured box.

## Groups

The catalog has no category field, so `frontend/src/sidebar/groups.ts` owns
the grouping. A test fails if a catalog kind is missing from the groups or in
more than one. **Confirm these groups with the designers.**

| Group | Kinds |
|---|---|
| Clients and traffic | Client, CDN, Load balancer, API gateway |
| Compute | Service, Serverless function, Scheduler |
| Data and storage | Database, Cache, Object storage |
| Messaging | Queue, Pub/sub |
| Platform and external | Auth, Monitoring, External service |

## Search

Search matches each word of the query against a kind's name, id and
description, ignoring case, surrounding spaces and underscores. Groups with no
matches are hidden. An empty result follows frame 09: a search icon, "No
components match …" and a hint to check the spelling. Frame 09's "Build your
own" button is left out until custom components exist. The first Escape clears the
search; the next closes the panel. Search text is local UI state and resets
when the page reloads.

## Acceptance scenarios

```gherkin
Feature: Components panel

  Scenario: Browsing components
    When I open a board
    Then the components panel is a raised card at the left of the board
    And every component is a tile with its icon and name under a group heading

  Scenario: Searching
    Given the components panel is open
    When I search for "pub"
    Then only the Pub/sub tile is shown
    And only the Messaging heading is shown

  Scenario: Searching with no results
    When I search for "zzz"
    Then no tiles are shown
    And the panel says no components match "zzz" and suggests checking the spelling

  Scenario: Clearing a search with Escape
    Given I have searched for "cache"
    When I press Escape in the search box
    Then the search is cleared and every tile is shown
    And the panel stays open
    When I press Escape again
    Then the panel closes

  Scenario Outline: Adding a component
    Given the components panel is open
    When I <action> the Database tile
    Then a Database component is added to the board

    Examples:
      | action                       |
      | click                        |
      | press Enter on               |
      | drag onto the canvas         |

  Scenario: Reading a component's description
    When I hover over or focus a tile
    Then its description is available as a tooltip or to my screen reader

  Scenario: The panel does not cover board controls
    Given the components panel is open on a desktop screen
    Then the floating toolbar and zoom controls are not under the panel

  Scenario: Adding components while the board catches up
    Given I have just joined or reconnected to a board
    While the board is catching up
    Then every component tile is disabled and cannot be dragged
    And I can still search the panel
    When the board has caught up
    Then the tiles work again
```
