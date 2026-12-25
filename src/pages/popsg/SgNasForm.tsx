import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAdminApi } from "@/hooks/useAdminApi";

/** Browser-safe NAS config from admin-api; the password itself is never returned (#194). */
export interface SgNasConfigView {
  host: string;
  share: string;
  mountPath: string;
  user: string;
  passwordSet: boolean;
}

/** Saves every field at once, so render it only with settings that really loaded (#2183). */
export function SgNasForm({ config }: { config: SgNasConfigView }) {
  const { call: callAdminApi } = useAdminApi();
  const queryClient = useQueryClient();
  const [sgNasHost, setSgNasHost] = useState(config.host);
  const [sgNasShare, setSgNasShare] = useState(config.share);
  const [sgMountPath, setSgMountPath] = useState(config.mountPath);
  const [sgNasUser, setSgNasUser] = useState(config.user);
  const [sgNasPass, setSgNasPass] = useState("");
  const [showSgPass, setShowSgPass] = useState(false);

  const saveMountPath = useMutation({
    mutationFn: async () => {
      await callAdminApi("set-sg-nas-config", {
        host: sgNasHost,
        share: sgNasShare,
        mountPath: sgMountPath,
        user: sgNasUser,
        // Empty means "keep the stored password".
        ...(sgNasPass ? { password: sgNasPass } : {}),
      });
    },
    onSuccess: () => {
      setSgNasPass("");
      toast.success("Style guide NAS config saved");
      queryClient.invalidateQueries({ queryKey: ["popsg", "sg_nas_config"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">NAS Host</label>
          <Input
            placeholder="edgesynology2"
            value={sgNasHost}
            onChange={(e) => setSgNasHost(e.target.value)}
            className="font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            Hostname or IP of the NAS holding style guide files (e.g. <code>edgesynology2</code>).
          </p>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">NAS Share name</label>
          <Input
            placeholder="styleguides"
            value={sgNasShare}
            onChange={(e) => setSgNasShare(e.target.value)}
            className="font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            Share name on that host (e.g. <code>styleguides</code>).
          </p>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Windows Drive Letter</label>
          <Input
            placeholder="Y:"
            value={sgMountPath}
            onChange={(e) => setSgMountPath(e.target.value)}
            className="font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">
            Drive letter to map the share to (e.g. <code>Y:</code>). The agent maps it automatically at startup.
          </p>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">NAS Username</label>
          <Input
            placeholder="popdam"
            value={sgNasUser}
            onChange={(e) => setSgNasUser(e.target.value)}
            className="font-mono text-xs"
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <label className="text-xs font-medium text-muted-foreground">
            NAS Password{" "}
            <span data-testid="sg-nas-pass-status">
              ({config.passwordSet ? "set" : "not set"})
            </span>
          </label>
          <div className="flex gap-2">
            <Input
              type={showSgPass ? "text" : "password"}
              placeholder={config.passwordSet ? "Leave blank to keep current password" : "password"}
              autoComplete="new-password"
              value={sgNasPass}
              onChange={(e) => setSgNasPass(e.target.value)}
              className="font-mono text-xs"
            />
            <Button
              variant="ghost"
              size="icon"
              type="button"
              onClick={() => setShowSgPass((v) => !v)}
              className="h-9 w-9 shrink-0"
            >
              {showSgPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </div>
      <Button
        variant="default"
        size="sm"
        onClick={() => saveMountPath.mutate()}
        disabled={saveMountPath.isPending}
        className="gap-1.5 self-start"
      >
        <Save className="h-3.5 w-3.5" />
        Save
      </Button>
    </>
  );
}
