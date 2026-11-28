import type {
  ActorType,
  ConsentPurpose,
  Prisma,
} from "@/lib/generated/prisma/client";
import { getPrisma } from "@/lib/db/prisma";

export const CURRENT_PRIVACY_POLICY_VERSION = "2026-11-phase1-v1" as const;

export interface ConsentInput {
  userId: string;
  purpose: ConsentPurpose;
  scope: string;
  granted: boolean;
  policyVersion?: string;
  ipHash?: string;
  userAgentHash?: string;
  metadata?: Prisma.InputJsonValue;
}

export interface AuditInput {
  userId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  actorType?: ActorType;
  metadata?: Prisma.InputJsonValue;
}

/**
 * Records an explicit user consent decision and writes a paired non-PII AuditLog entry.
 */
export async function recordConsentAndAudit(input: ConsentInput) {
  const prisma = getPrisma();
  return prisma.$transaction(async (tx) => {
    const consent = await tx.consentLog.create({
      data: {
        userId: input.userId,
        purpose: input.purpose,
        scope: input.scope,
        granted: input.granted,
        policyVersion: input.policyVersion ?? CURRENT_PRIVACY_POLICY_VERSION,
        ipHash: input.ipHash,
        userAgentHash: input.userAgentHash,
        metadataJson: input.metadata,
      },
    });

    const audit = await tx.auditLog.create({
      data: {
        userId: input.userId,
        action: input.granted ? "CONSENT_GRANTED" : "CONSENT_REVOKED",
        entityType: "ConsentLog",
        entityId: consent.id,
        actorType: "USER",
        metadataJson: {
          purpose: input.purpose,
          scope: input.scope,
          policyVersion: consent.policyVersion,
        },
      },
    });

    return { consent, audit };
  });
}

/**
 * Appends a non-PII audit log entry for sensitive actions.
 */
export async function recordAuditEvent(input: AuditInput) {
  const prisma = getPrisma();
  return prisma.auditLog.create({
    data: {
      userId: input.userId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      actorType: input.actorType ?? "USER",
      metadataJson: input.metadata,
    },
  });
}

export async function hasActiveConsent(
  userId: string,
  purpose: ConsentPurpose
): Promise<boolean> {
  const prisma = getPrisma();
  const latest = await prisma.consentLog.findFirst({
    where: { userId, purpose },
    orderBy: { createdAt: "desc" },
    select: { granted: true },
  });
  return latest?.granted ?? false;
}
