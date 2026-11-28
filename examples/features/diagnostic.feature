@diagnostic
Feature: Intentional failure investigation
  These failures are intentional and must retain Cucumber's nonzero exit status.
  Background:
    Given the API client is ready

  @assertion
  Scenario: Investigate workflow — HTTP 200 with wrong response value
    When I GET "/value"
    Then the HTTP status is 200
    When three overlapping calls run
    Then the response value is 999

  @negative
  Scenario: Expected 404 stays passed
    When I GET "/status/404"
    Then the HTTP status is 404

  Scenario: Expected 401 stays passed
    When I GET "/status/401"
    Then the HTTP status is 401

  @authentication
  Scenario: Unexpected authentication failure
    When I GET "/status/401"
    Then the HTTP status is 200

  @transport
  Scenario: Connection failure without HTTP response
    When the connection is refused

  @transport
  Scenario: Request timeout
    When the request times out

  @cleanup-failure
  Scenario: Cleanup fails after passing main steps
    When I GET "/value"
    Then the response value is 7

  @before-failure
  Scenario: Setup fails before main steps
    When I GET "/value"

  @retry
  Scenario: A failed attempt passes on retry
    When I GET "/value"
    Then the first attempt fails

  Scenario Outline: Mixed example row <expected>
    When I GET "/value"
    Then the response value is <expected>
    Examples:
      | expected |
      | 7        |
      | 999      |

  Scenario: Unexpected server status
    When I GET "/status/500"
    Then the HTTP status is 200
