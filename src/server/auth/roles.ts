export const MEMBER_ROLES = ["owner", "admin", "staff", "viewer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

const RANK: Record<MemberRole, number> = { owner: 4, admin: 3, staff: 2, viewer: 1 };

export function roleAtLeast(role: MemberRole, min: MemberRole) {
  return RANK[role] >= RANK[min];
}

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: "Owner",
  admin: "Admin",
  staff: "Staff",
  viewer: "Viewer",
};
