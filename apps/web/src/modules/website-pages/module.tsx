import { lazy } from "react";
import { Globe } from "lucide-react";
import type { ModuleRegistration } from "../../module-registry";

export const moduleRegistration: ModuleRegistration = {
  id: "website-pages",
  name: "Website Pages",
  icon: Globe,
  enabledByDefault: false,
  isAvailable: ({ department }) => department.role === "site_admin" && Boolean(department.enabledModules?.includes("website-pages")),
  component: lazy(() => import("./WebsitePagesModule").then(({ WebsitePagesModule }) => ({ default: WebsitePagesModule }))),
};
