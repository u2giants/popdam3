import { Component, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageLoadError } from "@/lib/lazy-page";
import { reportError } from "@/lib/report-error";

interface Props {
  children: ReactNode;
  /** "app" fills the window, "page" sits below the header, "part" stays inside a card. */
  area: "app" | "page" | "part";
  /** A change clears the message, so that going elsewhere recovers. */
  resetKey?: string;
}

interface State {
  error: unknown;
  failed: boolean;
}

const HEIGHT = { app: "min-h-screen", page: "min-h-[60vh]", part: "" };

/** Shows a message in place of a screen that failed (#2185). React still requires a class for this. */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown) {
    void reportError(error);
  }

  componentDidUpdate(prevProps: Props, prevState: State) {
    // Only a change made after the failure counts. The navigation that caused it
    // changes the key in the same step, and clearing then would fail forever.
    if (this.state.failed && prevState.failed && prevProps.resetKey !== this.props.resetKey) this.reset();
  }

  reset = () => this.setState({ error: null, failed: false });

  render() {
    const { area, children } = this.props;
    if (!this.state.failed) return children;
    const fileMissing = this.state.error instanceof PageLoadError;
    const what = area === "part" ? "part of the page" : "page";
    return (
      <div role="alert" className={`flex flex-col items-center justify-center gap-3 bg-background p-6 text-center ${HEIGHT[area]}`}>
        <AlertTriangle className="h-8 w-8 text-destructive" />
        <h2 className="text-lg font-semibold text-foreground">
          {fileMissing ? `This ${what} could not be loaded` : `Something went wrong on this ${what}`}
        </h2>
        <p className="max-w-md text-sm text-muted-foreground">
          {fileMissing
            ? "The site may have been updated, or the connection was lost."
            : "Try again. If it keeps happening, reload."}
          {area === "part" && " Save any unsaved work before you reload."}
        </p>
        <div className="flex gap-2">
          {/* A missing file stays missing until a reload, so trying again would do nothing. */}
          {!fileMissing && <Button variant="outline" onClick={this.reset}>Try again</Button>}
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </div>
        <p className="font-mono text-xs text-muted-foreground">Version {__APP_COMMIT__}</p>
      </div>
    );
  }
}
