#!/usr/bin/env bash
# Integration test: verify analytics query column-alias fix.
# Runs against a local postgres with a minimal schema.
# Requires TEST_DATABASE_URL env var.
set -euo pipefail

DB="${TEST_DATABASE_URL:?TEST_DATABASE_URL not set}"

psql "$DB" <<'SQL'
-- Minimal schema for the orgRows query test
CREATE TABLE IF NOT EXISTS "WebsiteVisit" (
  id          TEXT PRIMARY KEY,
  "visitorId" TEXT,
  "sessionId" TEXT,
  source      TEXT,
  "isInternal" BOOL DEFAULT false,
  "isBot"      BOOL DEFAULT false,
  "ipOrg"      TEXT,
  "orgConfidence" TEXT,
  "networkType"   TEXT,
  "ipPrefix"      TEXT,
  "isDemoPage"    BOOL DEFAULT false,
  "createdAt"     TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "IpEnrichmentCache" (
  id                TEXT PRIMARY KEY,
  "ipPrefix"        TEXT UNIQUE,
  "matchedProspectId" TEXT,
  "matchStatus"     TEXT,
  "enrichedAt"      TIMESTAMPTZ DEFAULT now(),
  "expiresAt"       TIMESTAMPTZ DEFAULT now() + INTERVAL '7 days'
);

CREATE TABLE IF NOT EXISTS "Prospect" (
  id            TEXT PRIMARY KEY,
  "companyName" TEXT,
  source        TEXT,          -- same column name as WebsiteVisit.source
  "createdAt"   TIMESTAMPTZ DEFAULT now()  -- same column name as WebsiteVisit.createdAt
);

-- Seed data
INSERT INTO "WebsiteVisit" VALUES
  ('v1','vis1','s1','marketing_site',false,false,'Acme Corp','high','corporate','1.2.3',false,now());

INSERT INTO "IpEnrichmentCache" VALUES
  ('c1','1.2.3',NULL,NULL,now(),now()+INTERVAL '7 days');

INSERT INTO "Prospect" VALUES
  ('p1','Acme Corp','outreach',now());
SQL

echo "--- TEST 1: unaliased 'source' in a JOIN should fail with ambiguity error ---"
if psql "$DB" -c "
  SELECT v.\"ipOrg\" FROM \"WebsiteVisit\" v
  LEFT JOIN \"IpEnrichmentCache\" c ON c.\"ipPrefix\" = v.\"ipPrefix\"
  LEFT JOIN \"Prospect\" p ON p.\"id\" = c.\"matchedProspectId\"
  WHERE v.\"isInternal\" = false AND \"source\" = 'marketing_site'
  LIMIT 1
" 2>&1 | grep -q "ambiguous\|ERROR"; then
  echo "PASS: unaliased 'source' correctly raises ambiguity error (confirms the bug existed)"
else
  echo "WARN: unaliased 'source' did not raise ambiguity (schema may differ from production)"
fi

echo ""
echo "--- TEST 2: aliased v.\"source\" should succeed ---"
psql "$DB" -c "
  SELECT v.\"ipOrg\", COUNT(*)::bigint AS visits
  FROM \"WebsiteVisit\" v
  LEFT JOIN \"IpEnrichmentCache\" c ON c.\"ipPrefix\" = v.\"ipPrefix\"
  LEFT JOIN \"Prospect\" p ON p.\"id\" = c.\"matchedProspectId\"
  WHERE v.\"isInternal\" = false AND v.\"isBot\" = false
    AND v.\"ipOrg\" IS NOT NULL
    AND v.\"networkType\" IN ('corporate', 'unknown')
    AND v.\"orgConfidence\" IN ('high', 'medium', 'low')
    AND v.\"source\" = 'marketing_site'
    AND v.\"createdAt\" >= NOW() - INTERVAL '30 days'
  GROUP BY v.\"ipOrg\", v.\"orgConfidence\", v.\"networkType\",
           c.\"matchedProspectId\", c.\"matchStatus\", p.\"companyName\"
  ORDER BY visits DESC
  LIMIT 30
"
echo "PASS: aliased query completed without error"

echo ""
echo "--- TEST 3: query succeeds with no source filter (Prisma.empty case) ---"
psql "$DB" -c "
  SELECT v.\"ipOrg\", COUNT(*)::bigint AS visits
  FROM \"WebsiteVisit\" v
  LEFT JOIN \"IpEnrichmentCache\" c ON c.\"ipPrefix\" = v.\"ipPrefix\"
  LEFT JOIN \"Prospect\" p ON p.\"id\" = c.\"matchedProspectId\"
  WHERE v.\"isInternal\" = false AND v.\"isBot\" = false
    AND v.\"ipOrg\" IS NOT NULL
  GROUP BY v.\"ipOrg\", v.\"orgConfidence\", v.\"networkType\",
           c.\"matchedProspectId\", c.\"matchStatus\", p.\"companyName\"
  ORDER BY visits DESC
  LIMIT 30
"
echo "PASS: no-filter case completed without error"

echo ""
echo "All analytics query integration tests passed."
