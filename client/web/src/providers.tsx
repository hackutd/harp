import { SuperTokensWrapper } from "supertokens-auth-react";

import { DemoBanner } from "@/components/DemoBanner";
import { Toaster } from "@/components/ui/sonner";

interface ProvidersProps {
  children: React.ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  return (
    <SuperTokensWrapper>
      {children}
      <DemoBanner />
      <Toaster />
    </SuperTokensWrapper>
  );
}
