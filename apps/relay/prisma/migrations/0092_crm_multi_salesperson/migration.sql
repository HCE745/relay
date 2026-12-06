-- Migration 0092: CRM multi-salesperson improvements
-- 1. Make demoCallId nullable on CrmEmailSequenceEnrollment
--    (allows cold-outreach sequences enrolled directly from a Prospect)
-- 2. Add prospectId FK to CrmEmailSequenceEnrollment
-- 3. Add contactEmail to CrmEmailSequenceEnrollment
-- 4. Add claimedById / claimedAt to ProspectResearchResult
--    (conflict prevention: marks a discovery result as claimed when promoted)

-- ── CrmEmailSequenceEnrollment ─────────────────────────────────────────────

-- Drop the NOT NULL constraint on demoCallId
ALTER TABLE "CrmEmailSequenceEnrollment" ALTER COLUMN "demoCallId" DROP NOT NULL;

-- Add prospectId FK (nullable — set when enrolling directly from a Prospect)
ALTER TABLE "CrmEmailSequenceEnrollment" ADD COLUMN "prospectId" TEXT;
ALTER TABLE "CrmEmailSequenceEnrollment"
  ADD CONSTRAINT "CrmEmailSequenceEnrollment_prospectId_fkey"
  FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "CrmEmailSequenceEnrollment_prospectId_idx" ON "CrmEmailSequenceEnrollment"("prospectId");

-- Add contactEmail (the email address being enrolled — may differ from demoCall.contactEmail)
ALTER TABLE "CrmEmailSequenceEnrollment" ADD COLUMN "contactEmail" TEXT;

-- ── Prospect: new AI research fields ──────────────────────────────────────

-- Specific Relay use cases for this company (AI-generated)
ALTER TABLE "Prospect" ADD COLUMN "relayUseCases" TEXT[] DEFAULT ARRAY[]::TEXT[];
-- Suggested discovery questions for a sales call
ALTER TABLE "Prospect" ADD COLUMN "discoveryQuestions" TEXT[] DEFAULT ARRAY[]::TEXT[];
-- Outreach talking points specific to this company
ALTER TABLE "Prospect" ADD COLUMN "talkingPoints" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- ── ProspectResearchResult ─────────────────────────────────────────────────

-- Add claimedById FK (the SalesUser who promoted/claimed this result)
ALTER TABLE "ProspectResearchResult" ADD COLUMN "claimedById" TEXT;
ALTER TABLE "ProspectResearchResult"
  ADD CONSTRAINT "ProspectResearchResult_claimedById_fkey"
  FOREIGN KEY ("claimedById") REFERENCES "SalesUser"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ProspectResearchResult_claimedById_idx" ON "ProspectResearchResult"("claimedById");

-- Add claimedAt timestamp
ALTER TABLE "ProspectResearchResult" ADD COLUMN "claimedAt" TIMESTAMP(3);
