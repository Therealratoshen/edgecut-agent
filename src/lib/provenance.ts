/**
 * The provenance record.
 *
 * This is the artefact that makes the whole thing checkable: a machine-
 * readable statement of what was done to the clip, what was verified, and
 * who approved it. It travels with the video.
 *
 * The signature is a SHA-256 over the canonical JSON of the record with the
 * signature field itself removed. It is a tamper-evidence mechanism, not a
 * secret-key signature — it proves the record has not changed since it was
 * written, and it is verifiable by anyone who has the record.
 */

import {
  ProvenanceSchema,
  type MediaFacts,
  type Provenance,
} from './contract.ts';

type Verification = Provenance['verification'];

export interface ProvenanceInput {
  clipId: string;
  editedBy: Provenance['edited_by'];
  agentVersion: string;
  toolChain: string[];
  verification: {
    passed: boolean;
    checks: Record<string, boolean>;
    reasons: string[];
  };
  approvedBy: string | null;
  approvalUtc: string | null;
}

/**
 * Canonical JSON: object keys sorted at every level.
 *
 * Two records with the same content must produce the same string, or the
 * signature is meaningless.
 */
function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(',')}}`;
}

/**
 * SHA-256 of a string, as lowercase hex.
 *
 * Uses the Web Crypto API, which is available in the browser and in Node 20+
 * — so the same code signs the record wherever it is produced.
 */
export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Build and sign a provenance record.
 */
export async function buildProvenance(input: ProvenanceInput): Promise<Provenance> {
  const verification: Verification = {
    passed: input.verification.passed,
    checks: input.verification.checks as Verification['checks'],
    reasons: input.verification.reasons,
  };

  const unsigned = {
    clip_id: input.clipId,
    created_utc: new Date().toISOString(),
    edited_by: input.editedBy,
    agent_version: input.agentVersion,
    tool_chain: input.toolChain,
    verification,
    ai_edited_label: true as const,
    disclosure_text: 'Video ini dibuat dengan bantuan AI.' as const,
    human_approved_by: input.approvedBy,
    approval_utc: input.approvalUtc,
  };

  const signature = await sha256(canonicalize(unsigned));

  const record = ProvenanceSchema.parse({ ...unsigned, signature });
  return record;
}

/**
 * Verify a record's signature.
 *
 * The point of having this: the record is checkable by anyone. A tampered
 * record fails this function.
 */
export async function verifyProvenance(record: Provenance): Promise<boolean> {
  const { signature, ...unsigned } = record;
  const expected = await sha256(canonicalize(unsigned));
  return expected === signature;
}

/**
 * Render the provenance record as the JSON file that ships beside the clip.
 */
export function provenanceToJson(record: Provenance): string {
  return JSON.stringify(record, null, 2);
}
