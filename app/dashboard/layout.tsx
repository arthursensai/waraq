import type { Metadata } from "next";
import { cookies } from "next/headers";
import Header from "./_components/header";
import Footer from "@/components/sections/footer";
import { SidebarProvider } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import Providers from "@/components/providers";
import AppSidebar from "@/components/sections/sidebar";
import { PdfEngineProvider } from "@/src/features/reader/pdfEngineProvider";
import DashboardMain from "./_components/dashboardMain";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your Dashboard | Waraq",
};

const layout = async ({ children }: { children: React.ReactNode }) => {
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";

  return (
    <Providers>
      <PdfEngineProvider>
        <SidebarProvider defaultOpen={defaultOpen} suppressHydrationWarning>
          <AppSidebar />
          <DashboardMain
            header={<Header />}
            footer={<Footer />}
            toaster={<Toaster />}
          >
            {children}
          </DashboardMain>
        </SidebarProvider>
      </PdfEngineProvider>
    </Providers>
  );
};

export default layout;
