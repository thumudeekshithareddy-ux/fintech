import { setRequestLocale } from "next-intl/server";
import { BuddyChatView } from "@/components/chat/buddy-chat-view";

export default async function ChatPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return <BuddyChatView />;
}
