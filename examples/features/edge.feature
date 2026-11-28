@edge
Feature: Protocol and payload edge cases — Unicode Δ
  Scenario Outline: Method <method>
    When I send <method> to "/value"
    Then the HTTP status is 200
    Examples:
      | method |
      | GET    |
      | POST   |
      | PUT    |
      | PATCH  |
      | DELETE |
      | HEAD   |
      | OPTIONS |

  Scenario Outline: Payload <path>
    When I GET "/<path>"
    Then the HTTP status is 200
    Examples:
      | path      |
      | malformed |
      | text      |
      | xml       |
      | html      |
      | binary    |
      | large     |
      | redirect  |

  Scenario: Empty response
    When I GET "/empty"
    Then the HTTP status is 204
  Scenario: Disabled bodies
    When a disabled body capture client is used
    Then the HTTP status is 200
  Scenario: Disabled redirects
    When redirect following is disabled
    Then the HTTP status is 302
  Scenario: Configured HTTP throw
    When the HTTP client throws on status
  Scenario: Malformed evidence and unrelated attachments
    Then evidence corruption is handled
  Scenario: Pending result
    Then this step is pending
  Scenario: Undefined result
    Then this sentence has no definition
  Scenario: Ambiguous result
    Then this sentence is ambiguous
  @skip
  Scenario: Skipped result
    When I GET "/value"
  Scenario: Failure before step API calls
    Then failure happens before a step API request
  Scenario: Duplicate scenario title
    When I GET "/value"
    Then the response value is 7
  Scenario: HTML-like <script>globalThis.PWNED=true</script> SYNTHETIC_LABEL_SECRET
    When I GET "/value?token=SYNTHETIC_QUERY_SECRET"
    Then I attach safe technical JSON

  @no-api
  Scenario: No HTTP evidence at all
    Given the API client is ready

  @no-api
  Scenario: Assertion failure without any HTTP request
    Then failure happens before a step API request
