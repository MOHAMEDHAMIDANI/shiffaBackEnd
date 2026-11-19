import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { UserEntity } from 'src/user/entity/user.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { DocumentPermissionEntity } from './entity/document_permission.entity';
import { PermissionRequestEntity } from './entity/permission_request.entity';
import { EmergencyAccessEntity } from './entity/emergency_access.entity';

export interface PersonSummary {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  role?: string;
  specialization?: string | null;
  photoUrl?: string | null;
  clinicName?: string | null;
}

export interface DocumentSummary {
  id: string;
  title: string;
  documentType?: string;
  fileExtension?: string;
  fileSize?: number;
  documentDate?: Date | null;
  createdAt?: Date;
  tags?: string[];
  securityLevel?: string;
  clinicName?: string | null;
  uploaderName?: string | null;
  isArchived?: boolean;
}

/**
 * Turns raw permission / request / emergency rows (ids only) into what the
 * UI needs: people names + roles + specialty, document titles + type + source
 * clinic. Everything is batch-loaded (one query per entity type).
 */
@Injectable()
export class PermissionPresenterService {
  constructor(private readonly dataSource: DataSource) {}

  private async users(ids: string[]): Promise<Map<string, PersonSummary>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const map = new Map<string, PersonSummary>();
    if (!unique.length) return map;
    const users = await this.dataSource.getRepository(UserEntity).find({
      where: { id: In(unique) },
      select: ['id', 'firstName', 'lastName', 'role'] as any,
    });
    const doctors = await this.dataSource.getRepository(DoctorEntity).find({
      where: { userId: In(unique) },
      relations: ['primaryBranch', 'primaryBranch.clinic'],
    });
    const docByUser = new Map(doctors.map((d) => [d.userId, d]));
    for (const u of users) {
      const d = docByUser.get(u.id);
      const base = `${u.firstName || ''} ${u.lastName || ''}`.trim();
      map.set(u.id, {
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        role: (u as any).role,
        name: d ? `Dr ${base}` : base,
        specialization: d?.specialization ?? null,
        photoUrl: d?.profileImageUrl ?? null,
        clinicName: (d as any)?.primaryBranch?.clinic?.name ?? null,
      });
    }
    return map;
  }

  private async documents(ids: string[]): Promise<Map<string, DocumentSummary & { userId?: string; patientId?: string }>> {
    const unique = [...new Set(ids.filter(Boolean))];
    const map = new Map<string, DocumentSummary & { userId?: string; patientId?: string }>();
    if (!unique.length) return map;
    const docs = await this.dataSource.getRepository(MedicalDocumentEntity).find({
      where: { id: In(unique) },
      relations: ['branch', 'branch.clinic', 'uploader'],
    });
    for (const d of docs) map.set(d.id, this.summarizeDocument(d));
    return map;
  }

  summarizeDocument(d: MedicalDocumentEntity): DocumentSummary & { userId?: string; patientId?: string } {
    const up: any = (d as any).uploader;
    return {
      id: d.id,
      title: d.title,
      documentType: d.documentType,
      fileExtension: d.fileExtension,
      fileSize: d.fileSize,
      documentDate: (d as any).documentDate ?? null,
      createdAt: (d as any).createdAt,
      tags: (d as any).tags || [],
      securityLevel: d.securityLevel,
      isArchived: (d as any).isArchived,
      clinicName: (d as any).branch?.clinic?.name ?? null,
      uploaderName: up ? `${up.firstName || ''} ${up.lastName || ''}`.trim() : null,
      userId: d.userId,
      patientId: (d as any).patientId,
    };
  }

  /** Patient display names keyed by patient USER id and by patient record id. */
  private async patientNames(userIds: string[], patientIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const u = [...new Set(userIds.filter(Boolean))];
    const p = [...new Set(patientIds.filter(Boolean))];
    if (u.length) {
      const users = await this.dataSource.getRepository(UserEntity).find({ where: { id: In(u) }, select: ['id', 'firstName', 'lastName'] as any });
      users.forEach((x) => map.set(x.id, `${x.firstName || ''} ${x.lastName || ''}`.trim()));
    }
    if (p.length) {
      const pats = await this.dataSource.getRepository(PatientEntity).find({ where: { id: In(p) }, relations: ['user'] });
      pats.forEach((x: any) => {
        const n = `${x.firstName || x.user?.firstName || ''} ${x.lastName || x.user?.lastName || ''}`.trim();
        map.set(x.id, n);
      });
    }
    return map;
  }

  async presentRequests(rows: PermissionRequestEntity[]) {
    if (!rows?.length) return [];
    const people = await this.users(rows.flatMap((r) => [r.requestedBy, r.granteeId, r.respondedBy]));
    const docs = await this.documents(rows.flatMap((r) => r.documentIds || []));
    const docList = [...docs.values()];
    const names = await this.patientNames(
      rows.map((r) => r.patientId).concat(docList.map((d) => d.userId!)),
      docList.map((d) => d.patientId!),
    );
    return rows.map((r) => {
      const documents = (r.documentIds || []).map((id) => docs.get(id)).filter(Boolean) as any[];
      const firstDoc = documents[0];
      const patientName =
        (r.patientId && names.get(r.patientId)) ||
        (firstDoc?.userId && names.get(firstDoc.userId)) ||
        (firstDoc?.patientId && names.get(firstDoc.patientId)) ||
        null;
      const requester = people.get(r.requestedBy) || null;
      return {
        ...r,
        requester,
        requesterName: requester?.name || null,
        grantee: people.get(r.granteeId) || null,
        responder: r.respondedBy ? people.get(r.respondedBy) || null : null,
        patientName,
        documents: documents.map(({ userId, patientId, ...rest }) => rest),
      };
    });
  }

  async presentPermissions(rows: DocumentPermissionEntity[]) {
    if (!rows?.length) return [];
    const people = await this.users(rows.flatMap((p) => [p.granteeId, p.grantedById, (p as any).revokedById]));
    const docs = await this.documents(rows.map((p) => p.documentId));
    const docList = [...docs.values()];
    const names = await this.patientNames(
      rows.map((p) => p.patientId as string).concat(docList.map((d) => d.userId!)),
      docList.map((d) => d.patientId!),
    );
    const now = Date.now();
    return rows.map((p) => {
      const doc = docs.get(p.documentId);
      const patientName =
        (p.patientId && names.get(p.patientId)) ||
        (doc?.userId && names.get(doc.userId)) ||
        (doc?.patientId && names.get(doc.patientId)) ||
        null;
      const expired = !!p.expiresAt && new Date(p.expiresAt).getTime() < now;
      const status = p.isActive && !expired ? 'ACTIVE' : (p.revokedAt ? 'REVOKED' : 'EXPIRED');
      const grantee = people.get(p.granteeId) || null;
      const { userId, patientId, ...docSummary } = doc || ({} as any);
      return {
        ...p,
        // keep the old shape (document.title) and add the summary fields
        document: doc ? { ...(p as any).document, ...docSummary } : (p as any).document ?? null,
        status,
        grantee,
        granteeName: grantee?.name || null,
        grantedBy: people.get(p.grantedById) || null,
        grantedByName: people.get(p.grantedById)?.name || null,
        revokedBy: (p as any).revokedById ? people.get((p as any).revokedById) || null : null,
        patientName,
        allowedActions: p.allowedActions?.length ? p.allowedActions : defaultActions(p.permission),
      };
    });
  }

  async presentEmergency(rows: EmergencyAccessEntity[]) {
    if (!rows?.length) return [];
    const people = await this.users(rows.map((r) => r.accessedBy));
    const docs = await this.documents(rows.flatMap((r) => [r.documentId, ...(r.documentsAccessed || [])]));
    const docList = [...docs.values()];
    const names = await this.patientNames(rows.map((r) => r.patientId).concat(docList.map((d) => d.userId!)), rows.map((r) => r.patientId).concat(docList.map((d) => d.patientId!)));
    const now = Date.now();
    return rows.map((r) => {
      const ids = [...new Set([r.documentId, ...(r.documentsAccessed || [])].filter(Boolean))];
      const documents = ids.map((id) => docs.get(id)).filter(Boolean).map(({ userId, patientId, ...rest }: any) => rest);
      const endsAt = r.accessedAt ? new Date(new Date(r.accessedAt).getTime() + (r.durationMinutes || 10) * 60000) : null;
      return {
        ...r,
        accessor: people.get(r.accessedBy) || null,
        accessorName: people.get(r.accessedBy)?.name || null,
        patientName: names.get(r.patientId) || null,
        documents,
        endsAt,
        isActive: !!endsAt && endsAt.getTime() > now,
      };
    });
  }
}

/** What a permission level lets the grantee do when allowedActions is not set. */
export function defaultActions(permission: unknown): string[] {
  switch (String(permission)) {
    case 'VIEW': return ['VIEW'];
    case 'DOWNLOAD': return ['VIEW', 'DOWNLOAD'];
    case 'EDIT': return ['VIEW', 'EDIT'];
    case 'SHARE': return ['VIEW', 'SHARE'];
    case 'DELETE': return ['VIEW', 'DOWNLOAD', 'EDIT', 'DELETE'];
    default: return ['VIEW'];
  }
}
