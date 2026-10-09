import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const source = path.resolve('erp-interface-copy');
const destination = path.resolve('portal-ui');
const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.json', '.css', '.svg', '/index.ts', '/index.tsx', '/index.js'];
const pending = ['pages/PublicSite.tsx', 'pages/StoreCustomizer.tsx', 'index.css'];
const files = new Set();
while (pending.length) {
  const relative = pending.pop();
  if (files.has(relative)) continue;
  const file = path.resolve(source, relative);
  if (!file.startsWith(source + path.sep) || !fs.existsSync(file)) throw new Error(`Invalid dependency: ${relative}`);
  files.add(relative);
  if (!/\.(tsx?|jsx?|mjs|css)$/.test(file)) continue;
  const text = fs.readFileSync(file, 'utf8');
  const dependencies = [];
  if (file.endsWith('.css')) {
    for (const match of text.matchAll(/(?:@import\s+["']|url\(["']?)([^"')]+)["']?/g)) dependencies.push(match[1]);
  } else {
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = node => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) dependencies.push(node.moduleSpecifier.text);
      if (ts.isCallExpression(node) && node.arguments.length && ts.isStringLiteral(node.arguments[0]) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(tree) === 'require')) dependencies.push(node.arguments[0].text);
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }
  for (const dependency of dependencies) {
    if (!dependency.startsWith('.')) continue;
    const candidate = path.resolve(path.dirname(file), dependency);
    const resolved = extensions.map(ext => candidate + ext).find(p => fs.existsSync(p) && fs.statSync(p).isFile());
    if (!resolved) throw new Error(`Unresolved local dependency: ${relative} -> ${dependency}`);
    pending.push(path.relative(source, resolved));
  }
}
for (const relative of files) {
  const target = path.join(destination, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(source, relative), target);
}
fs.writeFileSync(path.join(destination, 'extraction-manifest.json'), JSON.stringify({ source: 'ERP interface dependency closure; backend and unrelated interfaces excluded', files: [...files].sort() }, null, 2) + '\n');
console.log(`Extracted ${files.size} UI dependencies. No source directory was deleted.`);
