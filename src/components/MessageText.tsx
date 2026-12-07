import {
  Contact,
  FileText,
  Image,
  ListChecks,
  MapPin,
  MessageSquare,
  Mic,
  Music,
  SmilePlus,
  Sticker,
  Video,
  type LucideIcon,
} from "lucide-react";
import { KIND_LABEL } from "@/lib/replies";

const KIND_ICON: Record<string, LucideIcon> = {
  image: Image,
  video: Video,
  voice: Mic,
  audio: Music,
  document: FileText,
  sticker: Sticker,
  contact: Contact,
  location: MapPin,
  reaction: SmilePlus,
  poll: ListChecks,
  other: MessageSquare,
};

/**
 * What a message says: its text, or what it was (an icon and «صورة», «رسالة صوتية»…) and its
 * caption. `block` puts the caption under the kind (a chat bubble); inline it follows a dash (a
 * one-line preview in a list).
 */
export function MessageText({
  kind,
  body,
  block = false,
  empty = "",
}: {
  kind: string | null | undefined;
  body: string | null | undefined;
  block?: boolean;
  /** shown when there is nothing at all */
  empty?: string;
}) {
  const text = (body ?? "").trim();
  if (!kind || kind === "text") return <>{text || empty}</>;
  const Icon = KIND_ICON[kind] ?? MessageSquare;
  const label = KIND_LABEL[kind] ?? KIND_LABEL["other"];
  if (block)
    return (
      <>
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <Icon className="size-4 shrink-0" aria-hidden />
          {label}
        </span>
        {text ? <span className="mt-1 block">{text}</span> : null}
      </>
    );
  return (
    <>
      <Icon className="me-1 inline size-3.5 align-[-0.15em]" aria-hidden />
      {label}
      {text ? ` — ${text}` : ""}
    </>
  );
}
