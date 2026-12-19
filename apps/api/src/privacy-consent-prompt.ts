import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { AuthenticatedUser } from "@smart-church/contracts";
import {
  captureOnlineConsent, consentCivilDate, PrivacyConsentError, privacyConsentAge,
  readPrivacyConsentPolicy, recordPrivacyConsent, validatePrivacyConsentBrowserSession,
  type PrivacyConsentPolicy,
} from "./privacy-consent.js";

type Context = {
  getDatabase: () => { pool: Pool; installationId: string } | null;
  currentBrowserUser: (request: FastifyRequest) => Promise<AuthenticatedUser | null>;
  browserSessionHash: (request: FastifyRequest) => string | null;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  activeDepartment: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

type SubjectKind = "self" | "guardian";
type Subject = { userId: string | null; contactId: string | null; displayName: string; kind: SubjectKind; birthDate: string };
type Candidate = { user_id: string; contact_id: string | null; display_name: string; birthday: string | null; person_birth_date?: string | null };
type AcceptanceInput = { userId: string | null; contactId: string | null; kind: SubjectKind; consentRevision: number; consentAccepted: boolean };

async function readCandidates(client: PoolClient, departmentId: string, actorId: string, requestedSubjectId?: string) {
  const { rows } = await client.query<Candidate>(
    `SELECT member.user_id,member.contact_id,account.display_name,account.birthday::text
       FROM department_memberships member
       JOIN app_users account ON account.id=member.user_id
       WHERE member.department_id=$1 AND account.is_enabled AND NOT account.is_service_user AND NOT account.is_demo_account
         AND (member.user_id=$2 OR (
           ($3::uuid IS NULL OR member.user_id=$3) AND
           EXISTS (SELECT 1 FROM user_relationships relation
                JOIN user_relationships inverse ON inverse.user_id=relation.related_user_id AND inverse.related_user_id=relation.user_id
                WHERE relation.user_id=$2 AND relation.related_user_id=member.user_id
                  AND ((relation.relationship='child' AND inverse.relationship='parent') OR (relation.relationship='ward' AND inverse.relationship='guardian')))
         ))
       ORDER BY member.user_id
       FOR SHARE OF member,account`,
    [departmentId, actorId, requestedSubjectId ?? null],
  );

  const rowByUser = new Map(rows.map(row => [row.user_id, row]));
  const contactIds = rows.flatMap(row => row.contact_id ? [row.contact_id] : []);
  if (contactIds.length) {
    const contacts = await client.query<{ id: string }>(
      "SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL FOR SHARE",
      [departmentId, contactIds],
    );
    const active = new Set(contacts.rows.map(contact => contact.id));
    for (const row of rows) if (row.contact_id && !active.has(row.contact_id)) rowByUser.delete(row.user_id);

    const { rows: [relation] } = await client.query<{ present: boolean }>(
      "SELECT to_regclass('public.people_record_person_dates') IS NOT NULL AS present",
    );
    if (relation?.present) {
      const dates = await client.query<{ contact_id: string; birth_date: string }>(
        `SELECT contact_id,date_value::text AS birth_date FROM people_record_person_dates
          WHERE department_id=$1 AND contact_id=ANY($2::uuid[]) AND date_kind='birth_date' FOR SHARE`,
        [departmentId, contactIds],
      );
      const dateByContact = new Map(dates.rows.map(date => [date.contact_id, date.birth_date]));
      for (const row of rowByUser.values()) if (row.contact_id) row.person_birth_date = dateByContact.get(row.contact_id) ?? null;
    }
  }

  // Hold existing reciprocal edges until acceptance commits. Read them again after
  // locking, since a guardian relationship may be removed between the queries.
  if (rowByUser.size > 1) {
    const relationships = await client.query<{ user_id: string; related_user_id: string; relationship: string }>(
      `SELECT user_id,related_user_id,relationship FROM user_relationships
        WHERE (user_id=$1 AND related_user_id=ANY($2::uuid[])) OR (related_user_id=$1 AND user_id=ANY($2::uuid[]))
        ORDER BY user_id,related_user_id FOR SHARE`,
      [actorId, [...rowByUser.keys()]],
    );
    const edges = new Map(relationships.rows.map(row => [row.user_id + ":" + row.related_user_id, row.relationship]));
    for (const candidate of rowByUser.values()) {
      if (candidate.user_id === actorId) continue;
      const forward = edges.get(actorId + ":" + candidate.user_id);
      const reverse = edges.get(candidate.user_id + ":" + actorId);
      if (!((forward === "child" && reverse === "parent") || (forward === "ward" && reverse === "guardian"))) rowByUser.delete(candidate.user_id);
    }
  }

  return rowByUser;
}

function subjectBirthDate(candidate: Candidate | undefined) {
  if (!candidate) return null;
  const { birthday, person_birth_date } = candidate;
  if (birthday && person_birth_date && birthday !== person_birth_date) return null;
  return birthday ?? person_birth_date ?? null;
}

async function readExplicitWardSubjects(
  client: PoolClient, departmentId: string, actor: Candidate, minimumAge: number, today: string,
  representedContacts: Set<string>, request?: AcceptanceInput,
): Promise<Subject[]> {
  // An account-only consent cannot refer to an explicit People authorization.
  if (request && !request.contactId) return [];
  const { rows: [storage] } = await client.query<{ present: boolean }>(
    "SELECT to_regclass('public.people_record_person_dates') IS NOT NULL AS present",
  );
  if (!storage?.present) return [];
  const { rows } = await client.query<{ child_contact_id: string }>(
    `SELECT child_contact_id FROM privacy_consent_guardian_authorizations
      WHERE department_id=$1 AND guardian_user_id=$2 AND active
        AND ($3::uuid IS NULL OR child_contact_id=$3)
      ORDER BY child_contact_id`,
    [departmentId, actor.user_id, request?.contactId ?? null],
  );
  const eligible: Subject[] = [];
  for (const row of rows) {
    const contactId = row.child_contact_id;
    if (contactId === actor.contact_id || representedContacts.has(contactId)) continue;
    // A contact lock precedes the authorization lock, as in the merge route.
    // For a mutation prevent an account linkage using a concurrent FK insert.
    const { rows: [child] } = await client.query<{ name: string }>(
      "SELECT concat_ws(' ',first_name,last_name) AS name FROM contacts WHERE department_id=$1 AND id=$2 AND archived_at IS NULL "
      + (request ? "FOR UPDATE" : "FOR SHARE"),
      [departmentId, contactId],
    );
    if (!child) continue;
    const authorization = await client.query(
      "SELECT revision FROM privacy_consent_guardian_authorizations WHERE department_id=$1 AND child_contact_id=$2 AND guardian_user_id=$3 AND active FOR SHARE",
      [departmentId, contactId, actor.user_id],
    );
    if (!authorization.rowCount) continue;
    const { rows: [date] } = await client.query<{ birth_date: string }>(
      "SELECT date_value::text AS birth_date FROM people_record_person_dates WHERE department_id=$1 AND contact_id=$2 AND date_kind='birth_date' FOR SHARE",
      [departmentId, contactId],
    );
    if (!date) continue;
    const age = privacyConsentAge(date.birth_date, today);
    if (age === null || age >= minimumAge) continue;
    const { rows: [member] } = await client.query<{ user_id: string }>(
      "SELECT user_id FROM department_memberships WHERE department_id=$1 AND contact_id=$2 FOR SHARE",
      [departmentId, contactId],
    );
    if (member) {
      const { rows: [account] } = await client.query<{ birthday: string | null }>(
        "SELECT birthday::text FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user AND NOT is_demo_account FOR SHARE",
        [member.user_id],
      );
      if (!account || member.user_id === actor.user_id || (account.birthday && account.birthday !== date.birth_date)) continue;
    }
    eligible.push({ userId: member?.user_id ?? null, contactId, displayName: child.name, kind: "guardian", birthDate: date.birth_date });
  }
  return eligible;
}

async function eligibleSubjects(client: PoolClient, departmentId: string, actorId: string, policy: PrivacyConsentPolicy, today: string, request?: AcceptanceInput) {
  if (!policy.promptExisting) return [];
  const candidates = await readCandidates(client, departmentId, actorId, request ? request.userId ?? actorId : undefined);
  const actor = candidates.get(actorId);
  const actorBirthday = subjectBirthDate(actor);
  const actorAge = actorBirthday ? privacyConsentAge(actorBirthday, today) : null;
  if (actorAge === null || !actor) return [];
  const eligible: Subject[] = [];
  for (const candidate of candidates.values()) {
    const birthDate = subjectBirthDate(candidate);
    const age = birthDate ? privacyConsentAge(birthDate, today) : null;
    if (age === null || !birthDate) continue;
    const self = candidate.user_id === actorId;
    if (self ? age < policy.minimumAge : actorAge < Math.max(18, policy.minimumAge) || age >= policy.minimumAge) continue;
    eligible.push({ userId: candidate.user_id, contactId: candidate.contact_id, displayName: candidate.display_name, kind: self ? "self" : "guardian", birthDate });
  }
  if (actorAge >= Math.max(18, policy.minimumAge)) {
    const representedContacts = new Set(eligible.flatMap(subject => subject.contactId ? [subject.contactId] : []));
    for (const subject of await readExplicitWardSubjects(client, departmentId, actor, policy.minimumAge, today, representedContacts, request)) {
      if (subject.contactId && !representedContacts.has(subject.contactId)) eligible.push(subject);
    }
  }
  return eligible;
}

type PriorRecord = { status: "granted" | "withdrawn"; source: string; evidence: { kind?: string; noticeText?: string; statementText?: string; ageAtAcceptance?: number | null } };
async function hasCurrentConsent(client: PoolClient, departmentId: string, subject: Subject, policy: PrivacyConsentPolicy) {
  const { rows: [record] } = await client.query<PriorRecord>(
    `SELECT status,source,evidence FROM privacy_consent_records
      WHERE department_id=$1 AND ((contact_id IS NOT NULL AND contact_id=$2::uuid)
        OR (contact_id IS NULL AND user_id=$3))
      ORDER BY recorded_at DESC,id DESC LIMIT 1`,
    [departmentId, subject.contactId, subject.userId],
  );
  if (!record || record.status !== "granted") return false;
  if (record.evidence.kind === "manual") return true;
  if (record.evidence.noticeText !== policy.noticeText) return false;
  if (record.evidence.kind === "guardian") return record.evidence.statementText === policy.guardianText;
  return record.evidence.kind === "self" && record.evidence.statementText === policy.selfText
    && typeof record.evidence.ageAtAcceptance === "number" && record.evidence.ageAtAcceptance >= policy.minimumAge;
}

async function promptResponse(client: PoolClient, departmentId: string, actorId: string, policy: PrivacyConsentPolicy, today: string) {
  const subjects = [];
  for (const subject of await eligibleSubjects(client, departmentId, actorId, policy, today)) {
    if (!await hasCurrentConsent(client, departmentId, subject, policy)) {
      const { birthDate: _birthDate, ...publicSubject } = subject;
      subjects.push(publicSubject);
    }
  }
  return { revision: policy.revision, minimumAge: policy.minimumAge, noticeText: policy.noticeText, selfText: policy.selfText, guardianText: policy.guardianText, subjects };
}

const acceptanceSchema = {
  type: "object", required: ["userId", "contactId", "kind", "consentRevision", "consentAccepted"], additionalProperties: false,
  properties: {
    userId: { type: ["string", "null"], format: "uuid" }, contactId: { type: ["string", "null"], format: "uuid" },
    kind: { type: "string", enum: ["self", "guardian"] }, consentRevision: { type: "integer", minimum: 0, maximum: 2147483647 },
    consentAccepted: { type: "boolean" },
  },
} as const;

export function registerPrivacyConsentPromptRoutes(app: FastifyInstance, context: Context) {
  async function scope(request: FastifyRequest, reply: FastifyReply, mutate: boolean) {
    reply.header("Cache-Control", "no-store");
    const database = context.getDatabase();
    if (!database) { reply.code(503).send({ error: "The account database is unavailable." }); return null; }
    const sessionHash = context.browserSessionHash(request);
    const actor = sessionHash ? await context.currentBrowserUser(request) : null;
    if (!actor || !sessionHash || actor.mustChangePassword || actor.confidentialityRequired || actor.isServiceUser) {
      reply.code(403).send({ error: "A current signed-in browser session is required." }); return null;
    }
    if (mutate && !context.validateMutation(request, reply)) return null;
    const departmentId = await context.activeDepartment(request, reply);
    if (!departmentId) return null;
    return { ...database, actor, sessionHash, departmentId };
  }

  async function run(request: FastifyRequest, reply: FastifyReply, input?: AcceptanceInput) {
    const scoped = await scope(request, reply, Boolean(input));
    if (!scoped) return reply;
    const { actor, sessionHash, departmentId } = scoped;
    const client = await scoped.pool.connect();
    try {
      await client.query("BEGIN");
      if (input && !await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only while it is a redundancy standby or fenced site." });
      }
      await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR SHARE", [scoped.installationId]);
      if (!input) {
        const { rows: [account] } = await client.query<{ demo: boolean }>("SELECT is_demo_account AS demo FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user FOR SHARE", [actor.id]);
        if (account?.demo) {
          await client.query("COMMIT");
          return { revision: 0, minimumAge: 16, noticeText: "", selfText: "", guardianText: "", subjects: [] };
        }
      }
      if (!await validatePrivacyConsentBrowserSession(client, actor.id, sessionHash, false)) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "A current signed-in browser session is required." });
      }
      let policy = await readPrivacyConsentPolicy(client, departmentId, true);
      let today = await consentCivilDate(client, departmentId);
      if (input) {
        if ((!input.userId && !input.contactId) || (!input.userId && input.kind === "self")) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose a valid consent subject." });
        }
        if (!input.consentAccepted) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Explicit consent is required." });
        }
        if (!policy.promptExisting || input.consentRevision !== policy.revision) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The consent policy changed or was not accepted. Reload before continuing." });
        }
        const subjects = await eligibleSubjects(client, departmentId, actor.id, policy, today, input);
        const subject = subjects.find(candidate => candidate.userId === input.userId && candidate.contactId === input.contactId && candidate.kind === input.kind);
        if (!subject) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "The selected person is no longer eligible for your consent." });
        }
        for (const subjectId of [...new Set([subject.userId, subject.contactId].filter((id): id is string => id !== null))].sort()) {
          await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["privacy-consent:" + departmentId + ":" + subjectId]);
        }
        if (!await hasCurrentConsent(client, departmentId, subject, policy)) {
          const evidence = captureOnlineConsent(policy, { kind: subject.kind, birthDate: subject.birthDate, consentRevision: input.consentRevision, consentAccepted: input.consentAccepted }, today);
          await recordPrivacyConsent(client, {
            departmentId, ...(subject.contactId ? { contactId: subject.contactId } : { userId: subject.userId ?? undefined }),
            source: subject.kind, actorUserId: actor.id, evidence,
          });
        }
        // Record the selected consent before loading the remaining prompts. A
        // fresh transaction avoids holding a child write lock while reading
        // other children who may be consented to by a concurrent guardian.
        await client.query("COMMIT");
        await client.query("BEGIN");
        await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR SHARE", [scoped.installationId]);
        if (!await validatePrivacyConsentBrowserSession(client, actor.id, sessionHash, false)) {
          await client.query("ROLLBACK");
          return reply.code(403).send({ error: "A current signed-in browser session is required." });
        }
        policy = await readPrivacyConsentPolicy(client, departmentId, true);
        today = await consentCivilDate(client, departmentId);
      }
      const result = await promptResponse(client, departmentId, actor.id, policy, today);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (error instanceof PrivacyConsentError) return reply.code(error.status).send({ error: error.message });
      throw error;
    } finally {
      client.release();
    }
  }

  app.get("/api/privacy-consent/prompt", (request, reply) => run(request, reply));
  app.post<{ Body: AcceptanceInput }>("/api/privacy-consent/prompt", { schema: { body: acceptanceSchema } }, (request, reply) => run(request, reply, request.body));
}
