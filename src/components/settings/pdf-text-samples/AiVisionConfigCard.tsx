import { ExternalLink, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** The page-reading model is chosen in the POP Admin Portal, like every other AI model. */
export function AiVisionConfigCard() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Sparkles className="h-4 w-4" /> AI Vision Model
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          The model that reads PDF pages is chosen in the POP Admin Portal, under Step 2 · AI Features.
        </p>
        <Button asChild size="sm" variant="outline" className="h-7 gap-1.5 text-xs">
          <a href="https://admin.designflow.app/ai-settings?app=popdam&tab=ai-features" target="_blank" rel="noopener noreferrer">
            Open in POP Admin Portal
            <ExternalLink className="h-3 w-3" />
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}
