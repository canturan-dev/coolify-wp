import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import DashboardNav, { MobileHeader } from "@/components/dashboard-nav";
import { TooltipProvider } from "@/components/ui/tooltip";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  return (
    <TooltipProvider delay={250}>
      <div className="flex min-h-screen bg-background">
        <DashboardNav user={session.user} />
        <div className="flex-1 flex flex-col min-w-0">
          <MobileHeader user={session.user} />
          <main className="flex-1 overflow-auto">
            <div className="p-5 md:p-8">{children}</div>
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
