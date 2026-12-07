import { createFileRoute, redirect } from "@tanstack/react-router";

// The «الردود» page was folded into «تصنيف العملاء»; old links and bookmarks land there.
export const Route = createFileRoute("/_authenticated/replies")({
  beforeLoad: () => {
    throw redirect({ to: "/segments" });
  },
  component: () => null,
});
