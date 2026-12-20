# Back to diagram

Excalidraw 0.18.1 offers to return as soon as the last shape leaves the
screen. Chalkline replaces that button with a dismissible toast at the top
right. If the floating toolbar is there, the toast uses the top left or,
on a narrow canvas, the space above the bottom controls. The toast waits
until every live shape is more than one canvas width or height past an
edge. The last visible viewport and dismissal live only in the tab.

```gherkin
Feature: Find my way back on a shared board

  Scenario: Return by keyboard
    Given another person and I are looking at a diagram
    When I pan several screens away
    Then a single toast stays in place as I zoom
    When I tab to "Back to diagram" and press Enter
    Then I immediately return to my last view of the diagram
    And the board and the other person's view are unchanged

  Scenario: The diagram moved
    Given the toast is visible
    When another person moves all the shapes out of my last view
    And I choose "Back to diagram"
    Then I see current content without an animated pan

  Scenario: Stay in empty space
    When I dismiss the toast
    Then my view stays put and the toast stays hidden as I pan
    When I pan back to a shape and then far away again
    Then the toast appears again
```
