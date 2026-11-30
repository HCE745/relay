-- Migration 0079: Phase II Stage 1 — Operational Execution
--
-- Adds:
--   • Assignment depth: start date, acknowledgment, completion requirements,
--     supervisor approval, overdue tracking, template + recurrence links
--   • AssignmentSubtask — checklist items on assignments
--   • AssignmentParticipant — multiple participants, one accountable owner
--   • AssignmentTemplate — reusable task templates
--   • AssignmentRecurrence — recurring assignment schedule
--   • AssistanceRequest — digital Andon / one-touch help requests
--   • Attachment.assignmentId — attachments linked to assignments
--
-- All new columns are nullable or have defaults. No destructive changes.

-- ─── Enums ────────────────────────────────────────────────────────────────────

CREATE TYPE "ParticipantRole" AS ENUM ('owner', 'participant');

CREATE TYPE "RecurrenceFrequency" AS ENUM ('daily', 'weekly', 'monthly', 'custom');

CREATE TYPE "AssistanceCategory" AS ENUM (
  'maintenance', 'quality', 'materials', 'supervisor', 'safety', 'it', 'other'
);

CREATE TYPE "AssistanceStatus" AS ENUM (
  'pending', 'acknowledged', 'en_route', 'in_progress', 'resolved', 'cancelled'
);

-- ─── Assignment model additions ────────────────────────────────────────────────

ALTER TABLE "Assignment"
  ADD COLUMN IF NOT EXISTS "startDate"              TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "acknowledgedAt"         TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "requiresCompletionNote" BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "requiresCompletionPhoto" BOOLEAN    NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "approvalRequired"       BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "approvedAt"             TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "approvedById"           TEXT,
  ADD COLUMN IF NOT EXISTS "cancelledAt"            TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "cancelledById"          TEXT,
  ADD COLUMN IF NOT EXISTS "cancelledNote"          TEXT,
  ADD COLUMN IF NOT EXISTS "overdueReminderSentAt"  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "escalatedAt"            TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "templateId"             TEXT,
  ADD COLUMN IF NOT EXISTS "recurrenceId"           TEXT;

CREATE INDEX IF NOT EXISTS "Assignment_overdueReminderSentAt_idx"
  ON "Assignment" ("orgId", "dueDate")
  WHERE "status" NOT IN ('completed', 'cancelled');

-- ─── AssignmentSubtask ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "AssignmentSubtask" (
  "id"            TEXT        NOT NULL,
  "assignmentId"  TEXT        NOT NULL,
  "title"         TEXT        NOT NULL,
  "sortOrder"     INTEGER     NOT NULL DEFAULT 0,
  "completedAt"   TIMESTAMPTZ,
  "completedById" TEXT,
  "createdAt"     TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT "AssignmentSubtask_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AssignmentSubtask_assignmentId_idx"
  ON "AssignmentSubtask" ("assignmentId");

ALTER TABLE "AssignmentSubtask"
  ADD CONSTRAINT "AssignmentSubtask_assignmentId_fkey"
    FOREIGN KEY ("assignmentId") REFERENCES "Assignment" ("id") ON DELETE CASCADE;

-- ─── AssignmentParticipant ────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "AssignmentParticipant" (
  "id"           TEXT           NOT NULL,
  "assignmentId" TEXT           NOT NULL,
  "userId"       TEXT           NOT NULL,
  "role"         "ParticipantRole" NOT NULL DEFAULT 'participant',
  "addedAt"      TIMESTAMPTZ    NOT NULL DEFAULT now(),

  CONSTRAINT "AssignmentParticipant_pkey"            PRIMARY KEY ("id"),
  CONSTRAINT "AssignmentParticipant_unique_pair"     UNIQUE ("assignmentId", "userId")
);

CREATE INDEX IF NOT EXISTS "AssignmentParticipant_assignmentId_idx"
  ON "AssignmentParticipant" ("assignmentId");

CREATE INDEX IF NOT EXISTS "AssignmentParticipant_userId_idx"
  ON "AssignmentParticipant" ("userId");

ALTER TABLE "AssignmentParticipant"
  ADD CONSTRAINT "AssignmentParticipant_assignmentId_fkey"
    FOREIGN KEY ("assignmentId") REFERENCES "Assignment" ("id") ON DELETE CASCADE;

ALTER TABLE "AssignmentParticipant"
  ADD CONSTRAINT "AssignmentParticipant_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User" ("id");

-- ─── AssignmentTemplate ───────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "AssignmentTemplate" (
  "id"                     TEXT               NOT NULL,
  "orgId"                  TEXT               NOT NULL,
  "title"                  TEXT               NOT NULL,
  "description"            TEXT,
  "priority"               "AssignmentPriority" NOT NULL DEFAULT 'medium',
  "defaultAssigneeId"      TEXT,
  "instructions"           TEXT,
  "subtasks"               JSONB              NOT NULL DEFAULT '[]',
  "requiresCompletionNote" BOOLEAN            NOT NULL DEFAULT false,
  "requiresCompletionPhoto" BOOLEAN           NOT NULL DEFAULT false,
  "approvalRequired"       BOOLEAN            NOT NULL DEFAULT false,
  "isActive"               BOOLEAN            NOT NULL DEFAULT true,
  "createdById"            TEXT               NOT NULL,
  "createdAt"              TIMESTAMPTZ        NOT NULL DEFAULT now(),
  "updatedAt"              TIMESTAMPTZ        NOT NULL DEFAULT now(),

  CONSTRAINT "AssignmentTemplate_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AssignmentTemplate_orgId_idx"
  ON "AssignmentTemplate" ("orgId");

ALTER TABLE "AssignmentTemplate"
  ADD CONSTRAINT "AssignmentTemplate_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "Organization" ("id") ON DELETE CASCADE;

-- ─── AssignmentRecurrence ─────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "AssignmentRecurrence" (
  "id"                 TEXT                   NOT NULL,
  "orgId"              TEXT                   NOT NULL,
  "templateId"         TEXT,
  "title"              TEXT                   NOT NULL,
  "description"        TEXT,
  "priority"           "AssignmentPriority"   NOT NULL DEFAULT 'medium',
  "assigneeId"         TEXT                   NOT NULL,
  "frequency"          "RecurrenceFrequency"  NOT NULL,
  "intervalDays"       INTEGER                NOT NULL DEFAULT 1,
  "daysOfWeek"         INTEGER[]              NOT NULL DEFAULT '{}',
  "dayOfMonth"         INTEGER,
  "dueDateOffsetDays"  INTEGER                NOT NULL DEFAULT 0,
  "nextRunAt"          TIMESTAMPTZ            NOT NULL,
  "endsAt"             TIMESTAMPTZ,
  "isActive"           BOOLEAN                NOT NULL DEFAULT true,
  "createdById"        TEXT                   NOT NULL,
  "createdAt"          TIMESTAMPTZ            NOT NULL DEFAULT now(),

  CONSTRAINT "AssignmentRecurrence_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AssignmentRecurrence_orgId_nextRunAt_idx"
  ON "AssignmentRecurrence" ("orgId", "nextRunAt")
  WHERE "isActive" = true;

ALTER TABLE "AssignmentRecurrence"
  ADD CONSTRAINT "AssignmentRecurrence_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "Organization" ("id") ON DELETE CASCADE;

-- ─── AssistanceRequest ────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS "AssistanceRequest" (
  "id"                   TEXT                 NOT NULL,
  "orgId"                TEXT                 NOT NULL,
  "requestedById"        TEXT                 NOT NULL,
  "category"             "AssistanceCategory" NOT NULL,
  "customCategory"       TEXT,
  "status"               "AssistanceStatus"   NOT NULL DEFAULT 'pending',
  "locationId"           TEXT,
  "departmentId"         TEXT,
  "assetId"              TEXT,
  "workstation"          TEXT,
  "employeeNote"         TEXT,
  "responderId"          TEXT,
  "responderNote"        TEXT,
  "resolvedNote"         TEXT,
  "acknowledgedAt"       TIMESTAMPTZ,
  "enRouteAt"            TIMESTAMPTZ,
  "inProgressAt"         TIMESTAMPTZ,
  "resolvedAt"           TIMESTAMPTZ,
  "cancelledAt"          TIMESTAMPTZ,
  "responseTimeSeconds"  INTEGER,
  "resolutionSeconds"    INTEGER,
  "escalationSentAt"     TIMESTAMPTZ,
  "externalDeviceId"     TEXT,
  "createdAt"            TIMESTAMPTZ          NOT NULL DEFAULT now(),
  "updatedAt"            TIMESTAMPTZ          NOT NULL DEFAULT now(),

  CONSTRAINT "AssistanceRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AssistanceRequest_orgId_status_idx"
  ON "AssistanceRequest" ("orgId", "status");

CREATE INDEX IF NOT EXISTS "AssistanceRequest_orgId_createdAt_idx"
  ON "AssistanceRequest" ("orgId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "AssistanceRequest_requestedById_idx"
  ON "AssistanceRequest" ("requestedById");

CREATE INDEX IF NOT EXISTS "AssistanceRequest_responderId_idx"
  ON "AssistanceRequest" ("responderId");

ALTER TABLE "AssistanceRequest"
  ADD CONSTRAINT "AssistanceRequest_orgId_fkey"
    FOREIGN KEY ("orgId") REFERENCES "Organization" ("id") ON DELETE CASCADE;

ALTER TABLE "AssistanceRequest"
  ADD CONSTRAINT "AssistanceRequest_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "User" ("id");

ALTER TABLE "AssistanceRequest"
  ADD CONSTRAINT "AssistanceRequest_responderId_fkey"
    FOREIGN KEY ("responderId") REFERENCES "User" ("id") ON DELETE SET NULL;

ALTER TABLE "AssistanceRequest"
  ADD CONSTRAINT "AssistanceRequest_locationId_fkey"
    FOREIGN KEY ("locationId") REFERENCES "Location" ("id") ON DELETE SET NULL;

ALTER TABLE "AssistanceRequest"
  ADD CONSTRAINT "AssistanceRequest_departmentId_fkey"
    FOREIGN KEY ("departmentId") REFERENCES "Department" ("id") ON DELETE SET NULL;

ALTER TABLE "AssistanceRequest"
  ADD CONSTRAINT "AssistanceRequest_assetId_fkey"
    FOREIGN KEY ("assetId") REFERENCES "Asset" ("id") ON DELETE SET NULL;

-- ─── Attachment: add assignmentId ─────────────────────────────────────────────

ALTER TABLE "Attachment"
  ADD COLUMN IF NOT EXISTS "assignmentId" TEXT;

CREATE INDEX IF NOT EXISTS "Attachment_assignmentId_idx"
  ON "Attachment" ("assignmentId");

ALTER TABLE "Attachment"
  ADD CONSTRAINT "Attachment_assignmentId_fkey"
    FOREIGN KEY ("assignmentId") REFERENCES "Assignment" ("id") ON DELETE CASCADE;
