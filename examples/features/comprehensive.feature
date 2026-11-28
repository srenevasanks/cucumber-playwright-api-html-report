@comprehensive @test @cucumber @regression
Feature: Comprehensive local execution diagnostics
  Genuine Cucumber outcomes with isolated deterministic API evidence.

  Scenario: Successful authenticated API workflow
    Given the API client is ready
    And I authenticate with valid credentials
    When I create a resource:
      """json
      {"name":"diagnostic item"}
      """
    Then the HTTP status is 201
    When I retrieve the resource
    Then the resource name is "diagnostic item"
    When I delete the resource
    Then the HTTP status is 204

  Scenario: Successful authentication
    Given I authenticate with valid credentials
    Then the HTTP status is 200

  Scenario Outline: Expected HTTP negatives remain passing
    When I GET "/status/<code>"
    Then the HTTP status is <code>
    Examples:
      | code |
      | 400 |
      | 401 |
      | 403 |
      | 404 |

  Scenario Outline: Passing value examples
    When I GET "/value"
    Then the response value is <value>
    Examples:
      | value |
      | 7 |
      | 7 |

  Scenario: Multiple successful calls in one step
    When three overlapping calls run
    Then the response value is 7

  Scenario: Unexpected HTTP 400
    When I GET "/status/400"
    Then the HTTP status is 200
    And diagnostic continuation succeeds

  Scenario: Unexpected HTTP 401
    When I GET "/status/401"
    Then the HTTP status is 200
    And diagnostic continuation succeeds

  Scenario: Unexpected HTTP 403
    When I GET "/status/403"
    Then the HTTP status is 200
    And diagnostic continuation succeeds

  Scenario: Unexpected HTTP 404
    When I GET "/status/404"
    Then the HTTP status is 200
    And diagnostic continuation succeeds

  Scenario: Unexpected HTTP 429
    When I GET "/status/429"
    Then the HTTP status is 200
    And diagnostic continuation succeeds

  Scenario: Unexpected HTTP 500
    When I GET "/status/500"
    Then the HTTP status is 200
    And diagnostic continuation succeeds

  Scenario: HTTP 200 with wrong body value
    When I GET "/value"
    Then the response value is 999
    And diagnostic continuation succeeds

  Scenario: Missing required response field
    When I GET "/value"
    Then diagnostic response has required field
    And diagnostic continuation succeeds

  Scenario: Incorrect response data type
    When I GET "/value"
    Then diagnostic value is a string
    And diagnostic continuation succeeds

  Scenario: JSON schema validation failure
    When I GET "/value"
    Then diagnostic response matches the schema
    And diagnostic continuation succeeds

  Scenario: Connection refused
    When the connection is refused
    Then diagnostic continuation succeeds

  Scenario: Request timeout
    When the request times out
    Then diagnostic continuation succeeds

  Scenario: Malformed JSON parsing failure
    When I GET "/malformed"
    Then diagnostic response parses as JSON
    And diagnostic continuation succeeds

  Scenario: Exception in step definition
    Given diagnostic step throws an exception
    Then diagnostic continuation succeeds

  @diag-before
  Scenario: Before hook failure skips remaining steps
    Given the API client is ready
    When I GET "/value"
    Then diagnostic continuation succeeds

  @diag-after
  Scenario: After hook cleanup failure
    When I GET "/value"
    Then the response value is 7

  Scenario: Failure after several successful API calls
    When three overlapping calls run
    Then the response value is 999
    And diagnostic continuation succeeds

  @no-api
  Scenario: Failure before any API request
    Given diagnostic step throws an exception
    Then diagnostic continuation succeeds

  Scenario Outline: Mixed passing and failing examples
    When I GET "/value"
    Then the response value is <expected>
    And diagnostic continuation succeeds
    Examples:
      | expected |
      | 7 |
      | 999 |

  Scenario: Initially fails and passes on retry
    When I GET "/value"
    Then diagnostic retry succeeds on its second attempt
    And diagnostic continuation succeeds

  Scenario: Fails on every attempt
    When I GET "/value"
    Then the response value is 999
    And diagnostic continuation succeeds

  Scenario Outline: Explicit skips with recorded reasons
    Given diagnostic execution skips with reason "<reason>"
    Then diagnostic continuation succeeds
    Examples:
      | reason |
      | Not applicable |
      | Test data unavailable |
      | Environment unavailable |
      | Prerequisite not satisfied |
      | Explicitly skipped |

  Scenario: Explicit skip without a reason
    Given diagnostic execution skips without a reason
    Then diagnostic continuation succeeds

  Scenario: Pending execution
    Then this step is pending
    And diagnostic continuation succeeds

  Scenario: Undefined execution
    Then diagnostic undefined sentence has no implementation
    And diagnostic continuation succeeds

  Scenario: Ambiguous execution
    Then this sentence is ambiguous
    And diagnostic continuation succeeds

