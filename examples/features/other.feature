@normal
Feature: Authentication contracts
  Background:
    Given the API client is ready
  Rule: Public API availability
    Background:
      Given the API client is ready
    Scenario: Duplicate scenario title
      When I GET "/value"
      Then the response value is 7
      But the HTTP status is 200
