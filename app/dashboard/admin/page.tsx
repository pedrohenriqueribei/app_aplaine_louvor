import { redirect } from "next/navigation";

export default function LegacyDashboardAdminRedirect() {
  redirect("/admin/dashboard/security");
}
