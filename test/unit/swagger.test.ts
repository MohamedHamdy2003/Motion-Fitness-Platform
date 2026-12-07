import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { buildOpenApiDocument } from '../../src/infrastructure/swagger/openapi-spec';
import { ROUTE_RESPONSES } from '../../src/infrastructure/swagger/openapi-responses';

function collectControllerFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory()
      ? collectControllerFiles(file)
      : file.endsWith('.controller.ts')
        ? [file]
        : [];
  });
}

function getDecorators(node: ts.Node): ts.CallExpression[] {
  return (ts.canHaveDecorators(node) ? ts.getDecorators(node) || [] : [])
    .map((d) => d.expression)
    .filter(ts.isCallExpression);
}

function getRouteLiteral(call: ts.CallExpression): string {
  if (!call.arguments.length) return '';
  const arg = call.arguments[0];
  return ts.isStringLiteral(arg) ? arg.text : '';
}

function extractControllerRoutes(): Array<{ method: string; path: string }> {
  const routes: Array<{ method: string; path: string }> = [];
  const srcRoot = path.resolve(__dirname, '../../src');
  for (const file of collectControllerFiles(srcRoot)) {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const node of source.statements.filter(ts.isClassDeclaration)) {
      const controller = getDecorators(node).find(
        (d) => d.expression.getText(source) === 'Controller',
      );
      if (!controller) continue;
      for (const member of node.members) {
        for (const call of getDecorators(member)) {
          const method = call.expression.getText(source).toLowerCase();
          if (!['get', 'post', 'put', 'patch', 'delete'].includes(method))
            continue;
          const expressPath =
            '/' +
            [getRouteLiteral(controller), getRouteLiteral(call)]
              .filter(Boolean)
              .join('/');
          const openApiPath = expressPath.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
          routes.push({ method, path: openApiPath });
        }
      }
    }
  }
  return routes;
}

describe('Swagger / OpenAPI 3.0 specification', () => {
  it('covers 100% of NestJS controller routes in the combined OpenAPI spec', () => {
    const allDoc = buildOpenApiDocument('all');
    const controllerRoutes = extractControllerRoutes();
    const missing: string[] = [];

    for (const route of controllerRoutes) {
      const pathEntry = allDoc.paths[route.path] as
        Record<string, unknown> | undefined;
      if (!pathEntry || !pathEntry[route.method]) {
        missing.push(`${route.method.toUpperCase()} ${route.path}`);
      }
    }

    expect(controllerRoutes.length).toBeGreaterThanOrEqual(157);
    expect(missing).toEqual([]);
  });

  it('strictly isolates Customer (Mobile) endpoints from Admin endpoints', () => {
    const customerDoc = buildOpenApiDocument('customer');
    const adminDoc = buildOpenApiDocument('admin');

    const customerPaths = Object.keys(customerDoc.paths);
    const adminPaths = Object.keys(adminDoc.paths);

    expect(customerPaths.some((p) => p.startsWith('/admin'))).toBe(false);
    expect(customerPaths.length).toBeGreaterThan(70);
    expect(
      adminPaths.filter((p) => p.startsWith('/admin')).length,
    ).toBeGreaterThan(30);
    expect(customerDoc.tags.length).toBeGreaterThanOrEqual(12);
    expect(adminDoc.tags.length).toBeGreaterThanOrEqual(10);
  });

  it('documents concrete typed response schemas and examples for 100% of routes and error statuses', () => {
    const allDoc = buildOpenApiDocument('all');
    const missingSchemas: string[] = [];
    const missingExamples: string[] = [];
    const missingErrorExamples: string[] = [];
    let totalOps = 0;

    for (const [openApiPath, methods] of Object.entries(allDoc.paths)) {
      for (const [method, rawOp] of Object.entries(
        methods as Record<string, Record<string, unknown>>,
      )) {
        totalOps++;
        const responses = rawOp.responses as Record<
          string,
          {
            content?: {
              'application/json'?: {
                schema?: Record<string, unknown>;
                example?: unknown;
                examples?: Record<string, unknown>;
              };
            };
          }
        >;
        const successCodes = Object.keys(responses).filter((c) =>
          c.startsWith('2'),
        );
        expect(successCodes.length).toBeGreaterThan(0);

        for (const code of successCodes) {
          const media = responses[code]?.content?.['application/json'];
          const schema = media?.schema;
          const isConcreteSchema =
            Boolean(schema?.$ref) ||
            Boolean(
              schema?.properties &&
              Object.keys(schema.properties as Record<string, unknown>).length >
                0,
            ) ||
            schema?.type === 'array';
          if (!isConcreteSchema) {
            missingSchemas.push(
              `${method.toUpperCase()} ${openApiPath} (${code})`,
            );
          }
          if (media?.example === undefined && !media?.examples) {
            missingExamples.push(
              `${method.toUpperCase()} ${openApiPath} (${code})`,
            );
          }
        }

        for (const [code, resp] of Object.entries(responses)) {
          if (code.startsWith('2')) continue;
          const media = resp?.content?.['application/json'];
          if (
            media?.schema?.$ref !== '#/components/schemas/ApiError' ||
            (media?.example === undefined && !media?.examples)
          ) {
            missingErrorExamples.push(
              `${method.toUpperCase()} ${openApiPath} (${code})`,
            );
          }
        }
      }
    }

    expect(Object.keys(ROUTE_RESPONSES).length).toBe(totalOps);
    expect(missingSchemas).toEqual([]);
    expect(missingExamples).toEqual([]);
    expect(missingErrorExamples).toEqual([]);
  });

  it('documents daily steps timezone reset contract and weekday status/isDue fields clearly', () => {
    const customerDoc = buildOpenApiDocument('customer');
    const weekDaysOp = (
      customerDoc.paths['/me/program/weeks/{weekId}/days'] as Record<
        string,
        Record<string, unknown>
      >
    ).get;
    const dailyOp = (
      customerDoc.paths['/me/activity/daily'] as Record<
        string,
        Record<string, unknown>
      >
    ).get;
    const schemas = customerDoc.components.schemas as Record<
      string,
      Record<string, unknown>
    >;

    expect(
      (weekDaysOp.parameters as Array<{ name: string }>).some(
        (p) => p.name === 'X-Timezone',
      ),
    ).toBe(true);
    expect(
      (dailyOp.parameters as Array<{ name: string }>).some(
        (p) => p.name === 'X-Timezone',
      ),
    ).toBe(true);
    expect(Object.keys(dailyOp.responses as Record<string, unknown>)).toContain(
      '422',
    );
    expect((schemas.ScheduledDayStatus as { enum: string[] }).enum).toEqual([
      'SCHEDULED',
      'COMPLETED',
      'EXEMPT',
    ]);
    expect(
      (schemas.ScheduledDayDisplayStatus as { enum: string[] }).enum,
    ).toContain('IN_PROGRESS');
    expect(
      (schemas.ScheduledDayDisplayStatus as { enum: string[] }).enum,
    ).toContain('MISSED');
  });
});
