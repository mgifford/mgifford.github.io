#!/usr/bin/env node
/**
 * Validate optional project.json discovery metadata.
 *
 * This is a focused structural validator for the v0.1.0 convention, not a
 * general-purpose JSON Schema engine. It enforces the required fields, closed
 * top-level shape, enums, URL schemes and the relationship vocabulary used by
 * Project Atlas. The JSON Schema remains the normative document.
 *
 * Usage:
 *   node scripts/validate-project-metadata.mjs [project.json ...]
 */

import { readFile } from "node:fs/promises";

const SCHEMA_VERSION = "0.1.0";
const STATUSES = new Set(["experimental", "active", "maintained", "dormant", "archived", "historical", "unknown"]);
const PROVENANCE = new Set(["project-declared", "editorial", "github-verified", "website-extracted", "inferred"]);
const RELATIONS = new Set([
  "dependsOn",
  "implements",
  "evaluates",
  "providesEvidenceFor",
  "extends",
  "comparesWith",
  "sharesMethodologyWith",
  "relatedResearch",
  "usesStandard",
  "providesDatasetFor",
  "informedBy"
]);
const TOP_LEVEL = new Set([
  "schemaVersion",
  "id",
  "name",
  "alternateNames",
  "description",
  "purpose",
  "audiences",
  "website",
  "repository",
  "documentation",
  "sitemap",
  "llmsTxt",
  "citation",
  "topics",
  "standards",
  "themes",
  "license",
  "maintainers",
  "status",
  "governance",
  "accessibility",
  "sustainability",
  "methodology",
  "limitations",
  "research",
  "datasets",
  "apis",
  "mcp",
  "relatedProjects",
  "contentModifiedAt",
  "releases",
  "metadata"
]);

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isHttps = (value) => typeof value === "string" && /^https:\/\/[^\s]+$/.test(value);
const isHttpOrHttps = (value) => typeof value === "string" && /^https?:\/\/[^\s]+$/.test(value);
const isDateTime = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value)) && /T/.test(value);

function checkLink(errors, label, value, { allowHttp = false } = {}) {
  if (!isObject(value)) {
    errors.push(`${label} must be an object with a url`);
    return;
  }
  if (!(allowHttp ? isHttpOrHttps(value.url) : isHttps(value.url))) {
    errors.push(`${label}.url must be an absolute ${allowHttp ? "HTTP(S)" : "HTTPS"} URL`);
  }
  if (value.canonical !== undefined && !(allowHttp ? isHttpOrHttps(value.canonical) : isHttps(value.canonical))) {
    errors.push(`${label}.canonical must be an absolute URL`);
  }
  if (value.verifiedAt !== undefined && !isDateTime(value.verifiedAt)) {
    errors.push(`${label}.verifiedAt must be an ISO date-time`);
  }
}

/** Returns `{ valid, errors }` for one parsed project.json value. */
export function validateProjectMetadata(value) {
  const errors = [];
  if (!isObject(value)) return { valid: false, errors: ["project.json must be a JSON object"] };

  for (const key of Object.keys(value)) {
    if (!TOP_LEVEL.has(key)) errors.push(`Unknown top-level field: ${key}`);
  }

  if (value.schemaVersion !== SCHEMA_VERSION) errors.push(`schemaVersion must be "${SCHEMA_VERSION}"`);
  if (!isHttps(value.id)) errors.push("id must be an absolute HTTPS URI");
  if (typeof value.name !== "string" || value.name.length < 1 || value.name.length > 120) {
    errors.push("name must be 1-120 characters");
  }
  if (typeof value.description !== "string" || value.description.length < 20 || value.description.length > 300) {
    errors.push("description must be 20-300 characters");
  }

  if (!isObject(value.repository)) {
    errors.push("repository is required");
  } else {
    if (!isHttps(value.repository.url)) errors.push("repository.url must be an HTTPS URL");
    if (!Number.isInteger(value.repository.id) || value.repository.id < 1) {
      errors.push("repository.id must be the immutable GitHub numeric id");
    }
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(value.repository.fullName || ""))) {
      errors.push("repository.fullName must be owner/name");
    }
  }

  if (!STATUSES.has(value.status)) errors.push(`status must be one of: ${[...STATUSES].join(", ")}`);
  if (!isObject(value.metadata)) {
    errors.push("metadata is required");
  } else {
    if (!PROVENANCE.has(value.metadata.provenance)) {
      errors.push(`metadata.provenance must be one of: ${[...PROVENANCE].join(", ")}`);
    }
    if (!isDateTime(value.metadata.verifiedAt)) errors.push("metadata.verifiedAt must be an ISO date-time");
  }

  for (const field of ["website"]) {
    if (value[field] !== undefined) checkLink(errors, field, value[field], { allowHttp: true });
  }
  for (const field of ["documentation", "sitemap", "llmsTxt", "citation", "governance"]) {
    if (value[field] !== undefined) checkLink(errors, field, value[field]);
  }

  if (value.topics !== undefined) {
    if (!Array.isArray(value.topics)) errors.push("topics must be an array");
    else {
      for (const topic of value.topics) {
        if (typeof topic !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(topic)) {
          errors.push(`Invalid topic slug: ${topic}`);
        }
      }
    }
  }

  if (value.relatedProjects !== undefined) {
    if (!Array.isArray(value.relatedProjects)) errors.push("relatedProjects must be an array");
    else {
      for (const [index, relation] of value.relatedProjects.entries()) {
        if (!isObject(relation)) {
          errors.push(`relatedProjects[${index}] must be an object`);
          continue;
        }
        if (!isHttps(relation.id)) errors.push(`relatedProjects[${index}].id must be an HTTPS URI`);
        if (!RELATIONS.has(relation.relation)) errors.push(`relatedProjects[${index}].relation is not in the vocabulary`);
        if (!PROVENANCE.has(relation.provenance)) errors.push(`relatedProjects[${index}].provenance is invalid`);
      }
    }
  }

  if (value.mcp !== undefined && !Array.isArray(value.mcp)) errors.push("mcp must be an array");
  if (value.apis !== undefined && !Array.isArray(value.apis)) errors.push("apis must be an array");
  if (value.datasets !== undefined && !Array.isArray(value.datasets)) errors.push("datasets must be an array");

  return { valid: errors.length === 0, errors };
}

export async function validateFile(path) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    return { path, valid: false, errors: [`Could not read JSON: ${error.message}`] };
  }
  return { path, ...validateProjectMetadata(parsed) };
}

async function main() {
  const paths = process.argv.slice(2);
  const targets = paths.length ? paths : ["schema/examples/project.json"];
  let failed = false;
  for (const target of targets) {
    const result = await validateFile(target);
    if (result.valid) {
      console.log(`OK ${result.path}`);
    } else {
      failed = true;
      console.error(`INVALID ${result.path}`);
      for (const error of result.errors) console.error(`  - ${error}`);
    }
  }
  if (failed) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
