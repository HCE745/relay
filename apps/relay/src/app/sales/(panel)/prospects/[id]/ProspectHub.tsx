"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Building2, ArrowLeft, Globe, Phone, MapPin, Users, Briefcase,
  Plus, CheckCircle2, Circle, Mail, ChevronDown, ChevronUp,
  Edit3, Save, ExternalLink, Link2, Star, Shield, Zap,
  FileText, AlertCircle, ArrowUpRight, ArrowDownLeft,
  Eye, Send, X, Trash2, MousePointerClick, Loader2,
  Clock, Award, ChevronRight, PackageCheck, RotateCcw,
} from "lucide-react"
import { cn } from "@/lib/utils"
import type { DemoSession, DemoEngagementResponse } from "@/app/api/sales/prospects/[id]/demo-engagement/route"

// ─── Types ────────────────────────────────────────────────────────────────────

interface Contact {
  id: string; name: string; title: string | null; email: string | null
  phone: string | null; mobile: string | null; linkedinUrl: string | null; department: string | null
  jobLevel: string | null; isPrimaryContact: boolean; isDecisionMaker: boolean
  isChampion: boolean; notes: string | null; createdAt: string
  assignedToId: string | null
  assignedTo: { id: string; name: string } | null
}

interface Opportunity {
  id: string; title: string; stage: string; value: string | null; wonAt: string | null
  lostAt: string | null; nextStep: string | null; nextStepDate: string | null
  createdAt: string; updatedAt: string
  assignedTo: { id: string; name: string } | null
  contact:    { id: string; name: string; title: string | null } | null
}

interface Activity {
  id: string; activityType: string; subject: string | null; notes: string | null
  outcome: string | null; durationMinutes: number | null; occurredAt: string
  salesUser: { id: string; name: string } | null
  contact:   { id: string; name: string } | null
}

interface Task {
  id: string; title: string; taskType: string; priority: string
  dueAt: string | null; completedAt: string | null; notes: string | null
  assignedTo: { id: string; name: string }
  contact:    { id: string; name: string } | null
}

interface Email {
  id: string; direction: "sent" | "received"; subject: string
  bodyText: string; bodyHtml: string; sentAt: string
  fromAddress: string; toAddress: string; isRead: boolean
  openedAt: string | null; openCount: number; sentiment: string | null
  isArchived: boolean
  contact: { id: string; name: string } | null
}

interface Note { id: string; noteText: string; createdAt: string }

interface HandoffSummary {
  id: string
  status: string
  plan: string
  estimatedFacilities: number
  salesNotes: string | null
  primaryContactName: string
  primaryContactEmail: string
  primaryContactPhone: string | null
  opportunityId: string | null
  rejectionReason: string | null
  customerOnboardingId: string | null
  createdAt: string
}

interface Company {
  id: string; companyName: string; website: string | null; industry: string | null
  phone: string | null; description: string | null; tags: string[]
  headquartersCity: string | null; headquartersState: string | null
  linkedinUrl: string | null; currentCrmStatus: string; aiFitScore: number | null
  employeeCountMin: number | null; employeeCountMax: number | null
  researchSummary: string | null; productInterest: string | null; updatedAt: string
  operationalPainPoints: string | null; relayFitReasons: string | null; suggestedOutreachAngle: string | null
  assignedTo: { id: string; name: string; email: string } | null
  contacts:   Contact[]; notes: Note[]; opportunities: Opportunity[]
  salesActivities: Activity[]; tasks: Task[]; emails: Email[]
  demoCalls: {
    id: string; companyName: string; callStatus: string; scheduledAt: string | null
    organization: {
      id: string; name: string; subscriptionStatus: string | null
      plan: string | null; productLine: string | null; createdAt: string
    } | null
  }[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const TABS = ["Timeline", "Contacts", "Opportunities", "Tasks", "Demo", "Profile"] as const
type Tab = typeof TABS[number]

const STATUS_LABELS: Record<string, string> = {
  researched: "Researched", contacted: "Contacted", replied: "Replied",
  demo_scheduled: "Demo Scheduled", trial: "Trial", customer: "Customer",
  not_interested: "Not Interested", do_not_contact: "Do Not Contact",
}
const STATUS_STYLES: Record<string, string> = {
  researched: "text-blue-400 bg-blue-900/30", contacted: "text-indigo-400 bg-indigo-900/30",
  replied: "text-emerald-400 bg-emerald-900/30", demo_scheduled: "text-green-400 bg-green-900/30",
  trial: "text-purple-400 bg-purple-900/30", customer: "text-teal-400 bg-teal-900/30",
  not_interested: "text-gray-500 bg-gray-800/60", do_not_contact: "text-red-400 bg-red-900/30",
}
const STAGE_STYLES: Record<string, string> = {
  Qualified: "text-blue-400 bg-blue-900/30", Demo: "text-indigo-400 bg-indigo-900/30",
  Proposal: "text-yellow-400 bg-yellow-900/30", Negotiating: "text-orange-400 bg-orange-900/30",
  "Closed Won": "text-emerald-400 bg-emerald-900/30", "Closed Lost": "text-gray-500 bg-gray-800/60",
}
const ACTIVITY_ICONS: Record<string, { icon: string; color: string }> = {
  EMAIL_SENT:      { icon: "📤", color: "text-blue-400"    },
  EMAIL_RECEIVED:  { icon: "📥", color: "text-emerald-400" },
  CALL_ATTEMPTED:  { icon: "📞", color: "text-yellow-400"  },
  CALL_CONNECTED:  { icon: "✅", color: "text-green-400"   },
  MEETING_HELD:    { icon: "📅", color: "text-purple-400"  },
  NOTE_ADDED:      { icon: "📝", color: "text-gray-400"    },
  LINKEDIN_VIEW:   { icon: "💼", color: "text-blue-500"    },
  LINKEDIN_MESSAGE:{ icon: "💬", color: "text-blue-400"    },
  DEMO_COMPLETED:  { icon: "🎯", color: "text-teal-400"    },
  TASK_COMPLETED:  { icon: "✔",  color: "text-gray-400"    },
  STATUS_CHANGED:  { icon: "🔄", color: "text-gray-500"    },
}

function fmtDate(d: string | null) {
  if (!d) return "—"
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}
function fmtTime(d: string) {
  return new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

// ─── Main component ───────────────────────────────────────────────────────────

export function ProspectHub({
  company: initialCompany,
  salesUsers,
  currentUserId,
  isManager,
  existingHandoff,
  relayOrganizationId,
}: {
  company:               Company
  salesUsers:            { id: string; name: string }[]
  currentUserId:         string | null
  isManager:             boolean
  existingHandoff?:      HandoffSummary | null
  relayOrganizationId?:  string | null
}) {
  const router = useRouter()
  const [company, setCompany]     = useState(initialCompany)
  const [tab, setTab]             = useState<Tab>("Timeline")
  const [saving, setSaving]       = useState(false)

  // ── Handoff state ───────────────────────────────────────────────────────────
  const [handoff, setHandoff]           = useState<HandoffSummary | null>(existingHandoff ?? null)
  const [showHandoffModal, setShowHandoffModal] = useState(false)
  const [handoffSubmitting, setHandoffSubmitting] = useState(false)
  const [handoffError, setHandoffError]           = useState<string | null>(null)
  const [cancellingHandoff, setCancellingHandoff] = useState(false)

  const primaryContact = company.contacts.find(c => c.isPrimaryContact) ?? company.contacts[0] ?? null
  const openOppsForHandoff = company.opportunities.filter(
    o => o.stage !== "Closed Won" && o.stage !== "Closed Lost"
  )

  const [handoffForm, setHandoffForm] = useState({
    companyName:               company.companyName,
    primaryContactName:        primaryContact?.name ?? "",
    primaryContactEmail:       primaryContact?.email ?? "",
    primaryContactPhone:       primaryContact?.phone ?? "",
    opportunityId:             openOppsForHandoff[0]?.id ?? "",
    plan:                      "essentials",
    estimatedFacilities:       "1",
    trialStartDate:            "",
    salesNotes:                "",
    customerAgreementConfirmed: false,
    isTest:                    false,
  })

  async function submitHandoff() {
    setHandoffError(null)
    if (!handoffForm.primaryContactEmail.trim()) {
      setHandoffError("Primary contact email is required.")
      return
    }
    if (!handoffForm.customerAgreementConfirmed) {
      setHandoffError("Please confirm the customer has agreed to the terms.")
      return
    }
    setHandoffSubmitting(true)
    try {
      const res = await fetch("/api/sales/handoffs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectId:                company.id,
          companyName:               handoffForm.companyName.trim(),
          primaryContactName:        handoffForm.primaryContactName.trim(),
          primaryContactEmail:       handoffForm.primaryContactEmail.trim(),
          primaryContactPhone:       handoffForm.primaryContactPhone.trim() || null,
          opportunityId:             handoffForm.opportunityId || null,
          plan:                      handoffForm.plan,
          estimatedFacilities:       parseInt(handoffForm.estimatedFacilities) || 1,
          trialStartDate:            handoffForm.trialStartDate || null,
          salesNotes:                handoffForm.salesNotes.trim() || null,
          customerAgreementConfirmed: true,
          isTest:                    handoffForm.isTest,
        }),
      })
      const data = await res.json() as { handoff?: HandoffSummary; error?: string }
      if (!res.ok) {
        setHandoffError(data.error ?? "Failed to submit handoff.")
        return
      }
      setHandoff(data.handoff ?? null)
      setShowHandoffModal(false)
    } finally {
      setHandoffSubmitting(false)
    }
  }

  async function cancelHandoff() {
    if (!handoff) return
    setCancellingHandoff(true)
    try {
      const res = await fetch(`/api/sales/handoffs/${handoff.id}`, { method: "DELETE" })
      if (res.ok) setHandoff(null)
    } finally {
      setCancellingHandoff(false)
    }
  }

  // ── Demo Engagement state ───────────────────────────────────────────────────
  const [demoData, setDemoData]       = useState<DemoEngagementResponse | null>(null)
  const [demoLoading, setDemoLoading] = useState(false)
  const [expandedSession, setExpandedSession] = useState<string | null>(null)

  useEffect(() => {
    if (tab !== "Demo") return
    if (demoData) return
    setDemoLoading(true)
    fetch(`/api/sales/prospects/${company.id}/demo-engagement`)
      .then(r => r.json())
      .then(d => setDemoData(d as DemoEngagementResponse))
      .catch(() => null)
      .finally(() => setDemoLoading(false))
  }, [tab, company.id, demoData])

  // ── Profile edit state ──────────────────────────────────────────────────────
  const [editingProfile, setEditingProfile] = useState(false)
  const [profileDraft, setProfileDraft]     = useState({
    companyName: company.companyName,
    website: company.website ?? "",
    phone: company.phone ?? "",
    industry: company.industry ?? "",
    headquartersCity: company.headquartersCity ?? "",
    headquartersState: company.headquartersState ?? "",
    description: company.description ?? "",
    productInterest: company.productInterest ?? "",
    linkedinUrl: company.linkedinUrl ?? "",
    currentCrmStatus: company.currentCrmStatus,
    assignedToId: company.assignedTo?.id ?? "",
  })

  async function saveProfile() {
    setSaving(true)
    try {
      const res  = await fetch(`/api/sales/companies/${company.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...profileDraft,
          website: profileDraft.website || null,
          phone: profileDraft.phone || null,
          industry: profileDraft.industry || null,
          headquartersCity: profileDraft.headquartersCity || null,
          headquartersState: profileDraft.headquartersState || null,
          description: profileDraft.description || null,
          productInterest: profileDraft.productInterest || null,
          linkedinUrl: profileDraft.linkedinUrl || null,
          assignedToId: profileDraft.assignedToId || null,
        }),
      })
      const data = await res.json() as { company: Company }
      setCompany(c => ({ ...c, ...data.company }))
      setEditingProfile(false)
    } finally { setSaving(false) }
  }

  // ── Note state ──────────────────────────────────────────────────────────────
  const [noteText, setNoteText]   = useState("")
  const [addingNote, setAddingNote] = useState(false)
  const [savingNote, setSavingNote] = useState(false)

  async function saveNote() {
    if (!noteText.trim()) return
    setSavingNote(true)
    try {
      const res = await fetch(`/api/sales/companies/${company.id}/notes`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ noteText: noteText.trim() }),
      })
      if (res.ok) {
        const data = await res.json() as { note: Note }
        setCompany(c => ({ ...c, notes: [data.note, ...c.notes] }))
        setNoteText(""); setAddingNote(false)
      }
    } finally { setSavingNote(false) }
  }

  // ── Contact state ───────────────────────────────────────────────────────────
  const [addingContact, setAddingContact] = useState(false)
  const [contactForm, setContactForm]     = useState({ name: "", title: "", email: "", phone: "", mobile: "", linkedinUrl: "", isDecisionMaker: false, isPrimaryContact: false })
  const [savingContact, setSavingContact] = useState(false)
  const [expandedContactId, setExpandedContactId] = useState<string | null>(null)
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null)
  const [editingContactId, setEditingContactId]   = useState<string | null>(null)
  const [contactEditDraft, setContactEditDraft]   = useState<Partial<Contact>>({})
  const [savingContactEdit, setSavingContactEdit] = useState(false)
  const [deletingContact, setDeletingContact]     = useState<{ id: string; name: string } | null>(null)
  const [deleteContactError, setDeleteContactError] = useState<string | null>(null)
  const [composeEmail, setComposeEmail]           = useState<{ toEmail: string; contactId?: string; contactName?: string } | null>(null)
  const [sendingEmail, setSendingEmail]           = useState(false)
  const [composeError, setComposeError]           = useState<string | null>(null)
  const [composeSubject, setComposeSubject]       = useState("")
  const [composeBody, setComposeBody]             = useState("")

  async function createContact() {
    if (!contactForm.name.trim()) return
    setSavingContact(true)
    try {
      const res = await fetch(`/api/sales/companies/${company.id}/contacts`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(contactForm),
      })
      if (res.ok) {
        const data = await res.json() as { contact: Contact }
        setCompany(c => ({ ...c, contacts: [...c.contacts, data.contact] }))
        setAddingContact(false); setContactForm({ name: "", title: "", email: "", phone: "", mobile: "", linkedinUrl: "", isDecisionMaker: false, isPrimaryContact: false })
      }
    } finally { setSavingContact(false) }
  }

  async function saveContactEdit(contactId: string) {
    setSavingContactEdit(true)
    try {
      const res = await fetch(`/api/sales/companies/${company.id}/contacts/${contactId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(contactEditDraft),
      })
      if (res.ok) {
        const data = await res.json() as { contact: Contact }
        setCompany(c => ({ ...c, contacts: c.contacts.map(ct => ct.id === contactId ? { ...ct, ...data.contact } : ct) }))
        setEditingContactId(null)
        setContactEditDraft({})
      }
    } finally { setSavingContactEdit(false) }
  }

  async function setPrimaryContact(contactId: string) {
    const res = await fetch(`/api/sales/companies/${company.id}/contacts/${contactId}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPrimaryContact: true }),
    })
    if (res.ok) {
      setCompany(c => ({
        ...c,
        contacts: c.contacts.map(ct => ({ ...ct, isPrimaryContact: ct.id === contactId })),
      }))
    }
  }

  async function deleteContact(contactId: string) {
    setDeleteContactError(null)
    try {
      const res = await fetch(`/api/sales/companies/${company.id}/contacts/${contactId}`, { method: "DELETE" })
      if (!res.ok) {
        setDeleteContactError("Failed to delete contact. Please try again.")
        return
      }
      setCompany(c => ({ ...c, contacts: c.contacts.filter(ct => ct.id !== contactId) }))
      setDeletingContact(null)
      if (selectedContactId === contactId) setSelectedContactId(null)
    } catch {
      setDeleteContactError("Network error. Please try again.")
    }
  }

  async function sendComposedEmail() {
    if (!composeEmail || !composeSubject.trim() || !composeBody.trim()) {
      setComposeError("Subject and message are required.")
      return
    }
    setSendingEmail(true)
    setComposeError(null)
    try {
      const bodyHtml = `<p>${composeBody.trim().replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>")}</p>`
      const payload: Record<string, unknown> = {
        to:         composeEmail.toEmail,
        subject:    composeSubject.trim(),
        bodyHtml,
        prospectId: company.id,
      }
      if (composeEmail.contactId) payload.contactId = composeEmail.contactId
      if (company.demoCalls[0]?.id) payload.demoCallId = company.demoCalls[0].id
      const res = await fetch("/api/super-admin/crm/emails", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({})) as { error?: string }
        setComposeError(d.error ?? "Failed to send email.")
        return
      }
      const sentEmail = await res.json() as Email & { sentAt: string }
      setCompany(c => ({ ...c, emails: [sentEmail, ...c.emails] }))
      setComposeEmail(null)
      setComposeSubject("")
      setComposeBody("")
    } finally { setSendingEmail(false) }
  }

  // ── Task state ──────────────────────────────────────────────────────────────
  const [addingTask, setAddingTask]       = useState(false)
  const [taskForm, setTaskForm]           = useState({ title: "", taskType: "other", priority: "normal", dueAt: "", notes: "", contactId: "", assignedToId: currentUserId ?? "" })
  const [savingTask, setSavingTask]       = useState(false)
  const [completingTask, setCompletingTask] = useState<string | null>(null)

  const [taskError, setTaskError] = useState<string | null>(null)

  async function createTask() {
    if (!taskForm.title.trim()) return
    setSavingTask(true)
    setTaskError(null)
    try {
      const res = await fetch("/api/sales/tasks", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: taskForm.title,
          taskType: taskForm.taskType,
          priority: taskForm.priority,
          dueAt: taskForm.dueAt || null,
          notes: taskForm.notes || null,
          prospectId: company.id,
          assignedToId: taskForm.assignedToId || currentUserId || null,
          contactId: taskForm.contactId || null,
        }),
      })
      if (!res.ok) {
        setTaskError("Failed to save task. Please try again.")
        return
      }
      const data = await res.json() as Task
      setCompany(c => ({ ...c, tasks: [...c.tasks, data] }))
      setAddingTask(false)
      setTaskForm({ title: "", taskType: "other", priority: "normal", dueAt: "", notes: "", contactId: "", assignedToId: currentUserId ?? "" })
    } finally { setSavingTask(false) }
  }

  async function completeTask(taskId: string) {
    setCompletingTask(taskId)
    try {
      await fetch(`/api/sales/tasks/${taskId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ complete: true }),
      })
      setCompany(c => ({ ...c, tasks: c.tasks.map(t => t.id === taskId ? { ...t, completedAt: new Date().toISOString() } : t) }))
    } finally { setCompletingTask(null) }
  }

  async function reopenTask(taskId: string) {
    setCompletingTask(taskId)
    try {
      await fetch(`/api/sales/tasks/${taskId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ complete: false }),
      })
      setCompany(c => ({ ...c, tasks: c.tasks.map(t => t.id === taskId ? { ...t, completedAt: null } : t) }))
    } finally { setCompletingTask(null) }
  }

  // ── Activity log state ──────────────────────────────────────────────────────
  const [addingActivity, setAddingActivity] = useState(false)
  const [actForm, setActForm] = useState({
    activityType: "CALL_ATTEMPTED", subject: "", otherDescription: "", notes: "", outcome: "", durationMinutes: "",
    scheduleFollowUp: false, followUpType: "call", followUpDue: "",
    contactId: "",
  })
  const [savingActivity, setSavingActivity] = useState(false)

  const [activityError, setActivityError] = useState<string | null>(null)

  async function logActivity() {
    setSavingActivity(true)
    setActivityError(null)
    try {
      // For OTHER type, require a description; store it as the subject
      if (actForm.activityType === "OTHER" && !actForm.otherDescription.trim()) {
        setActivityError("Please describe the interaction type.")
        setSavingActivity(false)
        return
      }
      const actRes = await fetch("/api/sales/activities", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prospectId: company.id,
          activityType: actForm.activityType,
          subject: actForm.activityType === "OTHER" ? actForm.otherDescription.trim() : (actForm.subject || null),
          notes: actForm.notes || null,
          outcome: actForm.outcome || null,
          durationMinutes: actForm.durationMinutes ? parseInt(actForm.durationMinutes) : null,
          contactId: actForm.contactId || null,
        }),
      })
      if (!actRes.ok) {
        setActivityError("Failed to save interaction. Please try again.")
        return
      }
      const newActivity = await actRes.json() as Activity & { occurredAt: string }

      // Optimistic update — prepend to salesActivities immediately
      setCompany(c => ({ ...c, salesActivities: [newActivity, ...c.salesActivities] }))

      if (actForm.scheduleFollowUp && actForm.followUpDue) {
        const contactName = actForm.contactId
          ? (company.contacts.find(c => c.id === actForm.contactId)?.name ?? company.companyName)
          : company.companyName
        const taskRes = await fetch("/api/sales/tasks", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prospectId: company.id,
            assignedToId: currentUserId,
            title: `Follow up with ${contactName}`,
            taskType: actForm.followUpType,
            priority: "normal",
            dueAt: actForm.followUpDue,
            contactId: actForm.contactId || null,
          }),
        })
        if (taskRes.ok) {
          const newTask = await taskRes.json() as Task
          setCompany(c => ({ ...c, tasks: [...c.tasks, newTask] }))
        }
      }

      setAddingActivity(false)
      setActForm({ activityType: "CALL_ATTEMPTED", subject: "", otherDescription: "", notes: "", outcome: "", durationMinutes: "", scheduleFollowUp: false, followUpType: "call", followUpDue: "", contactId: "" })
    } finally { setSavingActivity(false) }
  }

  // ── Build merged timeline ───────────────────────────────────────────────────
  const [timelineContactFilter, setTimelineContactFilter] = useState("")

  type TimelineItem =
    | { type: "activity"; data: Activity; ts: number }
    | { type: "email";    data: Email;    ts: number }
    | { type: "note";     data: Note;     ts: number }

  const allTimelineItems: TimelineItem[] = [
    ...company.salesActivities.map(a => ({ type: "activity" as const, data: a, ts: new Date(a.occurredAt).getTime() })),
    ...company.emails.map(e => ({ type: "email" as const, data: e, ts: new Date(e.sentAt).getTime() })),
    ...company.notes.map(n => ({ type: "note" as const, data: n, ts: new Date(n.createdAt).getTime() })),
  ].sort((a, b) => b.ts - a.ts)

  const timeline = timelineContactFilter
    ? allTimelineItems.filter(item => {
        if (item.type === "note") return false // notes are company-level only
        if (item.type === "activity") return (item.data as Activity).contact?.id === timelineContactFilter
        if (item.type === "email")    return (item.data as Email).contact?.id === timelineContactFilter
        return false
      })
    : allTimelineItems

  const openOpps  = company.opportunities.filter(o => o.stage !== "Closed Won" && o.stage !== "Closed Lost")
  const openTasks = company.tasks.filter(t => !t.completedAt)
  const now       = new Date()

  return (
    <>
    <div className="p-6 max-w-6xl">
      {/* Back + header */}
      <div className="mb-5">
        <Link href="/sales/prospects" className="flex items-center gap-1.5 text-gray-400 hover:text-white text-sm transition-colors mb-4">
          <ArrowLeft className="w-4 h-4" /> Prospects
        </Link>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-indigo-900/40 flex items-center justify-center">
              <Building2 className="w-6 h-6 text-indigo-400" />
            </div>
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold text-white">{company.companyName}</h1>
                <span className={cn("text-xs font-medium px-2 py-0.5 rounded-full", STATUS_STYLES[company.currentCrmStatus] ?? "text-gray-400 bg-gray-800")}>
                  {STATUS_LABELS[company.currentCrmStatus] ?? company.currentCrmStatus}
                </span>
                {company.aiFitScore != null && (
                  <span className="text-xs text-emerald-400 bg-emerald-900/30 px-2 py-0.5 rounded-full">
                    Fit {company.aiFitScore}%
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 mt-1 flex-wrap text-sm text-gray-500">
                {company.industry && <span>{company.industry}</span>}
                {(company.headquartersCity || company.headquartersState) && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    {[company.headquartersCity, company.headquartersState].filter(Boolean).join(", ")}
                  </span>
                )}
                {company.website && (
                  <a href={company.website.startsWith("http") ? company.website : `https://${company.website}`} target="_blank" rel="noreferrer"
                    className="flex items-center gap-1 hover:text-white transition-colors">
                    <Globe className="w-3 h-3" /> {company.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                  </a>
                )}
                {company.phone && <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{company.phone}</span>}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {openOpps.length > 0 && (
              <Link
                href={`/sales/opportunities/${openOpps[0].id}`}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-900/30 hover:bg-emerald-900/50 border border-emerald-800/40 text-emerald-400 text-sm rounded-lg transition-colors"
              >
                <Briefcase className="w-3.5 h-3.5" />
                {openOpps[0].stage}
              </Link>
            )}
            <Link
              href={`/sales/opportunities/new?company=${encodeURIComponent(company.companyName)}`}
              className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors"
            >
              <Briefcase className="w-3.5 h-3.5" /> New Opp
            </Link>
            {/* ── Onboarding handoff button / status ── */}
            {relayOrganizationId ? (
              <span className="flex items-center gap-1.5 px-3 py-2 bg-teal-900/40 border border-teal-700/40 text-teal-400 text-sm rounded-lg">
                <PackageCheck className="w-3.5 h-3.5" /> Customer
              </span>
            ) : handoff && handoff.status === "pending_review" ? (
              <div className="flex items-center gap-1.5">
                <span className="flex items-center gap-1.5 px-3 py-2 bg-yellow-900/30 border border-yellow-700/40 text-yellow-400 text-sm rounded-lg">
                  <Clock className="w-3.5 h-3.5" /> Onboarding In Review
                </span>
                <button
                  onClick={cancelHandoff}
                  disabled={cancellingHandoff}
                  title="Cancel handoff request"
                  className="p-2 text-gray-500 hover:text-red-400 hover:bg-red-900/20 rounded-lg transition-colors disabled:opacity-50"
                >
                  {cancellingHandoff ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                </button>
              </div>
            ) : handoff && handoff.status === "accepted" ? (
              <span className="flex items-center gap-1.5 px-3 py-2 bg-green-900/30 border border-green-700/40 text-green-400 text-sm rounded-lg">
                <CheckCircle2 className="w-3.5 h-3.5" /> Onboarding Accepted
              </span>
            ) : handoff && handoff.status === "rejected" ? (
              <button
                onClick={() => { setHandoffForm(f => ({ ...f })); setHandoffError(null); setShowHandoffModal(true) }}
                className="flex items-center gap-1.5 px-3 py-2 bg-red-900/30 border border-red-700/40 text-red-400 hover:text-red-300 text-sm rounded-lg transition-colors"
                title={`Rejected: ${handoff.rejectionReason ?? ""}`}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Re-submit Onboarding
              </button>
            ) : (
              <button
                onClick={() => { setHandoffError(null); setShowHandoffModal(true) }}
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-medium rounded-lg transition-colors"
              >
                <PackageCheck className="w-3.5 h-3.5" /> Request Onboarding
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Handoff status banner (rejected only) */}
      {handoff?.status === "rejected" && handoff.rejectionReason && (
        <div className="mb-4 flex items-start gap-3 px-4 py-3 bg-red-900/20 border border-red-800/40 rounded-xl text-sm">
          <AlertCircle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
          <div>
            <p className="text-red-300 font-medium">Onboarding request rejected</p>
            <p className="text-red-400/70 text-xs mt-0.5">{handoff.rejectionReason}</p>
          </div>
        </div>
      )}

      {/* Quick stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {[
          { label: "Contacts",     value: company.contacts.length,       icon: <Users className="w-4 h-4 text-indigo-400" /> },
          { label: "Open Opps",    value: openOpps.length,               icon: <Briefcase className="w-4 h-4 text-emerald-400" /> },
          { label: "Open Tasks",   value: openTasks.length,              icon: <CheckCircle2 className="w-4 h-4 text-yellow-400" />, alert: openTasks.some(t => t.dueAt && new Date(t.dueAt) < now) },
          { label: "Activities",   value: company.salesActivities.length,icon: <Zap className="w-4 h-4 text-blue-400" /> },
        ].map(stat => (
          <div key={stat.label} className={cn("bg-gray-900 border rounded-xl p-3 flex items-center gap-3", stat.alert ? "border-red-800/40" : "border-gray-800")}>
            {stat.icon}
            <div>
              <p className={cn("text-xl font-bold", stat.alert ? "text-red-400" : "text-white")}>{stat.value}</p>
              <p className="text-[10px] text-gray-500">{stat.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* ── Contact detail panel ───────────────────────────────────────────── */}
      {selectedContactId && (() => {
        const sc = company.contacts.find(c => c.id === selectedContactId)
        if (!sc) return null
        const contactActivities = allTimelineItems.filter(item =>
          item.type !== "note" && (
            item.type === "activity"
              ? (item.data as Activity).contact?.id === selectedContactId
              : (item.data as Email).contact?.id === selectedContactId
          )
        )
        const contactTasks = company.tasks.filter(t => t.contact?.id === selectedContactId)
        const isEditing    = editingContactId === selectedContactId
        return (
          <div className="mb-6 bg-gray-900 border border-indigo-800/40 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800">
              <button onClick={() => { setSelectedContactId(null); setEditingContactId(null) }}
                className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-white transition-colors">
                <ArrowLeft className="w-4 h-4" /> Back to contacts
              </button>
              <div className="flex items-center gap-2">
                {sc.email && !isEditing && (
                  <button onClick={() => { setComposeEmail({ toEmail: sc.email!, contactId: sc.id, contactName: sc.name }); setComposeSubject(""); setComposeBody("") }}
                    className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 transition-colors">
                    <Mail className="w-3 h-3" /> Email
                  </button>
                )}
                {!isEditing
                  ? <>
                      <button onClick={() => { setEditingContactId(selectedContactId); setContactEditDraft({ name: sc.name, title: sc.title ?? "", email: sc.email ?? "", phone: sc.phone ?? "", mobile: sc.mobile ?? "", linkedinUrl: sc.linkedinUrl ?? "", isDecisionMaker: sc.isDecisionMaker, isPrimaryContact: sc.isPrimaryContact, assignedToId: sc.assignedToId ?? "" }) }}
                        className="text-xs text-gray-400 hover:text-white transition-colors">Edit</button>
                      <button onClick={() => { setDeletingContact({ id: sc.id, name: sc.name }); setDeleteContactError(null) }}
                        className="text-xs text-red-500/70 hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                    </>
                  : <div className="flex gap-2">
                      <button onClick={() => saveContactEdit(selectedContactId)} disabled={savingContactEdit}
                        className="text-xs px-3 py-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg transition-colors">Save</button>
                      <button onClick={() => { setEditingContactId(null); setContactEditDraft({}) }} className="text-xs text-gray-400 hover:text-white transition-colors">Cancel</button>
                    </div>
                }
              </div>
            </div>

            {/* Contact header */}
            <div className="px-5 py-4 border-b border-gray-800">
              <div className="flex items-start gap-4">
                <div className="w-11 h-11 rounded-full bg-indigo-900/40 flex items-center justify-center text-lg font-bold text-indigo-300 shrink-0">
                  {sc.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  {isEditing ? (
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        { key: "name",        label: "Name *",    span: 2 },
                        { key: "title",       label: "Title"           },
                        { key: "email",       label: "Email"           },
                        { key: "phone",       label: "Phone"           },
                        { key: "mobile",      label: "Mobile"          },
                        { key: "linkedinUrl", label: "LinkedIn URL", span: 2 },
                      ] as { key: keyof typeof contactEditDraft; label: string; span?: number }[]).map(f => (
                        <input key={f.key} placeholder={f.label}
                          value={(contactEditDraft[f.key] as string) ?? ""}
                          onChange={e => setContactEditDraft(d => ({ ...d, [f.key]: e.target.value }))}
                          className={cn("px-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 focus:outline-none focus:border-indigo-500", f.span === 2 ? "col-span-2" : "")} />
                      ))}
                      <div className="col-span-2 flex items-center gap-4">
                        {([
                          { key: "isDecisionMaker", label: "Decision maker" },
                          { key: "isPrimaryContact", label: "Primary contact" },
                        ] as { key: "isDecisionMaker" | "isPrimaryContact"; label: string }[]).map(f => (
                          <label key={f.key} className="flex items-center gap-1.5 text-xs text-gray-400 cursor-pointer">
                            <input type="checkbox" checked={!!(contactEditDraft[f.key])}
                              onChange={e => setContactEditDraft(d => ({ ...d, [f.key]: e.target.checked }))}
                              className="accent-indigo-500" />
                            {f.label}
                          </label>
                        ))}
                      </div>
                      {salesUsers.length > 0 && (
                        <div className="col-span-2">
                          <label className="block text-xs text-gray-500 mb-1">Assigned to</label>
                          <select
                            value={contactEditDraft.assignedToId ?? ""}
                            onChange={e => setContactEditDraft(d => ({ ...d, assignedToId: e.target.value || null }))}
                            className="w-full px-3 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500"
                          >
                            <option value="">Unassigned</option>
                            {salesUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                          </select>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-white">{sc.name}</span>
                        {sc.isPrimaryContact && <span className="text-[10px] bg-indigo-900/40 text-indigo-300 px-1.5 py-0.5 rounded-full">Primary</span>}
                        {sc.isDecisionMaker  && <span className="text-[10px] bg-yellow-900/40 text-yellow-400 px-1.5 py-0.5 rounded-full flex items-center gap-0.5"><Star className="w-2.5 h-2.5" />DM</span>}
                        {sc.assignedTo && <span className="text-[10px] bg-gray-800 text-gray-400 px-1.5 py-0.5 rounded-full">→ {sc.assignedTo.name}</span>}
                      </div>
                      {sc.title && <p className="text-sm text-gray-400 mt-0.5">{sc.title}</p>}
                      <div className="flex flex-wrap gap-4 mt-2 text-sm">
                        {sc.email && <button onClick={() => { setComposeEmail({ toEmail: sc.email!, contactId: sc.id, contactName: sc.name }); setComposeSubject(""); setComposeBody("") }} className="text-indigo-400 hover:underline flex items-center gap-1 text-sm"><Mail className="w-3.5 h-3.5" />{sc.email}</button>}
                        {sc.phone && <span className="text-gray-400 flex items-center gap-1"><Phone className="w-3.5 h-3.5" />{sc.phone}</span>}
                        {sc.mobile && <span className="text-gray-400 flex items-center gap-1"><Phone className="w-3.5 h-3.5" />{sc.mobile} (m)</span>}
                        {sc.linkedinUrl && <a href={sc.linkedinUrl} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline flex items-center gap-1"><Link2 className="w-3.5 h-3.5" />LinkedIn</a>}
                      </div>
                      <p className="text-xs text-gray-600 mt-1">{company.companyName}</p>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Contact tasks */}
            {contactTasks.length > 0 && (
              <div className="px-5 py-3 border-b border-gray-800">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Tasks</p>
                <div className="space-y-1.5">
                  {contactTasks.map(t => {
                    const overdue = !t.completedAt && t.dueAt && new Date(t.dueAt) < now
                    return (
                      <div key={t.id} className={cn("flex items-center gap-2 text-sm", t.completedAt && "opacity-50")}>
                        {t.completedAt
                          ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          : <Circle className={cn("w-4 h-4 shrink-0", overdue ? "text-red-400" : "text-gray-600")} />}
                        <span className={cn(t.completedAt ? "line-through text-gray-600" : "text-gray-300")}>{t.title}</span>
                        {t.dueAt && <span className={cn("text-xs ml-auto shrink-0", overdue ? "text-red-400" : "text-gray-600")}>{fmtDate(t.dueAt)}</span>}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Contact activity timeline */}
            <div className="px-5 py-3">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
                Communication history ({contactActivities.length})
              </p>
              {contactActivities.length === 0
                ? <p className="text-xs text-gray-600 py-4 text-center">No interactions recorded for {sc.name} yet.</p>
                : <div className="space-y-2">
                    {contactActivities.map((item, i) => {
                      if (item.type === "activity") {
                        const act = item.data as Activity
                        const { icon, color } = ACTIVITY_ICONS[act.activityType] ?? { icon: "📋", color: "text-gray-400" }
                        return (
                          <div key={`cact-${act.id}-${i}`} className="flex gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-gray-800 flex items-center justify-center text-xs shrink-0 mt-0.5">{icon}</div>
                            <div className="flex-1 bg-gray-800/60 border border-gray-800 rounded-lg px-3 py-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className={cn("text-xs font-medium", color)}>
                                  {act.activityType === "OTHER" ? (act.subject ?? "Other") : act.activityType.replace(/_/g, " ")}
                                </span>
                                <span className="text-[10px] text-gray-600">{fmtTime(act.occurredAt)}</span>
                              </div>
                              {act.activityType !== "OTHER" && act.subject && <p className="text-xs text-white mt-0.5">{act.subject}</p>}
                              {act.outcome && <p className="text-xs text-gray-500 mt-0.5">Outcome: {act.outcome}</p>}
                              {act.notes   && <p className="text-xs text-gray-400 mt-0.5 whitespace-pre-wrap">{act.notes}</p>}
                            </div>
                          </div>
                        )
                      }
                      const em = item.data as Email
                      return (
                        <div key={`ceml-${em.id}`} className="flex gap-2.5">
                          <div className={cn("w-7 h-7 rounded-full flex items-center justify-center text-xs shrink-0 mt-0.5", em.direction === "sent" ? "bg-indigo-900/40" : "bg-blue-900/40")}>
                            {em.direction === "sent" ? <ArrowUpRight className="w-3.5 h-3.5 text-indigo-400" /> : <ArrowDownLeft className="w-3.5 h-3.5 text-blue-400" />}
                          </div>
                          <div className="flex-1 bg-gray-800/60 border border-gray-800 rounded-lg px-3 py-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium text-gray-400">{em.direction === "sent" ? "Email sent" : "Email received"}</span>
                              <span className="text-[10px] text-gray-600">{fmtTime(em.sentAt)}</span>
                            </div>
                            <p className="text-xs text-white mt-0.5">{em.subject}</p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
              }
            </div>
          </div>
        )
      })()}

      {/* Tabs */}
      <div className="flex items-center gap-1 mb-6 border-b border-gray-800">
        {TABS.map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors",
              tab === t ? "border-indigo-500 text-white" : "border-transparent text-gray-500 hover:text-gray-300",
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {/* ── Tab: Timeline ─────────────────────────────────────────────────── */}
      {tab === "Timeline" && (
        <div className="space-y-4">
          {/* Quick action bar */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => { setAddingActivity(true); setAddingNote(false) }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-sm text-gray-300 rounded-lg transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-yellow-400" /> Log Interaction
            </button>
            <button
              onClick={() => { setAddingNote(true); setAddingActivity(false) }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-sm text-gray-300 rounded-lg transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-blue-400" /> Add Note
            </button>
            <button
              onClick={() => {
                const c = company.contacts.find(ct => ct.email) ?? company.contacts[0]
                setComposeEmail({ toEmail: c?.email ?? "", contactId: c?.id, contactName: c?.name })
                setComposeSubject(""); setComposeBody("")
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-sm text-gray-300 rounded-lg transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-indigo-400" /> Send Email
            </button>
          </div>

          {/* Log Interaction form */}
          {addingActivity && (
            <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 space-y-3">
              <p className="text-sm font-medium text-white">Log Interaction</p>
              <div className="grid grid-cols-2 gap-3">
                <select value={actForm.activityType} onChange={e => setActForm(f => ({ ...f, activityType: e.target.value }))}
                  className="col-span-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                  {["CALL_ATTEMPTED","CALL_CONNECTED","MEETING_HELD","LINKEDIN_MESSAGE","LINKEDIN_VIEW","DEMO_COMPLETED","OTHER"].map(t =>
                    <option key={t} value={t}>{t === "OTHER" ? "Other…" : t.replace(/_/g, " ")}</option>)}
                </select>
                {actForm.activityType === "OTHER" && (
                  <input
                    placeholder="Describe interaction type (e.g. LinkedIn message, Text, In-person) *"
                    value={actForm.otherDescription}
                    onChange={e => setActForm(f => ({ ...f, otherDescription: e.target.value }))}
                    className="col-span-2 px-3 py-2 bg-gray-800 border border-indigo-600 rounded-lg text-sm text-white placeholder-gray-600 focus:outline-none focus:border-indigo-400"
                  />
                )}
                {company.contacts.length > 0 && (
                  <select value={actForm.contactId} onChange={e => setActForm(f => ({ ...f, contactId: e.target.value }))}
                    className="col-span-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                    <option value="">No specific contact</option>
                    {company.contacts.map(c => <option key={c.id} value={c.id}>{c.name}{c.title ? ` · ${c.title}` : ""}</option>)}
                  </select>
                )}
                <input placeholder="Outcome (e.g. Left voicemail)" value={actForm.outcome} onChange={e => setActForm(f => ({ ...f, outcome: e.target.value }))}
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 focus:outline-none focus:border-indigo-500" />
                <input type="number" placeholder="Duration (mins)" value={actForm.durationMinutes} onChange={e => setActForm(f => ({ ...f, durationMinutes: e.target.value }))}
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 focus:outline-none focus:border-indigo-500" />
                <textarea placeholder="Notes…" value={actForm.notes} onChange={e => setActForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                  className="col-span-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 resize-none focus:outline-none focus:border-indigo-500" />
              </div>

              {/* Optional follow-up scheduling */}
              <div className="border-t border-gray-800 pt-3 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={actForm.scheduleFollowUp}
                    onChange={e => setActForm(f => ({ ...f, scheduleFollowUp: e.target.checked }))}
                    className="rounded border-gray-600 bg-gray-800 text-indigo-500 focus:ring-indigo-500"
                  />
                  <span className="text-sm text-gray-400">Schedule a follow-up</span>
                </label>
                {actForm.scheduleFollowUp && (
                  <div className="grid grid-cols-2 gap-3">
                    <select value={actForm.followUpType} onChange={e => setActForm(f => ({ ...f, followUpType: e.target.value }))}
                      className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                      {["call","email","linkedin","proposal","other"].map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                    <input type="date" value={actForm.followUpDue} onChange={e => setActForm(f => ({ ...f, followUpDue: e.target.value }))}
                      className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500" />
                  </div>
                )}
              </div>

              {activityError && <p className="text-xs text-red-400">{activityError}</p>}
              <div className="flex gap-2">
                <button onClick={logActivity} disabled={savingActivity}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
                  {savingActivity ? "Saving…" : "Save"}
                </button>
                <button onClick={() => { setAddingActivity(false); setActivityError(null) }} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
              </div>
            </div>
          )}

          {/* Add Note form */}
          {addingNote && (
            <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 space-y-3">
              <p className="text-sm font-medium text-white">Add Note</p>
              <textarea value={noteText} onChange={e => setNoteText(e.target.value)} rows={3} placeholder="Note…"
                className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 resize-none focus:outline-none focus:border-indigo-500" />
              <div className="flex gap-2">
                <button onClick={saveNote} disabled={savingNote || !noteText.trim()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
                  Save Note
                </button>
                <button onClick={() => { setAddingNote(false); setNoteText("") }} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
              </div>
            </div>
          )}

          {/* Contact filter */}
          {company.contacts.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500">Filter:</span>
              <select
                value={timelineContactFilter}
                onChange={e => setTimelineContactFilter(e.target.value)}
                className="px-2 py-1 bg-gray-800 border border-gray-700 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">All company activity</option>
                {company.contacts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {timelineContactFilter && (
                <span className="text-[10px] text-gray-600">Notes hidden — they are company-level only</span>
              )}
            </div>
          )}

          {/* Timeline feed */}
          {timeline.length === 0 ? (
            <p className="text-gray-600 text-sm py-8 text-center">
              {timelineContactFilter
                ? "No activity recorded for this contact yet."
                : "No activity yet. Log a call, send an email, or add a note above."}
            </p>
          ) : (
            <div className="space-y-2">
              {timeline.map((item, i) => {
                if (item.type === "note") {
                  return (
                    <div key={`note-${item.data.id}`} className="flex gap-3">
                      <div className="w-8 h-8 rounded-full bg-gray-800 flex items-center justify-center text-sm shrink-0 mt-0.5">📝</div>
                      <div className="flex-1 bg-gray-900 border border-gray-800 rounded-xl px-4 py-3">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs text-gray-500">Note · {fmtTime((item.data as Note).createdAt)}</span>
                        </div>
                        <p className="text-sm text-gray-300 whitespace-pre-wrap">{(item.data as Note).noteText}</p>
                      </div>
                    </div>
                  )
                }
                if (item.type === "activity") {
                  const act = item.data as Activity
                  const { icon, color } = ACTIVITY_ICONS[act.activityType] ?? { icon: "📋", color: "text-gray-400" }
                  return (
                    <div key={`act-${act.id}-${i}`} className="flex gap-3">
                      <div className="w-8 h-8 rounded-full bg-gray-800 flex items-center justify-center text-sm shrink-0 mt-0.5">{icon}</div>
                      <div className="flex-1 bg-gray-900 border border-gray-800 rounded-xl px-4 py-3">
                        <div className="flex items-center justify-between mb-0.5 flex-wrap gap-2">
                          <span className={cn("text-xs font-medium", color)}>
                            {act.activityType === "OTHER"
                              ? (act.subject ?? "Other")
                              : act.activityType.replace(/_/g, " ")}
                          </span>
                          <span className="text-xs text-gray-600">{fmtTime(act.occurredAt)} · {act.salesUser?.name ?? "unknown"}</span>
                        </div>
                        {act.activityType !== "OTHER" && act.subject && <p className="text-sm font-medium text-white">{act.subject}</p>}
                        {act.outcome && <p className="text-xs text-gray-400 mt-0.5">Outcome: {act.outcome}</p>}
                        {act.notes   && <p className="text-sm text-gray-400 mt-1 whitespace-pre-wrap">{act.notes}</p>}
                        {act.durationMinutes && <p className="text-xs text-gray-600 mt-0.5">{act.durationMinutes} min</p>}
                        {act.contact && <p className="text-xs text-indigo-400 mt-0.5">With {act.contact.name}</p>}
                      </div>
                    </div>
                  )
                }
                // email
                const em = item.data as Email
                return (
                  <div key={`email-${em.id}`} className="flex gap-3">
                    <div className={cn("w-8 h-8 rounded-full flex items-center justify-center text-sm shrink-0 mt-0.5", em.direction === "sent" ? "bg-indigo-900/40" : "bg-blue-900/40")}>
                      {em.direction === "sent" ? <ArrowUpRight className="w-4 h-4 text-indigo-400" /> : <ArrowDownLeft className="w-4 h-4 text-blue-400" />}
                    </div>
                    <div className="flex-1 bg-gray-900 border border-gray-800 rounded-xl px-4 py-3">
                      <div className="flex items-center justify-between mb-0.5 flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-gray-400">{em.direction === "sent" ? "Email sent" : "Email received"}</span>
                          {em.sentiment && (
                            <span className={cn("text-[10px] px-1.5 py-0.5 rounded-full font-medium", em.sentiment === "positive" ? "bg-emerald-900/40 text-emerald-400" : em.sentiment === "negative" ? "bg-red-900/30 text-red-400" : "bg-gray-800 text-gray-500")}>
                              {em.sentiment}
                            </span>
                          )}
                          {em.openedAt && <span className="text-[10px] text-emerald-400 flex items-center gap-0.5"><Eye className="w-2.5 h-2.5" />opened</span>}
                        </div>
                        <span className="text-xs text-gray-600">{fmtTime(em.sentAt)}</span>
                      </div>
                      <p className="text-sm font-medium text-white">{em.subject}</p>
                      {em.contact && <p className="text-xs text-indigo-400 mt-0.5">With {em.contact.name}</p>}
                      <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{em.bodyText.slice(0, 150)}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Tab: Contacts ──────────────────────────────────────────────────── */}
      {tab === "Contacts" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-gray-400">{company.contacts.length} contact{company.contacts.length !== 1 ? "s" : ""}</p>
            <button onClick={() => setAddingContact(v => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors">
              <Plus className="w-3.5 h-3.5" /> Add Contact
            </button>
          </div>

          {addingContact && (
            <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 space-y-3">
              <p className="text-sm font-medium text-white">New Contact</p>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { placeholder: "Full name *", key: "name" },
                  { placeholder: "Job title",   key: "title" },
                  { placeholder: "Email",        key: "email" },
                  { placeholder: "Phone",        key: "phone" },
                  { placeholder: "Mobile",       key: "mobile" },
                  { placeholder: "LinkedIn URL", key: "linkedinUrl" },
                ].map(f => (
                  <input key={f.key} placeholder={f.placeholder}
                    value={(contactForm as unknown as Record<string, string>)[f.key] ?? ""}
                    onChange={e => setContactForm(fc => ({ ...fc, [f.key]: e.target.value }))}
                    className="col-span-2 md:col-span-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 focus:outline-none focus:border-indigo-500" />
                ))}
                <div className="col-span-2 flex items-center gap-4">
                  <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
                    <input type="checkbox" checked={contactForm.isDecisionMaker}
                      onChange={e => setContactForm(f => ({ ...f, isDecisionMaker: e.target.checked }))}
                      className="accent-indigo-500" />
                    Decision maker
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
                    <input type="checkbox" checked={contactForm.isPrimaryContact}
                      onChange={e => setContactForm(f => ({ ...f, isPrimaryContact: e.target.checked }))}
                      className="accent-indigo-500" />
                    Primary contact
                  </label>
                </div>
              </div>
              <div className="flex gap-2">
                <button onClick={createContact} disabled={savingContact || !contactForm.name.trim()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
                  Add
                </button>
                <button onClick={() => setAddingContact(false)} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {company.contacts.length === 0 && !addingContact && (
              <p className="text-gray-600 text-sm py-8 text-center">No contacts yet. Add the people you're working with at this company.</p>
            )}
            {company.contacts.map(c => (
              <div key={c.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                <div
                  className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-800/40 transition-colors"
                  onClick={() => setExpandedContactId(id => id === c.id ? null : c.id)}
                >
                  <div className="w-9 h-9 rounded-full bg-indigo-900/40 flex items-center justify-center text-sm font-bold text-indigo-300 shrink-0">
                    {c.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-white text-sm">{c.name}</span>
                      {c.isPrimaryContact
                        ? <span className="text-[10px] bg-indigo-900/40 text-indigo-300 px-1.5 py-0.5 rounded-full">Primary</span>
                        : <span className="text-[10px] bg-gray-800 text-gray-500 px-1.5 py-0.5 rounded-full">Secondary</span>
                      }
                      {c.isDecisionMaker  && <span className="text-[10px] bg-yellow-900/40 text-yellow-400 px-1.5 py-0.5 rounded-full flex items-center gap-0.5"><Star className="w-2.5 h-2.5" />DM</span>}
                      {c.isChampion       && <span className="text-[10px] bg-green-900/40  text-green-400  px-1.5 py-0.5 rounded-full flex items-center gap-0.5"><Shield className="w-2.5 h-2.5" />Champion</span>}
                      {c.assignedTo && <span className="text-[10px] bg-gray-800 text-gray-500 px-1.5 py-0.5 rounded-full">→ {c.assignedTo.name}</span>}
                    </div>
                    <p className="text-xs text-gray-500 truncate">{[c.title, c.email].filter(Boolean).join(" · ")}</p>
                  </div>
                  {!c.isPrimaryContact && (
                    <button
                      onClick={e => { e.stopPropagation(); void setPrimaryContact(c.id) }}
                      className="text-xs text-gray-500 hover:text-indigo-300 px-2 py-0.5 rounded transition-colors shrink-0"
                    >Set Primary</button>
                  )}
                  <button
                    onClick={e => { e.stopPropagation(); setSelectedContactId(c.id) }}
                    className="text-xs text-indigo-400 hover:text-indigo-300 px-2 py-0.5 rounded transition-colors shrink-0"
                  >History</button>
                  {expandedContactId === c.id ? <ChevronUp className="w-4 h-4 text-gray-600" /> : <ChevronDown className="w-4 h-4 text-gray-600" />}
                </div>
                {expandedContactId === c.id && (
                  <div className="px-4 pb-4 pt-1 border-t border-gray-800 grid grid-cols-2 gap-3 text-sm">
                    {c.email && (
                      <div>
                        <p className="text-xs text-gray-600 mb-0.5">Email</p>
                        <button onClick={() => { setComposeEmail({ toEmail: c.email!, contactId: c.id, contactName: c.name }); setComposeSubject(""); setComposeBody("") }} className="text-indigo-400 hover:underline text-sm">{c.email}</button>
                      </div>
                    )}
                    {c.phone && (
                      <div>
                        <p className="text-xs text-gray-600 mb-0.5">Phone</p>
                        <p className="text-gray-300">{c.phone}</p>
                      </div>
                    )}
                    {c.mobile && (
                      <div>
                        <p className="text-xs text-gray-600 mb-0.5">Mobile</p>
                        <p className="text-gray-300">{c.mobile}</p>
                      </div>
                    )}
                    {c.linkedinUrl && (
                      <div>
                        <p className="text-xs text-gray-600 mb-0.5">LinkedIn</p>
                        <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline flex items-center gap-1">
                          <Link2 className="w-3 h-3" /> Profile
                        </a>
                      </div>
                    )}
                    {c.department && (
                      <div>
                        <p className="text-xs text-gray-600 mb-0.5">Department</p>
                        <p className="text-gray-300">{c.department}</p>
                      </div>
                    )}
                    {c.jobLevel && (
                      <div>
                        <p className="text-xs text-gray-600 mb-0.5">Level</p>
                        <p className="text-gray-300">{c.jobLevel.replace(/_/g, " ")}</p>
                      </div>
                    )}
                    {c.notes && (
                      <div className="col-span-2">
                        <p className="text-xs text-gray-600 mb-0.5">Notes</p>
                        <p className="text-gray-400 whitespace-pre-wrap">{c.notes}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Tab: Opportunities ─────────────────────────────────────────────── */}
      {tab === "Opportunities" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-gray-400">{company.opportunities.length} opportunit{company.opportunities.length !== 1 ? "ies" : "y"}</p>
            <Link
              href={`/sales/opportunities/new?company=${encodeURIComponent(company.companyName)}`}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> New Opportunity
            </Link>
          </div>
          {company.opportunities.length === 0 ? (
            <p className="text-gray-600 text-sm py-8 text-center">No opportunities yet.</p>
          ) : (
            <div className="space-y-3">
              {company.opportunities.map(opp => (
                <Link key={opp.id} href={`/sales/opportunities/${opp.id}`}
                  className="block bg-gray-900 border border-gray-800 hover:border-indigo-800/40 rounded-xl p-4 transition-colors">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <p className="font-medium text-white">{opp.title}</p>
                      {opp.contact && <p className="text-xs text-gray-500 mt-0.5">{opp.contact.name}{opp.contact.title ? ` · ${opp.contact.title}` : ""}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {opp.value && <span className="text-sm font-semibold text-yellow-400">${Number(opp.value).toLocaleString()}</span>}
                      <span className={cn("text-xs font-medium px-2 py-0.5 rounded-full", STAGE_STYLES[opp.stage] ?? "text-gray-400 bg-gray-800")}>{opp.stage}</span>
                    </div>
                  </div>
                  {opp.nextStep && (
                    <p className="text-xs text-gray-500 mt-2 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3 text-yellow-500" /> {opp.nextStep}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Tab: Tasks ─────────────────────────────────────────────────────── */}
      {tab === "Tasks" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-gray-400">{openTasks.length} open task{openTasks.length !== 1 ? "s" : ""}</p>
            <button onClick={() => setAddingTask(v => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors">
              <Plus className="w-3.5 h-3.5" /> Add Task
            </button>
          </div>

          {addingTask && (
            <div className="bg-gray-900 border border-gray-700 rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input placeholder="Task title *" value={taskForm.title} onChange={e => setTaskForm(f => ({ ...f, title: e.target.value }))}
                  className="col-span-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 focus:outline-none focus:border-indigo-500" />
                <select value={taskForm.taskType} onChange={e => setTaskForm(f => ({ ...f, taskType: e.target.value }))}
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                  {["call","email","linkedin","proposal","contract","other"].map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <input type="date" value={taskForm.dueAt} onChange={e => setTaskForm(f => ({ ...f, dueAt: e.target.value }))}
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500"
                  placeholder="Due date" />
                {company.contacts.length > 0 && (
                  <select value={taskForm.contactId} onChange={e => setTaskForm(f => ({ ...f, contactId: e.target.value }))}
                    className="col-span-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                    <option value="">No specific contact</option>
                    {company.contacts.map(c => <option key={c.id} value={c.id}>{c.name}{c.title ? ` · ${c.title}` : ""}</option>)}
                  </select>
                )}
                {isManager && salesUsers.length > 0 && (
                  <select value={taskForm.assignedToId} onChange={e => setTaskForm(f => ({ ...f, assignedToId: e.target.value }))}
                    className="col-span-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                    <option value="">Assign to rep…</option>
                    {salesUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                )}
                <textarea placeholder="Notes (optional)" value={taskForm.notes} onChange={e => setTaskForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                  className="col-span-2 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-600 resize-none focus:outline-none focus:border-indigo-500" />
              </div>
              {taskError && <p className="text-xs text-red-400">{taskError}</p>}
              <div className="flex gap-2">
                <button onClick={createTask} disabled={savingTask || !taskForm.title.trim() || (isManager && !taskForm.assignedToId)}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">Add Task</button>
                <button onClick={() => { setAddingTask(false); setTaskError(null) }} className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {company.tasks.length === 0 && (
              <p className="text-gray-600 text-sm py-8 text-center">No tasks yet.</p>
            )}
            {company.tasks.map(t => {
              const overdue = !t.completedAt && t.dueAt && new Date(t.dueAt) < now
              return (
                <div key={t.id} className={cn("flex items-start gap-3 bg-gray-900 border rounded-xl p-3 transition-colors", overdue ? "border-red-800/40" : "border-gray-800", t.completedAt && "opacity-50")}>
                  <button
                    onClick={() => !t.completedAt && completeTask(t.id)}
                    disabled={!!t.completedAt || completingTask === t.id}
                    className="mt-0.5 shrink-0"
                  >
                    {t.completedAt
                      ? <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      : <Circle className={cn("w-5 h-5", overdue ? "text-red-500" : "text-gray-600 hover:text-indigo-400")} />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className={cn("text-sm font-medium", t.completedAt ? "line-through text-gray-600" : "text-white")}>{t.title}</p>
                    <p className="text-xs text-gray-600 mt-0.5">
                      {t.taskType} · {t.priority} priority
                      {t.dueAt && ` · due ${fmtDate(t.dueAt)}`}
                      {t.assignedTo && ` · ${t.assignedTo.name}`}
                      {t.contact && ` · re: ${t.contact.name}`}
                    </p>
                    {t.notes && <p className="text-xs text-gray-600 italic mt-0.5">{t.notes}</p>}
                  </div>
                  {t.completedAt && (
                    <button onClick={() => reopenTask(t.id)} disabled={completingTask === t.id}
                      className="shrink-0 text-xs text-gray-600 hover:text-indigo-400 disabled:opacity-50 transition-colors">
                      Reopen
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Tab: Profile ───────────────────────────────────────────────────── */}
      {/* ── Tab: Demo Engagement ──────────────────────────────────────────── */}
      {tab === "Demo" && (
        <div className="space-y-4">
          {demoLoading && (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-5 h-5 text-gray-500 animate-spin" />
            </div>
          )}
          {!demoLoading && demoData && demoData.sessions.length === 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-8 text-center">
              <MousePointerClick className="w-8 h-8 text-gray-700 mx-auto mb-3" />
              <p className="text-sm text-gray-400 font-medium">No demo sessions yet</p>
              <p className="text-xs text-gray-600 mt-1">
                Send a tracked demo link from the email composer to start measuring engagement.
              </p>
            </div>
          )}
          {!demoLoading && demoData && demoData.sessions.length > 0 && (
            <>
              {/* Summary row */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-center">
                  <p className="text-2xl font-bold text-white">{demoData.linkCount}</p>
                  <p className="text-xs text-gray-500 mt-0.5">Links sent</p>
                </div>
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-center">
                  <p className="text-2xl font-bold text-white">{demoData.totalVisits}</p>
                  <p className="text-xs text-gray-500 mt-0.5">Sessions</p>
                </div>
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-center">
                  <p className="text-2xl font-bold text-white">
                    {demoData.sessions.filter(s => s.enteredTour).length}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">Toured</p>
                </div>
              </div>

              {/* Session list */}
              <div className="space-y-2">
                {demoData.sessions.map(session => (
                  <DemoSessionCard
                    key={session.sessionId}
                    session={session}
                    expanded={expandedSession === session.sessionId}
                    onToggle={() => setExpandedSession(
                      expandedSession === session.sessionId ? null : session.sessionId
                    )}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {tab === "Profile" && (
        <div className="space-y-6 max-w-2xl">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-gray-300">Company Profile</p>
            {!editingProfile ? (
              <button onClick={() => setEditingProfile(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 text-sm text-gray-300 rounded-lg transition-colors">
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
            ) : (
              <div className="flex gap-2">
                <button onClick={saveProfile} disabled={saving}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors">
                  <Save className="w-3.5 h-3.5" /> Save
                </button>
                <button onClick={() => setEditingProfile(false)} className="px-3 py-1.5 text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
              </div>
            )}
          </div>

          <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
            {editingProfile ? (
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Company name", key: "companyName", span: 2 },
                  { label: "Website",      key: "website"           },
                  { label: "Phone",        key: "phone"             },
                  { label: "Industry",     key: "industry"          },
                  { label: "City",         key: "headquartersCity"  },
                  { label: "State",        key: "headquartersState" },
                  { label: "LinkedIn URL", key: "linkedinUrl", span: 2 },
                  { label: "Product interest", key: "productInterest", span: 2 },
                ].map(f => (
                  <div key={f.key} className={f.span === 2 ? "col-span-2" : ""}>
                    <label className="block text-xs text-gray-500 mb-1">{f.label}</label>
                    <input
                      value={(profileDraft as Record<string, string>)[f.key] ?? ""}
                      onChange={e => setProfileDraft(d => ({ ...d, [f.key]: e.target.value }))}
                      className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                ))}
                <div className="col-span-2">
                  <label className="block text-xs text-gray-500 mb-1">Description</label>
                  <textarea value={profileDraft.description} onChange={e => setProfileDraft(d => ({ ...d, description: e.target.value }))} rows={3}
                    className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white resize-none focus:outline-none focus:border-indigo-500" />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Status</label>
                  <select value={profileDraft.currentCrmStatus} onChange={e => setProfileDraft(d => ({ ...d, currentCrmStatus: e.target.value }))}
                    className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                    {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                {isManager && (
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Assigned Rep</label>
                    <select value={profileDraft.assignedToId} onChange={e => setProfileDraft(d => ({ ...d, assignedToId: e.target.value }))}
                      className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white focus:outline-none focus:border-indigo-500">
                      <option value="">Unassigned</option>
                      {salesUsers.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <dl className="grid grid-cols-2 gap-4 text-sm">
                {[
                  { label: "Website",    value: company.website,                        link: true },
                  { label: "Phone",      value: company.phone                                      },
                  { label: "Industry",   value: company.industry                                   },
                  { label: "Location",   value: [company.headquartersCity, company.headquartersState].filter(Boolean).join(", ") || null },
                  { label: "LinkedIn",   value: company.linkedinUrl,                    link: true },
                  { label: "Employees",  value: company.employeeCountMin != null ? `${company.employeeCountMin}${company.employeeCountMax ? `–${company.employeeCountMax}` : "+"}` : null },
                  { label: "Product interest", value: company.productInterest                      },
                  { label: "Assigned to",value: company.assignedTo?.name                           },
                ].map(f => (
                  <div key={f.label} className={f.label === "Description" ? "col-span-2" : ""}>
                    <dt className="text-xs text-gray-600 mb-0.5">{f.label}</dt>
                    <dd>
                      {f.value
                        ? (f.link
                            ? <a href={f.value.startsWith("http") ? f.value : `https://${f.value}`} target="_blank" rel="noreferrer" className="text-indigo-400 hover:underline flex items-center gap-1 truncate"><ExternalLink className="w-3 h-3 shrink-0" />{f.value}</a>
                            : <span className="text-gray-200">{f.value}</span>)
                        : <span className="text-gray-600">—</span>}
                    </dd>
                  </div>
                ))}
                {company.description && (
                  <div className="col-span-2">
                    <dt className="text-xs text-gray-600 mb-0.5">Description</dt>
                    <dd className="text-gray-300 whitespace-pre-wrap">{company.description}</dd>
                  </div>
                )}
                {company.researchSummary && (
                  <div className="col-span-2">
                    <dt className="text-xs text-gray-600 mb-0.5">AI Research Summary</dt>
                    <dd className="text-gray-400 whitespace-pre-wrap text-xs leading-relaxed">{company.researchSummary}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          {/* AI insights */}
          {(company.operationalPainPoints || company.relayFitReasons || company.suggestedOutreachAngle) && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">AI Research Insights</p>
              {company.operationalPainPoints && (
                <div>
                  <p className="text-xs text-gray-600 mb-1">Operational Pain Points</p>
                  <p className="text-sm text-gray-400 whitespace-pre-wrap">{company.operationalPainPoints}</p>
                </div>
              )}
              {company.relayFitReasons && (
                <div>
                  <p className="text-xs text-gray-600 mb-1">Why Relay Fits</p>
                  <p className="text-sm text-gray-400 whitespace-pre-wrap">{company.relayFitReasons}</p>
                </div>
              )}
              {company.suggestedOutreachAngle && (
                <div>
                  <p className="text-xs text-gray-600 mb-1">Suggested Angle</p>
                  <p className="text-sm text-gray-400 whitespace-pre-wrap">{company.suggestedOutreachAngle}</p>
                </div>
              )}
            </div>
          )}

          {/* Customer subscription info */}
          {company.demoCalls.some(d => d.organization) && (() => {
            const org = company.demoCalls.find(d => d.organization)?.organization!
            return (
              <div className="bg-teal-950/40 border border-teal-800/50 rounded-xl p-4 space-y-2">
                <p className="text-xs font-semibold text-teal-400 uppercase tracking-wider">Customer Account</p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div>
                    <dt className="text-xs text-gray-600 mb-0.5">Organization</dt>
                    <dd className="text-sm text-gray-200">{org.name}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-gray-600 mb-0.5">Subscription</dt>
                    <dd className="text-sm text-gray-200 capitalize">{org.subscriptionStatus ?? "—"}</dd>
                  </div>
                  {org.productLine && (
                    <div>
                      <dt className="text-xs text-gray-600 mb-0.5">Product</dt>
                      <dd className="text-sm text-gray-200">{org.productLine.replace(/_/g, " ")}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-xs text-gray-600 mb-0.5">Customer Since</dt>
                    <dd className="text-sm text-gray-200">{new Date(org.createdAt).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</dd>
                  </div>
                </dl>
              </div>
            )
          })()}
        </div>
      )}
    </div>

      {/* ── Compose email modal ────────────────────────────────────────────────── */}
      {composeEmail && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-800">
              <h2 className="text-sm font-semibold text-white">Compose Email</h2>
              <button onClick={() => setComposeEmail(null)} className="text-gray-500 hover:text-white transition-colors"><X className="w-4 h-4" /></button>
            </div>
            <div className="px-5 py-3 space-y-2 border-b border-gray-800">
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-500 w-10 shrink-0">To</span>
                <input value={composeEmail.toEmail} readOnly className="flex-1 bg-transparent text-sm text-indigo-300 outline-none" />
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-gray-500 w-10 shrink-0">Subject</span>
                <input
                  value={composeSubject}
                  onChange={e => setComposeSubject(e.target.value)}
                  placeholder="Subject"
                  className="flex-1 bg-transparent text-sm text-white outline-none placeholder-gray-600"
                  autoFocus
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3">
              <textarea
                value={composeBody}
                onChange={e => setComposeBody(e.target.value)}
                placeholder="Write your message here…"
                rows={8}
                className="w-full bg-transparent text-sm text-gray-200 outline-none resize-none leading-relaxed placeholder-gray-600"
              />
            </div>
            <div className="px-5 py-3 border-t border-gray-800 flex items-center gap-3">
              {composeError && <p className="text-xs text-red-400 flex-1">{composeError}</p>}
              {!composeError && <span className="flex-1 text-xs text-gray-600">To: {composeEmail.toEmail}</span>}
              <button onClick={() => setComposeEmail(null)} className="text-xs text-gray-500 hover:text-gray-300 px-3 py-1.5">Cancel</button>
              <button
                onClick={sendComposedEmail}
                disabled={sendingEmail || !composeSubject.trim() || !composeBody.trim()}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingEmail ? "Sending…" : "Send"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete contact confirmation ────────────────────────────────────────── */}
      {deletingContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-gray-900 border border-red-800/50 rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <Trash2 className="w-5 h-5 text-red-400 mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold text-white">Delete {deletingContact.name}?</p>
                <p className="text-sm text-gray-400 mt-1">
                  This permanently removes the contact record. Historical emails, logged interactions, and tasks
                  linked to this contact <span className="text-white">will be retained</span> but will
                  no longer be associated with this person by name.
                </p>
                <p className="text-xs text-yellow-500/80 mt-2">This action cannot be undone.</p>
              </div>
            </div>
            {deleteContactError && <p className="text-xs text-red-400">{deleteContactError}</p>}
            <div className="flex justify-end gap-3 pt-1">
              <button onClick={() => { setDeletingContact(null); setDeleteContactError(null) }}
                className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors">Cancel</button>
              <button onClick={() => deleteContact(deletingContact.id)}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white text-sm font-medium rounded-lg transition-colors">
                Delete Contact
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Onboarding Handoff Modal ──────────────────────────────────────── */}
      {showHandoffModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
          onClick={() => setShowHandoffModal(false)}
        >
          <div
            className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
              <div>
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <PackageCheck className="w-4 h-4 text-emerald-400" />
                  Request White-Glove Onboarding
                </h2>
                <p className="text-sm text-gray-500 mt-0.5">{company.companyName}</p>
              </div>
              <button
                onClick={() => setShowHandoffModal(false)}
                className="text-gray-500 hover:text-white transition-colors p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal body */}
            <div className="px-6 py-5 space-y-4">

              {/* Rejection reason (re-submit flow) */}
              {handoff?.status === "rejected" && handoff.rejectionReason && (
                <div className="bg-red-900/20 border border-red-700/40 rounded-lg px-4 py-3">
                  <p className="text-xs font-semibold text-red-400 mb-1">Previous rejection reason</p>
                  <p className="text-sm text-red-300">{handoff.rejectionReason}</p>
                </div>
              )}

              {/* Company name */}
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Company Name</label>
                <input
                  type="text"
                  value={handoffForm.companyName}
                  onChange={e => setHandoffForm(f => ({ ...f, companyName: e.target.value }))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Contact Name + Email */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">Primary Contact Name</label>
                  <input
                    type="text"
                    value={handoffForm.primaryContactName}
                    onChange={e => setHandoffForm(f => ({ ...f, primaryContactName: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">Contact Email <span className="text-red-400">*</span></label>
                  <input
                    type="email"
                    value={handoffForm.primaryContactEmail}
                    onChange={e => setHandoffForm(f => ({ ...f, primaryContactEmail: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Contact Phone */}
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Contact Phone (optional)</label>
                <input
                  type="tel"
                  value={handoffForm.primaryContactPhone}
                  onChange={e => setHandoffForm(f => ({ ...f, primaryContactPhone: e.target.value }))}
                  placeholder="+1 (555) 000-0000"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Opportunity */}
              {openOppsForHandoff.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">Linked Opportunity</label>
                  <select
                    value={handoffForm.opportunityId}
                    onChange={e => setHandoffForm(f => ({ ...f, opportunityId: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="">None</option>
                    {openOppsForHandoff.map(o => (
                      <option key={o.id} value={o.id}>{o.title}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Plan + Facilities */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">Plan</label>
                  <select
                    value={handoffForm.plan}
                    onChange={e => setHandoffForm(f => ({ ...f, plan: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="essentials">Essentials</option>
                    <option value="professional">Professional</option>
                    <option value="custom">Enterprise / Custom</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-400 mb-1">Est. Facilities</label>
                  <input
                    type="number"
                    min="1"
                    value={handoffForm.estimatedFacilities}
                    onChange={e => setHandoffForm(f => ({ ...f, estimatedFacilities: e.target.value }))}
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Trial Start Date */}
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Trial Start Date (optional)</label>
                <input
                  type="date"
                  value={handoffForm.trialStartDate}
                  onChange={e => setHandoffForm(f => ({ ...f, trialStartDate: e.target.value }))}
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Sales Notes */}
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Sales Notes (optional)</label>
                <textarea
                  value={handoffForm.salesNotes}
                  onChange={e => setHandoffForm(f => ({ ...f, salesNotes: e.target.value }))}
                  rows={3}
                  placeholder="Key context for the onboarding team…"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              {/* Agreement checkbox */}
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={handoffForm.customerAgreementConfirmed}
                  onChange={e => setHandoffForm(f => ({ ...f, customerAgreementConfirmed: e.target.checked }))}
                  className="mt-0.5 accent-emerald-500"
                />
                <span className="text-xs text-gray-400">
                  I confirm the customer has agreed to the Relay terms of service and is ready to begin onboarding.
                </span>
              </label>

              {/* Test onboarding checkbox */}
              <label className="flex items-start gap-3 cursor-pointer border-t border-gray-800 pt-4">
                <input
                  type="checkbox"
                  checked={handoffForm.isTest}
                  onChange={e => setHandoffForm(f => ({ ...f, isTest: e.target.checked }))}
                  className="mt-0.5 accent-amber-500"
                />
                <span className="text-xs text-gray-400">
                  <span className="text-amber-400 font-medium">Test Onboarding</span> — creates a demo organization only. No real customer communications will be sent.
                  {handoffForm.isTest && (
                    <span className="block mt-1 text-amber-500/80">
                      Contact email must contain <code className="text-amber-400">+test</code>, end with <code className="text-amber-400">@example.com</code>, or <code className="text-amber-400">@relay-test.internal</code>.
                    </span>
                  )}
                </span>
              </label>

              {handoffError && (
                <p className="text-sm text-red-400 bg-red-900/20 border border-red-700/40 rounded-lg px-3 py-2">
                  {handoffError}
                </p>
              )}
            </div>

            {/* Modal footer */}
            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-gray-800">
              <button
                onClick={() => setShowHandoffModal(false)}
                className="px-4 py-2 text-sm text-gray-400 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={submitHandoff}
                disabled={handoffSubmitting || !handoffForm.customerAgreementConfirmed}
                className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium rounded-lg transition-colors"
              >
                {handoffSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <PackageCheck className="w-4 h-4" />
                )}
                {handoff?.status === "rejected" ? "Re-submit Request" : "Submit Request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ─── Demo Session Card ────────────────────────────────────────────────────────

function fmtDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}

const EVENT_LABELS: Record<string, string> = {
  page_viewed:          "Page viewed",
  returned_visit:       "Return visit",
  pricing_viewed:       "Viewed pricing",
  tour_started:         "Started tour",
  tour_step_completed:  "Tour step",
  tour_completed:       "Completed tour",
  demo_requested:       "Requested demo",
  trial_started:        "Started trial",
  link_clicked:         "Link clicked",
}

function DemoSessionCard({
  session,
  expanded,
  onToggle,
}: {
  session:  DemoSession
  expanded: boolean
  onToggle: () => void
}) {
  const date = new Date(session.firstEventAt)
  const dateStr = date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
  const timeStr = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
      <button
        onClick={onToggle}
        className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-gray-800/50 transition-colors"
      >
        {/* Left: date + badge */}
        <div className="shrink-0 w-8 h-8 rounded-lg bg-blue-900/40 flex items-center justify-center mt-0.5">
          <MousePointerClick className="w-4 h-4 text-blue-400" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-white">{dateStr} · {timeStr}</span>
            {session.contactName && (
              <span className="text-[11px] text-gray-500">for {session.contactName}</span>
            )}
            {session.salesUserName && (
              <span className="text-[11px] text-gray-600">· via {session.salesUserName}</span>
            )}
          </div>

          {/* Signal row */}
          <div className="flex items-center gap-3 mt-1.5 flex-wrap">
            {session.industrySelected && (
              <span className="inline-flex items-center gap-1 text-[11px] bg-gray-800 text-gray-300 px-2 py-0.5 rounded-full">
                {session.industrySelected}
              </span>
            )}
            {session.enteredTour && (
              <span className="inline-flex items-center gap-1 text-[11px] bg-indigo-900/40 text-indigo-300 px-2 py-0.5 rounded-full">
                Tour entered
              </span>
            )}
            {session.tourStepsReached > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                <Award className="w-3 h-3" />
                {session.tourStepsReached} step{session.tourStepsReached !== 1 ? "s" : ""}
              </span>
            )}
            {session.totalActiveSeconds > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                <Clock className="w-3 h-3" />
                {fmtDuration(session.totalActiveSeconds)} active
              </span>
            )}
            {session.requestedDemo && (
              <span className="inline-flex items-center gap-1 text-[11px] bg-emerald-900/40 text-emerald-300 px-2 py-0.5 rounded-full">
                Demo requested
              </span>
            )}
            {session.startedTrial && (
              <span className="inline-flex items-center gap-1 text-[11px] bg-purple-900/40 text-purple-300 px-2 py-0.5 rounded-full">
                Trial started
              </span>
            )}
          </div>
        </div>

        <ChevronRight className={cn(
          "w-4 h-4 text-gray-600 shrink-0 mt-1 transition-transform",
          expanded && "rotate-90",
        )} />
      </button>

      {expanded && (
        <div className="border-t border-gray-800 px-4 py-3">
          <p className="text-[11px] text-gray-500 uppercase tracking-wide mb-2">Event timeline</p>
          <div className="space-y-1.5">
            {session.events.map(evt => {
              const evtDate = new Date(evt.createdAt)
              const evtTime = evtDate.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })
              const data = evt.eventData
              const stepNum = typeof data.step === "number" ? data.step : null
              const label = EVENT_LABELS[evt.eventType] ?? evt.eventType
              return (
                <div key={evt.id} className="flex items-baseline gap-2 text-xs">
                  <span className="text-gray-600 shrink-0 w-20 text-right">{evtTime}</span>
                  <span className="text-gray-400">
                    {label}
                    {stepNum !== null ? ` #${stepNum}` : ""}
                    {evt.activeTimeSeconds > 0 ? ` · ${fmtDuration(evt.activeTimeSeconds)} active` : ""}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
