'use client';
import { SessionProvider } from "next-auth/react";
import { OnboardingProvider } from "@/lib/formState";
import { ThemeProvider } from "@/components/ThemeProvider";
import AppFrame from "./AppFrame";
import { usePathname } from "next/navigation";

export default function ClientLayout({ children, session }) {
  const pathname = usePathname();
  const bareRoutes = [
    "/signin",
    "/signup",
    "/verify-email",
    "/forgot-password",
    "/reset-password",
    "/terms",
    "/privacy",
    "/onboarding",
    "/admin/onboarding-preview",
    "/design-lab",
  ]; // render without app frame
  const isBare = !session || bareRoutes.some((p) => pathname?.startsWith(p));
  return (
    <SessionProvider session={session}>
      <OnboardingProvider>
        <ThemeProvider>
          {isBare ? children : <AppFrame session={session}>{children}</AppFrame>}
        </ThemeProvider>
      </OnboardingProvider>
    </SessionProvider>
  );
}
