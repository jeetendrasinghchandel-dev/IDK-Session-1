export class FriendlyApiError extends Error {
  public readonly statusCode?: number;
  public readonly provider: "tinyfish" | "gemini" | "app";

  constructor(
    message: string,
    provider: "tinyfish" | "gemini" | "app",
    statusCode?: number
  ) {
    super(message);
    this.name = "FriendlyApiError";
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

export function mapHttpStatusToFriendlyMessage(
  status: number,
  provider: "tinyfish" | "gemini"
): string {
  if (status === 401 || status === 403) {
    return "Your API key looks wrong";
  }
  if (status === 429) {
    return "Too many requests, wait a minute";
  }
  if (status === 402) {
    return "Daily free limit reached";
  }
  if (provider === "tinyfish") {
    return "Couldn't reach TinyFish";
  }
  return "Something went wrong while analyzing opportunities. Please try again.";
}

export function toFriendlyErrorMessage(err: unknown): string {
  if (err instanceof FriendlyApiError) {
    return err.message;
  }

  if (err && typeof err === "object") {
    const maybeStatus =
      (err as { status?: number }).status ??
      (err as { statusCode?: number }).statusCode;
    if (typeof maybeStatus === "number") {
      if (maybeStatus === 401 || maybeStatus === 403) {
        return "Your API key looks wrong";
      }
      if (maybeStatus === 429) {
        return "Too many requests, wait a minute";
      }
      if (maybeStatus === 402) {
        return "Daily free limit reached";
      }
    }

    const msg = String((err as { message?: unknown }).message ?? "").toLowerCase();
    if (
      msg.includes("api_key_invalid") ||
      msg.includes("invalid api key") ||
      msg.includes("unauthorized") ||
      msg.includes("401")
    ) {
      return "Your API key looks wrong";
    }
    if (msg.includes("429") || msg.includes("rate limit") || msg.includes("quota")) {
      return "Too many requests, wait a minute";
    }
    if (msg.includes("402") || msg.includes("free allowance") || msg.includes("insufficient_credits")) {
      return "Daily free limit reached";
    }
    if (
      msg.includes("fetch failed") ||
      msg.includes("enotfound") ||
      msg.includes("econnrefused") ||
      msg.includes("timeout") ||
      msg.includes("aborted") ||
      msg.includes("network")
    ) {
      return "Couldn't reach TinyFish";
    }
  }

  return "Something went wrong while searching for opportunities. Please try again.";
}
