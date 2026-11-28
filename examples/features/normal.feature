@normal
Feature: Resource management
  A deterministic API workflow with real authentication and CRUD operations.

  Background:
    Given the API client is ready

  Rule: Owned resources have a full lifecycle
    @workflow @smoke
    Scenario: Authenticated resource lifecycle
      Given I authenticate with valid credentials
      Then the HTTP status is 200
      When I create a resource:
        """json
        {"name":"initial","password":"SYNTHETIC_BODY_SECRET"}
        """
      Then the HTTP status is 201
      And the resource name is "initial"
      When I retrieve the resource
      Then the HTTP status is 200
      When I update the resource to "updated"
      Then the resource name is "updated"
      When I delete the resource
      Then the HTTP status is 204
      When I retrieve the resource
      Then the HTTP status is 404

    @negative
    Scenario Outline: Expected HTTP <code> remains a passing scenario
      When I GET "/status/<code>"
      Then the HTTP status is <code>
      Examples: negative contracts
        | code |
        | 400  |
        | 401  |
        | 403  |
        | 404  |

    @concurrency
    Scenario: Multiple calls have stable start ordering
      When three overlapping calls run
      Then the response value is 7

    Scenario: Structured arguments and multipart metadata
      When I send a table:
        | name    | password              |
        | example | SYNTHETIC_BODY_SECRET |
      Then the HTTP status is 200
      When form and multipart calls run
      Then the HTTP status is 200

    Scenario: Duplicate scenario title
      When I GET "/value"
      Then the response value is 7
