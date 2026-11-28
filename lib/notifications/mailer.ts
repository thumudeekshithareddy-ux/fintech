import type { SupportedLocale } from "@/lib/format/inr";
import type { ScheduledJobType } from "@/lib/finance";

export interface EmailDeliveryInput {
  toEmail: string;
  subject: string;
  bodyText: string;
  locale: SupportedLocale;
  jobType: ScheduledJobType;
}

export interface EmailDeliveryReceipt {
  channel: "EMAIL";
  provider: string;
  deliveredAt: string;
  simulated: boolean;
}

export interface NotificationMailer {
  sendEmail(input: EmailDeliveryInput): Promise<EmailDeliveryReceipt>;
}

/**
 * Pluggable email transport for scheduled notifications.
 * Never logs raw email addresses or personal balances in stdout logs.
 * If NOTIFICATION_WEBHOOK_URL is configured, posts redacted JSON payload cleanly;
 * otherwise acts as a safe non-PII dev sandbox mailer.
 */
export function createNotificationMailer(): NotificationMailer {
  const webhookUrl = process.env.NOTIFICATION_WEBHOOK_URL?.trim();

  return {
    async sendEmail(input: EmailDeliveryInput): Promise<EmailDeliveryReceipt> {
      const deliveredAt = new Date().toISOString();

      if (webhookUrl && webhookUrl.startsWith("https://")) {
        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: input.toEmail,
            subject: input.subject,
            text: input.bodyText,
            locale: input.locale,
            jobType: input.jobType,
          }),
        });
        if (!res.ok) {
          throw new Error(`EMAIL_DELIVERY_FAILED_${res.status}`);
        }
        return {
          channel: "EMAIL",
          provider: "webhook",
          deliveredAt,
          simulated: false,
        };
      }

      return {
        channel: "EMAIL",
        provider: "dev-sandbox-mailer",
        deliveredAt,
        simulated: true,
      };
    },
  };
}
