import { randomInt } from "node:crypto";
import type { Client } from "@libsql/client";
import { isoSeconds } from "./session.js";

/** Shared constants + helpers for Digital Cost Sharing. */

export const COST_SHARING_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "requires_correction",
  "resubmitted",
  "approved",
  "rejected",
] as const;

export type CostSharingStatus = (typeof COST_SHARING_STATUSES)[number];

export const REVIEW_ACTIONS = [
  "submitted_for_review",
  "approved",
  "rejected",
  "requested_correction",
  "resubmitted",
] as const;

export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

const TRACKING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateCostSharingTrackingNumber(): string {
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += TRACKING_ALPHABET[randomInt(0, TRACKING_ALPHABET.length)];
  }
  return `CSF-${new Date().getUTCFullYear()}-${suffix}`;
}

export interface CostSharingSettings {
  allowDraftEditing: boolean;
  maxFileSizeMB: number;
  allowedFileTypes: string;
  requireDeclaration: boolean;
}

export async function getCostSharingSettings(db: Client): Promise<CostSharingSettings> {
  const r = await db.execute({ sql: "SELECT * FROM cost_sharing_settings WHERE id = 1" });
  if (r.rows.length === 0) {
    return {
      allowDraftEditing: true,
      maxFileSizeMB: 10,
      allowedFileTypes: "application/pdf,image/jpeg,image/png",
      requireDeclaration: true,
    };
  }
  const row = r.rows[0];
  return {
    allowDraftEditing: Number(row.allow_draft_editing) === 1,
    maxFileSizeMB: Number(row.max_file_size_mb),
    allowedFileTypes: String(row.allowed_file_types),
    requireDeclaration: Number(row.require_declaration) === 1,
  };
}

export interface CostSharingForm {
  id: number;
  trackingNumber: string;
  studentRef: number;
  // Section A
  fullName: string;
  studentId: string;
  department: string;
  academicYear: string;
  universityEmail: string;
  // Section B
  dateOfBirth: string | null;
  gender: string | null;
  nationality: string | null;
  maritalStatus: string | null;
  phoneNumber: string | null;
  homeAddress: string | null;
  // Section C
  fatherName: string | null;
  fatherOccupation: string | null;
  fatherPhone: string | null;
  fatherEmail: string | null;
  motherName: string | null;
  motherOccupation: string | null;
  motherPhone: string | null;
  motherEmail: string | null;
  guardianName: string | null;
  guardianRelationship: string | null;
  guardianPhone: string | null;
  guardianEmail: string | null;
  familyAddress: string | null;
  familySize: number | null;
  dependentsCount: number | null;
  // Section D
  familyIncomeRange: string | null;
  otherIncomeSources: string | null;
  assetsOwned: string | null;
  // Section E
  programType: string | null;
  tuitionCategory: string | null;
  contributionAmount: number | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  // Section F
  documentsJson: string | null;
  // Section G
  declarationConfirmed: boolean;
  declarationAt: string | null;
  // Workflow
  status: CostSharingStatus;
  reviewerRef: number | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  approvedAt: string | null;
}

const FORM_COLUMNS = `
  id, tracking_number, student_ref,
  full_name, student_id, department, academic_year, university_email,
  date_of_birth, gender, nationality, marital_status, phone_number, home_address,
  father_name, father_occupation, father_phone, father_email,
  mother_name, mother_occupation, mother_phone, mother_email,
  guardian_name, guardian_relationship, guardian_phone, guardian_email,
  family_address, family_size, dependents_count,
  family_income_range, other_income_sources, assets_owned,
  program_type, tuition_category, contribution_amount, payment_method, payment_reference,
  documents_json,
  declaration_confirmed, declaration_at,
  status, reviewer_ref, review_note, reviewed_at,
  created_at, updated_at, submitted_at, approved_at
`.trim();

function toCostSharingForm(row: Record<string, unknown>): CostSharingForm {
  return {
    id: Number(row.id),
    trackingNumber: String(row.tracking_number),
    studentRef: Number(row.student_ref),
    fullName: String(row.full_name),
    studentId: String(row.student_id),
    department: String(row.department),
    academicYear: String(row.academic_year),
    universityEmail: String(row.university_email),
    dateOfBirth: row.date_of_birth ? String(row.date_of_birth) : null,
    gender: row.gender ? String(row.gender) : null,
    nationality: row.nationality ? String(row.nationality) : null,
    maritalStatus: row.marital_status ? String(row.marital_status) : null,
    phoneNumber: row.phone_number ? String(row.phone_number) : null,
    homeAddress: row.home_address ? String(row.home_address) : null,
    fatherName: row.father_name ? String(row.father_name) : null,
    fatherOccupation: row.father_occupation ? String(row.father_occupation) : null,
    fatherPhone: row.father_phone ? String(row.father_phone) : null,
    fatherEmail: row.father_email ? String(row.father_email) : null,
    motherName: row.mother_name ? String(row.mother_name) : null,
    motherOccupation: row.mother_occupation ? String(row.mother_occupation) : null,
    motherPhone: row.mother_phone ? String(row.mother_phone) : null,
    motherEmail: row.mother_email ? String(row.mother_email) : null,
    guardianName: row.guardian_name ? String(row.guardian_name) : null,
    guardianRelationship: row.guardian_relationship ? String(row.guardian_relationship) : null,
    guardianPhone: row.guardian_phone ? String(row.guardian_phone) : null,
    guardianEmail: row.guardian_email ? String(row.guardian_email) : null,
    familyAddress: row.family_address ? String(row.family_address) : null,
    familySize: row.family_size ? Number(row.family_size) : null,
    dependentsCount: row.dependents_count ? Number(row.dependents_count) : null,
    familyIncomeRange: row.family_income_range ? String(row.family_income_range) : null,
    otherIncomeSources: row.other_income_sources ? String(row.other_income_sources) : null,
    assetsOwned: row.assets_owned ? String(row.assets_owned) : null,
    programType: row.program_type ? String(row.program_type) : null,
    tuitionCategory: row.tuition_category ? String(row.tuition_category) : null,
    contributionAmount: row.contribution_amount ? Number(row.contribution_amount) : null,
    paymentMethod: row.payment_method ? String(row.payment_method) : null,
    paymentReference: row.payment_reference ? String(row.payment_reference) : null,
    documentsJson: row.documents_json ? String(row.documents_json) : null,
    declarationConfirmed: Number(row.declaration_confirmed) === 1,
    declarationAt: row.declaration_at ? String(row.declaration_at) : null,
    status: String(row.status) as CostSharingStatus,
    reviewerRef: row.reviewer_ref ? Number(row.reviewer_ref) : null,
    reviewNote: row.review_note ? String(row.review_note) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
  };
}

export async function createCostSharingForm(
  db: Client,
  input: {
    studentRef: number;
    // Section A (auto-populated)
    fullName: string;
    studentId: string;
    department: string;
    academicYear: string;
    universityEmail: string;
  }
): Promise<CostSharingForm> {
  const now = isoSeconds(new Date());
  const trackingNumber = generateCostSharingTrackingNumber();

  const inserted = await db.execute({
    sql: `INSERT INTO cost_sharing_forms (
            tracking_number, student_ref,
            full_name, student_id, department, academic_year, university_email,
            declaration_confirmed, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'draft', ?, ?)
          RETURNING ${FORM_COLUMNS}`,
    args: [
      trackingNumber,
      input.studentRef,
      input.fullName,
      input.studentId,
      input.department,
      input.academicYear,
      input.universityEmail,
      now,
      now,
    ],
  });
  return toCostSharingForm(inserted.rows[0] as Record<string, unknown>);
}

export async function getCostSharingForm(db: Client, id: number): Promise<CostSharingForm | null> {
  const r = await db.execute({
    sql: `SELECT ${FORM_COLUMNS} FROM cost_sharing_forms WHERE id = ?`,
    args: [id],
  });
  return r.rows.length ? toCostSharingForm(r.rows[0] as Record<string, unknown>) : null;
}

export async function getCostSharingFormByTracking(db: Client, trackingNumber: string): Promise<CostSharingForm | null> {
  const r = await db.execute({
    sql: `SELECT ${FORM_COLUMNS} FROM cost_sharing_forms WHERE tracking_number = ?`,
    args: [trackingNumber],
  });
  return r.rows.length ? toCostSharingForm(r.rows[0] as Record<string, unknown>) : null;
}

export async function getActiveFormForStudent(db: Client, studentId: number): Promise<CostSharingForm | null> {
  const r = await db.execute({
    sql: `SELECT ${FORM_COLUMNS} FROM cost_sharing_forms
          WHERE student_ref = ? AND status NOT IN ('approved','rejected')
          ORDER BY id DESC LIMIT 1`,
    args: [studentId],
  });
  return r.rows.length ? toCostSharingForm(r.rows[0] as Record<string, unknown>) : null;
}

export async function getStudentCostSharingHistory(db: Client, studentId: number, limit = 20, offset = 0): Promise<CostSharingForm[]> {
  const r = await db.execute({
    sql: `SELECT ${FORM_COLUMNS} FROM cost_sharing_forms WHERE student_ref = ? ORDER BY id DESC LIMIT ? OFFSET ?`,
    args: [studentId, limit, offset],
  });
  return r.rows.map((row) => toCostSharingForm(row as Record<string, unknown>));
}

export interface UpdateFormInput {
  // Section B
  dateOfBirth?: string | null;
  gender?: string | null;
  nationality?: string | null;
  maritalStatus?: string | null;
  phoneNumber?: string | null;
  homeAddress?: string | null;
  // Section C
  fatherName?: string | null;
  fatherOccupation?: string | null;
  fatherPhone?: string | null;
  fatherEmail?: string | null;
  motherName?: string | null;
  motherOccupation?: string | null;
  motherPhone?: string | null;
  motherEmail?: string | null;
  guardianName?: string | null;
  guardianRelationship?: string | null;
  guardianPhone?: string | null;
  guardianEmail?: string | null;
  familyAddress?: string | null;
  familySize?: number | null;
  dependentsCount?: number | null;
  // Section D
  familyIncomeRange?: string | null;
  otherIncomeSources?: string | null;
  assetsOwned?: string | null;
  // Section E
  programType?: string | null;
  tuitionCategory?: string | null;
  contributionAmount?: number | null;
  paymentMethod?: string | null;
  paymentReference?: string | null;
  // Section F
  documentsJson?: string | null;
  // Section G
  declarationConfirmed?: boolean;
}

export async function updateCostSharingForm(
  db: Client,
  formId: number,
  input: UpdateFormInput
): Promise<CostSharingForm> {
  const form = await getCostSharingForm(db, formId);
  if (!form) throw new Error("Form not found");
  if (form.status !== "draft" && form.status !== "requires_correction") {
    throw new Error("Can only edit draft or requires_correction forms");
  }

  const fields: string[] = [];
  const args: (string | number | boolean | null)[] = [];

  const fieldMap: Record<string, string> = {
    dateOfBirth: "date_of_birth",
    gender: "gender",
    nationality: "nationality",
    maritalStatus: "marital_status",
    phoneNumber: "phone_number",
    homeAddress: "home_address",
    fatherName: "father_name",
    fatherOccupation: "father_occupation",
    fatherPhone: "father_phone",
    fatherEmail: "father_email",
    motherName: "mother_name",
    motherOccupation: "mother_occupation",
    motherPhone: "mother_phone",
    motherEmail: "mother_email",
    guardianName: "guardian_name",
    guardianRelationship: "guardian_relationship",
    guardianPhone: "guardian_phone",
    guardianEmail: "guardian_email",
    familyAddress: "family_address",
    familySize: "family_size",
    dependentsCount: "dependents_count",
    familyIncomeRange: "family_income_range",
    otherIncomeSources: "other_income_sources",
    assetsOwned: "assets_owned",
    programType: "program_type",
    tuitionCategory: "tuition_category",
    contributionAmount: "contribution_amount",
    paymentMethod: "payment_method",
    paymentReference: "payment_reference",
    documentsJson: "documents_json",
    declarationConfirmed: "declaration_confirmed",
  };

  for (const [key, dbField] of Object.entries(fieldMap)) {
    if (key in input) {
      fields.push(`${dbField} = ?`);
      const value = (input as Record<string, unknown>)[key];
      if (key === "declarationConfirmed") {
        args.push(value ? 1 : 0);
      } else {
        args.push(value as string | number | boolean | null);
      }
    }
  }

  if (fields.length === 0) return form;

  fields.push("updated_at = ?");
  const now = isoSeconds(new Date());
  args.push(now);

  // If declaration confirmed, set declaration_at
  if (input.declarationConfirmed === true && !form.declarationAt) {
    fields.push("declaration_at = ?");
    args.push(now);
  }

  args.push(formId);

  const updated = await db.execute({
    sql: `UPDATE cost_sharing_forms SET ${fields.join(", ")} WHERE id = ? RETURNING ${FORM_COLUMNS}`,
    args,
  });
  return toCostSharingForm(updated.rows[0] as Record<string, unknown>);
}

export async function submitCostSharingForm(
  db: Client,
  formId: number,
  studentRef: number
): Promise<{ ok: boolean; fromStatus?: CostSharingStatus; errorCode?: string; message?: string }> {
  const form = await getCostSharingForm(db, formId);
  if (!form) return { ok: false, errorCode: "NOT_FOUND", message: "Form not found" };
  if (form.studentRef !== studentRef) return { ok: false, errorCode: "FORBIDDEN", message: "Not your form" };
  if (form.status !== "draft" && form.status !== "requires_correction") {
    return { ok: false, errorCode: "INVALID_STATE", message: `Cannot submit form with status '${form.status}'` };
  }
  const settings = await getCostSharingSettings(db);
  if (settings.requireDeclaration && !form.declarationConfirmed) {
    return { ok: false, errorCode: "DECLARATION_REQUIRED", message: "You must confirm the declaration before submitting" };
  }

  const now = isoSeconds(new Date());
  await db.execute({
    sql: `UPDATE cost_sharing_forms SET status = 'submitted', submitted_at = ?, updated_at = ? WHERE id = ?`,
    args: [now, now, formId],
  });

  await db.execute({
    sql: `INSERT INTO cost_sharing_status_history (form_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
          VALUES (?, ?, 'submitted', 'student', ?, 'Form submitted for review', ?)`,
    args: [formId, form.status, studentRef, now],
  });

  // NOTE: the submission itself is recorded in cost_sharing_status_history above.
  // We intentionally do NOT add a cost_sharing_reviews row here: that table's
  // reviewer_ref references administrators(id), and the submitter is a student,
  // which would violate the FK. Admin decisions create reviews (reviewer = admin).

  return { ok: true, fromStatus: form.status };
}

const ALLOWED_FORM_TRANSITIONS: Record<CostSharingStatus, CostSharingStatus[]> = {
  draft: ["submitted"],
  submitted: ["under_review"],
  under_review: ["approved", "rejected", "requires_correction"],
  requires_correction: ["resubmitted"],
  resubmitted: ["under_review"],
  approved: [],
  rejected: [],
};

export async function transitionCostSharingForm(
  db: Client,
  formId: number,
  toStatus: CostSharingStatus,
  changedByType: "system" | "student" | "admin",
  changedByRef: number | null,
  note?: string,
  reviewNote?: string | null
): Promise<{ ok: boolean; fromStatus?: CostSharingStatus; errorCode?: string; message?: string }> {
  const form = await getCostSharingForm(db, formId);
  if (!form) return { ok: false, errorCode: "NOT_FOUND", message: "Form not found" };

  const allowed = ALLOWED_FORM_TRANSITIONS[form.status] || [];
  if (!allowed.includes(toStatus)) {
    return {
      ok: false,
      errorCode: "INVALID_TRANSITION",
      fromStatus: form.status,
      message: `Cannot move from '${form.status}' to '${toStatus}'. Allowed: ${allowed.join(", ") || "none"}.`,
    };
  }

  const now = isoSeconds(new Date());
  const updates: string[] = ["status = ?", "updated_at = ?"];
  const args: (string | number | boolean | null)[] = [toStatus, now];

  if (toStatus === "under_review") {
    updates.push("reviewer_ref = ?");
    args.push(changedByRef);
  }
  if (reviewNote != null) {
    updates.push("review_note = ?");
    args.push(reviewNote);
  }
  if (toStatus === "approved") {
    updates.push("approved_at = ?");
    updates.push("reviewed_at = ?");
    updates.push("reviewer_ref = ?");
    args.push(now, now, changedByRef);
  }
  if (toStatus === "rejected" || toStatus === "requires_correction") {
    updates.push("reviewed_at = ?");
    updates.push("reviewer_ref = ?");
    args.push(now, changedByRef);
  }
  if (toStatus === "resubmitted") {
    updates.push("submitted_at = ?");
    args.push(now);
  }

  args.push(formId);

  await db.execute({
    sql: `UPDATE cost_sharing_forms SET ${updates.join(", ")} WHERE id = ?`,
    args,
  });

  await db.execute({
    sql: `INSERT INTO cost_sharing_status_history (form_ref, from_status, to_status, changed_by_type, changed_by_ref, note, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [formId, form.status, toStatus, changedByType, changedByRef, note ?? null, now],
  });

  let action: ReviewAction | null = null;
  if (toStatus === "approved") action = "approved";
  else if (toStatus === "rejected") action = "rejected";
  else if (toStatus === "requires_correction") action = "requested_correction";
  else if (toStatus === "resubmitted") action = "resubmitted";
  else if (toStatus === "under_review") action = "submitted_for_review";

  if (action) {
    await db.execute({
      sql: `INSERT INTO cost_sharing_reviews (form_ref, reviewer_ref, action, note, created_at)
            VALUES (?, ?, ?, ?, ?)`,
      args: [formId, changedByRef, action, note ?? null, now],
    });
  }

  return { ok: true, fromStatus: form.status };
}

export interface CostSharingDocument {
  id: number;
  formRef: number;
  documentType: string;
  fileName: string;
  fileUrl: string;
  contentType: string | null;
  sizeBytes: number | null;
  uploadedAt: string;
}

const DOC_COLUMNS = "id, form_ref, document_type, file_name, file_url, content_type, size_bytes, uploaded_at";

function toCostSharingDocument(row: Record<string, unknown>): CostSharingDocument {
  return {
    id: Number(row.id),
    formRef: Number(row.form_ref),
    documentType: String(row.document_type),
    fileName: String(row.file_name),
    fileUrl: String(row.file_url),
    contentType: row.content_type ? String(row.content_type) : null,
    sizeBytes: row.size_bytes ? Number(row.size_bytes) : null,
    uploadedAt: String(row.uploaded_at),
  };
}

export async function addCostSharingDocument(
  db: Client,
  input: {
    formRef: number;
    documentType: string;
    fileName: string;
    fileUrl: string;
    contentType: string | null;
    sizeBytes: number | null;
  }
): Promise<CostSharingDocument> {
  const now = isoSeconds(new Date());
  const inserted = await db.execute({
    sql: `INSERT INTO cost_sharing_documents (form_ref, document_type, file_name, file_url, content_type, size_bytes, uploaded_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          RETURNING ${DOC_COLUMNS}`,
    args: [input.formRef, input.documentType, input.fileName, input.fileUrl, input.contentType, input.sizeBytes, now],
  });
  return toCostSharingDocument(inserted.rows[0] as Record<string, unknown>);
}

export async function getDocumentsForForm(db: Client, formId: number): Promise<CostSharingDocument[]> {
  const r = await db.execute({
    sql: `SELECT ${DOC_COLUMNS} FROM cost_sharing_documents WHERE form_ref = ? ORDER BY uploaded_at`,
    args: [formId],
  });
  return r.rows.map((row) => toCostSharingDocument(row as Record<string, unknown>));
}

export async function deleteCostSharingDocument(db: Client, docId: number, formRef: number): Promise<boolean> {
  const result = await db.execute({
    sql: `DELETE FROM cost_sharing_documents WHERE id = ? AND form_ref = ?`,
    args: [docId, formRef],
  });
  return result.rowsAffected > 0;
}

export interface CostSharingReview {
  id: number;
  formRef: number;
  reviewerRef: number;
  action: ReviewAction;
  note: string | null;
  createdAt: string;
  reviewerName?: string;
}

const REVIEW_COLUMNS = "id, form_ref, reviewer_ref, action, note, created_at";

export async function getReviewsForForm(db: Client, formId: number): Promise<CostSharingReview[]> {
  const r = await db.execute({
    // Fully qualified columns: both tables share `created_at`, so every column
    // must carry its alias or SQLite raises "ambiguous column name: created_at".
    sql: `SELECT r.id AS review_id,
                 r.form_ref AS form_ref,
                 r.reviewer_ref AS reviewer_ref,
                 r.action AS action,
                 r.note AS note,
                 r.created_at AS created_at,
                 a.full_name AS reviewer_name
          FROM cost_sharing_reviews r
          LEFT JOIN administrators a ON a.id = r.reviewer_ref
          WHERE r.form_ref = ?
          ORDER BY r.created_at`,
    args: [formId],
  });
  return r.rows.map((row) => ({
    id: Number(row.review_id),
    formRef: Number(row.form_ref),
    reviewerRef: Number(row.reviewer_ref),
    action: String(row.action) as ReviewAction,
    note: row.note ? String(row.note) : null,
    createdAt: String(row.created_at),
    reviewerName: row.reviewer_name ? String(row.reviewer_name) : undefined,
  }));
}

export async function getFormsForAdmin(
  db: Client,
  opts: { status?: CostSharingStatus; department?: string; q?: string; limit?: number; offset?: number } = {}
): Promise<{ forms: CostSharingForm[]; total: number }> {
  const conditions: string[] = [];
  const args: (string | number | boolean | null)[] = [];

  if (opts.status) {
    conditions.push("status = ?");
    args.push(opts.status);
  }
  if (opts.department) {
    conditions.push("department = ?");
    args.push(opts.department);
  }
  if (opts.q && opts.q.trim()) {
    const like = `%${opts.q.trim()}%`;
    conditions.push("(tracking_number LIKE ? OR full_name LIKE ? OR student_id LIKE ?)");
    args.push(like, like, like);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
  const offset = Math.max(0, opts.offset ?? 0);

  const [totalResult, rows] = await Promise.all([
    db.execute({ sql: `SELECT COUNT(*) AS c FROM cost_sharing_forms ${whereClause}`, args }),
    db.execute({
      sql: `SELECT ${FORM_COLUMNS} FROM cost_sharing_forms ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      args: [...args, limit, offset],
    }),
  ]);

  return {
    total: Number(totalResult.rows[0].c),
    forms: rows.rows.map((row) => toCostSharingForm(row as Record<string, unknown>)),
  };
}

export async function getCostSharingStats(db: Client) {
  const [
    totalResult,
    draftResult,
    submittedResult,
    underReviewResult,
    requiresCorrectionResult,
    approvedResult,
    rejectedResult,
  ] = await Promise.all([
    db.execute({ sql: "SELECT COUNT(*) AS c FROM cost_sharing_forms" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM cost_sharing_forms WHERE status = 'draft'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM cost_sharing_forms WHERE status = 'submitted'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM cost_sharing_forms WHERE status = 'under_review'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM cost_sharing_forms WHERE status = 'requires_correction'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM cost_sharing_forms WHERE status = 'approved'" }),
    db.execute({ sql: "SELECT COUNT(*) AS c FROM cost_sharing_forms WHERE status = 'rejected'" }),
  ]);

  return {
    total: Number(totalResult.rows[0].c),
    draft: Number(draftResult.rows[0].c),
    submitted: Number(submittedResult.rows[0].c),
    underReview: Number(underReviewResult.rows[0].c),
    requiresCorrection: Number(requiresCorrectionResult.rows[0].c),
    approved: Number(approvedResult.rows[0].c),
    rejected: Number(rejectedResult.rows[0].c),
  };
}

export async function queueCostSharingNotification(
  db: Client,
  input: {
    studentRef: number;
    type: string;
    title: string;
    body: string;
    relatedRequestRef: number | null;
  }
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO notifications (student_ref, channel, type, title, body, related_request_ref, status)
          VALUES (?, 'email', ?, ?, ?, ?, 'pending')`,
    args: [input.studentRef, input.type, input.title, input.body, input.relatedRequestRef],
  });
}

export async function queueReviewerNotification(
  db: Client,
  input: {
    adminRef: number;
    type: string;
    title: string;
    body: string;
    relatedRequestRef: number | null;
  }
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO notifications (admin_ref, channel, type, title, body, related_request_ref, status)
          VALUES (?, 'email', ?, ?, ?, ?, 'pending')`,
    args: [input.adminRef, input.type, input.title, input.body, input.relatedRequestRef],
  });
}