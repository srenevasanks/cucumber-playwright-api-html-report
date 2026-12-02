# Development adapter architecture

This development branch is not a new npm release. The public README and approved renderer assets are frozen. Version 1.0.1 is retained solely to test the existing package identity from a local tarball; no registry publication is authorized.

## Boundaries

- `runtime-scope` registers framework-owned recorder lookups. Capture, privacy policy, HTTP identity, real response objects and assertion provenance remain shared.
- `cucumber-scope` and `auto-bootstrap` alone load Cucumber's World/hooks. `auto-config` resolves profiles through public `loadConfiguration`; a classic public Formatter works with the selected Cucumber 12/13 candidates. Worker processes receive a bounded private settings-file coordinate through their inherited environment.
- `playwright-fixtures` extends the existing public TestType, preserving its request fixture and native lifecycle. Reversible source adaptation wraps recognized test, hook, fixture and BDD callback bodies with `execution-scope` using the callback's public TestInfo argument. Native fixture parameter patterns remain visible to Playwright. An AsyncLocalStorage scope retains that identity across promises; closing the recorder prevents late work from borrowing the next test's recorder. Shared contexts created in BeforeAll can be used inside a live scoped test. Sanitized records travel through `TestInfo.attach`; no global current-test guess, latest-request pointer or synthetic Cucumber envelopes exist.
- `playwright-bdd-adapter` extends the BDD test, preserves custom fixtures, and uses public `importTestFrom` generation options. Generated test files remain owned by bddgen. Public `$uri`/`$tags` fixtures provide available feature metadata.
- `playwright-reporter` reads public TestResult/TestStep attachments and parents, native test IDs, retry indexes, worker identity and statuses. Calls belong to the owning named step/hook or an explicitly labeled test-body fallback. Public blob/merge-reports replay is the native distributed path; attachment files are read with byte limits on replay.
- All adapters write the existing common execution model through the unchanged renderer. One current execution HTML is retained; previous executions follow the existing archive policy. Independent temporary consumer reports do not enter user-facing deliverables.
- The approved template, CSS and viewer source remain byte-identical. The common renderer substitutes framework-specific wording for native reports so they do not claim Cucumber Messages or Gherkin are their execution authority. Native hook/step scope durations are measured public framework scopes, including their hierarchy; their sum is labeled separately from the native wall-clock run duration.

## Setup and ownership

Setup detects the installed runner and a deliberately finite candidate version set. Optional peers prevent the Cucumber runner from being installed for native/BDD consumers. It preserves dependencies, native reporters and execution commands. Static import/assertion changes are shown by dry-run and require approval; original files have hashes/backups, repeated setup is idempotent, and rollback refuses subsequent consumer edits. A failed native configuration/discovery check restores the proposed changes. It never installs/upgrades a runner.

The adapter cannot intercept opaque precompiled external clients, computed imports, browser-created request contexts or arbitrary assertion libraries automatically. Recognized source imports and equality assertions are adapted reversibly. Scope adaptation resolves runner bindings through the public TypeScript compiler API, including local derived fixture modules, and leaves shadowed ordinary helpers intact. Referenced or opaque registered callbacks are refused before applying changes. Shadowed assertion names are left uninstrumented rather than producing misleading evidence. Unavailable assertions and missing public associations must not be inferred from nearby traffic. Soft/poll/custom matchers are outside automatic operand capture.

## Verification boundary

`tests/universal-consumer.cjs` creates pristine independent projects, executes their original runners/reporters before installation, installs the actual tarball, applies the package's own setup, compares native outcomes, validates real request/assertion ownership and redaction, verifies idempotence and rollback, and executes the original runner after rollback. Fixtures include parallel execution, multiple calls, custom client/fixture structures, real retry recovery and deliberate failures. Cucumber also has a failing scenario with no HTTP and consecutive tag selections. Native Test additionally replays two real blob shards.

`tests/universal-browser.cjs` opens the generated file offline and checks navigation, details tabs, sanitized cURL, Escape, focus and scroll restoration. `tests/universal-security.cjs` exercises hostile/malformed attachment handling and privacy bounds. Existing regression tests are retained.

The CI matrix is a finite set of candidate combinations, not a promise about every cross-product in dependency peer ranges. A passing job is required before claiming its exact OS/Node/framework/language/module combination. CI results and unresolved exclusions are recorded separately after execution.

## Explicit current exclusions

- Arbitrary custom clients or runtime dependency injection not represented by recognized source imports.
- JSON/YAML Cucumber configuration and custom default-support discovery without explicit support paths are refused. The tested setup configurations are CJS/MJS; runner-specific TypeScript configuration styles beyond the matrix are not claimed verified.
- Cucumber distributed stream merging across independent runs; native Playwright blob merging is the implemented distributed route.
- Automatic API capture in global/worker hooks without an active public World/TestInfo capture scope. Native runner diagnostics are retained; unavailable HTTP evidence is not synthesized.
- Native execution without setup's callback adaptation is not claimed automatically correlated. Opaque/referenced callbacks, generator/rest fixture bindings and nested registered callbacks are refused when they cannot be safely adapted. Global work without a live scoped TestInfo and work continuing after its test closes are unavailable. Public `test.info()` is not treated as proof that late asynchronous work belongs to the next test. Cucumber's public async-local World scope retains its existing behavior.
- BDD execution uses the consumer's existing `bddgen` followed by Playwright Test. Reusing stale generated tests without regeneration after setup is not verified; generated files are not modified or backed up by setup.
- Source operand capture for arbitrary matchers, soft/poll assertions, shadowed bindings and precompiled dependencies.
- Legacy generated setup wrappers using removed private-parser APIs require rollback followed by setup; their historical backups remain necessary. This is a development migration limitation, not silently claimed backward compatibility.
- Framework versions outside the exact candidate minors fail preflight. Patch versions and untested peer-range combinations are not independently verified by inference.

The repository-wide historical `format:check` also reports pre-existing formatting debt in the frozen public README, CHANGELOG and screenshot script. Development quality gates check implementation, new tests, development documents and the new workflow; they do not rewrite the approved public files to hide this limitation.
