import type { Json } from "@/integrations/supabase/types";

/** One row of `api.crm_admin_user_directory`, limited to what the Users screen shows. */
export interface StaffRoleRecord {
  id: string; // app.profile id
  email: string;
  roles: string[];
  status: string;
}

/** Read the staff directory. A row without the fields the screen needs is left out. */
export function parseStaffRoles(value: Json | undefined): StaffRoleRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) return [];
    const { id, email, roles, status } = row;
    if (typeof id !== "string" || typeof email !== "string" || typeof status !== "string" || !Array.isArray(roles)) return [];
    return [{ id, email, status, roles: roles.filter((role) => typeof role === "string") }];
  });
}
