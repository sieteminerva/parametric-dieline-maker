import ts from "typescript";

/**
 * Names one script declares in the shared Apps Script global scope.
 *
 * Apps Script runs every pushed file in a single global scope, so two scripts that
 * declare the same top-level name collide at runtime. The build uses this to reject
 * that situation instead of shipping a deployment that fails on first call.
 *
 * @param code - Emitted or existing script source.
 * @param fileName - Name used for parsing; `.js` switches the parser to JS.
 * @returns Top-level declared names, in source order.
 */
export function declaredNames(code: string, fileName: string): string[] {
  const sf = ts.createSourceFile(
    fileName,
    code,
    ts.ScriptTarget.Latest,
    true,
    /\.js$/i.test(fileName) ? ts.ScriptKind.JS : ts.ScriptKind.TS
  );

  const names: string[] = [];
  for (const statement of sf.statements) {
    if (
      (ts.isClassDeclaration(statement) ||
        ts.isFunctionDeclaration(statement) ||
        ts.isEnumDeclaration(statement)) &&
      statement.name
    ) {
      names.push(statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    }
  }
  return names;
}

/**
 * Global names a script installs, including statement-level `window`/`globalThis` assignments.
 *
 * A hand-written Apps Script library often exposes itself as `window.MakerJs = ...`
 * instead of a top-level `var`. Both forms end up on the same shared scope. The pattern
 * is anchored to line starts so member writes inside a bundled IIFE (`this.models = ...`)
 * are not mistaken for globals.
 *
 * @param code - Script source.
 * @param fileName - Name used for parsing.
 * @returns Declared names plus assigned global properties.
 */
export function installedNames(code: string, fileName: string): string[] {
  const names = new Set(declaredNames(code, fileName));
  const pattern = /^[ \t]*(?:window|globalThis|self)\s*(?:\.|\[\s*['"])([A-Za-z_$][\w$]*)/gm;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code))) names.add(match[1]);
  return [...names];
}
