import type pino from "pino";

/**
 * An alert the device shows, or a silent push (no title, body or sound) that wakes the app's
 * background notification task with `data` and shows nothing.
 */
export type PushPayload =
  | { title: string; body: string; data?: Record<string, unknown>; tag?: string }
  | { silent: true; data: Record<string, unknown> };

interface ExpoPushMessage {
  to: string;
  title?: string;
  body?: string;
  data?: Record<string, unknown>;
  sound?: "default";
  tag?: string;
  priority?: "default" | "normal" | "high";
  contentAvailable?: boolean;
}

// Android delivers a message without title and body as an FCM data message. iOS needs
// content-available to run the background task, and Apple requires normal priority (APNs 5) for
// it; on Android, normal priority waits for the phone to leave Doze, which is soon enough.
export function toExpoPushMessage(token: string, payload: PushPayload): ExpoPushMessage {
  if ("silent" in payload) {
    return { to: token, data: payload.data, priority: "normal", contentAvailable: true };
  }
  return {
    to: token,
    title: payload.title,
    body: payload.body,
    data: payload.data,
    sound: "default",
    // Expo defaults to "normal" priority on Android, which FCM holds back while the device
    // dozes, so notifications arrive minutes late. iOS already defaults to "high".
    priority: "high",
    ...(payload.tag ? { tag: payload.tag } : {}),
  };
}

interface ExpoPushTicket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const MAX_BATCH_SIZE = 100;

/**
 * Service for sending Expo push notifications.
 * Handles batching and invalid token removal.
 */
export class PushService {
  private readonly logger: pino.Logger;
  private readonly revokeToken: (token: string) => void;
  private readonly sendRequest: typeof fetch;

  constructor(options: {
    logger: pino.Logger;
    revokeToken: (token: string) => void;
    sendRequest?: typeof fetch;
  }) {
    this.logger = options.logger.child({ component: "push-service" });
    this.revokeToken = options.revokeToken;
    this.sendRequest = options.sendRequest ?? fetch;
  }

  async sendPush(tokens: string[], payload: PushPayload): Promise<void> {
    if (tokens.length === 0) {
      return;
    }

    const messages = tokens.map((token) => toExpoPushMessage(token, payload));

    // Batch tokens (max 100 per request per Expo limits)
    const batches: ExpoPushMessage[][] = [];
    for (let i = 0; i < messages.length; i += MAX_BATCH_SIZE) {
      batches.push(messages.slice(i, i + MAX_BATCH_SIZE));
    }

    await Promise.all(batches.map((batch) => this.sendBatch(batch)));
  }

  private async sendBatch(messages: ExpoPushMessage[]): Promise<void> {
    try {
      const response = await this.sendRequest(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(messages),
      });

      if (!response.ok) {
        this.logger.error(
          { status: response.status, statusText: response.statusText },
          "Expo push API error",
        );
        return;
      }

      const result = (await response.json()) as { data: ExpoPushTicket[] };
      this.handleTickets(messages, result.data);
    } catch (error) {
      this.logger.error({ err: error }, "Failed to send push notifications");
    }
  }

  private handleTickets(messages: ExpoPushMessage[], tickets: ExpoPushTicket[]): void {
    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      const message = messages[i];

      if (ticket.status === "error") {
        this.logger.error(
          { token: message.to, message: ticket.message, details: ticket.details },
          "Push failed for token",
        );

        // Remove invalid tokens
        if (
          ticket.details?.error === "DeviceNotRegistered" ||
          ticket.details?.error === "InvalidCredentials"
        ) {
          this.revokeToken(message.to);
        }
      }
    }
  }
}
