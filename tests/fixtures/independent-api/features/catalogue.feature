@api @acceptance
Feature: Inventory lookup
  Scenario: Retrieve the catalogue and its headers
    When I read the catalogue
    Then the HTTP status equals 200
    And the catalogue has two entries
  @negative
  Scenario: A nonexistent record is an expected 404
    When I read a nonexistent record
    Then the HTTP status equals 404
    And JSON field "error" is "record missing"

