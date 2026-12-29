import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { WorkspacesScreen } from "@/screens/workspaces-screen";

export default function WorkspacesRoute() {
  return (
    <HostRouteBootstrapBoundary>
      <WorkspacesScreen />
    </HostRouteBootstrapBoundary>
  );
}
