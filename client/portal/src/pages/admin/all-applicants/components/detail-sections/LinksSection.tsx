import { IconFileText } from "@tabler/icons-react";

import { ResumePreviewDialog } from "@/components/ResumePreviewDialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { fetchApplicationResumeURL } from "@/pages/admin/all-applicants/api";
import { useRedactApplicants } from "@/shared/hooks";
import type { Application } from "@/types";

interface LinksSectionProps {
  application: Application;
}

export function LinksSection({ application }: LinksSectionProps) {
  const redact = useRedactApplicants();

  if (redact || !application.resume_path) {
    return null;
  }

  return (
    <div>
      <h4 className="text-sm font-semibold mb-2">Resume</h4>
      <div className="space-y-2 text-sm">
        <div>
          <Label className="text-muted-foreground text-xs">Resume</Label>
          <div className="pt-1">
            <ResumePreviewDialog
              loadUrl={() => fetchApplicationResumeURL(application.id)}
              trigger={
                <Button type="button" variant="outline" size="sm">
                  <IconFileText className="h-4 w-4 mr-2" />
                  View Resume
                </Button>
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
