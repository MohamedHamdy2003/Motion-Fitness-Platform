// Ensure every literal Nest controller route has a versioned Bruno request,
// and reject removed optimistic-concurrency request fields in the collection.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '..');
function files(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : [file];
  });
}
function decorators(node) {
  return (ts.canHaveDecorators(node) ? ts.getDecorators(node) || [] : [])
    .map((d) => d.expression)
    .filter(ts.isCallExpression);
}
function route(call) {
  if (!call.arguments.length) return '';
  if (!ts.isStringLiteral(call.arguments[0])) {
    throw new Error(
      'Non-literal route requires extending the Bruno coverage check',
    );
  }
  return call.arguments[0].text;
}
const referenceDir = path.join(root, 'bruno', 'reference');
const sharedAdminAllowedPaths = new Set([
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/logout-all',
  '/health',
  '/health/ready',
  '/webhooks/revenuecat',
]);
const boundaryErrors = [];
for (const entry of fs.readdirSync(referenceDir, { withFileTypes: true })) {
  if (!entry.isDirectory() || !['Admin', 'Customer'].includes(entry.name)) {
    boundaryErrors.push(
      `Unexpected top-level entry in bruno/reference (must be under Customer/ or Admin/): ${entry.name}`,
    );
  }
}

const requests = files(path.join(root, 'bruno'))
  .filter((f) => f.endsWith('.bru'))
  .flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8');
    if (/\bexpected(?:[_-]?revision|[_-]?versions?)\b/i.test(text)) {
      throw new Error(
        `Removed revision precondition remains in Bruno: ${file}`,
      );
    }
    const method = text.match(
      /^(get|post|patch|put|delete|head|options)\s*\{/m,
    )?.[1];
    const url = text.match(/^\s*url:\s*\{\{baseUrl\}\}([^\s?]*)/m)?.[1];
    if (method && url) {
      const metaBlock = text.match(/^meta\s*\{([\s\S]*?)^\}/m)?.[1];
      if (
        !metaBlock ||
        !/^\s*name:\s*\S+/m.test(metaBlock) ||
        !/^\s*type:\s*http\b/m.test(metaBlock) ||
        !/^\s*seq:\s*\d+\b/m.test(metaBlock)
      ) {
        boundaryErrors.push(
          `Malformed meta block in Bruno request (expected name, type: http, seq): ${path.relative(root, file).replace(/\\/g, '/')}`,
        );
      }
      const rel = path.relative(referenceDir, file).replace(/\\/g, '/');
      if (rel.startsWith('Customer/') && url.startsWith('/admin')) {
        boundaryErrors.push(
          `Admin endpoint found inside bruno/reference/Customer: ${rel} (${url})`,
        );
      }
      if (
        rel.startsWith('Admin/') &&
        !url.startsWith('/admin') &&
        !sharedAdminAllowedPaths.has(url)
      ) {
        boundaryErrors.push(
          `Non-admin endpoint found inside bruno/reference/Admin: ${rel} (${url})`,
        );
      }
      return [{ method, url }];
    }
    return [];
  });
let checked = 0;
const missing = [];
for (const file of files(path.join(root, 'src')).filter((f) =>
  f.endsWith('.controller.ts'),
)) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  for (const node of source.statements.filter(ts.isClassDeclaration)) {
    const controller = decorators(node).find(
      (d) => d.expression.getText(source) === 'Controller',
    );
    if (!controller) continue;
    for (const member of node.members) {
      for (const call of decorators(member)) {
        const method = call.expression.getText(source).toLowerCase();
        if (
          ![
            'get',
            'post',
            'patch',
            'put',
            'delete',
            'head',
            'options',
          ].includes(method)
        )
          continue;
        const url =
          '/' + [route(controller), route(call)].filter(Boolean).join('/');
        const pattern = new RegExp(
          '^' +
            url
              .split('/')
              .map((part) =>
                part === ':kind'
                  ? '(?:exercises|foods)'
                  : part.startsWith(':')
                    ? '[^/]+'
                    : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
              )
              .join('/') +
            '$',
        );
        checked++;
        if (!requests.some((r) => r.method === method && pattern.test(r.url)))
          missing.push(`${method.toUpperCase()} ${url}`);
      }
    }
  }
}
if (boundaryErrors.length) {
  console.error(
    'Bruno Admin/Customer separation errors:\n' + boundaryErrors.join('\n'),
  );
  process.exitCode = 1;
} else if (!checked || missing.length) {
  console.error('Missing Bruno requests:', missing.join('\n'));
  process.exitCode = 1;
} else
  console.log(
    `Bruno covers all ${checked} controller routes (Admin & Customer separated).`,
  );
