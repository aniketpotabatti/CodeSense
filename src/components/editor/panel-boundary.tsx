import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export class PanelBoundary extends Component<{ name: string; children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 p-4 text-sm">
        <p>Could not load {this.props.name}. Your draft remains in the workspace.</p>
        <Button variant="outline" onClick={() => this.setState({ failed: false })}>Retry {this.props.name}</Button>
        <Button variant="ghost" onClick={() => location.reload()}>Reload app</Button>
      </div>
    );
  }
}
