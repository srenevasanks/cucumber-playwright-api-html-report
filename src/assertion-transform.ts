import ts from "typescript";
/** Instrument only statically identified assertion bindings; never select a latest request. */
export function transformAssertions(file: string, text: string): string {
  if (
    /from\s*["']cucumber-playwright-api-html-report\/assertions["']|require\(["']cucumber-playwright-api-html-report\/assertions["']\)/.test(
      text,
    )
  )
    return text;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const asserts = new Set<string>(),
    named = new Map<string, string>(),
    expects = new Set<string>(),
    expectNamespaces = new Set<string>();
  function binding(module: string, name: string, imported?: string) {
    if (/^(?:node:)?assert(?:\/strict)?$/.test(module)) {
      if (!imported || ["default", "strict"].includes(imported))
        asserts.add(name);
      else named.set(name, imported);
    }
    if (
      [
        "@playwright/test",
        "cucumber-playwright-api-html-report/playwright-test",
      ].includes(module) &&
      (!imported || imported === "default" || imported === "expect")
    ) {
      if (imported === "expect") expects.add(name);
      else expectNamespaces.add(name);
    }
  }
  function scan(n: ts.Node): void {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const m = n.moduleSpecifier.text,
        c = n.importClause;
      if (c?.name) binding(m, c.name.text);
      if (c?.namedBindings && ts.isNamespaceImport(c.namedBindings))
        binding(m, c.namedBindings.name.text);
      if (c?.namedBindings && ts.isNamedImports(c.namedBindings))
        for (const x of c.namedBindings.elements)
          binding(m, x.name.text, x.propertyName?.text ?? x.name.text);
    }
    if (
      ts.isVariableDeclaration(n) &&
      n.initializer &&
      ts.isCallExpression(n.initializer) &&
      n.initializer.expression.getText(sf) === "require" &&
      n.initializer.arguments[0] &&
      ts.isStringLiteral(n.initializer.arguments[0])
    ) {
      const m = n.initializer.arguments[0].text;
      if (ts.isIdentifier(n.name)) binding(m, n.name.text);
      if (ts.isObjectBindingPattern(n.name))
        for (const x of n.name.elements)
          if (ts.isIdentifier(x.name))
            binding(m, x.name.text, x.propertyName?.getText(sf) ?? x.name.text);
    }
    ts.forEachChild(n, scan);
  }
  scan(sf);
  function aliases(n: ts.Node): void {
    if (ts.isVariableDeclaration(n) && n.initializer) {
      if (
        ts.isIdentifier(n.name) &&
        ts.isPropertyAccessExpression(n.initializer) &&
        n.initializer.name.text === "expect" &&
        ts.isIdentifier(n.initializer.expression) &&
        expectNamespaces.has(n.initializer.expression.text)
      )
        expects.add(n.name.text);
      if (
        ts.isObjectBindingPattern(n.name) &&
        ts.isIdentifier(n.initializer) &&
        expectNamespaces.has(n.initializer.text)
      )
        for (const b of n.name.elements)
          if (
            ts.isIdentifier(b.name) &&
            (b.propertyName?.getText(sf) ?? b.name.text) === "expect"
          )
            expects.add(b.name.text);
    }
    ts.forEachChild(n, aliases);
  }
  aliases(sf);
  // A text-only transform cannot prove which shadowed binding is called.
  // Preserve the original file instead of attributing unrelated helpers as assertions.
  const watched = new Set([
    ...asserts,
    ...named.keys(),
    ...expects,
    ...expectNamespaces,
  ]);
  const declarations = new Map<string, number>();
  function declared(name: ts.BindingName): void {
    if (ts.isIdentifier(name)) {
      if (watched.has(name.text))
        declarations.set(name.text, (declarations.get(name.text) ?? 0) + 1);
    } else
      for (const element of name.elements)
        if (ts.isBindingElement(element)) declared(element.name);
  }
  function scopes(n: ts.Node): void {
    if (ts.isVariableDeclaration(n) || ts.isParameter(n)) declared(n.name);
    else if (ts.isImportSpecifier(n) || ts.isNamespaceImport(n))
      declared(n.name);
    else if (ts.isImportClause(n) && n.name) declared(n.name);
    ts.forEachChild(n, scopes);
  }
  scopes(sf);
  if ([...declarations.values()].some((n) => n > 1)) return text;
  let alias = "__cucumberApiAssertions";
  while (text.includes(alias)) alias += "_";
  const edits: { start: number; end: number; value: string }[] = [];
  const equality = new Set([
    "equal",
    "strictEqual",
    "deepEqual",
    "deepStrictEqual",
    "notEqual",
    "notStrictEqual",
    "notDeepEqual",
    "notDeepStrictEqual",
  ]);
  function containsAwait(n: ts.Node): boolean {
    if (ts.isAwaitExpression(n)) return true;
    let yes = false;
    ts.forEachChild(n, (c) => {
      if (containsAwait(c)) yes = true;
    });
    return yes;
  }
  function unwrap(n: ts.Expression): ts.Expression {
    while (
      ts.isParenthesizedExpression(n) ||
      ts.isAwaitExpression(n) ||
      ts.isAsExpression(n) ||
      ts.isNonNullExpression(n)
    )
      n = n.expression;
    return n;
  }
  function provenance(actual: ts.Expression): {
    root: ts.Expression;
    subject: string;
    replace?: ts.Expression;
  } {
    let found: ts.CallExpression | undefined;
    function walk(n: ts.Node): void {
      if (ts.isFunctionLike(n)) return;
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        ["json", "status", "headers", "ok", "statusText"].includes(
          n.expression.name.text,
        ) &&
        n.arguments.length === 0
      )
        found ??= n;
      ts.forEachChild(n, walk);
    }
    walk(actual);
    if (found && ts.isPropertyAccessExpression(found.expression)) {
      const method = found.expression.name.text,
        root = found.expression.expression;
      let suffix = actual
        .getText(sf)
        .slice(found.end - actual.getStart(sf))
        .replace(/^\)+/, "");
      if (!/^(?:\.[\w$]+|\[(?:\d+|['"][^'"]+['"]|[\w$]+)\])*$/.test(suffix))
        suffix = "";
      return {
        root,
        subject: method === "json" ? "$" + suffix : method + (suffix || ""),
        replace: root,
      };
    }
    const expression = unwrap(actual);
    const root =
      ts.isPropertyAccessExpression(expression) ||
      ts.isElementAccessExpression(expression)
        ? expression.expression
        : expression;
    if (
      ts.isIdentifier(root) ||
      ts.isPropertyAccessExpression(root) ||
      ts.isElementAccessExpression(root) ||
      root.kind === ts.SyntaxKind.ThisKeyword
    )
      return {
        root,
        subject: "$" + actual.getText(sf).slice(root.end - actual.getStart(sf)),
        replace: root,
      };
    return {
      root: ts.factory.createIdentifier("undefined"),
      subject: "unspecified",
    };
  }
  function renderActual(
    actual: ts.Expression,
    p: ReturnType<typeof provenance>,
  ): string {
    let value = actual.getText(sf);
    if (p.replace)
      value =
        value.slice(0, p.replace.getStart(sf) - actual.getStart(sf)) +
        "__apiValue" +
        value.slice(p.replace.end - actual.getStart(sf));
    return value;
  }
  function visit(n: ts.Node): void {
    if (ts.isCallExpression(n)) {
      let actual: ts.Expression | undefined,
        expected: ts.Expression | undefined,
        method = "",
        invoke = "";
      if (
        ts.isPropertyAccessExpression(n.expression) &&
        ts.isIdentifier(n.expression.expression) &&
        asserts.has(n.expression.expression.text) &&
        equality.has(n.expression.name.text)
      )
        method = n.expression.name.text;
      if (
        ts.isIdentifier(n.expression) &&
        equality.has(named.get(n.expression.text) ?? "")
      )
        method = named.get(n.expression.text)!;
      if (method && n.arguments.length >= 2) {
        [actual, expected] = n.arguments;
        invoke =
          n.expression.getText(sf) +
          "(__apiActual, __apiExpected" +
          (n.arguments.length > 2
            ? ", " +
              n.arguments
                .slice(2)
                .map((a) => a.getText(sf))
                .join(", ")
            : "") +
          ")";
      }
      if (
        ts.isPropertyAccessExpression(n.expression) &&
        ["toBe", "toEqual", "toStrictEqual"].includes(n.expression.name.text) &&
        n.arguments.length >= 1
      ) {
        let subject = n.expression.expression;
        if (
          ts.isPropertyAccessExpression(subject) &&
          subject.name.text === "not"
        )
          subject = subject.expression;
        if (
          ts.isCallExpression(subject) &&
          ((ts.isIdentifier(subject.expression) &&
            expects.has(subject.expression.text)) ||
            (ts.isPropertyAccessExpression(subject.expression) &&
              subject.expression.name.text === "expect" &&
              ts.isIdentifier(subject.expression.expression) &&
              expectNamespaces.has(subject.expression.expression.text))) &&
          subject.arguments.length === 1
        ) {
          actual = subject.arguments[0];
          expected = n.arguments[0];
          method = n.expression.name.text;
          method =
            n.expression.expression !== subject ? "not." + method : method;
          invoke = n.getText(sf);
          for (const replacement of [
            { node: actual, value: "__apiActual" },
            { node: expected, value: "__apiExpected" },
          ].sort((a, b) => b.node.getStart(sf) - a.node.getStart(sf))) {
            const offset = replacement.node.getStart(sf) - n.getStart(sf);
            invoke =
              invoke.slice(0, offset) +
              replacement.value +
              invoke.slice(replacement.node.end - n.getStart(sf));
          }
        }
      }
      if (
        actual &&
        expected &&
        !containsAwait(expected) &&
        !n.arguments.slice(2).some(containsAwait)
      ) {
        const p = provenance(actual),
          async = containsAwait(actual),
          root = p.root.pos < 0 ? "undefined" : p.root.getText(sf);
        edits.push({
          start: n.getStart(sf),
          end: n.end,
          value:
            (async ? "await " : "") +
            alias +
            ".assertion(" +
            root +
            ", " +
            JSON.stringify(p.subject).replace(
              /\[([a-zA-Z_$][\w$]*)\]/g,
              (_all, key) => '[" + String(' + key + ') + "]',
            ) +
            ", " +
            (async ? "async " : "") +
            "(__apiValue) => (" +
            renderActual(actual, p) +
            "), () => (" +
            expected.getText(sf) +
            "), (__apiActual, __apiExpected) => (" +
            invoke +
            "), " +
            JSON.stringify(method) +
            ", " +
            async +
            ")",
        });
        return;
      }
      if (
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === "json" &&
        !n.arguments.length
      ) {
        edits.push({
          start: n.getStart(sf),
          end: n.end,
          value:
            alias + ".readJson(" + n.expression.expression.getText(sf) + ")",
        });
        return;
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(sf);
  if (!edits.length) return text;
  for (const e of edits.sort((a, b) => b.start - a.start))
    text = text.slice(0, e.start) + e.value + text.slice(e.end);
  const cjs =
    /\.(?:cjs|cts)$/.test(file) ||
    (!/^\s*(?:import|export)\b/m.test(text) && /\brequire\s*\(/.test(text));
  const prelude = cjs
    ? `const ${alias}${/\.[cm]?ts$/.test(file) ? ': typeof import("cucumber-playwright-api-html-report/assertions")' : ""}=require("cucumber-playwright-api-html-report/assertions");\n`
    : `import * as ${alias} from "cucumber-playwright-api-html-report/assertions";\n`;
  const shebang = text.startsWith("#!") ? text.indexOf("\n") + 1 : 0;
  return text.slice(0, shebang) + prelude + text.slice(shebang);
}
