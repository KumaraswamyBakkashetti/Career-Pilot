import { ApiClient, ApiError, apiClient } from "./client";

export type Entity = {
  id: string;
  kind: string;
  name: string;
  description: string;
  /** Made up for demonstration, so it must be labelled wherever it is shown. */
  synthetic?: true;
};
export type Citation = {
  citation: { evidence: string; locator: string };
  source: { title: string; publisher: string; uri: string };
};
export type SkillRelation = {
  entity: Entity;
  evidence: {
    assertion: { id: string; importance: string };
    provenance: Citation[];
    dataset_version: string;
  };
};
export type EntityPage = { items: Entity[]; limit: number; offset: number };
export type RelationsPage = {
  entity: Entity;
  items: SkillRelation[];
  limit: number;
  offset: number;
};

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  if (typeof value !== "string") throw invalid();
  return value;
}
function entity(value: unknown): Entity {
  const item = record(value);
  return {
    id: text(item.id),
    kind: text(item.kind),
    name: text(item.name),
    description: text(item.description),
    ...(item.synthetic === true && { synthetic: true as const }),
  };
}
function citation(value: unknown): Citation {
  const item = record(value);
  const detail = record(item.citation);
  const source = record(item.source);
  return {
    citation: {
      evidence: text(detail.evidence),
      locator: text(detail.locator),
    },
    source: {
      title: text(source.title),
      publisher: text(source.publisher),
      uri: text(source.uri),
    },
  };
}

const invalid = () =>
  new ApiError("INVALID_RESPONSE", "The knowledge response is invalid.");

async function page(
  path: string,
  signal: AbortSignal | undefined,
  client: ApiClient,
) {
  const body = record(
    (await client.get(`/api/v1/knowledge/${path}`, signal)).body,
  );
  const { items, limit, offset } = body;
  if (
    !Array.isArray(items) ||
    typeof limit !== "number" ||
    typeof offset !== "number"
  )
    throw invalid();
  return { body, items: items as unknown[], limit, offset };
}

async function entities(
  path: string,
  signal: AbortSignal | undefined,
  client: ApiClient,
): Promise<EntityPage> {
  const { items, limit, offset } = await page(path, signal, client);
  return { items: items.map(entity), limit, offset };
}

async function skillsOf(
  path: string,
  signal: AbortSignal | undefined,
  client: ApiClient,
): Promise<RelationsPage> {
  const { body, items, limit, offset } = await page(path, signal, client);
  return {
    entity: entity(body.entity),
    items: items.map((value) => {
      const item = record(value);
      const evidence = record(item.evidence);
      const assertion = record(evidence.assertion);
      if (!Array.isArray(evidence.provenance)) throw invalid();
      return {
        entity: entity(item.entity),
        evidence: {
          assertion: {
            id: text(assertion.id),
            importance: text(assertion.importance),
          },
          provenance: evidence.provenance.map(citation),
          dataset_version: text(evidence.dataset_version),
        },
      };
    }),
    limit,
    offset,
  };
}

export const getRoles = (signal?: AbortSignal, client = apiClient) =>
  entities("roles", signal, client);

export const getSkills = (signal?: AbortSignal, client = apiClient) =>
  entities("skills?limit=100", signal, client);

export const getRoleSkills = (
  roleId: string,
  signal?: AbortSignal,
  client = apiClient,
) => skillsOf(`roles/${encodeURIComponent(roleId)}/skills`, signal, client);

export const getCompanyRoles = (signal?: AbortSignal, client = apiClient) =>
  entities("company-roles", signal, client);

export type CompanyRole = {
  role: Entity;
  company: Entity;
  skills: SkillRelation[];
};

export async function getCompanyRole(
  id: string,
  signal?: AbortSignal,
  client = apiClient,
): Promise<CompanyRole> {
  const path = `company-roles/${encodeURIComponent(id)}`;
  const [context, skills] = await Promise.all([
    client.get(`/api/v1/knowledge/${path}/context`, signal),
    skillsOf(`${path}/skills`, signal, client),
  ]);
  const company = record(record(context.body).company);
  return {
    role: skills.entity,
    company: entity(company.entity),
    skills: skills.items,
  };
}
