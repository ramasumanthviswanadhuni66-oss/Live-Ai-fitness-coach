export type SubscriptionTier = "free" | "plus" | "pro" | "family" | "trainer" | "enterprise";

export type EntitlementStatus = "active" | "trialing" | "past_due" | "cancelled" | "expired";

export type AccountMode = "individual" | "family_member" | "trainer_client" | "organization_member" | "admin";

export type AccountRole = "user" | "family_owner" | "trainer" | "organization_admin" | "admin";

export type PlatformCapability =
  | "custom_programs"
  | "long_term_analytics"
  | "trainer_sharing"
  | "family_plans"
  | "organization_dashboards"
  | "multilingual_voice"
  | "coach_personalities"
  | "program_marketplace"
  | "data_export";

export type SubscriptionEntitlement = {
  userId: string;
  tier: SubscriptionTier;
  status: EntitlementStatus;
  provider: "local" | "supabase" | "app_store" | "stripe";
  currentPeriodEndsAt?: string;
  capabilities?: PlatformCapability[];
  updatedAt: string;
};

export type OrganizationMembership = {
  organizationId: string;
  userId: string;
  role: "owner" | "admin" | "trainer" | "member";
  status: "active" | "invited" | "suspended";
};

export type TrainerClientRelationship = {
  trainerUserId: string;
  clientUserId: string;
  status: "active" | "pending" | "revoked";
  permissions: Array<"view_progress" | "assign_programs" | "message_client">;
};

export type PrivacyExportPreference = {
  allowTrainerProgressSharing: boolean;
  allowOrganizationAnalytics: boolean;
  allowAiMemory: boolean;
  exportFormat: "json" | "csv";
};

export type UserAccountProfile = {
  userId: string;
  accountMode: AccountMode;
  roles: AccountRole[];
  entitlement?: SubscriptionEntitlement;
  organizationMemberships?: OrganizationMembership[];
  trainerRelationships?: TrainerClientRelationship[];
  privacy?: PrivacyExportPreference;
};

export type AccountAccess = {
  userId: string;
  accountMode: AccountMode;
  tier: SubscriptionTier;
  active: boolean;
  capabilities: PlatformCapability[];
  roles: AccountRole[];
};

const TIER_CAPABILITIES: Record<SubscriptionTier, PlatformCapability[]> = {
  free: ["data_export"],
  plus: ["custom_programs", "long_term_analytics", "data_export"],
  pro: ["custom_programs", "long_term_analytics", "multilingual_voice", "coach_personalities", "program_marketplace", "data_export"],
  family: ["custom_programs", "long_term_analytics", "family_plans", "multilingual_voice", "coach_personalities", "data_export"],
  trainer: ["custom_programs", "long_term_analytics", "trainer_sharing", "program_marketplace", "multilingual_voice", "coach_personalities", "data_export"],
  enterprise: ["custom_programs", "long_term_analytics", "trainer_sharing", "family_plans", "organization_dashboards", "program_marketplace", "multilingual_voice", "coach_personalities", "data_export"]
};

export function createDefaultEntitlement(userId: string, updatedAt = new Date().toISOString()): SubscriptionEntitlement {
  return {
    userId,
    tier: "free",
    status: "active",
    provider: "local",
    updatedAt
  };
}

export function resolveAccountAccess(profile: UserAccountProfile, now = new Date()): AccountAccess {
  const entitlement = profile.entitlement ?? createDefaultEntitlement(profile.userId, now.toISOString());
  const active = entitlementIsActive(entitlement, now);
  const tier = active ? entitlement.tier : "free";
  const capabilitySet = new Set<PlatformCapability>(TIER_CAPABILITIES[tier]);

  if (active) {
    for (const capability of entitlement.capabilities ?? []) capabilitySet.add(capability);
  }

  if (profile.roles.includes("admin")) {
    for (const capabilities of Object.values(TIER_CAPABILITIES)) {
      for (const capability of capabilities) capabilitySet.add(capability);
    }
  }

  return {
    userId: profile.userId,
    accountMode: profile.roles.includes("admin") ? "admin" : profile.accountMode,
    tier,
    active,
    capabilities: [...capabilitySet].sort(),
    roles: profile.roles
  };
}

export function hasCapability(access: AccountAccess, capability: PlatformCapability) {
  return access.active && access.capabilities.includes(capability);
}

export function canAccessOrganizationDashboard(profile: UserAccountProfile, organizationId: string, now = new Date()) {
  const access = resolveAccountAccess(profile, now);
  if (!hasCapability(access, "organization_dashboards")) return false;
  if (profile.roles.includes("admin")) return true;
  return Boolean(profile.organizationMemberships?.some((membership) =>
    membership.organizationId === organizationId &&
    membership.status === "active" &&
    (membership.role === "owner" || membership.role === "admin")
  ));
}

export function canManageTrainerClient(profile: UserAccountProfile, clientUserId: string, now = new Date()) {
  const access = resolveAccountAccess(profile, now);
  if (profile.userId === clientUserId) return true;
  if (profile.roles.includes("admin")) return true;
  if (!hasCapability(access, "trainer_sharing")) return false;
  return Boolean(profile.trainerRelationships?.some((relationship) =>
    relationship.trainerUserId === profile.userId &&
    relationship.clientUserId === clientUserId &&
    relationship.status === "active" &&
    relationship.permissions.includes("assign_programs")
  ));
}

export function canShareProgressWithTrainer(profile: UserAccountProfile) {
  return Boolean(profile.privacy?.allowTrainerProgressSharing);
}

function entitlementIsActive(entitlement: SubscriptionEntitlement, now: Date) {
  if (entitlement.status !== "active" && entitlement.status !== "trialing") return false;
  if (!entitlement.currentPeriodEndsAt) return true;
  return new Date(entitlement.currentPeriodEndsAt).getTime() > now.getTime();
}
