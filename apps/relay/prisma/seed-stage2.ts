/**
 * Stage 2 FAT seed — creates synthetic test data in the isolated relay_stage2 database.
 * Safety: verifies the target DB is NOT production Supabase before writing anything.
 *
 * Run with:
 *   DATABASE_URL=postgresql://relay_tester:relay_test_local_only@localhost:5432/relay_stage2 \
 *   CREDENTIAL_HMAC_SECRET=test-hmac-secret-32chars-xxxxxxx \
 *   npx tsx prisma/seed-stage2.ts
 */
import { PrismaClient } from "../src/generated/prisma"
import * as crypto from "node:crypto"
import * as bcrypt from "bcryptjs"

const TEST_HMAC_SECRET = process.env.CREDENTIAL_HMAC_SECRET
if (!TEST_HMAC_SECRET) throw new Error("CREDENTIAL_HMAC_SECRET required")

const dbUrl = process.env.DATABASE_URL ?? ""
// SAFETY: reject any connection string that points to Supabase production
if (dbUrl.includes("supabase.co") || dbUrl.includes("supabase.com") ||
    dbUrl.includes("triqgaeffsjvbgxlawom") || dbUrl.includes("iswotxbzwpdnjrvzxety")) {
  throw new Error("SAFETY: DATABASE_URL points to a Supabase host — aborting seed")
}
if (!dbUrl.includes("localhost") && !dbUrl.includes("127.0.0.1") && !dbUrl.includes("/var/run/postgresql")) {
  throw new Error(`SAFETY: DATABASE_URL does not point to localhost: ${dbUrl}`)
}

function computeCredentialIndex(value: string): string {
  return crypto.createHmac("sha256", TEST_HMAC_SECRET!).update(value.trim()).digest("hex")
}

function maskValue(value: string): string {
  if (value.length <= 3) return "***"
  return "***" + value.slice(-3)
}

const prisma = new PrismaClient()

async function main() {
  console.log("🌱 Seeding relay_stage2 test database...")

  // ── Org A ──────────────────────────────────────────────────────────────────
  const orgA = await prisma.organization.upsert({
    where:  { slug: "test-org-a" },
    update: {},
    create: {
      id:   "org-stage2-a",
      name: "Test Org Alpha",
      slug: "test-org-a",
      authPolicyConfig: {
        permittedMethods:        ["EMPLOYEE_ID", "ACCESS_CODE", "BADGE"],
        inactivityTimeoutSeconds: null,
        maxSessionDurationSeconds: null,
        disableInactivityTimeout: false,
        disableMaxSessionDuration: false,
      },
      // Mark onboarding complete so admin login doesn't redirect to /onboarding
      onboardingCompletedAt: new Date(),
    },
  })
  console.log("✓ Org A:", orgA.id)

  // ── Org B (cross-org isolation tests) ──────────────────────────────────────
  const orgB = await prisma.organization.upsert({
    where:  { slug: "test-org-b" },
    update: {},
    create: {
      id:   "org-stage2-b",
      name: "Test Org Beta",
      slug: "test-org-b",
      authPolicyConfig: {
        permittedMethods:        ["EMPLOYEE_ID"],
        inactivityTimeoutSeconds: null,
        maxSessionDurationSeconds: null,
        disableInactivityTimeout: false,
        disableMaxSessionDuration: false,
      },
      onboardingCompletedAt: new Date(),
    },
  })
  console.log("✓ Org B:", orgB.id)

  // ── Admin user in Org A ────────────────────────────────────────────────────
  const adminPwHash = await bcrypt.hash("Admin#Test123", 10)
  const admin = await prisma.user.upsert({
    where:  { email: "admin@test.local" },
    update: {},
    create: {
      id:             "user-stage2-admin",
      email:          "admin@test.local",
      name:           "Test Admin",
      password:       adminPwHash,
      role:           "ADMIN",
      organizationId: orgA.id,
      isActive:       true,
    },
  })
  console.log("✓ Admin:", admin.email)

  // ── Employee Alice in Org A ────────────────────────────────────────────────
  const alice = await prisma.user.upsert({
    where:  { email: "alice@test.local" },
    update: {},
    create: {
      id:                    "user-stage2-alice",
      email:                 "alice@test.local",
      name:                  "Alice Test",
      password:              await bcrypt.hash("Alice#Pass123", 10),
      role:                  "EMPLOYEE",
      organizationId:        orgA.id,
      isActive:              true,
      employeeId:            "EMP-ALICE-001",
      employeeSessionVersion: 0,
    },
  })
  console.log("✓ Alice:", alice.email, "EMP-ALICE-001")

  // ── Employee Bob in Org A ──────────────────────────────────────────────────
  const bob = await prisma.user.upsert({
    where:  { email: "bob@test.local" },
    update: {},
    create: {
      id:                    "user-stage2-bob",
      email:                 "bob@test.local",
      name:                  "Bob Test",
      password:              await bcrypt.hash("Bob#Pass123", 10),
      role:                  "EMPLOYEE",
      organizationId:        orgA.id,
      isActive:              true,
      employeeId:            "EMP-BOB-001",
      employeeSessionVersion: 0,
    },
  })
  console.log("✓ Bob:", bob.email, "EMP-BOB-001")

  // ── Employee Carol in Org B (cross-org isolation) ─────────────────────────
  const carol = await prisma.user.upsert({
    where:  { email: "carol@test.local" },
    update: {},
    create: {
      id:                    "user-stage2-carol",
      email:                 "carol@test.local",
      name:                  "Carol Test",
      password:              await bcrypt.hash("Carol#Pass123", 10),
      role:                  "EMPLOYEE",
      organizationId:        orgB.id,
      isActive:              true,
      employeeId:            "EMP-CAROL-001",
      employeeSessionVersion: 0,
    },
  })
  console.log("✓ Carol:", carol.email, "EMP-CAROL-001 (Org B)")

  // ── Credentials for Alice ──────────────────────────────────────────────────
  const aliceCode = "ALICE123"
  const aliceCodeIndex = computeCredentialIndex(aliceCode)
  const aliceCodeHash  = await bcrypt.hash(aliceCode, 10)

  await prisma.employeeCredential.upsert({
    where:  { userId: alice.id },
    update: {},
    create: {
      userId:            alice.id,
      organizationId:    orgA.id,
      employeeIdEnabled: true,
      employeeIdIndex:   computeCredentialIndex("EMP-ALICE-001"),
      accessCodeEnabled: true,
      accessCodeIndex:   aliceCodeIndex,
      accessCodeHash:    aliceCodeHash,
      accessCodeMasked:  maskValue(aliceCode),
    },
  })
  // SingleCodeLookup for Alice's access code
  await prisma.singleCodeLookup.upsert({
    where: { organizationId_credentialIndex: { organizationId: orgA.id, credentialIndex: aliceCodeIndex } },
    update: {},
    create: { organizationId: orgA.id, credentialIndex: aliceCodeIndex },
  })
  console.log("✓ Alice credentials: EMP-ID enabled, ACCESS_CODE ALICE123 enabled")

  // ── Badge for Alice ────────────────────────────────────────────────────────
  const aliceBadgeValue = "BADGE-ALICE-001"
  const aliceBadgeIndex = computeCredentialIndex(aliceBadgeValue)
  await prisma.employeeBadge.upsert({
    where:  { id: "badge-stage2-alice" },
    update: {},
    create: {
      id:              "badge-stage2-alice",
      userId:          alice.id,
      organizationId:  orgA.id,
      badgeType:       "THIRD_PARTY",
      credentialIndex: aliceBadgeIndex,
      credentialHash:  null,
      maskedDisplay:   maskValue(aliceBadgeValue),
      isActive:        true,
    },
  })
  console.log("✓ Alice badge: BADGE-ALICE-001 (index:", aliceBadgeIndex.slice(0,8) + "...)")

  // ── Credentials for Bob ────────────────────────────────────────────────────
  await prisma.employeeCredential.upsert({
    where:  { userId: bob.id },
    update: {},
    create: {
      userId:            bob.id,
      organizationId:    orgA.id,
      employeeIdEnabled: true,
      employeeIdIndex:   computeCredentialIndex("EMP-BOB-001"),
      accessCodeEnabled: false,
    },
  })
  console.log("✓ Bob credentials: EMP-ID only")

  // ── Credentials for Carol (Org B) ─────────────────────────────────────────
  await prisma.employeeCredential.upsert({
    where:  { userId: carol.id },
    update: {},
    create: {
      userId:            carol.id,
      organizationId:    orgB.id,
      employeeIdEnabled: true,
      employeeIdIndex:   computeCredentialIndex("EMP-CAROL-001"),
      accessCodeEnabled: false,
    },
  })
  console.log("✓ Carol credentials: EMP-ID only (Org B)")

  // ── Registered device for Org A (QUICK_ACCESS) ────────────────────────────
  // Device token is HMAC-indexed like other credentials
  const deviceTokenRaw   = "DEVICE-TEST-TOKEN-001"
  const deviceTokenIndex = computeCredentialIndex(deviceTokenRaw)
  const deviceTokenHash  = await bcrypt.hash(deviceTokenRaw, 10)
  await prisma.registeredDevice.upsert({
    where:  { deviceTokenIndex },
    update: {},
    create: {
      id:               "device-stage2-kiosk-a",
      organizationId:   orgA.id,
      deviceName:       "Test Kiosk A",
      loginMode:        "QUICK_ACCESS",
      permittedMethods: ["EMPLOYEE_ID", "ACCESS_CODE", "BADGE"],
      deviceTokenIndex,
      deviceTokenHash,
      isActive:         true,
      sessionVersion:   0,
    },
  })
  console.log("✓ Device: Test Kiosk A (QUICK_ACCESS, Org A)")

  // ── Summary ────────────────────────────────────────────────────────────────
  const counts = await Promise.all([
    prisma.organization.count(),
    prisma.user.count(),
    prisma.employeeCredential.count(),
    prisma.employeeBadge.count(),
    prisma.registeredDevice.count(),
  ])
  console.log("\n📊 Seed complete:")
  console.log(`   Organizations: ${counts[0]}`)
  console.log(`   Users:         ${counts[1]}`)
  console.log(`   Credentials:   ${counts[2]}`)
  console.log(`   Badges:        ${counts[3]}`)
  console.log(`   Devices:       ${counts[4]}`)
  console.log("\n🔑 Test credentials summary:")
  console.log("   Admin:  admin@test.local / Admin#Test123")
  console.log("   Alice (Org A):")
  console.log("     Employee ID: EMP-ALICE-001")
  console.log("     Access Code: ALICE123")
  console.log("     Badge:       BADGE-ALICE-001")
  console.log("   Bob (Org A):   Employee ID: EMP-BOB-001")
  console.log("   Carol (Org B): Employee ID: EMP-CAROL-001")
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())
