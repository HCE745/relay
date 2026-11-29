-- Allow sales reps to own email templates
-- Adds createdByRepId FK on CrmEmailTemplate → SalesUser

ALTER TABLE "CrmEmailTemplate" ADD COLUMN "createdByRepId" TEXT;

ALTER TABLE "CrmEmailTemplate"
  ADD CONSTRAINT "CrmEmailTemplate_createdByRepId_fkey"
  FOREIGN KEY ("createdByRepId") REFERENCES "SalesUser"("id") ON DELETE SET NULL;

CREATE INDEX "CrmEmailTemplate_createdByRepId_idx" ON "CrmEmailTemplate"("createdByRepId");
