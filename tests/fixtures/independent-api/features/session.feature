@api @acceptance
Feature: Operator access
  Scenario: Authenticate an operator
    When I open an operator session
    Then the HTTP status equals 200
    And JSON field "role" is "operator"

