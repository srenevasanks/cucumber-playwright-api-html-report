@api @acceptance
Feature: Inventory changes
  Scenario: Create then retrieve a record
    Given an operator session is available
    When I create an inventory record
    Then the HTTP status equals 201
    When I retrieve the record
    Then the HTTP status equals 200
    And JSON field "name" is "Reading lamp"
  Scenario: Replace a record with PUT
    Given an operator session is available
    And an inventory record exists
    When I replace the record
    Then the HTTP status equals 200
    And JSON field "name" is "Desk lamp"
    And JSON quantity is 3
  Scenario: Update quantity with PATCH
    Given an operator session is available
    And an inventory record exists
    When I patch the record quantity
    Then the HTTP status equals 200
    And JSON quantity is 5
  Scenario: Delete a record then confirm absence
    Given an operator session is available
    And an inventory record exists
    When I delete the record
    Then the HTTP status equals 204
    When I retrieve the record
    Then the HTTP status equals 404

