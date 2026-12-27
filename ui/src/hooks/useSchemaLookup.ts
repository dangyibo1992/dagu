import { useMemo } from 'react';
import { parse as parseYaml } from 'yaml';
import { getActionWithSchema } from '@/features/visual-editor/inspector/withSchema';
import { useSchema } from '@/contexts/SchemaContext';
import {
  getSchemaAtPath,
  toPropertyInfo,
  getParentRequired,
  getSiblingProperties,
  type JSONSchema,
  type SchemaPropertyInfo,
} from '@/lib/schema-utils';

export interface SchemaLookupResult {
  propertyInfo: SchemaPropertyInfo | null;
  siblingProperties: string[];
  loading: boolean;
  error: Error | null;
}

/**
 * Hook to look up schema information for a given YAML path
 * @param path The YAML path to look up
 * @param yamlContent Optional YAML content for context-aware resolution of if-then conditionals
 * @param schemaOverride Optional document-specific schema override
 */
export function useSchemaLookup(
  path: string[],
  yamlContent?: string,
  schemaOverride?: JSONSchema | null
): SchemaLookupResult {
  const { schema, loading, error } = useSchema();
  const activeSchema = schemaOverride ?? schema;
  const hasSchemaOverride = !!schemaOverride;

  const result = useMemo(() => {
    if (!activeSchema || path.length === 0) {
      return {
        propertyInfo: null,
        siblingProperties: [],
      };
    }

    // A step's "with" fields depend on its action. Resolve them with the
    // same rules as the form instead of taking the first union variant.
    if (
      yamlContent &&
      path[0] === 'steps' &&
      path[2] === 'with' &&
      path.length === 4
    ) {
      let action: unknown;
      try {
        const steps = parseYaml(yamlContent)?.steps;
        const stepKey = path[1]!;
        if (steps && Object.prototype.hasOwnProperty.call(steps, stepKey))
          action = steps[stepKey]?.action;
      } catch {
        // Incomplete edits still get the general schema below.
      }
      if (typeof action === 'string') {
        const fields = getActionWithSchema(activeSchema, action, []);
        const name = path[3]!;
        if (
          fields?.properties &&
          Object.prototype.hasOwnProperty.call(fields.properties, name)
        ) {
          return {
            propertyInfo: toPropertyInfo(
              fields.properties[name]!,
              name,
              path,
              fields.required ?? []
            ),
            siblingProperties: Object.keys(fields.properties),
          };
        }
      }
    }

    const schemaAtPath = getSchemaAtPath(activeSchema, path, yamlContent);
    const parentRequired = getParentRequired(activeSchema, path, yamlContent);
    const currentKey = path[path.length - 1] ?? '';
    const propertyInfo = toPropertyInfo(
      schemaAtPath,
      currentKey,
      path,
      parentRequired
    );
    const siblingProperties = getSiblingProperties(
      activeSchema,
      path,
      yamlContent
    );

    return {
      propertyInfo,
      siblingProperties,
    };
  }, [activeSchema, path, yamlContent]);

  return {
    ...result,
    loading: hasSchemaOverride ? false : loading,
    error: hasSchemaOverride ? null : error,
  };
}

/**
 * Hook to get all root-level properties from the schema
 */
export function useRootSchemaProperties(): {
  properties: string[];
  loading: boolean;
  error: Error | null;
} {
  const { schema, loading, error } = useSchema();

  const properties = useMemo(() => {
    if (!schema?.properties) {
      return [];
    }
    return Object.keys(schema.properties);
  }, [schema]);

  return { properties, loading, error };
}
