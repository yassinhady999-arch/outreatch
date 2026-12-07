import { createFileRoute, redirect } from "@tanstack/react-router";

// The «أرقام الإدارة» page was folded into «تصنيف العملاء»; old links and bookmarks land there.
export const Route = createFileRoute("/_authenticated/managers")({
  beforeLoad: () => {
    throw redirect({ to: "/segments" });
  },
  component: () => null,
});
