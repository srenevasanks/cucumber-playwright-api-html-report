import ts from "typescript";
import nodePath from "node:path";
const virtualSources = new Map<string, ts.SourceFile>();
const sourceCache = new Map<string, ts.SourceFile>();
let priorProgram: ts.Program | undefined;
let allowedSources: Set<string> | undefined;
let namedCucumberHooks = false;
const canonical = (file: string) => {
  const p = nodePath.resolve(file);
  return ts.sys.useCaseSensitiveFileNames ? p : p.toLowerCase();
};
export function setScopeSourceFiles(files: string[], namedHooks = false): void {
  namedCucumberHooks = namedHooks;
  allowedSources = new Set(files.map(canonical));
}
function bindSource(file: string, text: string) {
  const absolute = nodePath.resolve(file),
    key = canonical(absolute);
  if (virtualSources.get(key)?.text !== text)
    virtualSources.set(
      key,
      ts.createSourceFile(absolute, text, ts.ScriptTarget.Latest, true),
    );
  const config = ts.findConfigFile(
    nodePath.dirname(absolute),
    ts.sys.fileExists,
  );
  const parsed = config
    ? ts.parseJsonConfigFileContent(
        ts.readConfigFile(config, ts.sys.readFile).config,
        ts.sys,
        nodePath.dirname(config),
      ).options
    : {};
  const options: ts.CompilerOptions = {
    ...parsed,
    allowJs: true,
    checkJs: false,
    noEmit: true,
    skipLibCheck: true,
    noLib: true,
    types: [],
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  };
  const host = ts.createCompilerHost(options, true),
    original = host.getSourceFile;
  host.getSourceFile = (name, language, onError, createNew) => {
    const k = canonical(name),
      virtual = virtualSources.get(k);
    if (virtual) return virtual;
    const saved = sourceCache.get(k);
    if (saved) return saved;
    const sf = original(name, language, onError, createNew);
    if (sf) sourceCache.set(k, sf);
    return sf;
  };
  const program = ts.createProgram(
    [...virtualSources.values()].map((s) => s.fileName),
    options,
    host,
    priorProgram,
  );
  priorProgram = program;
  const sf = program.getSourceFile(absolute);
  if (!sf || sf.text !== text)
    throw Error("Cannot bind callback source safely: " + file);
  return {
    sf,
    checker: program.getTypeChecker(),
    sources: program
      .getSourceFiles()
      .filter(
        (s) =>
          !s.isDeclarationFile &&
          (canonical(s.fileName) === key ||
            (allowedSources
              ? allowedSources.has(canonical(s.fileName))
              : canonical(s.fileName).startsWith(
                  canonical(process.cwd()) + nodePath.sep,
                ))),
      ),
  };
}
type Callback = ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration;
type Kind = "test" | "fixture" | "bdd" | "worker";
/** Reversible public callback adaptation. Parameter patterns stay visible to the native fixture API. */
export function transformExecutionScopes(file: string, text: string): string {
  if (text.includes("cucumber-playwright-api-html-report/execution-scope"))
    return text;
  const { sf, checker, sources } = bindSource(file, text);
  const symbolKeys = new Map<ts.Symbol, string>();
  let symbolIndex = 0;
  function key(n: ts.Identifier): string {
    let symbol = checker.getSymbolAtLocation(n);
    const seen = new Set<ts.Symbol>();
    while (symbol && !seen.has(symbol)) {
      seen.add(symbol);
      if (symbol.flags & ts.SymbolFlags.Alias) {
        const target = checker.getAliasedSymbol(symbol);
        if (target !== symbol && target.declarations?.length) {
          symbol = target;
          continue;
        }
      }
      const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
      if (declaration && ts.isShorthandPropertyAssignment(declaration)) {
        const target = checker.getShorthandAssignmentValueSymbol(declaration);
        if (target && target !== symbol) {
          symbol = target;
          continue;
        }
      }
      if (
        declaration &&
        ts.isPropertyAssignment(declaration) &&
        ts.isIdentifier(declaration.initializer)
      ) {
        const target = checker.getSymbolAtLocation(declaration.initializer);
        if (target && target !== symbol) {
          symbol = target;
          continue;
        }
      }
      break;
    }
    if (!symbol) return "unbound:" + n.text;
    let value = symbolKeys.get(symbol);
    if (!value) {
      value = "symbol-" + symbolIndex++;
      symbolKeys.set(symbol, value);
    }
    return value;
  }
  const roots = new Set<string>(),
    cucumberHooks = new Map<string, string>(),
    cucumberNamespaces = new Set<string>(),
    namespaces = new Set<string>(),
    bddModules = new Set<string>(),
    bddFactories = new Set<string>(),
    bddObjects = new Set<string>(),
    steps = new Set<string>();
  const stepHookNames = new Map<string, string>();
  const stepNames = new Set([
    "Given",
    "When",
    "Then",
    "And",
    "But",
    "Before",
    "After",
    "BeforeStep",
    "AfterStep",
    "BeforeAll",
    "AfterAll",
    "BeforeWorker",
    "AfterWorker",
  ]);
  const modules = new Set([
    "@playwright/test",
    "playwright-bdd",
    "cucumber-playwright-api-html-report/playwright-test",
    "cucumber-playwright-api-html-report/playwright-bdd",
    "@cucumber/cucumber",
    "cucumber-playwright-api-html-report/cucumber",
  ]);
  function binding(
    module: string,
    identifier: ts.Identifier,
    imported?: string,
    requireNamespace = false,
  ) {
    if (!modules.has(module)) return;
    const local = key(identifier);
    if (
      module === "@cucumber/cucumber" ||
      module === "cucumber-playwright-api-html-report/cucumber"
    ) {
      if (
        ["BeforeAll", "AfterAll", "BeforeStep", "AfterStep"].includes(
          imported ?? "",
        )
      )
        cucumberHooks.set(local, imported!);
      if (!imported || imported === "default") cucumberNamespaces.add(local);
      return;
    }
    const bdd = module.endsWith("playwright-bdd");
    if (imported === "test" || (!bdd && imported === "default"))
      roots.add(local);
    if (imported === "createBdd") bddFactories.add(local);
    if (!imported || (bdd && imported === "default")) {
      (bdd ? bddModules : namespaces).add(local);
      if (!bdd && requireNamespace) roots.add(local);
    }
  }
  function importedCall(
    n: ts.Expression,
  ): { module: string; require: boolean } | undefined {
    if (ts.isAwaitExpression(n)) n = n.expression;
    if (
      !ts.isCallExpression(n) ||
      !n.arguments[0] ||
      !ts.isStringLiteral(n.arguments[0])
    )
      return;
    if (n.expression.kind === ts.SyntaxKind.ImportKeyword)
      return { module: n.arguments[0].text, require: false };
    if (ts.isIdentifier(n.expression) && n.expression.text === "require")
      return { module: n.arguments[0].text, require: true };
  }
  function path(n: ts.Expression): string[] | undefined {
    if (ts.isIdentifier(n)) return [key(n)];
    if (ts.isPropertyAccessExpression(n)) {
      const p = path(n.expression);
      if (p) return [...p, n.name.text];
    }
  }
  function nativePath(n: ts.Expression): string[] | undefined {
    const p = path(n);
    if (!p) return;
    if ((namespaces.has(p[0]) || bddModules.has(p[0])) && p[1] === "test")
      return p.slice(2);
    if (roots.has(p[0])) return p.slice(1);
  }
  function isFactory(n: ts.Expression): boolean {
    const p = path(n);
    return (
      !!p &&
      ((p.length === 1 && bddFactories.has(p[0])) ||
        (p.length === 2 && bddModules.has(p[0]) && p[1] === "createBdd"))
    );
  }
  function scan(n: ts.Node): void {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const m = n.moduleSpecifier.text,
        c = n.importClause;
      if (c?.name) binding(m, c.name, "default");
      if (c?.namedBindings && ts.isNamespaceImport(c.namedBindings))
        binding(m, c.namedBindings.name);
      if (c?.namedBindings && ts.isNamedImports(c.namedBindings))
        for (const b of c.namedBindings.elements)
          binding(m, b.name, b.propertyName?.text ?? b.name.text);
    }
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const imported = importedCall(n.initializer);
      if (imported) {
        if (ts.isIdentifier(n.name))
          binding(imported.module, n.name, undefined, imported.require);
        else if (ts.isObjectBindingPattern(n.name))
          for (const b of n.name.elements)
            if (ts.isIdentifier(b.name))
              binding(
                imported.module,
                b.name,
                b.propertyName?.getText(b.getSourceFile()) ?? b.name.text,
              );
      }
    }
    ts.forEachChild(n, scan);
  }
  for (const source of sources) scan(source);
  let changed = true;
  while (changed) {
    changed = false;
    const size = roots.size + bddFactories.size + bddObjects.size + steps.size;
    function aliases(n: ts.Node): void {
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(n.left) &&
        ts.isCallExpression(n.right)
      ) {
        const p = nativePath(n.right.expression);
        if (p?.length === 1 && p[0] === "extend")
          roots.add(key(n.left.name as ts.Identifier));
      }
      if (ts.isVariableDeclaration(n) && n.initializer) {
        if (
          ts.isIdentifier(n.initializer) &&
          ts.isObjectBindingPattern(n.name)
        ) {
          const source = key(n.initializer);
          for (const element of n.name.elements) {
            if (!ts.isIdentifier(element.name)) continue;
            const imported =
              element.propertyName?.getText(element.getSourceFile()) ??
              element.name.text;
            if (imported === "createBdd" && bddModules.has(source))
              bddFactories.add(key(element.name));
            if (
              imported === "test" &&
              (bddModules.has(source) || namespaces.has(source))
            )
              roots.add(key(element.name));
          }
        }
        if (ts.isIdentifier(n.name)) {
          const p = path(n.initializer);
          if (p?.length === 1 && roots.has(p[0])) roots.add(key(n.name));
          if (
            p?.length === 2 &&
            p[1] === "test" &&
            (bddModules.has(p[0]) || namespaces.has(p[0]))
          )
            roots.add(key(n.name));
          if (p?.length === 2 && p[1] === "createBdd" && bddModules.has(p[0]))
            bddFactories.add(key(n.name));
        }
      }
      if (ts.isVariableDeclaration(n) && n.initializer) {
        let value = n.initializer;
        while (
          ts.isBinaryExpression(value) &&
          value.operatorToken.kind === ts.SyntaxKind.EqualsToken
        )
          value = value.right;
        if (!ts.isCallExpression(value)) {
          ts.forEachChild(n, aliases);
          return;
        }
        const call = value,
          p = nativePath(call.expression);
        if (
          p?.length === 1 &&
          p[0] === "extend" &&
          ts.isIdentifier(n.name) &&
          !roots.has(key(n.name))
        ) {
          roots.add(key(n.name));
          changed = true;
        }
        if (isFactory(call.expression)) {
          if (ts.isIdentifier(n.name)) bddObjects.add(key(n.name));
          else if (ts.isObjectBindingPattern(n.name))
            for (const b of n.name.elements)
              if (
                ts.isIdentifier(b.name) &&
                stepNames.has(
                  b.propertyName?.getText(b.getSourceFile()) ?? b.name.text,
                )
              ) {
                steps.add(key(b.name));
                stepHookNames.set(
                  key(b.name),
                  b.propertyName?.getText(b.getSourceFile()) ?? b.name.text,
                );
              }
        }
      }
      ts.forEachChild(n, aliases);
    }
    for (const source of sources) aliases(source);
    changed ||=
      size !== roots.size + bddFactories.size + bddObjects.size + steps.size;
  }
  let alias = "__apiExecutionScope",
    infoPrefix = "__apiExecutionInfo";
  while (text.includes(alias)) alias += "_";
  while (text.includes(infoPrefix)) infoPrefix += "_";
  const edits: { start: number; end: number; value: string }[] = [];
  let index = 0;
  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
  const isTs = /\.[cm]?ts$/.test(file);
  function parameter(
    name: ts.BindingName,
    type?: ts.TypeNode,
  ): ts.ParameterDeclaration {
    return ts.factory.createParameterDeclaration(
      undefined,
      undefined,
      name,
      undefined,
      type,
      undefined,
    );
  }
  function wrap(
    fn: Callback,
    kind: Kind,
    scope?: { name: string; phase: string },
  ): void {
    if (!fn.body) throw Error("Missing fixture callback body");
    if (!ts.isArrowFunction(fn) && fn.asteriskToken)
      throw Error("Generator callbacks cannot be safely scoped: " + file);
    const params = [...fn.parameters],
      intro: ts.Statement[] = [];
    const local = ts.factory.createIdentifier(infoPrefix + index++);
    let info: ts.Expression = local;
    let bddTest: ts.Expression | undefined;
    if (kind === "bdd" || kind === "worker") {
      const fixtureName = kind === "worker" ? "$workerInfo" : "$testInfo";
      const first = params[0];
      if (first && !ts.isObjectBindingPattern(first.name))
        throw Error(
          "BDD callback fixtures must use an explicit destructuring pattern for safe setup: " +
            file,
        );
      if (
        first &&
        ts.isObjectBindingPattern(first.name) &&
        first.name.elements.some((b) => b.dotDotDotToken)
      )
        throw Error("Rest fixture bindings cannot be safely scoped: " + file);
      const elements =
        first && ts.isObjectBindingPattern(first.name)
          ? [...first.name.elements]
          : [];
      const existing = elements.find(
        (b) =>
          (b.propertyName?.getText(sf) ?? b.name.getText(sf)) === fixtureName,
      );
      if (existing && ts.isIdentifier(existing.name)) info = existing.name;
      else {
        if (existing)
          throw Error(
            "Nested TestInfo binding is unsupported for safe setup: " + file,
          );
        elements.push(
          ts.factory.createBindingElement(
            undefined,
            ts.factory.createIdentifier(fixtureName),
            local,
          ),
        );
        const pattern = ts.factory.createObjectBindingPattern(elements);
        params[0] = first
          ? ts.factory.updateParameterDeclaration(
              first,
              first.modifiers,
              first.dotDotDotToken,
              pattern,
              first.questionToken,
              first.type,
              first.initializer,
            )
          : parameter(pattern);
      }
      if (scope && /^BDD_(BEFORE_STEP|AFTER_STEP)$/.test(scope.phase)) {
        const first = params[0];
        if (!first || !ts.isObjectBindingPattern(first.name))
          throw Error("BDD hook needs public fixture bindings: " + file);
        const elements = [...first.name.elements];
        const existing = elements.find(
          (b) =>
            (b.propertyName?.getText(sf) ?? b.name.getText(sf)) === "$test",
        );
        if (existing && ts.isIdentifier(existing.name)) bddTest = existing.name;
        else {
          if (existing)
            throw Error("Nested BDD test binding is unsupported: " + file);
          bddTest = ts.factory.createIdentifier(infoPrefix + index++);
          elements.push(
            ts.factory.createBindingElement(
              undefined,
              ts.factory.createIdentifier("$test"),
              bddTest as ts.Identifier,
            ),
          );
          params[0] = ts.factory.updateParameterDeclaration(
            first,
            first.modifiers,
            first.dotDotDotToken,
            ts.factory.createObjectBindingPattern(elements),
            first.questionToken,
            first.type,
            first.initializer,
          );
        }
      }
    } else if (ts.isFunctionExpression(fn) || ts.isMethodDeclaration(fn)) {
      info = ts.factory.createElementAccessExpression(
        ts.factory.createIdentifier("arguments"),
        ts.factory.createNumericLiteral(kind === "fixture" ? 2 : 1),
      );
    } else {
      const position = kind === "fixture" ? 2 : 1;
      if (!params.length)
        params.push(parameter(ts.factory.createObjectBindingPattern([])));
      if (kind === "fixture" && params.length < 2)
        throw Error(
          "Fixture callbacks without a use argument cannot be safely scoped: " +
            file,
        );
      const existing = params[position];
      if (existing) {
        if (ts.isIdentifier(existing.name)) info = existing.name;
        else {
          params[position] = ts.factory.updateParameterDeclaration(
            existing,
            existing.modifiers,
            existing.dotDotDotToken,
            local,
            existing.questionToken,
            existing.type,
            existing.initializer,
          );
          intro.push(
            ts.factory.createVariableStatement(
              undefined,
              ts.factory.createVariableDeclarationList(
                [
                  ts.factory.createVariableDeclaration(
                    existing.name,
                    undefined,
                    undefined,
                    local,
                  ),
                ],
                ts.NodeFlags.Const,
              ),
            ),
          );
        }
      } else
        params.push(
          parameter(
            local,
            isTs
              ? ts.factory.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)
              : undefined,
          ),
        );
    }
    const body = ts.isBlock(fn.body)
      ? fn.body.statements
      : [ts.factory.createReturnStatement(fn.body)];
    const async = fn.modifiers?.some(
      (m) => m.kind === ts.SyntaxKind.AsyncKeyword,
    );
    const fixtureUse = kind === "fixture" ? params[1]?.name : undefined;
    if (kind === "fixture" && (!fixtureUse || !ts.isIdentifier(fixtureUse)))
      throw Error(
        "Fixture use must be an explicit function binding for safe adaptation: " +
          file,
      );
    const operation = ts.factory.createArrowFunction(
      async
        ? [ts.factory.createModifier(ts.SyntaxKind.AsyncKeyword)]
        : undefined,
      undefined,
      fixtureUse && ts.isIdentifier(fixtureUse)
        ? [parameter(ts.factory.createIdentifier(fixtureUse.text))]
        : [],
      undefined,
      ts.factory.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
      ts.factory.createBlock([...intro, ...body], true),
    );
    const block = ts.factory.createBlock(
      [
        ts.factory.createReturnStatement(
          ts.factory.createCallExpression(
            ts.factory.createPropertyAccessExpression(
              ts.factory.createIdentifier(alias),
              bddTest
                ? "withBddStepHookScope"
                : kind === "fixture"
                  ? "withFixtureInfoScope"
                  : "withTestInfoScope",
            ),
            undefined,
            [
              info,
              ...(bddTest ? [bddTest] : []),
              ...(fixtureUse && ts.isIdentifier(fixtureUse)
                ? [ts.factory.createIdentifier(fixtureUse.text)]
                : []),
              operation,
              ...(scope
                ? [
                    ts.factory.createObjectLiteralExpression([
                      ts.factory.createPropertyAssignment(
                        "name",
                        ts.factory.createStringLiteral(scope.name),
                      ),
                      ts.factory.createPropertyAssignment(
                        "phase",
                        ts.factory.createStringLiteral(scope.phase),
                      ),
                      ts.factory.createPropertyAssignment(
                        "file",
                        ts.factory.createStringLiteral(
                          nodePath
                            .relative(process.cwd(), file)
                            .replaceAll("\\", "/"),
                        ),
                      ),
                      ts.factory.createPropertyAssignment(
                        "line",
                        ts.factory.createNumericLiteral(
                          sf.getLineAndCharacterOfPosition(fn.getStart(sf))
                            .line + 1,
                        ),
                      ),
                    ]),
                  ]
                : []),
            ],
          ),
        ),
      ],
      true,
    );
    const updated = ts.isArrowFunction(fn)
      ? ts.factory.updateArrowFunction(
          fn,
          fn.modifiers,
          fn.typeParameters,
          params,
          fn.type,
          fn.equalsGreaterThanToken,
          block,
        )
      : ts.isMethodDeclaration(fn)
        ? ts.factory.updateMethodDeclaration(
            fn,
            fn.modifiers,
            fn.asteriskToken,
            fn.name,
            fn.questionToken,
            fn.typeParameters,
            params,
            fn.type,
            block,
          )
        : ts.factory.updateFunctionExpression(
            fn,
            fn.modifiers,
            fn.asteriskToken,
            fn.name,
            fn.typeParameters,
            params,
            fn.type,
            block,
          );
    const start = fn.getStart(sf),
      end = fn.end;
    if (edits.some((e) => start < e.end && end > e.start))
      throw Error(
        "Nested registered callbacks need explicit compatibility review: " +
          file,
      );
    edits.push({
      start,
      end,
      value: printer.printNode(
        ts.isMethodDeclaration(updated)
          ? ts.EmitHint.Unspecified
          : ts.EmitHint.Expression,
        updated,
        sf,
      ),
    });
  }
  function fixtureName(name: ts.PropertyName): string {
    if (
      ts.isIdentifier(name) ||
      ts.isStringLiteral(name) ||
      ts.isNumericLiteral(name)
    )
      return name.text;
    if (ts.isComputedPropertyName(name) && ts.isStringLiteral(name.expression))
      return name.expression.text;
    throw Error("Computed fixture names require compatibility review");
  }
  function inline(
    n: ts.Node | undefined,
    kind: Kind,
    required = true,
    scope?: { name: string; phase: string },
  ): void {
    if (!n) return;
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n))
      wrap(n, kind, scope);
    else if (required)
      throw Error(
        "Referenced or opaque callbacks cannot be safely scoped automatically: " +
          file,
      );
  }
  function visit(n: ts.Node): void {
    if (ts.isCallExpression(n)) {
      const cp = path(n.expression);
      const cucumberName =
        cp?.length === 1
          ? cucumberHooks.get(cp[0])
          : cp?.length === 2 &&
              cucumberNamespaces.has(cp[0]) &&
              ["BeforeAll", "AfterAll", "BeforeStep", "AfterStep"].includes(
                cp[1],
              )
            ? cp[1]
            : undefined;
      if (cucumberName) {
        const stepHook = cucumberName.endsWith("Step");
        const fn = n.arguments.at(-1);
        if (!fn) throw Error("Missing run hook callback");
        const opts =
          n.arguments.length > 1 && ts.isObjectLiteralExpression(n.arguments[0])
            ? n.arguments[0]
            : undefined;
        const name = opts?.properties.find(
          (p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === "name",
        );
        let label =
          name &&
          ts.isPropertyAssignment(name) &&
          ts.isStringLiteral(name.initializer)
            ? name.initializer.text
            : cucumberName;
        const addName =
          namedCucumberHooks &&
          !stepHook &&
          !name &&
          (n.arguments.length === 1 || opts);
        if (addName)
          label =
            cucumberName +
            " · " +
            nodePath.relative(process.cwd(), file).replaceAll("\\", "/") +
            ":" +
            (sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1);
        if (addName && opts)
          edits.push({
            start: opts.getStart(sf) + 1,
            end: opts.getStart(sf) + 1,
            value: "name:" + JSON.stringify(label) + ",",
          });
        const meta = {
          name: stepHook
            ? label + " callback (native outcome on owning step)"
            : label,
          phase: stepHook
            ? cucumberName === "BeforeStep"
              ? "CUCUMBER_BEFORE_STEP"
              : "CUCUMBER_AFTER_STEP"
            : cucumberName === "BeforeAll"
              ? "CUCUMBER_BEFORE_ALL"
              : "CUCUMBER_AFTER_ALL",
          file,
          line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
        };
        edits.push({
          start: fn.getStart(sf),
          end: fn.end,
          value: `${addName && !opts ? "{name:" + JSON.stringify(label) + "}," : ""}${alias}.${stepHook ? "wrapStepHook" : "wrapRunHook"}(${fn.getText(sf)},${JSON.stringify(meta)})`,
        });
        return;
      }
      const p = nativePath(n.expression);
      if (
        p &&
        p.length === 1 &&
        p[0] === "extend" &&
        n.arguments[0] &&
        ts.isObjectLiteralExpression(n.arguments[0])
      ) {
        for (const property of n.arguments[0].properties)
          if (ts.isPropertyAssignment(property)) {
            const value = property.initializer;
            inline(
              ts.isArrayLiteralExpression(value) ? value.elements[0] : value,
              "fixture",
              false,
              {
                name: "Fixture " + fixtureName(property.name),
                phase: "FIXTURE",
              },
            );
          } else if (ts.isMethodDeclaration(property) && property.body)
            wrap(property, "fixture", {
              name: "Fixture " + fixtureName(property.name),
              phase: "FIXTURE",
            });
      } else if (
        p &&
        (!p.length ||
          p.every((k) => ["only", "skip", "fail", "fixme"].includes(k)) ||
          (p.length === 1 &&
            ["beforeEach", "afterEach", "beforeAll", "afterAll"].includes(
              p[0],
            )))
      ) {
        const last = n.arguments.at(-1);
        if (last && (ts.isArrowFunction(last) || ts.isFunctionExpression(last)))
          inline(
            last,
            "test",
            true,
            p?.[0] === "beforeAll" || p?.[0] === "afterAll"
              ? {
                  name: p[0],
                  phase: p[0] === "beforeAll" ? "BEFORE_ALL" : "AFTER_ALL",
                }
              : p?.[0] === "beforeEach" || p?.[0] === "afterEach"
                ? {
                    name: p[0],
                    phase: p[0] === "beforeEach" ? "BEFORE_EACH" : "AFTER_EACH",
                  }
                : undefined,
          );
        else if (
          last &&
          (!p.length ||
            p[0] === "only" ||
            ["beforeEach", "afterEach", "beforeAll", "afterAll"].includes(
              p[0],
            ) ||
            (n.arguments.length >= 2 &&
              !ts.isStringLiteral(last) &&
              !ts.isNoSubstitutionTemplateLiteral(last)))
        )
          inline(last, "test");
      } else {
        const sp = path(n.expression);
        if (
          sp &&
          ((sp.length === 1 && steps.has(sp[0])) ||
            (sp.length === 2 && bddObjects.has(sp[0]) && stepNames.has(sp[1])))
        ) {
          const hookName = ts.isPropertyAccessExpression(n.expression)
            ? n.expression.name.text
            : ts.isIdentifier(n.expression)
              ? (stepHookNames.get(key(n.expression)) ?? n.expression.text)
              : "";
          const worker = /^(BeforeAll|AfterAll|BeforeWorker|AfterWorker)$/.test(
            hookName,
          );
          inline(
            n.arguments.at(-1),
            worker ? "worker" : "bdd",
            true,
            worker
              ? { name: hookName, phase: "BDD_WORKER_HOOK" }
              : /^(Before|After|BeforeStep|AfterStep)$/.test(hookName)
                ? {
                    name: hookName,
                    phase:
                      "BDD_" + hookName.replace(/Step$/, "_STEP").toUpperCase(),
                  }
                : undefined,
          );
        } else if (
          ts.isPropertyAccessExpression(n.expression) &&
          ts.isCallExpression(n.expression.expression) &&
          isFactory(n.expression.expression.expression) &&
          stepNames.has(n.expression.name.text)
        ) {
          const hookName = n.expression.name.text;
          const worker = /^(BeforeAll|AfterAll|BeforeWorker|AfterWorker)$/.test(
            hookName,
          );
          inline(
            n.arguments.at(-1),
            worker ? "worker" : "bdd",
            true,
            worker
              ? { name: hookName, phase: "BDD_WORKER_HOOK" }
              : /^(Before|After|BeforeStep|AfterStep)$/.test(hookName)
                ? {
                    name: hookName,
                    phase:
                      "BDD_" + hookName.replace(/Step$/, "_STEP").toUpperCase(),
                  }
                : undefined,
          );
        }
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(sf);
  if (!edits.length) return text;
  for (const e of edits.sort((a, b) => b.start - a.start))
    text = text.slice(0, e.start) + e.value + text.slice(e.end);
  const cjs =
    /\.(cjs|cts)$/.test(file) ||
    (!/^\s*(import|export)\b/m.test(text) && /\brequire\s*\(/.test(text));
  const prelude = cjs
    ? `const ${alias}=require("cucumber-playwright-api-html-report/execution-scope");\n`
    : `import * as ${alias} from "cucumber-playwright-api-html-report/execution-scope";\n`;
  const at = text.startsWith("#!") ? text.indexOf("\n") + 1 : 0;
  text = text.slice(0, at) + prelude + text.slice(at);
  // Public Cucumber source references describe the resulting registration call site.
  const finalSource = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    ),
    coordinates: { start: number; end: number; value: string }[] = [];
  const seen = new Set<string>();
  function locate(n: ts.Node): void {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.expression.getText(finalSource) === alias &&
      ["wrapRunHook", "wrapStepHook"].includes(n.expression.name.text) &&
      n.arguments[1] &&
      ts.isObjectLiteralExpression(n.arguments[1])
    ) {
      const meta = n.arguments[1],
        phase = meta.properties.find(
          (p) =>
            ts.isPropertyAssignment(p) &&
            p.name.getText(finalSource).replaceAll('"', "") === "phase",
        ),
        line = meta.properties.find(
          (p) =>
            ts.isPropertyAssignment(p) &&
            p.name.getText(finalSource).replaceAll('"', "") === "line",
        );
      if (
        phase &&
        ts.isPropertyAssignment(phase) &&
        line &&
        ts.isPropertyAssignment(line)
      ) {
        const number =
          finalSource.getLineAndCharacterOfPosition(
            n.parent.getStart(finalSource),
          ).line + 1;
        const id = phase.initializer.getText(finalSource) + ":" + number;
        if (seen.has(id))
          throw Error(
            "Multiple run hooks on the same source line cannot be safely correlated: " +
              file,
          );
        seen.add(id);
        coordinates.push({
          start: line.initializer.getStart(finalSource),
          end: line.initializer.end,
          value: String(number),
        });
      }
    }
    ts.forEachChild(n, locate);
  }
  locate(finalSource);
  for (const e of coordinates.sort((a, b) => b.start - a.start))
    text = text.slice(0, e.start) + e.value + text.slice(e.end);
  return text;
}
